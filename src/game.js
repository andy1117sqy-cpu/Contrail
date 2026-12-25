// Contrail game: free flight + dogfight (Phase 5). Entities = jet visual + flight model + armament + pilot (player or AI).
import * as THREE from 'three';
import { ROSTER, loadJet, loadManifest, Ribbon } from './aircraft.js';
import { FlightModel } from './flight.js';
import { World, loadAtlas, loadMapMeta } from './terrain.js';
import { Controls, BINDINGS } from './input.js';
import * as A from './aero.js';
import { Scatter } from './scatter.js';
import { LIVERIES, LIVERY, swatch } from './liveries.js';
import { Combat, Armament, MISSILE, LOADOUT, missileSpec } from './weapons.js';
import { Sensors, drawRadarScope, drawRWR, detectableThreats } from './radar.js';
import { AIPilot, DIFFICULTY } from './ai.js';
import { PostFX, Particles, Clouds, AeroFX } from './fx.js';
import { MODES, createMode, Records } from './modes.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const D2R = Math.PI / 180, R2D = 180 / Math.PI, KT = 1.943844, FT = 3.28084;

// ------------------------------------------------------------------ renderer
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const pmrem = new THREE.PMREMGenerator(renderer);
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 900000);
const hud = $('hud'), hg = hud.getContext('2d');
// graphics / audio options (remembered per browser)
const OPT = Object.assign({ bloom: true, clouds: 1, voice: true, hud: 'full', quality: 'high' },
  (() => { try { return JSON.parse(localStorage.getItem('contrail.opt') || '{}'); } catch { return {}; } })());
const saveOpt = () => { try { localStorage.setItem('contrail.opt', JSON.stringify(OPT)); } catch {} };
let postfx = null;
function resize() {
  renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  postfx?.setSize(innerWidth, innerHeight);
  const d = Math.min(devicePixelRatio, 2); hud.width = innerWidth * d; hud.height = innerHeight * d; hg.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', resize); resize();
const loading = (on, t = 'Loading') => { $('loading').textContent = t; $('loading').classList.toggle('hidden', !on); };
let toastT = 0;
function toast(msg, col = 'var(--green)', sec = 3) { const t = $('toast'); t.textContent = msg; t.style.color = col; t.style.opacity = 1; toastT = sec; }

// ------------------------------------------------------------------ data + menu
const MAN = {};
await Promise.all([...ROSTER, 'h6k'].map(async id => { MAN[id] = await loadManifest(id); }));
const ATLAS = await loadAtlas();
const S = { mode: Q.get('mode') || 'dogfight', jet: Q.get('jet') || 'f16', livery: Q.get('livery') || 'service', map: Q.get('map') || 'strait',
            spawn: Q.get('spawn') || 'air', stores: Q.get('clean') ? 0 : 1, enemy: Q.get('enemy') || 'random', count: +(Q.get('count') || 2),
            wing: +(Q.get('wing') || 0), diff: Q.get('diff') || 'regular', tod: Q.get('tod') || 'day', start: Q.get('start') || 'bvr' };
const storesFor = () => MODES[S.mode]?.clean ? 0 : S.stores;      // Scenic flies clean

function jinfo() {
  const p = A.params(MAN[S.jet], !!S.stores), L = LOADOUT[S.jet];
  $('jinfo').textContent = `${MAN[S.jet].name}  ·  M${(A.vmax(p, 11000) / A.atm(11000).a).toFixed(2)} at 11 km  ·  ` +
    `sustained turn ${A.sustainedTurn(p, 3000, 0.6).rate.toFixed(1)}°/s  ·  T/W ${(MAN[S.jet].perf.thrust_ab_kn * 1000 / (p.m * 9.81)).toFixed(2)}  ·  ` +
    `${L.gun ? L.gun.name + ' ×' + L.gun.rounds : 'no gun'}  ·  ${L.ir[1]}× ${L.ir[0]}  ·  ${L.rdr[1]}× ${L.rdr[0]}`;
}
function buildMenu() {
  const on = (sel, attr, val) => document.querySelectorAll(sel).forEach(b => b.classList.toggle('on', b.dataset[attr] == val));
  $('jets').innerHTML = ROSTER.map(id => `<div class="j ${id === S.jet ? 'on' : ''}" data-id="${id}"><div class="im" style="background-image:url(renders/hero/${id}_flight.jpg)"></div>
    <div class="t"><b>${MAN[id].name.split(' ')[0]}</b><span>${MAN[id].name.split(' ').slice(1).join(' ')}</span></div></div>`).join('');
  $('livs').innerHTML = LIVERIES.map(l => `<div class="l ${l.id === S.livery ? 'on' : ''}" data-id="${l.id}" title="${l.note}">
    <i style="background:${swatch(l.scheme || MAN[S.jet].paint)}"></i><b>${l.name}</b></div>`).join('');
  $('maps').innerHTML = ATLAS.map(a => `<div class="m ${a.id === S.map ? 'on' : ''}" data-id="${a.id}"><div class="im" style="background-image:url(maps/${a.id}/card.jpg)"></div><div class="t">${a.name}</div></div>`).join('');
  $('jets').querySelectorAll('.j').forEach(e => e.onclick = () => { S.jet = e.dataset.id; buildMenu(); });
  $('livs').querySelectorAll('.l').forEach(e => e.onclick = () => { S.livery = e.dataset.id; buildMenu(); });
  $('maps').querySelectorAll('.m').forEach(e => e.onclick = () => { S.map = e.dataset.id; buildMenu(); });
  $('enemyJet').innerHTML = [['random', 'Random'], ...ROSTER.map(id => [id, MAN[id].name])].map(([v, t]) => `<option value="${v}" ${v === S.enemy ? 'selected' : ''}>${t}</option>`).join('');
  $('enemyJet').onchange = () => { S.enemy = $('enemyJet').value; };
  $('diffs').innerHTML = Object.entries(DIFFICULTY).map(([k, d]) => `<button class="btn ${k === S.diff ? 'on' : ''}" data-diff="${k}">${d.name}</button>`).join(' ');
  $('dblurb').textContent = DIFFICULTY[S.diff].blurb;
  document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => { S.diff = b.dataset.diff; buildMenu(); });
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.mode = b.dataset.mode; buildMenu(); });
  document.querySelectorAll('[data-spawn]').forEach(b => b.onclick = () => { S.spawn = b.dataset.spawn; buildMenu(); });
  document.querySelectorAll('[data-load]').forEach(b => b.onclick = () => { S.stores = +b.dataset.load; buildMenu(); });
  document.querySelectorAll('[data-cnt]').forEach(b => b.onclick = () => { S.count = +b.dataset.cnt; buildMenu(); });
  document.querySelectorAll('[data-wing]').forEach(b => b.onclick = () => { S.wing = +b.dataset.wing; buildMenu(); });
  document.querySelectorAll('[data-tod]').forEach(b => b.onclick = () => { S.tod = b.dataset.tod; buildMenu(); });
  document.querySelectorAll('[data-start]').forEach(b => b.onclick = () => { S.start = b.dataset.start; buildMenu(); });
  on('[data-tod]', 'tod', S.tod); on('[data-start]', 'start', S.start);
  on('[data-mode]', 'mode', S.mode); on('[data-spawn]', 'spawn', S.spawn); on('[data-load]', 'load', S.stores);
  on('[data-cnt]', 'cnt', S.count); on('[data-wing]', 'wing', S.wing);
  const MD = MODES[S.mode];
  $('dogset').classList.toggle('hidden', !MD.opp);
  $('cntGrp').classList.toggle('hidden', S.mode !== 'dogfight');
  $('startGrp').classList.toggle('hidden', S.mode !== 'dogfight' && S.mode !== 'survival');
  $('loadGrp').classList.toggle('hidden', !!MD.clean);
  $('spawnGrp').classList.toggle('hidden', !MD.spawn);
  $('mblurb').textContent = MD.blurb;
  $('go').textContent = { dogfight: 'Scramble ›', survival: 'Scramble ›', intercept: 'Scramble ›', canyon: 'Start run ›', landing: 'Begin approach ›', free: 'Take off ›', scenic: 'Fly ›' }[S.mode];
  // service record
  const R = Records.get(), fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  const lines = [];
  if (R.survival) lines.push(`Survival best <b>${R.survival.score}</b> (wave ${R.survival.wave}, ${MAN[R.survival.jet]?.name.split(' ')[0] || ''})`);
  if (R.dogfight) lines.push(`Dogfight kills <b>${R.dogfight.kills}</b> · best wave <b>${R.dogfight.waves}</b>`);
  if (R.intercept) lines.push('Intercepts won: ' + Object.entries(R.intercept).map(([k, t]) => `<b>${DIFFICULTY[k].name}</b> ${fmt(t)}`).join(' · '));
  if (R.canyon) for (const [m, v] of Object.entries(R.canyon)) lines.push(`Canyon ${ATLAS.find(a => a.id === m)?.name || m} <b>${fmt(v.t)}</b>`);
  if (R.landing) { const best = Object.entries(R.landing).sort((a, b) => b[1].score - a[1].score)[0]; const [j, m] = best[0].split('@');
    lines.push(`Best landing <b>${best[1].grade} ${best[1].score}</b> (${MAN[j]?.name.split(' ')[0] || j} at ${ATLAS.find(a => a.id === m)?.name || m})`); }
  if (R.scenic) lines.push('Landmarks ' + Object.entries(R.scenic).map(([m, v]) => `${ATLAS.find(a => a.id === m)?.name || m} <b>${v.found.length}/${v.total}</b>`).join(' · '));
  $('records').innerHTML = `<h3>Service record</h3>${lines.length ? lines.join('  ·  ') : 'No sorties flown yet.'}`;
  jinfo();
}
$('keys').innerHTML = BINDINGS.map(([k, v]) => `<b>${k}</b><span>${v}</span>`).join('');

// ------------------------------------------------------------------ game state
const ctl = new Controls(canvas);
const G = { scene: new THREE.Scene(), world: null, ents: [], player: null, running: false, paused: false, cam: 'chase', t: 0,
            camPos: new THREE.Vector3(), crashT: 0, maxG: 0, bot: null, wave: 0, waveState: 'none', feed: [], hitMark: 0,
            ptarget: null, ir: { tgt: null, t: 0, locked: false }, score: { kills: 0, deaths: 0, t0: 0 }, unlockPauseGuard: 0 };
G.diff = DIFFICULTY[S.diff];
// altitude hold looks ahead along the flight path and raises the held altitude over rising terrain
ctl.groundAhead = (fm) => { let m = -1e9; for (let s = 1; s <= 15; s += 1) { const q = fm.pos.clone().addScaledVector(fm.vel, s); m = Math.max(m, G.world.ground(q.x, q.z)); } return m; };
// ...and within the next 4 s: a wall there means a maximum-performance climb
ctl.groundNear = (fm) => { let m = -1e9; for (let s = 0.5; s <= 4; s += 0.5) { const q = fm.pos.clone().addScaledVector(fm.vel, s); m = Math.max(m, G.world.ground(q.x, q.z)); } return m; };
G.diffFor = (ent) => ent?.isPlayer || ent?.team === 'blue' ? { missileSkill: 1 } : G.diff;
G.vort = [new Ribbon(130, 0.22, 0xffffff, 0.86), new Ribbon(130, 0.22, 0xffffff, 0.86)];
G.con = [new Ribbon(520, 1.15, 0xffffff, 0.72, 2.8), new Ribbon(520, 1.15, 0xffffff, 0.72, 2.8)];
for (const r of [...G.vort, ...G.con]) G.scene.add(r.mesh);
G.combat = new Combat(G.scene, G);
G.sensors = new Sensors(G);
G.onLockLost = (L) => { if (G.ptarget === L) { G.ptarget = null; if (P_alive()) toast('Radar lock lost', 'var(--amber)', 1.4); } };
const P_alive = () => !!G.player?.alive;
G.parts = new Particles(G.scene);
postfx = new PostFX(renderer, G.scene, camera); postfx.setSize(innerWidth, innerHeight);
G.fxs = { black: 0, red: 0, hit: 0, shake: 0, cloud: 0, sunVis: 0, sun: new THREE.Vector2() };
let uid = 1;

