// Phase 7 game modes: Survival, Intercept, Canyon Run, Landing Challenge. Each mode is a small object with hooks the
// game loop calls: place(P) (position the player; return true if handled), start(), update(dt), hud(g, W, H),
// onKill(e, by), onPlayerDeath(reason), onTouchdown(info), dispose().
import * as THREE from 'three';
import { DIFFICULTY, AIPilot, BomberPilot } from './ai.js';
import * as A from './aero.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const D2R = Math.PI / 180, KT = 1.943844, FT = 3.28084;
const DIFF_ORDER = ['recruit', 'regular', 'veteran', 'ace'];
const fmtT = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export const MODES = {
  dogfight:  { name: 'Dogfight', blurb: 'Waves of bandits that grow every round. Rearm between waves.', opp: true, count: true, spawn: true },
  survival:  { name: 'Survival', blurb: 'One life. Each wave adds bandits and every second wave they get better. How long can you last?', opp: true, spawn: false },
  intercept: { name: 'Intercept', blurb: 'A bomber raid with escorts is heading for your airbase. Scramble and kill every bomber before missile release.', opp: true, spawn: true },
  canyon:    { name: 'Canyon Run', blurb: 'Time trial through gates routed along the lowest ground: canyons, valleys, fjords. Missed gate +5 s.', opp: false, spawn: false },
  landing:   { name: 'Landing', blurb: 'Fast and clean on a 10 km final. Configure, fly the glidepath and grease it on. Graded S to F.', opp: false, spawn: false },
  free:      { name: 'Free flight', blurb: 'No threats. Explore the theatre, practise take-offs, landings and manoeuvres.', opp: false, spawn: true },
  scenic:    { name: 'Scenic', blurb: 'Just fly. No enemies, no weapons, no crashes (the jet is put back in the air). Find the landmarks of each theatre; try the flyby camera (V) and altitude hold (P).', opp: false, spawn: true, clean: true },
};

// ------------------------------------------------------------------ records (localStorage)
export const Records = {
  get() { try { return JSON.parse(localStorage.getItem('contrail.records') || '{}'); } catch { return {}; } },
  put(fn) { const r = this.get(); fn(r); try { localStorage.setItem('contrail.records', JSON.stringify(r)); } catch {} return r; },
};

export function createMode(id, api) {
  const M = { survival: Survival, intercept: Intercept, canyon: Canyon, landing: Landing, scenic: Scenic }[id];
  return M ? new M(api) : null;
}

// ------------------------------------------------------------------ Survival
class Survival {
  constructor(api) { this.api = api; this.wave = 0; this.score = 0; this.state = 'wait'; this.t = 3; this.di = DIFF_ORDER.indexOf(api.S.diff); }
  place() { return false; }
  start() { this.api.addWingman(); this.api.feed('Survival: first wave in 3 s', '#ffd27a'); }
  diffKey() { return DIFF_ORDER[Math.min(3, this.di + Math.floor((this.wave - 1) / 2))]; }
  async update(dt) {
    const { G } = this.api;
    if (this.state === 'wait' && (this.t -= dt) <= 0) {
      this.state = 'loading'; this.wave++;
      const n = Math.min(1 + Math.floor((this.wave + 1) / 2), 6);
      const braa = await this.api.spawnEnemies(n, this.diffKey());
      this.api.feed(`Wave ${this.wave} · ${n} bandits · ${DIFFICULTY[this.diffKey()].name} — ${braa}`, '#ff8a6a');
      this.state = 'fight';
    }
    if (this.state === 'fight' && !G.ents.some(e => e.team === 'red' && e.alive)) {
      const bonus = 250 * this.wave; this.score += bonus;
      this.api.toast(`Wave ${this.wave} cleared · +${bonus} · rearmed`, 'var(--green)', 3);
      this.api.rearm(50); this.state = 'wait'; this.t = 6;
    }
  }
  onKill(e, by) { if (by?.isPlayer && e.team === 'red') this.score += 100 * (DIFF_ORDER.indexOf(this.diffKey()) + 1); }
  onPlayerDeath(reason) {
    const rec = this.api.Records.put(r => { const b = r.survival || { score: 0, wave: 0 }; if (this.score > b.score) r.survival = { score: this.score, wave: this.wave, jet: this.api.S.jet }; });
    this.api.result({ title: 'SURVIVAL OVER', sub: reason, win: false,
      stats: [['WAVES', this.wave - 1], ['SCORE', this.score], ['BEST', rec.survival?.score ?? this.score], ['KILLS', this.api.G.score.kills]], next: 'Try again' });
  }
  hud(g) {
    g.fillStyle = '#f2a93b'; g.font = '600 13px Consolas, monospace';
    const red = this.api.G.ents.filter(e => e.team === 'red' && e.alive).length;
    g.fillText(`SURVIVAL · WAVE ${this.wave}  BANDITS ${red}  SCORE ${this.score}  ·  ${DIFFICULTY[this.diffKey()]?.name.toUpperCase() || ''}`, 24, 82);
    if (this.state === 'wait' && this.wave > 0) g.fillText(`NEXT WAVE IN ${Math.ceil(this.t)}`, 24, 98);
  }
}

