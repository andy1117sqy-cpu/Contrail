// Sensors: per-jet radar (scan cone, detection range scaled by the target's signature, doppler notch in look-down,
// terrain masking), the blue team's datalink picture, single-target lock, and the RWR picture every jet receives.
// Plus the two HUD displays that show it: the radar sector scope and the RWR scope.
import * as THREE from 'three';
import { rcsK, missileSpec } from './weapons.js';

const D2R = Math.PI / 180, KT = 1.943844, FT = 3.28084;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// detection range (m) against a 1.0-signature fighter. Real ranges are much longer; these are scaled to 48 km maps.
export const RADAR = {
  f22: { name: 'APG-77', range: 72000 }, f35: { name: 'APG-81', range: 64000 }, j20: { name: 'KLJ-5', range: 62000 },
  f15: { name: 'APG-63(V)3', range: 62000 }, f18: { name: 'APG-79', range: 56000 }, su27: { name: 'N001', range: 50000 },
  f16: { name: 'APG-68', range: 46000 },
};
export const GIMBAL = 60 * D2R;          // radar scan / track limit either side of the nose
export const VISUAL = 7000;              // eyeball range: anything closer is "known" without radar
export const RWR_CODE = { f16: '16', f22: '22', f15: '15', f18: '18', f35: '35', su27: '27', j20: '20', h6k: 'H6' };

export class Sensors {
  constructor(game) { this.g = game; this.acc = 0; }

  // line of sight above the terrain (12 samples; the end points are aircraft, so skip them)
  los(a, b) {
    const ground = this.g.env.ground;
    for (let k = 1; k < 12; k++) {
      const t = k / 12, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      if (y < ground(x, z) + 15) return false;
    }
    return true;
  }
  // doppler notch: target moving across the beam (small ground-relative radial speed) against a ground background
  notched(e, o, los) {
    const radial = Math.abs(o.fm.vel.dot(los));
    const lookDown = los.y < -0.035;            // target more than ~2 deg below the radar's horizon: clutter behind it
    return radial < 55 && lookDown;
  }

  update(dt) {
    this.acc -= dt; if (this.acc > 0) return; this.acc = 0.2;      // 5 Hz picture
    const G = this.g, now = G.t, ents = G.ents.filter(e => e.alive && !e.fm.crashed);
    for (const e of G.ents) { e.radar ||= { contacts: new Map(), lock: null }; e.rwr = new Map(); }
    for (const e of ents) {
      const R = RADAR[e.man.id]; if (!R) continue;
      const { f } = e.fm.axes();
      for (const o of ents) {
        if (o.team === e.team) continue;
        const rel = o.fm.pos.clone().sub(e.fm.pos), d = rel.length(), los = rel.divideScalar(d);
        if (los.dot(f) < Math.cos(GIMBAL) || d > R.range * 1.4) continue;
        if (!this.los(e.fm.pos, o.fm.pos)) continue;
        // the target's RWR hears the radar well beyond the range at which the radar can see the target
        o.rwr.set(e, { kind: 'search', p: e.fm.pos });
        if (d < R.range * rcsK(o) && !this.notched(e, o, los)) e.radar.contacts.set(o, { t: now, p: o.fm.pos.clone(), v: o.fm.vel.clone() });
      }
      for (const [o, c] of e.radar.contacts) if (!o.alive || now - c.t > 2.5) e.radar.contacts.delete(o);
      const L = e.radar.lock;
      if (L) {
        const c = e.radar.contacts.get(L);
        if (!L.alive || !c || now - c.t > 1.0) { e.radar.lock = null; if (e.isPlayer) G.onLockLost?.(L); }
        else L.rwr.set(e, { kind: 'lock', p: e.fm.pos });
      }
    }
    // missile warnings: radar missiles under guidance (the launcher's datalink / illumination) or with their own seeker on
    for (const m of G.combat.missiles) {
      if (m.type !== 'rdr' || m.lost || !m.target?.alive || !m.target.rwr) continue;
      if (m.seekerActive) m.target.rwr.set(m, { kind: 'active', p: m.p });
      else if (m.supported && m.owner.alive) m.target.rwr.set(m.owner, { kind: 'launch', p: m.owner.fm.pos });
    }
  }

  // fresh track (TWS) on o by e (radar only)
  tracks(e, o, maxAge = 1.0) { const c = e.radar?.contacts.get(o); return !!c && this.g.t - c.t <= maxAge; }
  // does the launcher still guide its missile? active-radar missiles need a track, semi-active ones a hard lock
  supports(owner, target, sarh) {
    if (!owner.alive || !target?.alive) return false;
    return sarh ? owner.radar?.lock === target && this.tracks(owner, target) : this.tracks(owner, target);
  }
  // what a team knows about: its radars' contacts (shared over datalink) plus anything inside visual range
  known(team, o) {
    if (!o.alive) return false;
    for (const e of this.g.ents) {
      if (e.team !== team || !e.alive) continue;
      if (e.radar?.contacts.has(o)) return true;
      if (e.fm.pos.distanceTo(o.fm.pos) < VISUAL) return true;
    }
    return false;
  }
  // can the player lock o right now (in the cone and on radar, or close and in the cone)?
  lockable(P, o) {
    const rel = o.fm.pos.clone().sub(P.fm.pos), d = rel.length();
    if (rel.normalize().dot(P.fm.axes().f) < Math.cos(GIMBAL)) return false;
    return P.radar?.contacts.has(o) || (d < VISUAL * 1.4 && this.los(P.fm.pos, o.fm.pos));
  }
}