async function makeEnt(id, team, livery, isPlayer, stores) {
  const jet = await loadJet(id, { livery });
  jet.setLoadout(!!stores);
  const fm = new FlightModel(MAN[id], { stores: !!stores });
  const man = MAN[id];
  const e = { uid: uid++, id, man, jet, fm, team, isPlayer, hp: 100, alive: true, threats: new Set(), target: null, pilot: null,
              radar: { contacts: new Map(), lock: null }, rwr: new Map(),
              hitR: 0.32 * (man.dims.length + man.dims.span) / 2, smoke: new Ribbon(260, 1.2, 0x2b2b2b, 0.6, 3), lastSmoke: 0, hitFlash: 0 };
  e.arm = new Armament(e, !!stores);
  e.aero = new AeroFX(jet, isPlayer);
  G.scene.add(jet.group, e.smoke.mesh);
  return e;
}
function removeEnt(e) { G.scene.remove(e.jet.group, e.smoke.mesh); for (const m of e.threats) m.target = null; G.ents = G.ents.filter(x => x !== e); }

async function startSortie() {
  $('menu').classList.add('hidden');
  G.diff = DIFFICULTY[S.diff];
  loading(true, 'Preparing ' + MAN[S.jet].name);
  audio.init();
  if (!G.world || G.world.meta.id !== S.map || G.world.tod !== S.tod || G.worldDirty) {
    G.worldDirty = false;
    if (G.world) G.scene.remove(G.world.group);
    const meta = await loadMapMeta(S.map);
    G.world = await World.load(S.map, renderer, { seg: meta.n - 1, tod: S.tod });
    G.world.addRunway();
    G.scene.add(G.world.group); G.scene.fog = G.world.fog;
    G.scatter = await Scatter.load(G.world);
    G.world.group.add(G.scatter.group);
    G.clouds = new Clouds(G.world, OPT.clouds);
    G.world.group.add(G.clouds.mesh);
    G.parts.setFog(G.world.fog);
    const env = new THREE.Scene(); env.add(G.world.sky.clone());
    G.scene.environment = pmrem.fromScene(env, 0, 1, 300000).texture;
    const sun = G.world.sun; sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 10, far: 1500 });
    sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03;
    G.minimap = new Image(); G.minimap.src = `maps/${S.map}/minimap.jpg`;
  }
  G.env = { ground: (x, z) => G.world.ground(x, z), terrain: (x, z) => G.world.height(x, z), water: G.world.meta.water };
  for (const e of [...G.ents]) removeEnt(e);
  G.combat.reset();
  G.mode?.dispose?.();
  G.mode = createMode(S.mode, API); G.modeOver = false; G.lastResult = null;
  G.player = await makeEnt(S.jet, 'blue', S.livery, true, storesFor());
  G.ents = [G.player];
  G.wave = 0; G.waveState = 'none'; G.score = { kills: 0, deaths: 0, t0: G.t }; G.combat.stats = { shots: 0, hits: 0 };
  G.feed = []; G.cam = 'chase'; G.flyby = null; ctl.cockpitLook = false;
  await spawn();
  await G.mode?.start?.();
  G.running = true; loading(false);
  ctl.wantLock = true;
  $('clickme').classList.toggle('hidden', !!G.bot);
}

async function spawn() {
  const w = G.world, rw = w.runway, P = G.player, fm = P.fm, jet = P.jet;
  for (const r of [...G.vort, ...G.con]) r.clear();
  P.alive = true; P.hp = 100; P.threats.clear(); P.wreck = false; P.groundBoom = false; P.wreckT = 0; P.lastHitBy = null; P.smoke.clear();
  P.target = null;   // never carry an AI target across respawns (removed entities stay "alive" but are no longer simulated)
  jet.group.visible = true; G.crashT = 0; G.maxG = 0; fm.crashed = null;
  $('crash').classList.add('hidden'); $('result').classList.add('hidden');
  if (!G.ents.includes(P)) G.ents.push(P);
  P.arm = new Armament(P, !!storesFor()); jet.setLoadout(!!storesFor());
  P.radar = { contacts: new Map(), lock: null }; P.rwr = new Map(); ctl.hold = null; G.flyby = null;
  const placed = G.mode?.place?.(P);
  const startRunway = !placed && S.spawn === 'runway' && rw && MODES[S.mode].spawn;
  if (placed) {
    fm.gearT = 0; ctl.gear = 0; ctl.flap = 0; ctl.brake = 0; if (S.mode !== 'landing') ctl.throttle = 0.85;
    jet.ctl.gear = 0; jet.gearT = 0; jet.doorT = 0;
  } else if (startRunway) {
    const hdg = rw.ori === 'EW' ? 90 * D2R : 0;
    const start = new THREE.Vector3(rw.x, 0, rw.z).addScaledVector(rw.dir, -(rw.length / 2 - 140));
    fm.resetGround(start.x, start.z, w.height(start.x, start.z), hdg);
    ctl.throttle = 0; ctl.gear = 1; ctl.flap = 0.5; ctl.brake = 0;
    jet.ctl.gear = 1; jet.gearT = 1; jet.doorT = 1;
  } else {
    const alt = Math.max(w.maxHeight() + 1200, 2500);
    // a BVR start needs room for a ~36 km head-on: start near the west edge
    const bvr = (S.mode === 'dogfight' || S.mode === 'survival') && S.start === 'bvr';
    const p = new THREE.Vector3(-w.size * (bvr ? 0.38 : 0.22), alt, w.size * 0.05);
    fm.reset(p, 90 * D2R, 235);
    fm.gearT = 0; ctl.throttle = 0.85; ctl.gear = 0; ctl.flap = 0; ctl.brake = 0;
    jet.ctl.gear = 0; jet.gearT = 0; jet.doorT = 0;
  }
  ctl.syncAimToNose(fm); ctl.lookYaw = ctl.lookPitch = 0;
  G.ptarget = null; G.ir = { tgt: null, t: 0, locked: false };
  if (S.mode === 'dogfight') {
    await addWingman();
    if (G.waveState !== 'active') G.waveState = startRunway ? 'pending' : 'spawn';
  }
  placeCamera(1, true);
}

async function addWingman() {
  const fm = G.player.fm;
  if (!S.wing || G.ents.some(e => e.team === 'blue' && !e.isPlayer && e.alive)) return;
  const wm = await makeEnt(S.jet, 'blue', S.livery, false, true);
  const { r, f } = fm.axes();
  if (fm.onGround) wm.fm.reset(fm.pos.clone().add(new THREE.Vector3(0, 900, 0)).addScaledVector(r, 400), fm.attitude().heading, 200);
  else wm.fm.reset(fm.pos.clone().addScaledVector(r, 300).addScaledVector(f, -200), fm.attitude().heading, Math.max(fm.out.V, 200));
  wm.pilot = new AIPilot(wm, G, { ...DIFFICULTY.veteran, g: 0.85 });
  G.ents.push(wm);
}

// Where a wave appears. merge: 13 km on the nose; bvr: 36 km on the nose; random: 18-30 km at any bearing, any heading.
// The wanted bearing is kept if it fits inside the map, otherwise the nearest bearing that gives the most room.
function wavePlacement() {
  const w = G.world, P = G.player, half = w.size * 0.42, st = S.start;
  const { f } = P.fm.axes(), h0 = Math.atan2(f.x, -f.z);
  const D = st === 'bvr' ? 36000 : st === 'random' ? 18000 + Math.random() * 12000 : 13000;
  const b0 = st === 'random' ? (Math.random() * 2 - 1) * Math.PI : 0;
  const lim = (pc, dc) => dc > 1e-6 ? (half - pc) / dc : dc < -1e-6 ? (-half - pc) / dc : 1e9;
  let best = null;
  for (const off of [0, 20, -20, 40, -40, 60, -60, 90, -90, 120, -120, 150, -150, 180]) {
    const b = h0 + b0 + off * D2R, dir = new THREE.Vector3(Math.sin(b), 0, -Math.cos(b));
    const reach = Math.min(D, lim(P.fm.pos.x, dir.x), lim(P.fm.pos.z, dir.z));
    if (!best || reach > best.reach + 3000) best = { dir, reach };
    if (reach >= D) break;
  }
  const dist = Math.max(best.reach, 8000);
  const base = P.fm.pos.clone().addScaledVector(best.dir, dist);
  return { base, dir: best.dir, right: new THREE.Vector3(-best.dir.z, 0, best.dir.x), dist, aspect: st === 'random' };
}
async function placeWave(n, diff, spread) {
  const w = G.world, P = G.player, pl = wavePlacement();
  const alt = Math.max(P.fm.pos.y, w.maxHeight() + 900, pl.dist > 20000 ? 5500 : 0);
  for (let i = 0; i < n; i++) {
    const id = S.enemy === 'random' ? ROSTER[Math.floor(Math.random() * ROSTER.length)] : S.enemy;
    const e = await makeEnt(id, 'red', ['arctic', 'desert', 'splinter', 'midnight', 'service'][Math.floor(Math.random() * 5)], false, true);
    const p = pl.base.clone().addScaledVector(pl.right, (i - (n - 1) / 2) * spread);
    p.y = alt + (Math.random() - 0.5) * 1200;
    const toP = P.fm.pos.clone().sub(p);
    const hdg = Math.atan2(toP.x, -toP.z) + (pl.aspect ? (Math.random() - 0.5) * 100 * D2R : 0);
    e.fm.reset(p, hdg, pl.dist > 20000 ? 260 : 235);
    e.pilot = new AIPilot(e, G, diff);
    G.ents.push(e);
  }
  // GCI picture call: bearing / range / altitude of the group
  const v = pl.base.clone().sub(P.fm.pos), brg = ((Math.atan2(v.x, -v.z) * R2D) + 360) % 360;
  return `bearing ${String(Math.round(brg)).padStart(3, '0')}, ${Math.round(pl.dist / 1000)} km, angels ${Math.round(alt * FT / 1000)}`;
}
// enemies for Survival waves
async function spawnEnemies(n, diffKey) { return placeWave(n, DIFFICULTY[diffKey], 800); }
function rearm(repair = 50) {
  const P = G.player, a = new Armament(P, !!storesFor());
  P.arm.ir.n = a.ir.n; P.arm.rdr.n = a.rdr.n; if (a.gun) P.arm.gun.ammo = a.gun.ammo; P.arm.flares = 40;
  P.jet.setLoadout(!!storesFor()); P.hp = Math.min(100, P.hp + repair);
}
function edgeArrow(g, pos, color) {
  const W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.42;
  _v.copy(pos).applyMatrix4(camera.matrixWorldInverse);
  const a = Math.atan2(-_v.y, _v.x), ex = cx + Math.cos(a) * R, ey = cy + Math.sin(a) * R;
  g.save(); g.fillStyle = color; g.translate(ex, ey); g.rotate(a); g.beginPath(); g.moveTo(14, 0); g.lineTo(-7, -8); g.lineTo(-7, 8); g.closePath(); g.fill(); g.restore();
}
function modeResult({ title, sub, stats, next }) {
  $('rTitle').textContent = title; $('rSub').textContent = sub;
  $('rStats').innerHTML = stats.map(([k, v]) => `<div><span>${k}</span>${v}</div>`).join('');
  $('rNext').textContent = next || 'Again';
  $('rNext').onclick = () => { $('result').classList.add('hidden'); startSortie(); };
  G.modeOver = true; G.lastResult = { title, sub, stats: Object.fromEntries(stats) };
  if (!G.bot) setTimeout(() => { $('result').classList.remove('hidden'); document.exitPointerLock?.(); }, 1200);
}
const API = { G, S, ctl, MAN, ROSTER, THREE, Records, get audio() { return audio; }, proj: (p) => proj(p), edgeArrow,
  makeEnt, feed: (m, c) => feed(m, c), toast: (m, c, s) => toast(m, c, s), addWingman, spawnEnemies, rearm, result: modeResult,
  recoverPlayer };