// ------------------------------------------------------------------ Intercept
class Intercept {
  constructor(api) {
    this.api = api; const d = api.S.diff;
    this.nB = { recruit: 2, regular: 3, veteran: 4, ace: 4 }[d]; this.nE = { recruit: 0, regular: 1, veteran: 2, ace: 2 }[d];
    this.releaseR = 14000; this.state = 'loading'; this.t = 0;
  }
  place() { return false; }
  async start() {
    const { G, THREE: T } = this.api, w = G.world, b = w.meta.airbase;
    this.base = new THREE.Vector3(b.x, b.y, b.z);
    // raid comes from the map corner farthest from the base, at medium altitude
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => new THREE.Vector3(sx * w.size * 0.62, 0, sz * w.size * 0.62));
    corners.sort((a, c) => c.distanceTo(this.base) - a.distanceTo(this.base));
    const origin = corners[0]; const alt = Math.max(7200, w.maxHeight() + 2500); origin.y = alt;
    const dir = this.base.clone().sub(origin).setY(0).normalize(), right = new THREE.Vector3(-dir.z, 0, dir.x);
    this.bombers = [];
    for (let i = 0; i < this.nB; i++) {
      const e = await this.api.makeEnt('h6k', 'red', 'service', false, true);
      e.role = 'bomber'; e.hp = 300; e.maxHp = 300;
      const p = origin.clone().addScaledVector(right, (i - (this.nB - 1) / 2) * 900).addScaledVector(dir, -Math.abs(i - (this.nB - 1) / 2) * 600);
      e.fm.reset(p, Math.atan2(dir.x, -dir.z), 215);
      const dest = this.base.clone().addScaledVector(right, (i - (this.nB - 1) / 2) * 900); dest.y = alt;
      e.pilot = new BomberPilot(e, G, { dest, alt, speed: 215, flare: DIFFICULTY[this.api.S.diff].flare });
      G.ents.push(e); this.bombers.push(e);
    }
    for (let i = 0; i < this.nE; i++) {
      const id = this.api.S.enemy === 'random' ? this.api.ROSTER[Math.floor(Math.random() * this.api.ROSTER.length)] : this.api.S.enemy;
      const e = await this.api.makeEnt(id, 'red', ['arctic', 'splinter', 'midnight'][i % 3], false, true);
      const lead = this.bombers[i % this.bombers.length];
      e.fm.reset(lead.fm.pos.clone().addScaledVector(right, (i ? 1 : -1) * 1500).add(new THREE.Vector3(0, 600, 0)), lead.fm.attitude().heading, 230);
      e.pilot = new AIPilot(e, G, DIFFICULTY[this.api.S.diff], { escort: lead });
      G.ents.push(e);
    }
    this.api.addWingman();
    this.api.feed(`Raid inbound: ${this.nB}× H-6K${this.nE ? ` + ${this.nE} escort${this.nE > 1 ? 's' : ''}` : ''} — protect the airbase`, '#ff8a6a');
    this.api.audio.say('Scramble, scramble. Bombers inbound.', 'scramble', 5);
    this.state = 'fight';
  }
  timeToRelease() {
    let best = 1e9;
    for (const b of this.bombers) if (b.alive) { const d = b.fm.pos.clone().setY(0).distanceTo(this.base.clone().setY(0)) - this.releaseR; best = Math.min(best, Math.max(0, d) / Math.max(b.fm.out.V, 50)); }
    return best;
  }
  update(dt) {
    if (this.state !== 'fight') return;
    this.t += dt;
    if (this.bombers.every(b => !b.alive)) return this.finish(true, 'Raid defeated before missile release');
    if (this.timeToRelease() <= 0) {
      this.api.audio.say('Cruise missiles away.', 'cm', 5);
      return this.finish(false, 'The bombers reached release range — cruise missiles launched');
    }
  }
  finish(win, sub) {
    this.state = 'done';
    const killed = this.bombers.filter(b => !b.alive).length;
    if (win) this.api.Records.put(r => { r.intercept ||= {}; const k = this.api.S.diff; r.intercept[k] = Math.min(r.intercept[k] ?? 1e9, Math.round(this.t)); });
    this.api.result({ title: win ? 'RAID DEFEATED' : 'MISSION FAILED', sub, win,
      stats: [['BOMBERS', `${killed}/${this.bombers.length}`], ['KILLS', this.api.G.score.kills], ['TIME', fmtT(this.t)], ['DIFFICULTY', DIFFICULTY[this.api.S.diff].name]], next: 'Fly again' });
  }
  onPlayerDeath(reason) { if (this.state === 'fight') this.finish(false, reason); }
  hud(g, W, H) {
    const left = this.bombers?.filter(b => b.alive).length ?? 0, ttr = this.timeToRelease?.() ?? 0;
    g.fillStyle = ttr < 30 ? '#ff5a4d' : '#f2a93b'; g.font = '600 13px Consolas, monospace';
    if (this.state === 'fight') g.fillText(`INTERCEPT · BOMBERS ${left}/${this.bombers.length}  ·  RELEASE IN ${ttr > 1e8 ? '—' : fmtT(ttr)}`, 24, 82);
    // bomber health bars over their markers
    for (const b of this.bombers || []) {
      if (!b.alive) continue;
      const s = this.api.proj(b.fm.pos); if (!s.ok) continue;
      g.strokeStyle = '#ff5a4d'; g.strokeRect(s.x - 20, s.y + 16, 40, 4); g.fillStyle = '#ff5a4d'; g.fillRect(s.x - 20, s.y + 16, 40 * Math.max(0, b.hp) / b.maxHp, 4);
    }
  }
}