// ------------------------------------------------------------------ HUD: radar sector scope (B-scope-ish PPI wedge)
export function drawRadarScope(g, cx, cy, R, P, G) {
  const fm = P.fm, att = fm.attitude(), hdg = att.heading, now = G.t;
  const radar = RADAR[P.man.id]; if (!radar) return;
  // auto range scale: fits the locked target, else the nearest contact, else 40 km
  const ds = [...(P.radar?.contacts.keys() || [])].map(o => o.fm.pos.distanceTo(fm.pos));
  const ref = G.ptarget?.alive ? G.ptarget.fm.pos.distanceTo(fm.pos) : ds.length ? Math.min(...ds) : 30000;
  const scale = [20000, 40000, 80000].find(s => s > ref * 1.1) || 80000;
  g.save();
  g.fillStyle = 'rgba(4,14,10,.55)'; g.strokeStyle = 'rgba(125,255,155,.55)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, -Math.PI / 2 - GIMBAL, -Math.PI / 2 + GIMBAL); g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(125,255,155,.22)';
  for (const k of [0.25, 0.5, 0.75]) { g.beginPath(); g.arc(cx, cy, R * k, -Math.PI / 2 - GIMBAL, -Math.PI / 2 + GIMBAL); g.stroke(); }
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - R); g.stroke();
  // sweeping scan line
  const sw = Math.sin(now * 2.2) * GIMBAL;
  g.strokeStyle = 'rgba(125,255,155,.35)'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(sw) * R, cy - Math.cos(sw) * R); g.stroke();
  g.fillStyle = 'rgba(125,255,155,.95)'; g.font = '700 12px Consolas, monospace';
  g.fillText(`${radar.name}  ${Math.round(scale / 1000)} km`, cx - R * 0.87, cy + 14);
  // launch-zone tick for the selected radar missile against the locked target
  const toXY = (p) => {
    const v = p.clone().sub(fm.pos); const brg = Math.atan2(v.x, -v.z) - hdg; const d = Math.hypot(v.x, v.z);
    const b = Math.atan2(Math.sin(brg), Math.cos(brg));
    return { x: cx + Math.sin(b) * d / scale * R, y: cy - Math.cos(b) * d / scale * R, b, d };
  };
  // contacts: own radar (solid) and datalink from the wingman (hollow)
  const shown = new Set();
  const draw = (o, own) => {
    if (shown.has(o) || !o.alive) return; shown.add(o);
    const s = toXY(o.fm.pos); if (s.d > scale || Math.abs(s.b) > GIMBAL + 0.05) return;
    const locked = o === G.ptarget, col = o.team === 'blue' ? '#5fd2ff' : locked ? '#ff5a4d' : '#f2a93b';
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.5;
    if (own) g.fillRect(s.x - 4, s.y - 4, 8, 8); else g.strokeRect(s.x - 4, s.y - 4, 8, 8);
    if (locked) { g.beginPath(); g.arc(s.x, s.y, 9, 0, Math.PI * 2); g.stroke(); }
    // velocity stub in the scope frame
    const vh = Math.atan2(o.fm.vel.x, -o.fm.vel.z) - hdg;
    g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x + Math.sin(vh) * 12, s.y - Math.cos(vh) * 12); g.stroke();
    g.font = '700 12px Consolas, monospace'; g.fillText(String(Math.round(o.fm.pos.y * FT / 1000)), s.x + 7, s.y + 11);
  };
  if (G.ptarget?.alive) draw(G.ptarget, true);
  for (const o of P.radar?.contacts.keys() || []) draw(o, true);
  for (const e of G.ents) if (e.team === P.team && e !== P && e.alive) for (const o of e.radar?.contacts.keys() || []) draw(o, false);
  // friendlies
  for (const e of G.ents) if (e.team === P.team && e !== P && e.alive) {
    const s = toXY(e.fm.pos); if (s.d > scale || Math.abs(s.b) > GIMBAL) continue;
    g.strokeStyle = '#5fd2ff'; g.beginPath(); g.arc(s.x, s.y, 4, 0, Math.PI * 2); g.stroke();
  }
  // the selected radar missile's Rmax as a dashed arc across the scope (red once the lock is inside it)
  const t = G.ptarget;
  if (P.arm.rdr.n > 0) {
    const rmax = missileSpec('rdr', P.arm.rdr.name).rmax, rr = rmax / scale * R;
    if (rr < R) {
      const inside = t?.alive && t.fm.pos.distanceTo(fm.pos) < rmax;
      g.strokeStyle = inside ? 'rgba(255,90,77,.85)' : 'rgba(242,169,59,.7)'; g.setLineDash([4, 4]);
      g.beginPath(); g.arc(cx, cy, rr, -Math.PI / 2 - GIMBAL, -Math.PI / 2 + GIMBAL); g.stroke(); g.setLineDash([]);
      g.fillStyle = g.strokeStyle; g.font = '700 11px Consolas, monospace';
      g.fillText('RMAX', cx + Math.sin(GIMBAL) * rr + 3, cy - Math.cos(GIMBAL) * rr);
    }
  }
  // own radar missiles in flight: time to pitbull / support status
  let row = 0;
  for (const m of G.combat.missiles) {
    if (m.owner !== P || m.type !== 'rdr' || m.lost) continue;
    const tgo = m.target ? m.p.distanceTo(m.target.fm.pos) / Math.max(m.v.length() + 50, 200) : 0;
    const txt = m.seekerActive ? `${m.name}  PITBULL` : m.spec.sarh ? `${m.name}  SARH ${m.supported ? 'TRK' : 'NO TRK'} ${Math.round(tgo)}s`
      : `${m.name}  ${m.supported ? 'DL' : 'INERTIAL'}  ACT ${Math.max(0, Math.round((m.p.distanceTo(m.target?.fm.pos || m.p) - m.spec.active) / Math.max(m.v.length(), 200)))}s`;
    g.fillStyle = m.seekerActive ? '#7dff9b' : m.supported ? '#f2a93b' : '#ff5a4d'; g.font = '700 12px Consolas, monospace';
    g.fillText(txt, cx - R * 0.87, cy + 26 + row * 12); row++;
    if (row > 3) break;
  }
  g.restore();
}