// Scenic mode: put the jet back in the air at a remembered safe point (no crash screen, no death)
function recoverPlayer(p, hdg, V) {
  const P = G.player, fm = P.fm;
  fm.crashed = null; fm.reset(p, hdg, V);
  P.alive = true; P.hp = 100; P.wreck = false; P.groundBoom = false; P.jet.group.visible = true; P.smoke.clear();
  fm.gearT = 0; ctl.gear = 0; ctl.flap = 0; ctl.brake = 0; P.jet.ctl.gear = 0; P.jet.gearT = 0; P.jet.doorT = 0;
  ctl.hold = null; ctl.syncAimToNose(fm); G.crashT = 0; G.flyby = null;
  for (const r of [...G.vort, ...G.con]) r.clear();
  placeCamera(1, true);
}

async function spawnWave() {
  G.spawning = (G.spawning || 0) + 1;
  try { await spawnWaveInner(); } finally { G.spawning--; }
}
async function spawnWaveInner() {
  G.wave++;
  const d = G.diff;
  const n = Math.min(S.count + G.wave - 1, Math.max(S.count, d.maxEnemies), 6);
  const braa = await placeWave(n, d, 700);
  G.waveState = 'active';
  feed(`Wave ${G.wave}: ${n} bandit${n > 1 ? 's' : ''} — ${braa}`, '#ff8a6a');
}

function feed(msg, col = '#cfe8ff') { G.feed.unshift({ msg, col, t: 6 }); G.feed = G.feed.slice(0, 5); }

G.kill = (e, by) => {
  if (!e.alive) return;
  e.alive = false; e.wreck = true; e.wreckT = 0;
  if (!e.isPlayer) e.pilot = null;            // the player's autopilot object is kept (only runs while alive; diagnostics)
  G.combat.explode(e.fm.pos, 1.4, e.fm.vel);
  if (by?.isPlayer && e.team === 'red') audio.say(['Splash one', 'Good kill', 'Bandit destroyed'][Math.floor(Math.random() * 3)], 'splash', 2);
  if (e.team === 'blue' && !e.isPlayer) audio.say('Wingman is down', 'wing', 10);
  const who = by && by !== e ? (by.isPlayer ? 'You' : by.man.name.split(' ')[0] + (by.team === 'blue' ? ' (wingman)' : '')) : 'Terrain';
  feed(`${who} ✕ ${e.isPlayer ? 'YOU' : e.man.name.split(' ')[0]}`, e.team === 'red' ? '#7dff9b' : '#ff6a5a');
  if (by?.isPlayer && e.team === 'red') { G.score.kills++; toast('SPLASH ONE — ' + e.man.name.split(' ')[0], 'var(--green)', 2.5); }
  G.mode?.onKill?.(e, by);
  if (e.isPlayer) {
    G.score.deaths++;
    const why = by && by !== e ? `Shot down by ${by.man.name}` : e.fm.crashed || 'Destroyed';
    if (G.mode?.onPlayerDeath) { G.crashT = G.t || 0.001; G.mode.onPlayerDeath(why); }
    else crash(why);
  }
};
G.onPlayerHit = () => { G.hitMark = 0.18; audio.hit(); };
G.onDamaged = (e, amount, by) => {
  if (!e.isPlayer) return;
  G.fxs.hit = Math.min(1, G.fxs.hit + amount / 35); G.fxs.shake = Math.max(G.fxs.shake, Math.min(1.5, amount / 40));
  if (by && by !== e) G.hitFrom = { p: by.fm.pos.clone(), t: 1.6 };
  audio.thud(amount);
  if (e.hp < 35 && !G.saidDamage) { audio.say('Warning. Airframe damage.', 'dmg', 20); G.saidDamage = true; }
};
G.onLaunch = (m) => {
  if (m.owner.isPlayer) { feed(`Fox ${m.type === 'ir' ? 'Two' : 'Three'} — ${m.name}`, '#ffd27a'); audio.launch(); audio.say(m.type === 'ir' ? 'Fox two' : 'Fox three', 'fox', 2); G.fxs.shake = Math.max(G.fxs.shake, 0.42); }
  else if (m.target?.isPlayer) audio.say(m.type === 'ir' ? 'Missile launch. Heat seeker.' : 'Missile launch. Radar.', 'mlaunch', 4);
};
G.onExplosion = (p, s) => {
  const d = p.distanceTo(camera.position);
  setTimeout(() => audio.boom(clamp(1.6 - d / 4000, 0.15, 1.6) * s), Math.min(3000, d / 0.343));   // sound travels at ~343 m/s
  G.fxs.shake = Math.max(G.fxs.shake, clamp(1.2 - d / 600, 0, 1.2) * s);
};

// ------------------------------------------------------------------ simulation loop
const STEP = 1 / 120;
function playerInput(dt) {
  if (G.bot === 'ai') return G.player.pilot.update(dt);
  if (G.bot) return G.bot(dt);
  return ctl.update(dt, G.player.fm);
}
function handleEvents() {
  const P = G.player, fm = P.fm;
  for (const ev of ctl.take()) {
    if (ev === 'pause') {
      // Chrome can deliver Escape after pointer-lock release; keep the unlock-pause.
      // Guard by frames so a late hitch still swallows that leftover Escape.
      if (G.paused && G.unlockPauseGuard > 0) continue;
      setPause(!G.paused);
    }
    if (ev === 'help') $('help').classList.toggle('hidden');
    if (ev === 'camera') {
      G.cam = { chase: 'cockpit', cockpit: 'orbit', orbit: 'flyby', flyby: 'chase' }[G.cam]; G.flyby = null;
      ctl.cockpitLook = G.cam === 'cockpit' || G.cam === 'orbit'; placeCamera(1, true);
      toast('Camera: ' + { chase: 'chase', cockpit: 'cockpit', orbit: 'orbit', flyby: 'flyby' }[G.cam], 'var(--cyan)', 1.2);
    }
    if (ev === 'hold' && P.alive && !fm.onGround) {
      ctl.hold = ctl.hold ? null : { hdg: fm.attitude().heading, alt: fm.pos.y };
      toast(ctl.hold ? `Altitude / heading hold · ${Math.round(fm.pos.y * FT).toLocaleString()} ft — mouse looks around, any stick input disengages` : 'Hold off', 'var(--cyan)', 2.5);
    }
    if (ev === 'holdoff') toast('Hold off', 'var(--cyan)', 1.2);
    if (ev === 'respawn' && (G.crashT || !P.alive)) { if (G.mode) { $('result').classList.add('hidden'); startSortie(); } else spawn(); }
    if (ev === 'gear' && fm.onGround && ctl.gear === 0) { ctl.gear = 1; toast('Weight on wheels — gear locked', 'var(--amber)'); }
    if (ev === 'gear') toast(ctl.gear ? 'Gear down' : 'Gear up', 'var(--cyan)', 1.5);
    if (ev === 'flap') toast('Flaps ' + ['up', 'half', 'full'][ctl.flap * 2], 'var(--cyan)', 1.5);
    if (ev === 'brake') toast(ctl.brake ? 'Speedbrake out' : 'Speedbrake in', 'var(--cyan)', 1.5);
    if (ev === 'mouseaim') toast('Mouse aim ' + (ctl.mouseAim ? 'on' : 'off'), 'var(--cyan)', 1.5);
    if (ev === 'hud') { OPT.hud = { full: 'min', min: 'off', off: 'full' }[OPT.hud]; saveOpt(); toast('HUD ' + OPT.hud, 'var(--cyan)', 1.2); }
    if (!P.alive) continue;
    if (ev === 'weapon') { P.arm.sel = P.arm.sel === 'ir' ? 'rdr' : 'ir'; toast(P.arm.sel === 'ir' ? P.arm.ir.name + ' (IR)' : P.arm.rdr.name + ' (radar)', 'var(--cyan)', 1.5); }
    if (ev === 'target') cycleTarget();
    if (ev === 'flares') { if (G.combat.dropCountermeasures(P)) audio.flare(); }
    if (ev === 'missile') firePlayerMissile();
  }
  if (G.unlockPauseGuard > 0) G.unlockPauseGuard--;
}
function hostiles() { return G.ents.filter(e => e.alive && e.team !== 'blue'); }
// T: lock the next radar contact (or a visual target close in) inside the scan cone, nearest to the nose first
function cycleTarget() {
  const P = G.player, { f } = P.fm.axes();
  const list = hostiles().filter(e => G.sensors.lockable(P, e))
    .map(e => ({ e, a: Math.acos(clamp(e.fm.pos.clone().sub(P.fm.pos).normalize().dot(f), -1, 1)) })).sort((x, y) => x.a - y.a);
  if (!list.length) { G.ptarget = null; P.radar.lock = null; toast(P.arm.rdr.n || P.arm.ir.n ? 'No radar contacts in the scan cone (±60°)' : 'No contacts', 'var(--amber)', 1.5); return; }
  const i = list.findIndex(x => x.e === G.ptarget);
  G.ptarget = list[(i + 1) % list.length].e;
  P.radar.lock = G.ptarget;
  audio.blip();
}
function firePlayerMissile() {
  const P = G.player, sel = P.arm.sel;
  if (P.arm[sel].n <= 0) { toast('Winchester — no ' + P.arm[sel].name + ' left', 'var(--amber)', 1.5); return; }
  if (sel === 'ir') {
    if (!G.ir.locked) { toast('No IR lock — hold the reticle on a bandit', 'var(--amber)', 1.5); return; }
    G.combat.fireMissile(P, 'ir', G.ir.tgt); G.ir.t = 0; G.ir.locked = false;
  } else {
    const t = G.ptarget;
    if (!t?.alive || P.radar.lock !== t) { toast('No radar lock — press T', 'var(--amber)', 1.5); return; }
    const spec = missileSpec('rdr', P.arm.rdr.name);
    const d = t.fm.pos.distanceTo(P.fm.pos), ata = Math.acos(clamp(t.fm.pos.clone().sub(P.fm.pos).normalize().dot(P.fm.axes().f), -1, 1));
    if (ata > 60 * D2R) { toast('Target outside radar gimbal', 'var(--amber)', 1.5); return; }
    if (d < spec.rmin || d > spec.rmax) { toast(d < spec.rmin ? 'Too close for radar missile' : `Out of range (${P.arm.rdr.name} Rmax ${Math.round(spec.rmax / 1000)} km)`, 'var(--amber)', 1.5); return; }
    G.combat.fireMissile(P, 'rdr', t);
    if (spec.sarh) toast('Semi-active: keep the lock until impact', 'var(--amber)', 2);
  }
}
// player IR seeker: slaved to the aim reticle (helmet cue) within 45 deg of the nose
function updateSeeker(dt) {
  const P = G.player, fm = P.fm, { f } = fm.axes();
  let dir = ctl.mouseAim && !G.bot ? ctl.aimDir() : f.clone();
  if (Math.acos(clamp(dir.dot(f), -1, 1)) > 45 * D2R) dir = f.clone();
  let best = null, ba = 4.5 * D2R;
  if (P.arm.ir.n > 0) for (const e of hostiles()) {
    const v = e.fm.pos.clone().sub(fm.pos), d = v.length();
    if (d > MISSILE.ir.rmax || d < 300) continue;
    const a = Math.acos(clamp(v.normalize().dot(dir), -1, 1));
    if (a < ba) { ba = a; best = e; }
  }
  if (best && best === G.ir.tgt) G.ir.t += dt; else { G.ir.tgt = best; G.ir.t = 0; }
  G.ir.locked = !!best && G.ir.t >= G.diff.lockTime;
  G.ir.dir = dir;
  if (!G.ptarget?.alive) { G.ptarget = null; P.radar.lock = null; }
}