// ------------------------------------------------------------------ Canyon Run
class Canyon {
  constructor(api) { this.api = api; this.gates = []; this.i = 0; this.t = 0; this.pen = 0; this.state = 'ready'; this.group = new THREE.Group(); }
  route() {
    const w = this.api.G.world, half = w.size * 0.44, water = w.meta.water;
    const floor = (x, z) => Math.max(w.height(x, z), water ?? -1e9);
    // start in the lowest of many samples (inner map), first heading toward the centre
    let best = null;
    for (let k = 0; k < 600; k++) {
      const x = (Math.random() - 0.5) * w.size * 0.6, z = (Math.random() - 0.5) * w.size * 0.6, h = floor(x, z);
      const rough = Math.abs(floor(x + 400, z) - h) + Math.abs(floor(x, z + 400) - h);
      if (!best || h + rough * 0.2 < best.s) best = { x, z, s: h + rough * 0.2 };
    }
    let p = new THREE.Vector3(best.x, 0, best.z), hdg = Math.atan2(-p.x, p.z);
    // highest ground along a leg, including a lateral buffer either side of the line
    const legMax = (a, b) => {
      const d = b.clone().sub(a).setY(0), L = d.length(); d.normalize(); const sx = new THREE.Vector3(-d.z, 0, d.x);
      let mx = -1e9;
      for (let s = 0; s <= L; s += 80) for (const o of [-130, 0, 130]) { const q = a.clone().addScaledVector(d, s).addScaledVector(sx, o); mx = Math.max(mx, floor(q.x, q.z)); }
      return mx;
    };
    const xz = [p.clone()];
    for (let n = 0; n < 15; n++) {
      let pick = null;
      for (const dh of [0, -15, 15, -30, 30, -45, 45, -60, 60]) {
        const h = hdg + dh * D2R, d = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
        const q = p.clone().addScaledVector(d, 1500);
        const mx = legMax(p, q);
        const out = Math.max(0, Math.abs(q.x) - half) + Math.max(0, Math.abs(q.z) - half);
        const cost = mx + Math.abs(dh) * 1.2 + out * 5;
        if (!pick || cost < pick.cost) pick = { cost, h, q };
      }
      hdg = pick.h; p = pick.q; xz.push(p.clone());
    }
    // each ring sits above the highest ground on BOTH legs it joins, so every straight leg between rings is clear
    const leg = xz.slice(1).map((q, k) => legMax(xz[k], q));
    return xz.slice(1).map((q, k) => new THREE.Vector3(q.x, Math.max(leg[k], leg[k + 1] ?? -1e9) + 110, q.z));
  }
  place(P) {
    const pts = this.route();
    this.pts = pts;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9 });
    pts.forEach((q, i) => {
      const nxt = pts[Math.min(i + 1, pts.length - 1)], prv = pts[Math.max(i - 1, 0)];
      const dir = (i < pts.length - 1 ? nxt.clone().sub(q) : q.clone().sub(prv)).normalize();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(70, 3, 8, 40), mat.clone());
      ring.position.copy(q); ring.lookAt(q.clone().add(dir));
      this.group.add(ring);
      this.gates.push({ p: q, dir, ring, passed: null });
    });
    this.api.G.scene.add(this.group);
    // run-in: 2.6 km before ring 1, high enough to clear everything on the straight line to it
    const g0 = this.gates[0], start = g0.p.clone().addScaledVector(g0.dir, -2600), w = this.api.G.world;
    let clear = g0.p.y;
    for (let s = 0; s <= 2600; s += 100) { const q = start.clone().addScaledVector(g0.dir, s); clear = Math.max(clear, w.ground(q.x, q.z) + 150); }
    start.y = clear;
    g0.p.y = Math.max(g0.p.y, clear - 60); g0.ring.position.copy(g0.p);
    P.fm.reset(start, Math.atan2(g0.dir.x, -g0.dir.z), 230);
    return true;
  }
  start() { this.api.feed('Canyon run: fly through the rings. The clock starts at ring 1.', '#ffd27a'); }
  update(dt) {
    const P = this.api.G.player; if (this.state === 'done' || !P.alive) return;
    if (this.state === 'run') this.t += dt;
    const g = this.gates[this.i]; if (!g) return;
    const rel = P.fm.pos.clone().sub(g.p), side = rel.dot(g.dir);
    if (g.prev !== undefined && g.prev < 0 && side >= 0) {
      const off = rel.clone().addScaledVector(g.dir, -side).length();
      g.passed = off < 85;
      g.ring.material.color.set(g.passed ? 0x7dff9b : 0xff5a4d); g.ring.material.opacity = 0.35;
      if (!g.passed) { this.pen += 5; this.api.toast('Missed ring +5 s', 'var(--red)', 1.2); } else this.api.audio.blip();
      if (this.i === 0) this.state = 'run';
      this.i++;
      if (this.i >= this.gates.length) return this.finish();
    }
    g.prev = side;
    this.gates.forEach((q, k) => { if (k === this.i) q.ring.material.color.set(0xffe060); });
  }
  finish() {
    this.state = 'done';
    const total = this.t + this.pen, map = this.api.S.map;
    const rec = this.api.Records.put(r => { r.canyon ||= {}; if (!r.canyon[map] || total < r.canyon[map].t) r.canyon[map] = { t: +total.toFixed(1), jet: this.api.S.jet }; });
    this.api.result({ title: 'RUN COMPLETE', sub: `${this.api.G.world.meta.name} · ${this.gates.filter(g => g.passed).length}/${this.gates.length} rings`, win: true,
      stats: [['TIME', fmtT(this.t)], ['PENALTY', `+${this.pen} s`], ['TOTAL', fmtT(total)], ['BEST', fmtT(rec.canyon[map].t)]], next: 'Run again' });
  }
  onPlayerDeath(reason) { if (this.state === 'done') return; this.state = 'done'; this.api.result({ title: 'RUN FAILED', sub: reason, win: false, stats: [['RINGS', `${this.i}/${this.gates.length}`], ['TIME', fmtT(this.t)]], next: 'Run again' }); }
  hud(g, W, H) {
    const P = this.api.G.player, q = this.gates[this.i];
    g.fillStyle = '#f2a93b'; g.font = '600 13px Consolas, monospace';
    const best = this.api.Records.get().canyon?.[this.api.S.map]?.t;
    g.fillText(`CANYON RUN · RING ${Math.min(this.i + 1, this.gates.length)}/${this.gates.length}  TIME ${fmtT(this.t + this.pen)}${best ? `  BEST ${fmtT(best)}` : ''}`, 24, 82);
    if (!q || !P.alive) return;
    const s = this.api.proj(q.p);
    if (s.ok && s.x > 0 && s.x < W && s.y > 0 && s.y < H) {
      g.strokeStyle = '#ffe060'; g.lineWidth = 2; g.beginPath(); g.moveTo(s.x, s.y - 14); g.lineTo(s.x + 14, s.y); g.lineTo(s.x, s.y + 14); g.lineTo(s.x - 14, s.y); g.closePath(); g.stroke();
      g.fillStyle = '#ffe060'; g.fillText(`${(q.p.distanceTo(P.fm.pos) / 1000).toFixed(1)} km`, s.x + 18, s.y + 4);
    } else this.api.edgeArrow(g, q.p, '#ffe060');
  }
  dispose() { this.api.G.scene.remove(this.group); }
}