// ------------------------------------------------------------------ HUD: RWR (threat bearings from emissions, not positions)
export function drawRWR(g, cx, cy, r, P, now) {
  const hdg = P.fm.attitude().heading;
  g.save();
  g.fillStyle = 'rgba(4,14,10,.5)'; g.strokeStyle = 'rgba(125,255,155,.5)'; g.lineWidth = 1.2;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(125,255,155,.25)'; g.beginPath(); g.arc(cx, cy, r * 0.5, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx, cy - r + 6); g.stroke();
  g.font = '800 13px Consolas, monospace'; g.textAlign = 'center';
  const blink = (now * 4 % 1) < 0.55;
  for (const [src, w] of P.rwr || []) {
    const v = w.p.clone().sub(P.fm.pos), brg = Math.atan2(v.x, -v.z) - hdg;
    const ring = w.kind === 'search' ? r * 0.82 : w.kind === 'lock' ? r * 0.6 : r * 0.36;
    const x = cx + Math.sin(brg) * ring, y = cy - Math.cos(brg) * ring;
    if (w.kind === 'active' || w.kind === 'launch') {
      if (!blink) continue;
      g.fillStyle = '#ff5a4d'; g.fillText(w.kind === 'active' ? 'M' : (RWR_CODE[src.man?.id] || '??'), x, y + 4);
      g.strokeStyle = '#ff5a4d'; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.stroke();
    } else {
      g.fillStyle = w.kind === 'lock' ? '#ff5a4d' : '#f2a93b';
      g.fillText(RWR_CODE[src.man?.id] || '??', x, y + 4);
      if (w.kind === 'lock') { g.strokeStyle = '#ff5a4d'; g.beginPath(); g.moveTo(x, y - 11); g.lineTo(x + 10, y + 1); g.lineTo(x, y + 13); g.lineTo(x - 10, y + 1); g.closePath(); g.stroke(); }
    }
  }
  // IR missiles are silent: only the missile-approach warner sees them, inside ~8 km
  for (const m of P.threats) {
    if (m.type !== 'ir' || m.lost || m.decoy || m.p.distanceTo(P.fm.pos) > 8000 || !blink) continue;
    const v = m.p.clone().sub(P.fm.pos), brg = Math.atan2(v.x, -v.z) - hdg;
    g.fillStyle = '#ff5a4d'; g.beginPath(); g.arc(cx + Math.sin(brg) * r * 0.36, cy - Math.cos(brg) * r * 0.36, 5, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(125,255,155,.9)'; g.font = '700 11px Consolas, monospace'; g.fillText('RWR', cx, cy + r + 13);
  g.restore();
}

// missiles the player can know about: radar missiles announce themselves (launch warning / active seeker), IR ones only
// show up on the missile-approach warner when close
export function detectableThreats(P) {
  return [...P.threats].filter(m => !m.lost && !m.decoy &&
    (m.type === 'rdr' ? (m.seekerActive || m.supported) : m.p.distanceTo(P.fm.pos) < 8000));
}