function tick(dt) {
  const P = G.player, fm = P.fm, jet = P.jet;
  handleEvents();
  if (G.paused) return;
  // dogfight wave flow
  if (S.mode === 'dogfight') {
    if (G.waveState === 'pending' && !fm.onGround && fm.pos.y - G.world.ground(fm.pos.x, fm.pos.z) > 400) G.waveState = 'spawn';
    if (G.waveState === 'spawn') { G.waveState = 'loading'; spawnWave(); }
    if (G.waveState === 'active' && !G.ents.some(e => e.team === 'red' && e.alive)) { G.waveState = 'cleared'; G.clearT = 2.5; }
    if (G.waveState === 'cleared' && (G.clearT -= dt) <= 0 && P.alive) { G.waveState = 'result'; showResult(true); }
  }
  G.mode?.update?.(dt);
  const pin = P.alive ? playerInput(dt) : { pitch: 0, roll: 0, yaw: 0, throttle: 0, ab: 0, brake: 0, flap: 0, wheelBrake: 0, gear: 0 };
  if (G.bot && G.bot !== 'ai') Object.assign(ctl, { throttle: pin.throttle + pin.ab * 0.2, gear: pin.gear, flap: pin.flap, brake: pin.brake });
  if (G.bot === 'ai') ctl.throttle = pin.throttle + pin.ab * 0.2;
  // AI pilots
  const inputs = new Map([[P, pin]]);
  for (const e of G.ents) if (e !== P) inputs.set(e, e.alive && e.pilot ? e.pilot.update(dt) : { pitch: -0.2, roll: 0.6, yaw: 0, throttle: 0, ab: 0, brake: 0, flap: 0, gear: 0 });
  // physics (fixed step for every aircraft)
  G.acc = (G.acc || 0) + dt;
  while (G.acc >= STEP) {
    for (const e of G.ents) {
      if (e.fm.crashed) continue;
      const inp = inputs.get(e);
      const thrK = e.hp < 40 ? 0.75 : 1;
      e.fm.step(STEP, { ...inp, throttle: inp.throttle * thrK, ab: inp.ab * thrK, gearT: e.jet.gearT }, G.env);
    }
    G.acc -= STEP; G.t += STEP;
  }
  G.sensors.update(dt);
  // crashes / wrecks (a mode may catch the player's crash: Scenic recovers instead)
  for (const e of [...G.ents]) {
    if (e.isPlayer && e.fm.crashed && e.alive && G.mode?.onCrash?.(e)) continue;
    if (e.fm.crashed && e.alive) G.kill(e, e.lastHitBy && G.t - (e.lastHitT || 0) < 20 ? e.lastHitBy : null);
    if (e.wreck) {
      e.wreckT += dt;
      if (e.fm.crashed && !e.groundBoom) { e.groundBoom = true; G.combat.explode(e.fm.pos, 1.2); e.jet.group.visible = false; }
      if (!e.isPlayer && e.wreckT > 30) removeEnt(e);
    }
  }
  // weapons
  let trigFired = false;
  if (P.alive) {
    const trig = G.bot === 'ai' ? P.pilot.fireGun : pin.gun;
    if (trig) { const n = G.combat.fireGun(P, dt, G.ptarget || nearestHostileAhead(), G.bot === 'ai' ? 0 : G.diff.assist); if (n) { audio.gun(); trigFired = true; muzzle(P); } }
    updateSeeker(dt);
  }
  for (const e of G.ents) if (e !== P && e.alive && e.pilot?.fireGun && G.combat.fireGun(e, dt)) { muzzle(e); audio.gunAt(e); }
  for (const e of G.ents) if (e.hitFlash > 0) e.hitFlash -= dt;
  G.combat.update(dt, G.ents, G.env);
  // visuals
  const o = fm.out;
  if (o.touchdown) { const s = o.touchdown.sink; G.lastTD = { sink: +s.toFixed(2), kt: Math.round(o.V * KT) }; G.mode?.onTouchdown?.(G.lastTD); toast(`Touchdown ${s.toFixed(1)} m/s — ${s < 1.5 ? 'greaser!' : s < 3 ? 'good landing' : 'firm'}`); o.touchdown = null; }
  if (o.liftoff) { toast('Airborne — gear up (G)', 'var(--cyan)'); o.liftoff = null; }
  G.maxG = Math.max(G.maxG, o.nz);
  for (const e of G.ents) {
    const inp = inputs.get(e);
    e.jet.group.position.copy(e.fm.pos); e.jet.group.quaternion.copy(e.fm.quat);
    if (!e.fm.crashed) {
      if (e !== P) { e.jet.ctl.gear = 0; e.jet.gearT = 0; e.jet.doorT = 0; }
      else e.jet.ctl.gear = pin.gear;
      Object.assign(e.jet.ctl, { pitch: inp.pitch, roll: inp.roll, yaw: inp.yaw, throttle: inp.throttle, ab: inp.ab, brake: inp.brake,
                                 aoa: e.fm.onGround ? 0 : e.fm.out.alpha * R2D, flap: inp.flap || 0 });
      e.jet.update(dt);
    }
    // battle damage smoke
    if ((e.hp < 55 || e.wreck) && !e.groundBoom && G.t - e.lastSmoke > 0.06) {
      const ex = e.man.anchors.exhaust?.[0]?.pos || [0, 0, 6];
      e.smoke.push(e.jet.anchorWorld([0, ex[1], ex[2] + 2]), e.wreck ? 1 : 0.6, G.t); e.lastSmoke = G.t;
    }
  }
  const m = P.man;
  if (P.alive) {
    const vs = Math.max(smooth(3.5, 7, o.nz), smooth(12, 22, Math.abs(o.alpha * R2D))) * smooth(110, 170, o.V) * (fm.onGround ? 0 : 1);
    (m.anchors.wingtips || []).slice(0, 2).forEach((tp, i) => G.vort[i].push(jet.anchorWorld(tp), vs, G.t));
    const conS = smooth(7800, 9000, fm.pos.y);
    (m.anchors.exhaust || []).slice(0, 2).forEach((e, i) => {
      if (!G.con[i].lastT || G.t - G.con[i].lastT > 0.08) { G.con[i].push(jet.anchorWorld([e.pos[0], e.pos[1], e.pos[2] + 6]), conS, G.t); G.con[i].lastT = G.t; }
    });
  }
  // ---- Phase 6 effects
  for (const e of G.ents) if (!e.groundBoom) e.aero.update(dt, e.fm, G.world.humidity, e.jet.ctl.ab);
  const fx = G.fxs;
  if (P.alive && !fm.onGround) {
    const nz = o.nz;
    fx.black = clamp(fx.black + (nz > 6.5 ? (nz - 6.5) * 0.085 : nz < 4.5 ? -0.45 : -0.12) * dt, 0, 1);
    fx.red = clamp(fx.red + (nz < -2 ? (-2 - nz) * 0.3 : -0.6) * dt, 0, 1);
    const buffet = smooth(P.fm.P.aStall * 0.65, P.fm.P.aStall * 1.05, Math.abs(o.alpha)) * smooth(60, 120, o.V);
    fx.shake = Math.max(fx.shake, buffet * 0.25 + smooth(0.95, 1.0, o.mach) * (1 - smooth(1.0, 1.06, o.mach)) * 0.2);
    if (G.lastMach < 1 && o.mach >= 1) { audio.sonicBoom(); feed('Supersonic', '#cfe8ff'); }
    G.lastMach = o.mach;
  } else { fx.black = Math.max(0, fx.black - dt * 0.6); fx.red = Math.max(0, fx.red - dt); }
  if (trigFired) fx.shake = Math.max(fx.shake, 0.24);
  if (P.alive && pin.ab > 0.2) fx.shake = Math.max(fx.shake, 0.05 + pin.ab * 0.06);
  fx.hit = Math.max(0, fx.hit - dt * 2.2);
  const sun = G.world.sun; sun.target.position.copy(fm.pos); sun.position.copy(fm.pos).addScaledVector(G.world.sunDir(), 700);
  placeCamera(dt, false);
  if (fx.shake > 0.005) {                                   // camera shake (guns, buffet, hits, transonic)
    const s = fx.shake * (G.cam === 'cockpit' ? 0.06 : 0.35);
    camera.position.add(new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s));
    camera.rotateZ((Math.random() - 0.5) * fx.shake * 0.01);
  }
  fx.shake *= Math.exp(-dt * 6);
  G.clouds?.update(camera.position, G.world.fog);
  G.parts.update(dt, camera.position, (x, z) => G.world.ground(x, z));
  fx.cloud += ((G.clouds ? G.clouds.density(camera.position) : 0) - fx.cloud) * Math.min(1, dt * 4);
  // sun flare: on screen, in front, not behind terrain (ray-march the heightfield toward the sun)
  const sd = G.world.sunDir(), sp = proj(camera.position.clone().addScaledVector(sd, 1e5));
  let vis = sp.ok && camera.getWorldDirection(new THREE.Vector3()).dot(sd) > 0 ? 1 : 0;
  if (vis) for (let d = 200; d < 30000; d *= 1.35) { const q = camera.position.clone().addScaledVector(sd, d); if (q.y < G.world.height(q.x, q.z)) { vis = 0; break; } }
  vis *= smooth(-0.1, 0.15, Math.min(sp.x / innerWidth, 1 - sp.x / innerWidth, sp.y / innerHeight, 1 - sp.y / innerHeight)) * (1 - fx.cloud);
  fx.sunVis += (vis - fx.sunVis) * Math.min(1, dt * 8);
  fx.sun.set(sp.x / innerWidth, 1 - sp.y / innerHeight);
  if (G.world.waterTime) G.world.waterTime.value = G.t;
  G.scatter?.update(camera.position);
  G.vort.forEach(r => r.update(camera.position, G.t, 1.4));
  G.con.forEach(r => r.update(camera.position, G.t, 30));
  for (const e of G.ents) e.smoke.update(camera.position, G.t, 8);
  G.combat.updateVisuals(dt, camera.position, G.t);
  G.hitMark = Math.max(0, G.hitMark - dt);
  for (const f of G.feed) f.t -= dt;
  G.feed = G.feed.filter(f => f.t > 0);
  audio.update(pin, o, fm, G.cam);
}
function muzzle(e) {
  const p = e.jet.anchorWorld(e.man.anchors.gun);
  G.parts.add('fire', p, e.fm.vel, 1.6 + Math.random(), 0.05, [1, 0.8, 0.45], 1.5, 0);
  if (Math.random() < 0.3) G.parts.add('smoke', p, e.fm.vel.clone().multiplyScalar(0.6), 1.2, 0.6, [0.55, 0.55, 0.55], 3, 3, 0, 0.35);
}
function nearestHostileAhead() {
  const P = G.player, { f } = P.fm.axes(); let best = null, ba = 0.2;
  for (const e of hostiles()) { const v = e.fm.pos.clone().sub(P.fm.pos); if (v.length() > 2000) continue; const a = Math.acos(clamp(v.normalize().dot(f), -1, 1)); if (a < ba) { ba = a; best = e; } }
  return best;
}

function crash(reason) {
  G.crashT = G.t || 0.001;
  $('crashWhy').textContent = reason;
  if (!G.player.fm.crashed) G.player.fm.crashed = null;
  setTimeout(() => { if (G.crashT && !G.bot) { $('crash').classList.remove('hidden'); document.exitPointerLock?.(); } }, 1800);
}
function showResult(win) {
  const st = G.combat.stats, acc = st.shots ? Math.round(st.hits / st.shots * 100) : 0;
  $('rTitle').textContent = win ? `WAVE ${G.wave} CLEARED` : 'MISSION FAILED';
  $('rSub').textContent = `${G.diff.name} · ${G.world.meta.name} · ${MAN[S.jet].name}`;
  $('rStats').innerHTML = `<div><span>KILLS</span>${G.score.kills}</div><div><span>DEATHS</span>${G.score.deaths}</div>` +
    `<div><span>GUN HITS</span>${acc}%</div><div><span>TIME</span>${Math.round(G.t - G.score.t0)} s</div>`;
  $('rNext').textContent = 'Next wave ›'; $('rNext').onclick = nextWave;
  Records.put(r => { r.dogfight ||= { kills: 0, waves: 0 }; r.dogfight.kills += G.score.kills; r.dogfight.waves = Math.max(r.dogfight.waves, G.wave); });
  G.score.kills = 0;
  if (!G.bot) { $('result').classList.remove('hidden'); document.exitPointerLock?.(); }
}
function nextWave() { $('result').classList.add('hidden'); G.waveState = 'spawn'; rearm(50); canvas.requestPointerLock?.(); }
$('rMenu').onclick = () => toMenu();