// ------------------------------------------------------------------ Scenic flight
// Landmarks are found from the terrain itself (peaks, deep valleys, open water, rivers) plus the villages, spire
// fields and airbase the scatter placed, and named from a per-biome list. Deterministic per map.
const NAMES = {
  temperate: { peak: ['Kestrel Fell', 'Watch Hill', 'Greystone Pike', 'Gannet Head', 'Hollin Crag'], valley: ['Alder Dale', 'Mill Gill'],
               water: ['Jade Sound', 'Saltmere Bay'], river: ['Ash Water', 'Linnet Burn'], village: ['Port Ellin', 'Tarrow', 'Mossby', 'Kilnsea'] },
  desert:    { peak: ['Anvil Mesa', 'Red Butte', 'Sentinel Rock', 'Coyote Table', 'Ember Top'], valley: ['Echo Canyon', 'Painted Gulch'],
               river: ['Dry Wash Narrows', 'Sandstone Gorge'], spires: ['The Needles', 'Cathedral Spires', 'Hoodoo Garden'] },
  alpine:    { peak: ['Iron Crown', 'Gletscherhorn', 'Schwarzgrat', 'Mount Kessel', 'Weisskamm'], valley: ['Larchen Valley', 'Hollow Pass'],
               water: ['Lake Ostra', 'Grünsee'], river: ['Kessel Torrent', 'Lärchbach'] },
  arctic:    { peak: ['Frostfell', 'Skarntind', 'Ravnfjell', 'Isbreen Peak', 'Kvasstind'], valley: ['Dypdal', 'Kald Gorge'],
               water: ['Kald Fjord', 'Iron Sound'], river: ['Smeltelv'], village: ['Vik', 'Hamna', 'Steinvær'] },
};
export function landmarks(w, sc) {
  const N = NAMES[w.meta.biome] || NAMES.temperate, size = w.size, out = [], water = w.meta.water;
  const far = (x, z, d) => out.every(q => Math.hypot(q.p.x - x, q.p.z - z) > d);
  const add = (type, i, x, z, r, y = w.height(x, z)) => {
    const list = N[type] || []; if (!list.length) return false;
    out.push({ id: `${type}${i}`, type, name: list[i % list.length], p: new THREE.Vector3(x, Math.max(y, water ?? -1e9), z), r }); return true;
  };
  // terrain grid
  const G = 72, step = size * 0.9 / G, H = [];
  for (let j = 0; j <= G; j++) { H[j] = []; for (let i = 0; i <= G; i++) H[j][i] = w.height(-size * 0.45 + i * step, -size * 0.45 + j * step); }
  const at = (i, j) => [-size * 0.45 + i * step, -size * 0.45 + j * step];
  // peaks: local maxima (radius 3 cells), highest first, 7 km apart
  const peaks = [];
  for (let j = 3; j <= G - 3; j++) for (let i = 3; i <= G - 3; i++) {
    const h = H[j][i]; let top = true;
    for (let dj = -3; dj <= 3 && top; dj++) for (let di = -3; di <= 3; di++) if ((di || dj) && H[j + dj][i + di] > h) { top = false; break; }
    if (top && h > (water ?? -1e9) + 150) peaks.push({ i, j, h });
  }
  peaks.sort((a, b) => b.h - a.h);
  let k = 0;
  for (const q of peaks) { const [x, z] = at(q.i, q.j); if (k < 4 && far(x, z, 7000)) { add('peak', k, x, z, 1600, q.h); k++; } }
  // valleys / canyons: deepest relief below the surrounding ring (dry ground)
  const val = [];
  for (let j = 5; j <= G - 5; j += 1) for (let i = 5; i <= G - 5; i += 1) {
    const h = H[j][i]; if (water !== null && water !== undefined && h < water + 5) continue;
    let ring = 0; for (const [di, dj] of [[5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, 4], [4, -4], [-4, -4]]) ring += H[j + dj][i + di];
    val.push({ i, j, depth: ring / 8 - h });
  }
  val.sort((a, b) => b.depth - a.depth); k = 0;
  for (const q of val) { const [x, z] = at(q.i, q.j); if (k < 2 && q.depth > 120 && far(x, z, 8000)) { add('valley', k, x, z, 1600, q.h); k++; } }
  // open water: below the waterline with water all round (3 cells)
  if (water !== null && water !== undefined) {
    const wet = [];
    for (let j = 3; j <= G - 3; j++) for (let i = 3; i <= G - 3; i++) {
      let all = true; for (let dj = -3; dj <= 3 && all; dj++) for (let di = -3; di <= 3; di++) if (H[j + dj][i + di] > water - 2) { all = false; break; }
      if (all) wet.push({ i, j, s: Math.random() });
    }
    // spread: prefer cells near the middle of the map
    wet.sort((a, b) => Math.hypot(a.i - G / 2, a.j - G / 2) - Math.hypot(b.i - G / 2, b.j - G / 2)); k = 0;
    for (const q of wet) { const [x, z] = at(q.i, q.j); if (k < 2 && far(x, z, 9000)) { add('water', k, x, z, 2200, water); k++; } }
  }
  // rivers (mask blue channel)
  if (w.maskAt) {
    const riv = [];
    for (let j = 2; j <= G - 2; j += 2) for (let i = 2; i <= G - 2; i += 2) { const [x, z] = at(i, j); const m = w.maskAt(x, z); if (m[2] > 0.55 && (water == null || w.height(x, z) > water + 3)) riv.push({ x, z, s: m[2] }); }
    riv.sort((a, b) => b.s - a.s); k = 0;
    for (const q of riv) if (k < 2 && far(q.x, q.z, 7000)) { add('river', k, q.x, q.z, 1300); k++; }
  }
  // villages and spire fields from the scatter
  k = 0;
  for (const v of [...(sc?.villages || [])].sort((a, b) => b.n - a.n)) if (k < 3 && far(v.x, v.z, 5000)) { add('village', k, v.x, v.z, 1200); k++; }
  if (sc?.spires?.length) {
    const dens = sc.spires.map(s => ({ ...s, n: sc.spires.filter(o => Math.hypot(o.x - s.x, o.z - s.z) < 1800).length })).sort((a, b) => b.n - a.n); k = 0;
    for (const s of dens) if (k < 3 && s.n >= 3 && far(s.x, s.z, 6000)) { add('spires', k, s.x, s.z, 1400); k++; }
  }
  const b = w.meta.airbase;
  if (b) out.push({ id: 'airbase', type: 'airbase', name: `${w.meta.name} Air Base`, p: new THREE.Vector3(b.x, b.y ?? w.height(b.x, b.z), b.z), r: 1800 });
  return out;
}