// ------------------------------------------------------------------ cameras
function placeCamera(dt, snap) {
  const P = G.player, fm = P.fm, { f, u } = fm.axes(), L = P.man.dims.length, p = fm.pos;
  const k = snap ? 1 : 1 - Math.exp(-dt * 6);
  if (G.cam === 'chase' || !P.jet.group.visible) {
    let dir = ctl.mouseAim && !G.bot ? ctl.aimDir() : f.clone();
    if (ctl.lookYaw) dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), -ctl.lookYaw).normalize();
    if (ctl.lookPitch) dir.y = clamp(dir.y + ctl.lookPitch, -0.95, 0.95), dir.normalize();
    const far = P.alive ? 1 : 3;
    const want = p.clone().addScaledVector(dir, -L * 1.38 * far).add(new THREE.Vector3(0, L * 0.28 * far, 0));
    if (fm.onGround) want.y = Math.max(want.y, G.world.ground(want.x, want.z) + 2.5);
    G.camPos.lerp(want, k);
    camera.position.copy(G.camPos); camera.up.set(0, 1, 0);
    camera.lookAt(p.clone().addScaledVector(dir, L * 3).add(new THREE.Vector3(0, L * 0.1, 0)));
    const ab = P.alive ? (P.jet.ctl.ab || 0) : 0;
    camera.fov = 50 + clamp((fm.out.V - 250) * 0.045, 0, 11) + ab * 4.5;
    camera.near = 0.4;
  } else if (G.cam === 'cockpit') {
    const eye = P.jet.anchorWorld(P.man.anchors.eye).addScaledVector(u, 0.1);
    const look = f.clone().applyAxisAngle(u, -ctl.lookYaw);
    const right = new THREE.Vector3().crossVectors(look, u).normalize();
    look.applyAxisAngle(right, ctl.lookPitch);
    camera.position.copy(eye); camera.up.copy(u); camera.lookAt(eye.clone().add(look));
    camera.fov = 78; camera.near = 0.05;
  } else if (G.cam === 'flyby') {
    // a fixed camera planted ahead of and beside the flight path; the jet roars past, then a new spot is chosen.
    // The lens zooms to keep the jet a constant size in frame (long telephoto from far away, wide as it passes).
    const fb = G.flyby, v = fm.vel.lengthSq() > 1 ? fm.vel.clone() : f.clone();
    const passed = fb && (p.clone().sub(fb.p).dot(v) > 0 && p.distanceTo(fb.p) > L * 14);
    if (!fb || snap || passed || fb.p.distanceTo(p) > 3500) {
      const side = new THREE.Vector3().crossVectors(v, new THREE.Vector3(0, 1, 0)).normalize();
      const q = p.clone().addScaledVector(v, 2.6 + Math.random() * 1.6)
        .addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * (L * 1.5 + Math.random() * L * 4))
        .add(new THREE.Vector3(0, (Math.random() - 0.35) * L * 2.5, 0));
      q.y = Math.max(q.y, G.world.ground(q.x, q.z) + 3);
      G.flyby = { p: q };
    }
    camera.position.copy(G.flyby.p); camera.up.set(0, 1, 0); camera.lookAt(p);
    camera.fov = clamp(2 * Math.atan(L * 1.4 / Math.max(G.flyby.p.distanceTo(p), 1)) * R2D, 9, 65); camera.near = 0.5;
  } else {
    const a = G.t * 0.15 + ctl.lookYaw * 2;
    camera.position.set(p.x + Math.sin(a) * L * 2.4, p.y + L * 0.5 + ctl.lookPitch * L * 2, p.z + Math.cos(a) * L * 2.4);
    camera.up.set(0, 1, 0); camera.lookAt(p); camera.fov = 50; camera.near = 0.4;
  }
  const gh = G.world.ground(camera.position.x, camera.position.z) + 1.5;
  if (camera.position.y < gh) camera.position.y = gh;
  camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ HUD
const GREEN = '#7dff9b', AMBER = '#f2a93b', RED = '#ff5a4d', CYAN = '#5fd2ff';
const _v = new THREE.Vector3();
function proj(p) { _v.copy(p).project(camera); return { x: (_v.x + 1) / 2 * innerWidth, y: (1 - _v.y) / 2 * innerHeight, ok: _v.z < 1 && _v.z > -1 }; }
function drawHUD() {
  const W = innerWidth, H = innerHeight, g = hg;
  g.clearRect(0, 0, W, H);
  if (!G.running || !G.player) return;
  const P = G.player, fm = P.fm, o = fm.out, { f } = fm.axes(), att = fm.attitude(), p = fm.pos;
  if (OPT.hud === 'off') { drawWarnings(g, W, H, P, fm, o, p); return; }
  g.save();
  g.lineWidth = 2.15; g.strokeStyle = GREEN; g.fillStyle = GREEN; g.shadowColor = 'rgba(0,0,0,.95)'; g.shadowBlur = 6;
  g.font = '700 15px "Cascadia Mono", Consolas, monospace';
  drawThreatCues(g, W, H, P, p);
  if (P.alive) {
    if (ctl.mouseAim && !G.bot && (G.cam === 'chase' || G.cam === 'cockpit')) {
      const a = proj(p.clone().addScaledVector(ctl.aimDir(), 2000));
      if (a.ok) { g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 2.4; g.beginPath(); g.arc(a.x, a.y, 15, 0, Math.PI * 2); g.stroke(); g.lineWidth = 2.15; g.strokeStyle = GREEN; }
    }
    const n = proj(p.clone().addScaledVector(f, 2000));
    if (n.ok && G.cam !== 'flyby') { g.beginPath(); g.moveTo(n.x - 16, n.y); g.lineTo(n.x - 6, n.y); g.lineTo(n.x, n.y + 6); g.lineTo(n.x + 6, n.y); g.lineTo(n.x + 16, n.y); g.stroke(); }
    if (G.hitMark > 0 && n.ok) { g.strokeStyle = '#fff'; g.beginPath(); for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.moveTo(n.x + sx * 8, n.y + sy * 8); g.lineTo(n.x + sx * 16, n.y + sy * 16); } g.stroke(); g.strokeStyle = GREEN; }
    if (o.V > 20 && G.cam !== 'flyby') {
      const v = proj(p.clone().addScaledVector(fm.vel.clone().normalize(), 2000));
      if (v.ok) { g.beginPath(); g.arc(v.x, v.y, 6, 0, Math.PI * 2); g.moveTo(v.x - 6, v.y); g.lineTo(v.x - 16, v.y); g.moveTo(v.x + 6, v.y); g.lineTo(v.x + 16, v.y); g.moveTo(v.x, v.y - 6); g.lineTo(v.x, v.y - 12); g.stroke(); }
      if (G.cam === 'cockpit' && v.ok) drawLadder(g, p, att);
    }
    drawTargets(g, W, H);
  }
  if (G.cam === 'cockpit' && P.alive) drawCockpitHUD(g, W, H, P, fm, o, att, p);
  drawInstruments(g, W, H, P, fm, o, att, p);
  g.save(); G.mode?.hud?.(g, W, H); g.restore();
  g.restore();
}

// incoming missiles (red triangles / edge arrows) and a hit-direction arc
function drawThreatCues(g, W, H, P, p) {
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.44;
  g.save(); g.fillStyle = RED; g.strokeStyle = RED;
  for (const m of detectableThreats(P)) {
    const s = proj(m.p);
    if (s.ok && s.x > 0 && s.x < W && s.y > 0 && s.y < H) {
      g.lineWidth = 2.6; g.beginPath(); g.moveTo(s.x, s.y - 15); g.lineTo(s.x + 13, s.y + 9); g.lineTo(s.x - 13, s.y + 9); g.closePath(); g.stroke();
      g.font = '700 13px Consolas, monospace'; g.fillText((m.p.distanceTo(p) / 1852).toFixed(1), s.x + 15, s.y + 5);
    } else {
      _v.copy(m.p).applyMatrix4(camera.matrixWorldInverse);
      const a = Math.atan2(-_v.y, _v.x), ex = cx + Math.cos(a) * R, ey = cy + Math.sin(a) * R;
      g.save(); g.translate(ex, ey); g.rotate(a); g.beginPath(); g.moveTo(16, 0); g.lineTo(-8, -10); g.lineTo(-8, 10); g.closePath(); g.fill(); g.restore();
    }
  }
  if (G.hitFrom && (G.hitFrom.t -= 1 / 60) > 0) {
    _v.copy(G.hitFrom.p).applyMatrix4(camera.matrixWorldInverse);
    const a = Math.atan2(-_v.y, _v.x);
    g.globalAlpha = Math.min(1, G.hitFrom.t); g.lineWidth = 6;
    g.beginPath(); g.arc(cx, cy, R * 0.92, a - 0.25, a + 0.25); g.stroke(); g.globalAlpha = 1;
  }
  g.restore();
}

// cockpit view: classic fighter HUD inside a glass frame (tapes, heading, bank scale, G / Mach / AoA)
function drawCockpitHUD(g, W, H, P, fm, o, att, p) {
  const cx = W / 2, cy = H * 0.46, hw = Math.min(W, H) * 0.34;
  g.save();
  g.strokeStyle = 'rgba(125,255,155,.28)'; g.strokeRect(cx - hw, cy - hw * 0.8, hw * 2, hw * 1.6);
  g.strokeStyle = GREEN; g.fillStyle = GREEN; g.font = '700 13px Consolas, monospace';
  // speed tape (left) and altitude tape (right): scrolling ladders
  const kcas = o.V * KT * Math.sqrt(A.atm(p.y).sigma), alt = p.y * FT;
  const tape = (x, val, step, px, label, right) => {
    g.save(); g.beginPath(); g.rect(x - 40, cy - 120, 80, 240); g.clip();
    for (let v = Math.floor((val - 120 / px * step) / step) * step; v <= val + 120 / px * step; v += step) {
      const y = cy + (val - v) / step * px;
      g.beginPath(); g.moveTo(right ? x - 30 : x + 30, y); g.lineTo(right ? x - (v % (step * 5) === 0 ? 18 : 24) : x + (v % (step * 5) === 0 ? 18 : 24), y); g.stroke();
      if (v % (step * 5) === 0) g.fillText(String(Math.round(v)), right ? x - 14 : x - 34, y + 4);
    }
    g.restore();
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(x - 36, cy - 11, 72, 22); g.fillStyle = GREEN;
    g.strokeRect(x - 36, cy - 11, 72, 22); g.font = '600 14px Consolas, monospace';
    g.fillText(String(Math.round(val)).padStart(5, ' '), x - 30, cy + 5); g.font = '11px Consolas, monospace';
    g.fillText(label, x - 20, cy - 128);
  };
  tape(cx - hw + 40, kcas, 10, 6, 'KCAS', false);
  tape(cx + hw - 40, alt, 100, 6, 'ALT', true);
  // bank scale (top of the HUD)
  for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const a = (b - 90) * D2R, r1 = hw * 0.62, r2 = r1 + (b % 30 === 0 ? 12 : 7);
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + hw * 0.1 + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + hw * 0.1 + Math.sin(a) * r2); g.stroke();
  }
  const ba = (-att.bank * R2D - 90) * D2R, rb = hw * 0.62 - 4;
  g.beginPath(); const bx = cx + Math.cos(ba) * rb, by = cy + hw * 0.1 + Math.sin(ba) * rb;
  g.moveTo(bx, by); g.lineTo(bx + Math.cos(ba + 2.6) * 10, by + Math.sin(ba + 2.6) * 10); g.lineTo(bx + Math.cos(ba - 2.6) * 10, by + Math.sin(ba - 2.6) * 10); g.closePath(); g.fill();
  // data block
  g.font = '600 13px Consolas, monospace';
  g.fillText(`G ${o.nz.toFixed(1)}`, cx - hw + 10, cy + hw * 0.62);
  g.fillText(`M ${o.mach.toFixed(2)}`, cx - hw + 10, cy + hw * 0.62 + 16);
  g.fillText(`α ${(o.alpha * R2D).toFixed(1)}`, cx - hw + 10, cy + hw * 0.62 + 32);
  const arm = P.arm, w = arm.sel === 'ir' ? `${arm.ir.name} ${arm.ir.n}` : `${arm.rdr.name} ${arm.rdr.n}`;
  g.fillText(w, cx + hw - 130, cy + hw * 0.62);
  if (arm.gun) g.fillText(`GUN ${arm.gun.ammo}`, cx + hw - 130, cy + hw * 0.62 + 16);
  g.restore();
}

function drawWarnings(g, W, H, P, fm, o, p) {
  g.save(); g.textAlign = 'center'; g.font = '800 28px "Bahnschrift", sans-serif'; g.shadowColor = '#000'; g.shadowBlur = 8;
  const inbound = detectableThreats(P);
  if (inbound.length && P.alive && (G.t * 3 % 1) < 0.6) { g.fillStyle = RED; g.fillText('MISSILE', W / 2, H * 0.3); }
  g.restore();
}

function drawLadder(g, p, att) {
  g.save(); g.font = '11px Consolas, monospace';
  for (let a = -85; a <= 85; a += 5) {
    if (Math.abs(a * D2R - att.pitch) > 22 * D2R) continue;
    const dir = new THREE.Vector3(Math.sin(att.heading) * Math.cos(a * D2R), Math.sin(a * D2R), -Math.cos(att.heading) * Math.cos(a * D2R));
    const c = proj(p.clone().addScaledVector(dir, 2000)); if (!c.ok) continue;
    g.save(); g.translate(c.x, c.y); g.rotate(-att.bank);
    const w0 = a === 0 ? 180 : 70, gap = 28;
    g.setLineDash(a < 0 ? [6, 5] : []);
    g.beginPath(); g.moveTo(-w0, 0); g.lineTo(-gap, 0); g.moveTo(gap, 0); g.lineTo(w0, 0);
    if (a !== 0) { const tk = a > 0 ? 7 : -7; g.moveTo(-w0, 0); g.lineTo(-w0, tk); g.moveTo(w0, 0); g.lineTo(w0, tk); }
    g.stroke(); g.setLineDash([]);
    if (a !== 0) { g.fillText(Math.abs(a), w0 + 5, 4); g.fillText(Math.abs(a), -w0 - 22, 4); }
    g.restore();
  }
  g.restore();
}

function drawTargets(g, W, H) {
  const P = G.player, fm = P.fm, cx = W / 2, cy = H / 2;
  // IR seeker circle (helmet-cued)
  if (P.arm.sel === 'ir' && P.arm.ir.n > 0 && G.ir.dir) {
    const tgtP = G.ir.tgt ? G.ir.tgt.fm.pos : fm.pos.clone().addScaledVector(G.ir.dir, 3000);
    const s = proj(tgtP);
    if (s.ok) { g.strokeStyle = G.ir.locked ? RED : 'rgba(125,255,155,.95)'; g.lineWidth = G.ir.locked ? 3.1 : 2.0; g.beginPath(); g.arc(s.x, s.y, G.ir.locked ? 24 : 32, 0, Math.PI * 2); g.stroke(); g.lineWidth = 2.15; g.strokeStyle = GREEN; }
  }
  for (const e of G.ents) {
    if (e === P || !e.alive) continue;
    // hostiles appear only once the team's radars (datalink) or eyeballs have them
    if (e.team !== 'blue' && e !== G.ptarget && !G.sensors.known('blue', e)) continue;
    const rel = e.fm.pos.clone().sub(fm.pos), d = rel.length();
    const s = proj(e.fm.pos);
    const col = e.team === 'blue' ? CYAN : (e === G.ptarget ? RED : AMBER);
    g.strokeStyle = col; g.fillStyle = col;
    const onScreen = s.ok && s.x > 0 && s.x < W && s.y > 0 && s.y < H;
    if (onScreen) {
      const r = e === G.ptarget ? 20 : 13;
      g.lineWidth = e === G.ptarget ? 2.8 : 2.1;
      g.beginPath();
      if (e.team === 'blue') { g.arc(s.x, s.y, r, 0, Math.PI * 2); }
      else if (e === G.ptarget) {
        const b = r + 4, t = 8;
        g.moveTo(s.x - b, s.y - b + t); g.lineTo(s.x - b, s.y - b); g.lineTo(s.x - b + t, s.y - b);
        g.moveTo(s.x + b - t, s.y - b); g.lineTo(s.x + b, s.y - b); g.lineTo(s.x + b, s.y - b + t);
        g.moveTo(s.x + b, s.y + b - t); g.lineTo(s.x + b, s.y + b); g.lineTo(s.x + b - t, s.y + b);
        g.moveTo(s.x - b + t, s.y + b); g.lineTo(s.x - b, s.y + b); g.lineTo(s.x - b, s.y + b - t);
      } else { g.moveTo(s.x, s.y - r); g.lineTo(s.x + r, s.y); g.lineTo(s.x, s.y + r); g.lineTo(s.x - r, s.y); g.closePath(); }
      g.stroke();
      g.font = '700 13px Consolas, monospace';
      g.fillText(`${(d / 1852).toFixed(1)}`, s.x + r + 5, s.y - 4);
      if (e === G.ptarget || d < 3000) g.fillText(e.man.name.split(' ')[0], s.x + r + 5, s.y + 12);
      g.lineWidth = 2.15;
      // gun lead ring on the locked / nearest target inside 2 km
      if (P.arm.gun && d < 2000 && (e === G.ptarget || !G.ptarget)) {
        const tof = d / (P.arm.gun.v + fm.out.V * 0.3);
        const lead = proj(e.fm.pos.clone().addScaledVector(e.fm.vel.clone().sub(fm.vel.clone().multiplyScalar(0)), tof).add(new THREE.Vector3(0, 4.9 * tof * tof, 0)));
        if (lead.ok) { g.lineWidth = 2.4; g.beginPath(); g.arc(lead.x, lead.y, 11, 0, Math.PI * 2); g.moveTo(lead.x - 4, lead.y); g.lineTo(lead.x + 4, lead.y); g.stroke(); g.lineWidth = 2.15; }
      }
      if (e.hitFlash > 0) { g.fillStyle = '#fff'; g.fillText('HIT', s.x - 9, s.y - r - 6); }
    } else if (e.team !== 'blue' && (e === G.ptarget || d < 20000)) {
      // off-screen arrow on the screen edge
      _v.copy(e.fm.pos).applyMatrix4(camera.matrixWorldInverse);
      const ang = Math.atan2(-_v.y, _v.x), ex = cx + Math.cos(ang) * Math.min(W, H) * 0.42, ey = cy + Math.sin(ang) * Math.min(W, H) * 0.42;
      g.save(); g.translate(ex, ey); g.rotate(ang); g.beginPath(); g.moveTo(12, 0); g.lineTo(-6, -7); g.lineTo(-6, 7); g.closePath(); g.fill(); g.restore();
      g.font = '11px Consolas, monospace'; g.fillText((d / 1852).toFixed(1), ex - 10, ey + 20);
    }
  }
  // locked target data block
  const t = G.ptarget;
  if (t?.alive) {
    const rel = t.fm.pos.clone().sub(fm.pos), d = rel.length(), los = rel.clone().normalize();
    const vc = -t.fm.vel.clone().sub(fm.vel).dot(los);
    const rs = missileSpec('rdr', P.arm.rdr.name);
    const inRng = P.arm.sel === 'rdr' ? d > rs.rmin && d < rs.rmax * 0.75 : d < MISSILE.ir.rmax * 0.8 && d > 300;
    g.fillStyle = RED; g.font = '700 15px Consolas, monospace';
    g.fillText(`TGT ${t.man.name.split(' ')[0]}  ${(d / 1852).toFixed(1)} NM  Vc ${Math.round(vc * KT)}  ${inRng ? 'IN RNG' : ''}`, W / 2 - 170, H * 0.5 + 118);
  }
  g.fillStyle = GREEN; g.strokeStyle = GREEN;
}