const POI_COL = { peak: '#e8e2d0', valley: '#d9b27a', water: '#7cc8ff', river: '#7cc8ff', village: '#ffd27a', spires: '#ff9a6a', airbase: '#5fd2ff' };

class Scenic {
  constructor(api) { this.api = api; this.safe = []; this.saveT = 0; this.rec = null; this.t = 0; }
  place() { return false; }
  start() {
    const { G, S } = this.api;
    this.pois = landmarks(G.world, G.scatter);
    const R = this.api.Records.get().scenic?.[S.map];
    this.found = new Set((R?.found || []).filter(id => this.pois.some(q => q.id === id)));
    this.save();
    this.api.feed(`Scenic flight · ${G.world.meta.name} · ${this.pois.length} landmarks (${this.found.size} found)`, '#ffd27a');
    this.api.feed('V cameras (try flyby) · P altitude hold · U HUD', '#cfe8ff');
  }
  save() { const S = this.api.S; this.api.Records.put(r => { r.scenic ||= {}; r.scenic[S.map] = { found: [...this.found], total: this.pois.length }; }); }
  update(dt) {
    const { G } = this.api, P = G.player, fm = P.fm;
    this.t += dt;
    if (this.rec) return this.recover(dt);
    // remember safe points: well clear of the ground and not diving
    if ((this.saveT -= dt) <= 0 && !fm.onGround && fm.vel.y > -30) {
      const agl = fm.pos.y - G.world.ground(fm.pos.x, fm.pos.z);
      if (agl > 300) { this.saveT = 2; this.safe.push({ p: fm.pos.clone(), hdg: fm.attitude().heading, V: clamp(fm.out.V, 190, 320) }); if (this.safe.length > 10) this.safe.shift(); }
    }
    for (const q of this.pois) {
      if (this.found.has(q.id)) continue;
      if (Math.hypot(fm.pos.x - q.p.x, fm.pos.z - q.p.z) < q.r && fm.pos.y - q.p.y < 2500) {
        this.found.add(q.id); this.save();
        this.api.toast(`Landmark · ${q.name}`, 'var(--green)', 3); this.api.audio.blip();
        this.api.feed(`Found ${q.name} (${this.found.size}/${this.pois.length})`, '#7dff9b');
        if (this.found.size === this.pois.length) this.api.feed(`Every landmark in ${G.world.meta.name} found`, '#ffd27a');
      }
    }
  }
  // ground contact: fade out, put the jet back at a safe point a few seconds back along the path, fade in
  onCrash() {
    if (!this.rec) { this.rec = { t: 0, done: false }; this.api.toast('Terrain — recovering', 'var(--amber)', 1.6); }
    return true;
  }
  recover(dt) {
    const r = this.rec, fade = document.getElementById('fade'), { G } = this.api;
    r.t += dt;
    if (r.t < 0.45) fade.style.opacity = r.t / 0.45;
    else if (!r.done) {
      r.done = true;
      const s = this.safe.length > 2 ? this.safe[this.safe.length - 3] : this.safe[0];
      if (s) this.api.recoverPlayer(s.p.clone(), s.hdg, s.V);
      else { const w = G.world; this.api.recoverPlayer(new THREE.Vector3(0, w.maxHeight() + 1500, 0), 0, 230); }
      this.safe = this.safe.slice(0, -2);
      fade.style.opacity = 1;
    } else {
      fade.style.opacity = Math.max(0, 1 - (r.t - 0.45) / 0.7);
      if (r.t > 1.15) { fade.style.opacity = 0; this.rec = null; }
    }
  }
  onPlayerDeath() {}
  dispose() { const f = document.getElementById('fade'); if (f) f.style.opacity = 0; }
  hud(g, W, H) {
    const { G } = this.api, P = G.player, p = P.fm.pos;
    if (!this.pois) return;
    // nearest undiscovered landmark (for the status line and an edge arrow)
    let near = null, nd = 1e12;
    for (const q of this.pois) { const d = Math.hypot(p.x - q.p.x, p.z - q.p.z); if (!this.found.has(q.id) && d < nd) { nd = d; near = q; } }
    g.font = '600 13px Consolas, monospace'; g.fillStyle = '#f2a93b';
    g.fillText(`SCENIC · ${G.world.meta.name.toUpperCase()} · LANDMARKS ${this.found.size}/${this.pois.length}` +
      (near ? `  ·  NEAREST ${near.name.toUpperCase()} ${(nd / 1000).toFixed(1)} KM` : '  ·  ALL FOUND'), 24, 82);
    // markers: undiscovered within 25 km (bright), found ones within 10 km (dim); nearest undiscovered gets an edge arrow
    for (const q of this.pois) {
      const d = Math.hypot(p.x - q.p.x, p.z - q.p.z), got = this.found.has(q.id);
      if (d > (got ? 10000 : 25000)) continue;
      const mark = q.p.clone(); mark.y += 120;
      const s = this.api.proj(mark);
      if (!s.ok || s.x < 0 || s.x > W || s.y < 0 || s.y > H) continue;
      g.globalAlpha = got ? 0.45 : 1; g.strokeStyle = g.fillStyle = POI_COL[q.type] || '#fff'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(s.x, s.y - 9); g.lineTo(s.x + 6, s.y); g.lineTo(s.x, s.y + 9); g.lineTo(s.x - 6, s.y); g.closePath(); got ? g.fill() : g.stroke();
      g.font = '600 12px "Bahnschrift", sans-serif'; g.fillText(q.name, s.x + 11, s.y - 2);
      g.font = '11px Consolas, monospace'; g.fillText(`${(d / 1000).toFixed(1)} km${got ? '  ✓' : ''}`, s.x + 11, s.y + 12);
      g.globalAlpha = 1;
    }
    if (near) {
      const s = this.api.proj(near.p);
      if (!(s.ok && s.x > 0 && s.x < W && s.y > 0 && s.y < H)) this.api.edgeArrow(g, near.p, POI_COL[near.type] || '#fff');
    }
  }
  minimap(g, toM) {
    for (const q of this.pois || []) {
      const [x, z] = toM(q.p.x, q.p.z), got = this.found.has(q.id);
      g.fillStyle = POI_COL[q.type] || '#fff'; g.strokeStyle = g.fillStyle; g.globalAlpha = got ? 0.5 : 1;
      g.beginPath(); g.moveTo(x, z - 4); g.lineTo(x + 3, z); g.lineTo(x, z + 4); g.lineTo(x - 3, z); g.closePath(); got ? g.fill() : g.stroke();
      g.globalAlpha = 1;
    }
  }
}