function drawInstruments(g, W, H, P, fm, o, att, p) {
  const kcas = o.V * KT * Math.sqrt(A.atm(p.y).sigma);
  const agl = fm.onGround ? 0 : (p.y - fm.gearH - G.world.ground(p.x, p.z));
  const full = OPT.hud === 'full' && G.cam !== 'flyby';      // flyby is a cinematic view: minimal HUD
  if (G.cam !== 'cockpit' && full) {
    const bx = W * 0.5 - 330, by = H * 0.5 - 22;
    g.fillStyle = 'rgba(0,0,0,.42)'; g.fillRect(bx, by, 104, 44); g.fillStyle = GREEN;
    g.strokeRect(bx, by, 104, 44); g.font = '700 24px Consolas, monospace'; g.fillText(Math.round(kcas).toString().padStart(4, ' '), bx + 14, by + 30);
    g.font = '700 13px Consolas, monospace'; g.fillText('KCAS', bx + 2, by - 7); g.fillText('M ' + o.mach.toFixed(2), bx + 2, by + 62);
    g.fillText('GS ' + Math.round(new THREE.Vector3(fm.vel.x, 0, fm.vel.z).length() * KT), bx + 2, by + 78);
    const ax = W * 0.5 + 226;
    g.fillStyle = 'rgba(0,0,0,.42)'; g.fillRect(ax, by, 118, 44); g.fillStyle = GREEN;
    g.strokeRect(ax, by, 118, 44); g.font = '700 24px Consolas, monospace'; g.fillText(Math.round(p.y * FT).toLocaleString().padStart(6, ' '), ax + 8, by + 30);
    g.font = '700 13px Consolas, monospace'; g.fillText('ALT FT', ax + 2, by - 7);
    if (agl < 1500) g.fillText('R ' + Math.max(0, Math.round(agl * FT)).toLocaleString(), ax + 2, by + 62);
    g.fillText('VS ' + Math.round(fm.vel.y * FT * 60).toLocaleString(), ax + 2, by + 78);
  }
  // heading tape
  const hd = ((att.heading * R2D) + 360) % 360;
  if (full) {
  g.save(); g.beginPath(); g.rect(W / 2 - 160, 18, 320, 34); g.clip();
  for (let d = Math.floor(hd / 5) * 5 - 30; d <= hd + 30; d += 5) {
    const x = W / 2 + (d - hd) * 5.2; const dd = (d + 360) % 360;
    g.beginPath(); g.moveTo(x, 44); g.lineTo(x, dd % 10 === 0 ? 34 : 39); g.stroke();
    if (dd % 10 === 0) { g.font = '700 13px Consolas, monospace'; g.fillText(String(dd / 10).padStart(2, '0'), x - 8, 30); }
  }
  g.restore();
  g.beginPath(); g.moveTo(W / 2, 46); g.lineTo(W / 2 - 7, 57); g.lineTo(W / 2 + 7, 57); g.closePath(); g.fill();
  g.font = '700 15px Consolas, monospace'; g.fillText(String(Math.round(hd) % 360).padStart(3, '0'), W / 2 - 15, 74);
  // lower-left: throttle, G, AoA, status, health
  const lx = 24, ly = H - 190;
  g.strokeRect(lx, ly, 16, 140);
  const thr = ctl.throttle / 1.2;
  g.fillStyle = ctl.throttle > 1 ? AMBER : GREEN; g.fillRect(lx + 2, ly + 138 - thr * 136, 12, thr * 136);
  g.strokeStyle = AMBER; g.beginPath(); g.moveTo(lx - 4, ly + 140 - 140 / 1.2); g.lineTo(lx + 20, ly + 140 - 140 / 1.2); g.stroke(); g.strokeStyle = GREEN;
  g.fillStyle = GREEN; g.font = '700 14px Consolas, monospace';
  g.fillText(ctl.throttle > 1 ? 'AB ' + Math.round((ctl.throttle - 1) / 0.2 * 100) + '%' : Math.round(ctl.throttle * 100) + '%', lx + 26, ly + 136);
  const gcol = o.nz > fm.gmax * 0.95 ? RED : o.nz > fm.gmax * 0.8 ? AMBER : GREEN;
  g.fillStyle = gcol; g.font = '700 22px Consolas, monospace'; g.fillText(o.nz.toFixed(1) + 'G', lx + 26, ly + 22);
  g.fillStyle = GREEN; g.font = '700 13px Consolas, monospace'; g.fillText('MAX ' + G.maxG.toFixed(1), lx + 26, ly + 40);
  g.fillText('AOA ' + (o.alpha * R2D).toFixed(1) + '°', lx + 26, ly + 60);
  const lights = [
    ['GEAR', P.jet.gearT > 0.98 ? 'DN' : P.jet.gearT < 0.02 ? 'UP' : '··', P.jet.gearT > 0.98 ? GREEN : P.jet.gearT < 0.02 ? 'rgba(125,255,155,.45)' : AMBER],
    ['FLAP', ['UP', '½', 'FULL'][ctl.flap * 2], ctl.flap ? AMBER : 'rgba(125,255,155,.45)'],
    ['SPDBRK', ctl.brake ? 'OUT' : 'IN', ctl.brake ? AMBER : 'rgba(125,255,155,.45)'],
  ];
  lights.forEach(([k, v, c], i) => { g.fillStyle = c; g.fillText(`${k} ${v}`, lx + 26, ly + 82 + i * 15); });
  }   // end of full-HUD block (heading tape, throttle, G, status lights)
  const lx = 24, ly = H - 190;
  const peaceful = !!MODES[S.mode]?.clean;
  if (!peaceful) {
  // airframe health bar
  const hpc = P.hp > 60 ? GREEN : P.hp > 30 ? AMBER : RED;
  g.strokeStyle = hpc; g.strokeRect(lx, ly + 152, 120, 8); g.fillStyle = hpc; g.fillRect(lx + 1, ly + 153, 118 * Math.max(0, P.hp) / 100, 6);
  g.font = '11px Consolas, monospace'; g.fillText('AIRFRAME ' + Math.max(0, Math.round(P.hp)) + '%', lx, ly + 175);
  g.strokeStyle = GREEN; g.fillStyle = GREEN;
  }
  // weapons panel (above the minimap)
  const mini = Math.round(Math.min(190, Math.max(128, Math.min(W, H) * 0.2)));
  const wx = W - 212, wy = H - mini - 122;
  const arm = P.arm, rows = [];
  if (!peaceful) {
  if (arm.gun) rows.push([`GUN  ${arm.gun.ammo}`, false]);
  rows.push([`${arm.ir.name.padEnd(8)} ${arm.ir.n}`, arm.sel === 'ir'], [`${arm.rdr.name.padEnd(8)} ${arm.rdr.n}`, arm.sel === 'rdr'], [`FLARE ${arm.flares}`, false]);
  g.font = '700 14px Consolas, monospace';
  rows.forEach(([t, sel], i) => { g.fillStyle = sel ? AMBER : GREEN; g.fillText((sel ? '▶ ' : '  ') + t, wx, wy + i * 18); });
  if (arm.sel === 'ir' && G.ir.tgt) { g.fillStyle = G.ir.locked ? RED : AMBER; g.fillText(G.ir.locked ? 'IR LOCK' : 'SEEKING…', wx + 2, wy + rows.length * 18 + 4); }
  }
  if (ctl.hold) { g.fillStyle = CYAN; g.font = '600 13px Consolas, monospace'; g.fillText(`HOLD ${Math.round(ctl.hold.alt * FT).toLocaleString()} FT  HDG ${String(Math.round(((ctl.hold.hdg * R2D) + 360) % 360)).padStart(3, '0')}`, lx, ly - 14); }
  // warnings
  g.textAlign = 'center'; g.font = '800 28px "Bahnschrift", "Segoe UI", sans-serif';
  const blink = (G.t * 3 % 1) < 0.6;
  const tti = !fm.onGround && fm.vel.y < -5 ? agl / -fm.vel.y : 99;
  const warn = [];
  const inbound = detectableThreats(P);
  if (inbound.length && P.alive) warn.push([`MISSILE ${inbound[0].type === 'ir' ? '(IR)' : '(RADAR)'} — ${(inbound[0].p.distanceTo(p) / 1852).toFixed(1)} NM`, RED]);
  if (tti < 6 && agl < 2000) warn.push(['PULL UP', RED]);
  if (o.stall && !fm.onGround && o.V > 5) warn.push(['STALL', RED]);
  if (o.nz > fm.gmax + 0.3) warn.push(['OVER-G', AMBER]);
  if (!fm.onGround && P.jet.gearT < 0.5 && agl < 250 && kcas < 200 && fm.vel.y < 0) warn.push(['GEAR', AMBER]);
  if (blink) warn.forEach(([t, c], i) => { g.fillStyle = c; g.fillText(t, W / 2, H * 0.3 + i * 30); });
  if (warn.some(w => w[0] === 'PULL UP')) audio.say('Pull up. Pull up.', 'pullup', 3);
  if (warn.some(w => w[0] === 'STALL') && !G.bot) audio.say('Stall', 'stall', 6);
  g.textAlign = 'left';
  // kill feed + wave status
  g.font = '700 15px "Bahnschrift", sans-serif';
  G.feed.forEach((f, i) => { g.globalAlpha = Math.min(1, f.t); g.fillStyle = f.col; g.fillText(f.msg, 24, 108 + i * 22); }); g.globalAlpha = 1;
  if (S.mode === 'dogfight') {
    const red = G.ents.filter(e => e.team === 'red' && e.alive).length;
    g.fillStyle = AMBER; g.font = '700 15px Consolas, monospace';
    g.fillText(G.waveState === 'pending' ? 'TAKE OFF — BANDITS SCRAMBLE AT 400 m AGL' : `WAVE ${G.wave}  BANDITS ${red}  KILLS ${G.score.kills}  ·  ${G.diff.name.toUpperCase()}`, 24, 84);
  }
  if (!full) return;
  // radar sector scope and RWR (top right)
  if (!peaceful) {
    const sr = Math.min(150, H * 0.17);
    drawRadarScope(g, W - 30 - sr * 0.9, 40 + sr, sr, P, G);
    drawRWR(g, W - 30 - sr * 0.9, 40 + sr + 104, 52, P, G.t);
  }
  g.fillStyle = GREEN;
  // minimap
  if (G.minimap?.complete) {
    const sz = Math.round(Math.min(190, Math.max(128, Math.min(W, H) * 0.2))), mx = W - sz - 22, my = H - sz - 22, ms = G.world.size;
    g.shadowBlur = 0; g.globalAlpha = 0.9; g.drawImage(G.minimap, mx, my, sz, sz); g.globalAlpha = 1;
    g.strokeStyle = 'rgba(125,255,155,.6)'; g.strokeRect(mx, my, sz, sz);
    const toM = (x, z) => [mx + (x / ms + 0.5) * sz, my + (z / ms + 0.5) * sz];
    const rw = G.world.runway;
    if (rw) { const [ax1, az1] = toM(rw.x - rw.dir.x * rw.length / 2, rw.z - rw.dir.z * rw.length / 2), [ax2, az2] = toM(rw.x + rw.dir.x * rw.length / 2, rw.z + rw.dir.z * rw.length / 2);
      g.strokeStyle = AMBER; g.lineWidth = 3; g.beginPath(); g.moveTo(ax1, az1); g.lineTo(ax2, az2); g.stroke(); g.lineWidth = 1.6; }
    G.mode?.minimap?.(g, toM);
    for (const e of G.ents) {
      if (!e.alive || (e.team !== 'blue' && !G.sensors.known('blue', e))) continue;
      const [ex, ez] = toM(e.fm.pos.x, e.fm.pos.z), h = e.fm.attitude().heading;
      g.save(); g.translate(ex, ez); g.rotate(h); g.fillStyle = e.isPlayer ? '#fff' : e.team === 'blue' ? CYAN : RED;
      g.beginPath(); g.moveTo(0, -7); g.lineTo(4.5, 5); g.lineTo(0, 2.5); g.lineTo(-4.5, 5); g.closePath(); g.fill(); g.restore();
    }
  }
}

// ------------------------------------------------------------------ audio (synthesized)
const audio = {
  ctx: null, vol: 0.6,
  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx, sr = c.sampleRate;
    const nb = c.createBuffer(1, sr * 2, sr), d = nb.getChannelData(0);
    let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.5 + b * 3; }
    this.nb = nb;
    const noise = () => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };
    this.master = c.createGain(); this.master.gain.value = this.vol; this.master.connect(c.destination);
    const chain = (src, type, f, q, gn0) => { const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const gn = c.createGain(); gn.gain.value = gn0; src.connect(fl); fl.connect(gn); gn.connect(this.master); return { fl, gn }; };
    this.roar = chain(noise(), 'lowpass', 600, 0.7, 0);
    this.ab = chain(noise(), 'lowpass', 260, 0.9, 0);
    this.wind = chain(noise(), 'bandpass', 500, 0.6, 0);
    this.gunN = chain(noise(), 'bandpass', 900, 0.8, 0);
    const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 300; osc.start();
    this.whine = chain(osc, 'bandpass', 1200, 6, 0); this.osc = osc;
    const beep = c.createOscillator(); beep.type = 'square'; beep.frequency.value = 880; beep.start();
    this.warn = chain(beep, 'lowpass', 2400, 0.5, 0); this.beep = beep;
    const lk = c.createOscillator(); lk.type = 'triangle'; lk.frequency.value = 1050; lk.start();
    this.lockT = chain(lk, 'lowpass', 3000, 0.5, 0);
    const tone = c.createOscillator(); tone.type = 'sine'; tone.frequency.value = 400; tone.start();
    const lfo = c.createOscillator(); lfo.frequency.value = 28; const lg = c.createGain(); lg.gain.value = 60; lfo.connect(lg); lg.connect(tone.frequency); lfo.start();
    this.tone = chain(tone, 'lowpass', 3000, 0.5, 0); this.toneOsc = tone;
    // gun: the rate of fire *is* the pitch (M61 6000 rpm = 100 Hz buzz), plus a noise crack
    const gosc = c.createOscillator(); gosc.type = 'sawtooth'; gosc.frequency.value = 100; gosc.start();
    this.gunO = chain(gosc, 'lowpass', 900, 0.7, 0); this.gunOsc = gosc;
    this.buffet = chain(noise(), 'lowpass', 70, 1.2, 0);                 // airframe buffet rumble
    this.crackle = chain(noise(), 'highpass', 1800, 0.5, 0);             // afterburner crackle
    this.spool = 0; this.gunT = 0;
    this.ents = new Map();
    this.noiseSrc = noise;
  },
  // other aircraft: a panned, distance-attenuated, doppler-shifted engine each
  engineFor(e) {
    let a = this.ents.get(e.uid);
    if (!a) {
      const c = this.ctx, s = c.createBufferSource(); s.buffer = this.nb; s.loop = true; s.start();
      const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 900;
      const g = c.createGain(); g.gain.value = 0; const pan = c.createStereoPanner();
      s.connect(fl); fl.connect(g); g.connect(pan); pan.connect(this.master);
      a = { s, fl, g, pan }; this.ents.set(e.uid, a);
    }
    return a;
  },
  updateOthers(t) {
    const cam = camera.position, right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const camVel = G.player?.fm.vel || new THREE.Vector3();
    const live = new Set();
    for (const e of G.ents) {
      if (e.isPlayer || e.groundBoom) continue;
      const a = this.engineFor(e); live.add(e.uid);
      const rel = e.fm.pos.clone().sub(cam), d = Math.max(rel.length(), 1), dir = rel.divideScalar(d);
      const vr = e.fm.vel.clone().sub(camVel).dot(dir);                  // receding speed
      const dop = clamp(343 / (343 + clamp(vr, -300, 300)), 0.5, 2.2);
      const thr = e.alive ? (e.jet.ctl.throttle || 0.6) + (e.jet.ctl.ab || 0) * 0.8 : 0.2;
      a.g.gain.setTargetAtTime(clamp(1.8 * thr / (1 + (d / 220) ** 2), 0, 0.9), t, 0.08);
      a.s.playbackRate.setTargetAtTime(dop, t, 0.05);
      a.fl.frequency.setTargetAtTime(300 + 2500 / (1 + d / 400) * dop, t, 0.08);
      a.pan.pan.setTargetAtTime(clamp(dir.dot(right), -1, 1) * 0.9, t, 0.05);
    }
    for (const [k, a] of this.ents) if (!live.has(k)) { a.s.stop(); a.g.disconnect(); this.ents.delete(k); }
  },
  say(text, key, cooldown = 6) {
    if (!OPT.voice || !('speechSynthesis' in window) || G.bot) return;
    this.said ||= {};
    const now = performance.now() / 1000;
    if (this.said[key] && now - this.said[key] < cooldown) return;
    this.said[key] = now;
    const u = new SpeechSynthesisUtterance(text);
    const v = speechSynthesis.getVoices().find(v => /Zira|Female|Aria|Jenny/i.test(v.name) && /en/i.test(v.lang)) || speechSynthesis.getVoices().find(v => /en/i.test(v.lang));
    if (v) u.voice = v;
    u.rate = 1.15; u.pitch = 1.0; u.volume = Math.min(1, this.vol * 1.4);
    if (key === 'pullup' || key === 'mlaunch') speechSynthesis.cancel();
    speechSynthesis.speak(u);
  },
  update(inp, o, fm, cam) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, ramp = (p, v) => p.setTargetAtTime(v, t, 0.06);
    const dead = !G.player.alive;
    const target = dead ? 0 : Math.max(0.12, inp.throttle);
    this.spool += (target - this.spool) * 0.02;
    const inside = cam === 'cockpit' ? 0.45 : 1;
    ramp(this.roar.gn.gain, (0.05 + 0.32 * this.spool) * inside); ramp(this.roar.fl.frequency, 300 + 1400 * this.spool);
    ramp(this.ab.gn.gain, dead ? 0 : inp.ab * 0.75 * inside); ramp(this.ab.fl.frequency, 180 + 160 * inp.ab);
    ramp(this.osc.frequency, 180 + 820 * this.spool); ramp(this.whine.gn.gain, dead ? 0 : 0.05 * this.spool);
    const vq = clamp(o.V / 320, 0, 1.4);
    ramp(this.wind.gn.gain, dead ? 0 : vq * vq * (cam === 'cockpit' ? 0.35 : 0.15)); ramp(this.wind.fl.frequency, 300 + o.V * 4);
    this.gunT = Math.max(0, this.gunT - 1 / 60);
    const gunRate = G.player?.arm?.gun?.rate || 100;
    ramp(this.gunOsc.frequency, gunRate);
    ramp(this.gunN.gn.gain, this.gunT > 0 ? 0.35 : 0); ramp(this.gunO.gn.gain, this.gunT > 0 ? 0.32 : 0);
    // buffet rumble with AoA, afterburner crackle (random spikes)
    const P = G.player;
    const buf = !dead && !fm.onGround ? smooth(P.fm.P.aStall * 0.6, P.fm.P.aStall * 1.05, Math.abs(o.alpha)) * smooth(60, 130, o.V) : 0;
    ramp(this.buffet.gn.gain, buf * 0.9);
    ramp(this.crackle.gn.gain, dead ? 0 : inp.ab * (Math.random() < 0.3 ? 0.18 : 0.03) * inside);
    this.updateOthers(t);
    // missile / stall warnings
    const inbound = G.player.alive && detectableThreats(G.player).length > 0;
    const w = !dead && ((!fm.onGround && (o.stall || o.nz > fm.gmax + 0.3)) || inbound);
    // RWR: a double chirp for each new search radar, a pulsing tone while something has me locked
    const rwr = G.player.rwr || new Map();
    let locked = false;
    for (const [src, x] of rwr) {
      if (x.kind === 'lock' || x.kind === 'launch') locked = true;
      if (x.kind === 'search' && !(this.rwrSeen ||= new Set()).has(src) && !dead) { this.blip(); setTimeout(() => this.blip(), 90); }
    }
    this.rwrSeen = new Set([...rwr.keys()]);
    ramp(this.lockT.gn.gain, !dead && locked && !inbound && (G.t * 2.5 % 1) < 0.3 ? 0.045 : 0);
    const fast = inbound ? 8 : 4;
    ramp(this.beep.frequency, inbound ? 1500 : 880);
    ramp(this.warn.gn.gain, w && (G.t * fast % 1) < 0.5 ? 0.06 : 0);
    // IR seeker tone: growl while searching on a target, steady high tone on lock
    const ir = G.player.arm?.sel === 'ir' && G.ir.tgt && !dead;
    ramp(this.toneOsc.frequency, G.ir.locked ? 1150 : 420);
    ramp(this.tone.gn.gain, ir ? (G.ir.locked ? 0.05 : 0.035) : 0);
    this.master.gain.setTargetAtTime(this.vol, t, 0.1);
  },
  burst(len, freq, gain, decay) {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.nb;
    const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(gain, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + decay);
    s.connect(fl); fl.connect(g); g.connect(this.master); s.start(); s.stop(c.currentTime + len);
  },
  gun() { this.gunT = 0.08; },
  gunAt(e) {
    if (!this.ctx) return;
    const d = e.fm.pos.distanceTo(camera.position);
    if (d < 3000 && Math.random() < 0.08) this.burst(0.25, 700, clamp(0.5 - d / 6000, 0.03, 0.5), 0.2);
  },
  thud(amount) { this.burst(0.25, 260, clamp(amount / 30, 0.2, 1.2), 0.22); },
  sonicBoom() { this.burst(1.4, 180, 1.4, 0.9); setTimeout(() => this.burst(0.8, 160, 1.0, 0.6), 110); },
  boom(k = 1) { this.burst(2.2, 420, 1.2 * k, 1.8); },
  launch() { this.burst(1.6, 2200, 0.5, 1.4); },
  flare() { this.burst(0.3, 3000, 0.25, 0.25); },
  hit() { this.burst(0.08, 1800, 0.25, 0.07); },
  blip() {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.value = 1600; g.gain.value = 0.05;
    o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + 0.06);
  },
};

// ------------------------------------------------------------------ pause / menus
function setPause(on) {
  if (!G.running || G.crashT) return;
  G.paused = on; $('pause').classList.toggle('hidden', !on);
  if (on) { document.exitPointerLock?.(); $('clickme').classList.add('hidden'); }
  else { G.unlockPauseGuard = 0; canvas.requestPointerLock?.(); }
  audio.ctx?.[on ? 'suspend' : 'resume']();
}
function toMenu() {
  G.running = false; G.paused = false;
  for (const id of ['pause', 'crash', 'result']) $(id).classList.add('hidden');
  $('menu').classList.remove('hidden'); buildMenu();
  audio.ctx?.suspend();
}
$('pResume').onclick = () => setPause(false);
$('pRespawn').onclick = () => { setPause(false); if (G.mode) startSortie(); else spawn(); };
$('pHelp').onclick = () => $('help').classList.remove('hidden');
$('hClose').onclick = () => $('help').classList.add('hidden');
$('pMenu').onclick = $('cMenu').onclick = () => toMenu();
$('cRespawn').onclick = () => spawn();
$('pMouse').onclick = () => { ctl.mouseAim = !ctl.mouseAim; $('pMouse').classList.toggle('on', ctl.mouseAim); $('pMouse').textContent = ctl.mouseAim ? 'On' : 'Off'; };
$('pInv').onclick = () => { ctl.invert = !ctl.invert; $('pInv').classList.toggle('on', ctl.invert); $('pInv').textContent = ctl.invert ? 'On' : 'Off'; };
$('pSens').oninput = () => { ctl.sens = +$('pSens').value / 10000; $('pSensV').textContent = $('pSens').value; };
$('pVol').oninput = () => { audio.vol = +$('pVol').value / 100; $('pVolV').textContent = $('pVol').value; };
function syncOpts() {
  const t = (id, on) => { $(id).classList.toggle('on', on); $(id).textContent = on ? 'On' : 'Off'; };
  t('pVoice', OPT.voice); t('pBloom', OPT.bloom);
  document.querySelectorAll('[data-cl]').forEach(b => b.classList.toggle('on', +b.dataset.cl === OPT.clouds));
  document.querySelectorAll('[data-q]').forEach(b => b.classList.toggle('on', b.dataset.q === OPT.quality));
}
$('pVoice').onclick = () => { OPT.voice = !OPT.voice; saveOpt(); syncOpts(); };
$('pBloom').onclick = () => { OPT.bloom = !OPT.bloom; saveOpt(); syncOpts(); };
document.querySelectorAll('[data-cl]').forEach(b => b.onclick = () => { OPT.clouds = +b.dataset.cl; saveOpt(); syncOpts(); G.worldDirty = true; });
document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { OPT.quality = b.dataset.q; saveOpt(); syncOpts(); });
syncOpts();
$('go').onclick = () => startSortie();
function quickPlay() {
  Object.assign(S, { mode: 'dogfight', jet: 'f16', livery: 'service', map: 'mesa', spawn: 'air', stores: 1,
                     enemy: 'random', count: 2, wing: 0, diff: 'regular', tod: 'dusk', start: 'merge' });
  startSortie();
}
$('quick').onclick = () => quickPlay();
document.addEventListener('pointerlockchange', () => {
  const locked = !!document.pointerLockElement;
  // Chrome swallows the first Escape while the pointer is locked; treat unlock as pause.
  if (!locked && G.running && !G.paused && !G.crashT && !G.bot && !G.modeOver
      && $('result').classList.contains('hidden') && $('crash').classList.contains('hidden')) {
    ctl.events = ctl.events.filter(e => e !== 'pause');
    G.unlockPauseGuard = 8;
    setPause(true);
  }
  $('clickme').classList.toggle('hidden', locked || !G.running || G.paused || !!G.crashT || !!G.bot);
});
if (Q.get('quick')) queueMicrotask(() => quickPlay());

// ------------------------------------------------------------------ main loop
const clock = new THREE.Clock();
let frames = 0;
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0; }
  if (G.bot) $('clickme').classList.add('hidden');
  if (G.running) {
    tick(dt);
    const f = G.fxs;
    postfx.enabled = OPT.quality !== 'low';
    postfx.draw(G.scene, camera, { uBlack: f.black, uRed: f.red, uHit: f.hit, uTime: G.t % 100, uCloud: f.cloud, uSun: f.sun,
                                   uSunVis: f.sunVis * (G.world.tod === 'dusk' ? 1.6 : 1), bloom: OPT.bloom });
  }
  drawHUD();
  frames++;
  requestAnimationFrame(loop);
}
buildMenu();
loop();

// ------------------------------------------------------------------ test hooks (tools/play.mjs)
window.__game = { G, S, ctl, MAN, DIFFICULTY, start: startSortie, spawn, menu: () => buildMenu(),
  run(sec, bot) { G.bot = bot; for (let i = 0; i < sec * 60; i++) tick(1 / 60); },
  // player flown by an AI pilot of the given difficulty (balance tests)
  autopilot(diff) { G.player.pilot = new AIPilot(G.player, G, DIFFICULTY[diff]); G.bot = 'ai'; },
  report() { const fm = G.player?.fm; return fm && { onGround: fm.onGround, crashed: fm.crashed, alt: +fm.pos.y.toFixed(1), V: +fm.out.V.toFixed(1),
    kt: Math.round(fm.out.V * KT), nz: +fm.out.nz.toFixed(2), aoa: +(fm.out.alpha * R2D).toFixed(1), maxG: +G.maxG.toFixed(2),
    agl: +(fm.pos.y - G.world.ground(fm.pos.x, fm.pos.z)).toFixed(1), gearT: +G.player.jet.gearT.toFixed(2), x: Math.round(fm.pos.x), z: Math.round(fm.pos.z),
    pitch: +(fm.attitude().pitch * R2D).toFixed(1), bank: +(fm.attitude().bank * R2D).toFixed(1), t: +G.t.toFixed(1), td: G.lastTD || null,
    hp: Math.round(G.player.hp), alive: G.player.alive, wave: G.wave, kills: G.score.kills, deaths: G.score.deaths,
    red: G.ents.filter(e => e.team === 'red' && e.alive).length, missiles: G.combat.missiles.length, bullets: G.combat.bullets.length }; } };
if (Q.get('auto')) { await startSortie(); }
window.__ready = true;
window.__report = () => ({ frames, ...(window.__game.report() || {}) });