// ------------------------------------------------------------------ Landing Challenge
class Landing {
  constructor(api) { this.api = api; this.state = 'approach'; this.t = 0; }
  place(P) {
    const w = this.api.G.world, rw0 = w.runway;
    // use the runway end whose 3-degree final has the most terrain clearance
    // longest unobstructed 3-degree final (up to 10 km, >= 60 m clearance) from each end; take the better end
    let best = null;
    for (const sgn of [1, -1]) {
      const dir = rw0.dir.clone().multiplyScalar(sgn), thr = new THREE.Vector3(rw0.x, rw0.y, rw0.z).addScaledVector(dir, -rw0.length / 2);
      let reach = 200;
      for (let s = 200; s <= 10000; s += 100) {
        const q = thr.clone().addScaledVector(dir, -s);
        if (rw0.y + s * Math.tan(3 * D2R) - w.ground(q.x, q.z) < 60 && s > 600) break;
        reach = s;
      }
      if (!best || reach > best.reach) best = { dir, thr, reach };
    }
    const rw = this.rw = { ...rw0, dir: best.dir };
    this.thr = best.thr;
    this.aim = this.thr.clone().addScaledVector(rw.dir, 300);
    const d = Math.max(3500, best.reach - 300), start = this.aim.clone().addScaledVector(rw.dir, -d);
    start.y = rw.y + P.fm.gearH + d * Math.tan(3 * D2R) + 120;
    P.fm.reset(start, Math.atan2(rw.dir.x, -rw.dir.z), 150);
    const p = A.params(P.man, false);
    this.vref = A.stallSpeed(p, rw.y, 1) * 1.3;
    this.api.ctl.throttle = 0.55;
    return true;
  }
  start() { this.api.feed(`Landing: gear (G), full flaps (F), Vref ${Math.round(this.vref * KT)} kt, 3° glidepath`, '#ffd27a'); }
  onTouchdown(info) {
    if (this.state !== 'approach') return;
    const P = this.api.G.player, rw = this.rw, rel = P.fm.pos.clone().sub(this.thr);
    const along = rel.dot(rw.dir), lat = Math.abs(rel.x * -rw.dir.z + rel.z * rw.dir.x);
    const dAim = along - 300, dv = info.kt / KT - this.vref;
    const onRw = along > 0 && along < rw.length && lat < rw.W / 2;
    const s = {
      sink: clamp(40 * (1 - (info.sink - 1.0) / 3.5), 0, 40),
      aim: onRw ? clamp(25 * (1 - (Math.abs(dAim) - 150) / 450), 0, 25) : 0,
      cl: onRw ? clamp(20 * (1 - (lat - 3) / 17), 0, 20) : 0,
      spd: clamp(15 * (1 - (Math.abs(dv) - 5) / 15), 0, 15),
    };
    this.td = { ...info, along, lat, dv, onRw, s, score: Math.round(s.sink + s.aim + s.cl + s.spd) };
    this.state = 'rollout';
  }
  update(dt) {
    if (this.state !== 'rollout') return;
    const P = this.api.G.player; this.t += dt;
    if ((P.fm.onGround && P.fm.out.V < 2) || this.t > 45) this.finish();
  }
  finish() {
    this.state = 'done';
    const td = this.td, sc = td.score, grade = sc >= 90 ? 'S' : sc >= 80 ? 'A' : sc >= 65 ? 'B' : sc >= 50 ? 'C' : 'D';
    const key = `${this.api.S.jet}@${this.api.S.map}`;
    const rec = this.api.Records.put(r => { r.landing ||= {}; if (!r.landing[key] || sc > r.landing[key].score) r.landing[key] = { score: sc, grade }; });
    this.api.result({ title: `LANDING · GRADE ${grade}`, sub: `${sc}/100 · best ${rec.landing[key].score} (${rec.landing[key].grade})`, win: true,
      stats: [['SINK', `${td.sink.toFixed(1)} m/s`], ['FROM AIM', `${Math.round(td.along - 300)} m`], ['CENTRELINE', `${td.lat.toFixed(1)} m`], ['VS VREF', `${td.dv >= 0 ? '+' : ''}${Math.round(td.dv * KT)} kt`]], next: 'Fly again' });
  }
  onPlayerDeath(reason) { if (this.state === 'done') return; this.state = 'done'; this.api.result({ title: 'LANDING · GRADE F', sub: reason, win: false, stats: [['SCORE', 0]], next: 'Fly again' }); }
  hud(g, W, H) {
    if (this.state === 'done') return;
    const P = this.api.G.player, rw = this.rw, rel = P.fm.pos.clone().sub(this.aim);
    const dist = -rel.dot(rw.dir), lat = rel.x * -rw.dir.z + rel.z * rw.dir.x;
    const hgt = P.fm.pos.y - P.fm.gearH - rw.y, gpErr = hgt - Math.max(0, dist) * Math.tan(3 * D2R);
    const x = W / 2 + 200, y = H * 0.5 - 70;
    g.fillStyle = '#f2a93b'; g.font = '600 13px Consolas, monospace';
    g.fillText(`LANDING · ${(Math.max(0, dist) / 1852).toFixed(1)} NM · VREF ${Math.round(this.vref * KT)} KT`, 24, 82);
    // PAPI: four lights, white above / red below the 3-degree path
    const ang = Math.atan2(hgt, Math.max(dist, 1)) / D2R;
    [3.5, 3.17, 2.83, 2.5].forEach((th, i) => { g.fillStyle = ang > th ? '#f4f4f4' : '#ff3b30'; g.beginPath(); g.arc(W / 2 - 45 + i * 30, 120, 8, 0, Math.PI * 2); g.fill(); });
    // ILS-style deviation bars
    g.strokeStyle = '#ff57d8'; g.lineWidth = 2;
    const dx = clamp(-lat / 60, -1, 1) * 70, dy = clamp(gpErr / 40, -1, 1) * 70;
    g.beginPath(); g.moveTo(W / 2 + dx, H / 2 - 80); g.lineTo(W / 2 + dx, H / 2 + 80); g.moveTo(W / 2 - 80, H / 2 + dy); g.lineTo(W / 2 + 80, H / 2 + dy); g.stroke();
    g.lineWidth = 1.6;
    const kcas = P.fm.out.V * KT;
    g.fillStyle = Math.abs(kcas - this.vref * KT) < 10 ? '#7dff9b' : '#f2a93b';
    g.fillText(`SPD ${Math.round(kcas)} (${kcas - this.vref * KT >= 0 ? '+' : ''}${Math.round(kcas - this.vref * KT)})`, x, y);
    g.fillStyle = '#7dff9b'; g.fillText(`GP ${gpErr >= 0 ? '+' : ''}${Math.round(gpErr)} m  LOC ${Math.round(lat)} m`, x, y + 16);
  }
}
