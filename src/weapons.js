// Weapons: per-jet armament, guns (ballistic tracers), IR / radar missiles (proportional navigation),
// countermeasures (flares + chaff), damage, explosions and wrecks.
import * as THREE from 'three';
import { Ribbon } from './aircraft.js';
import { atm } from './aero.js';

const G = 9.81, D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Guns: rounds, rate (rds/s), muzzle velocity (m/s), damage per hit, dispersion (rad). Missiles: counts.
export const LOADOUT = {
  f16:  { gun: { name: 'M61A1 20 mm', rounds: 511, rate: 100, v: 1050, dmg: 6, spread: 0.0045 }, ir: ['AIM-9X', 2], rdr: ['AIM-120C', 4] },
  f22:  { gun: { name: 'M61A2 20 mm', rounds: 480, rate: 100, v: 1050, dmg: 6, spread: 0.0045 }, ir: ['AIM-9X', 2], rdr: ['AIM-120D', 6] },
  f15:  { gun: { name: 'M61A1 20 mm', rounds: 940, rate: 100, v: 1050, dmg: 6, spread: 0.0045 }, ir: ['AIM-9X', 4], rdr: ['AIM-120C', 4] },
  f18:  { gun: { name: 'M61A2 20 mm', rounds: 412, rate: 100, v: 1050, dmg: 6, spread: 0.0045 }, ir: ['AIM-9X', 2], rdr: ['AIM-120C', 6] },
  f35:  { gun: { name: 'GAU-22/A 25 mm', rounds: 182, rate: 55, v: 1040, dmg: 10, spread: 0.004 }, ir: ['AIM-9X', 2], rdr: ['AIM-120D', 4] },
  su27: { gun: { name: 'GSh-30-1 30 mm', rounds: 150, rate: 25, v: 860, dmg: 16, spread: 0.0045 }, ir: ['R-73', 4], rdr: ['R-27ER', 4] },
  j20:  { gun: null, ir: ['PL-10', 4], rdr: ['PL-15', 6] },
  h6k:  { gun: null, ir: ['—', 0], rdr: ['CJ-20', 0] },
};

// Radar-signature factor: scales radar detection / launch range and the active seeker's acquisition range
// against this airframe (gameplay abstraction of RCS: range ~ RCS^0.25, compressed so stealth helps but doesn't trivialise BVR)
export const STEALTH = { f22: 0.55, f35: 0.62, j20: 0.68, h6k: 1.5 };
export const rcsK = (ent) => STEALTH[ent?.man?.id] || 1;

// Missile families. thrust in m/s^2 during burn; seeker: half-angle (deg) / gimbal limit; ranges in m.
export const MISSILE = {
  ir:  { burn: 2.6, thrust: 270, cd: 0.00028, maxG: 40, nav: 4.0, fov: 30, gimbal: 75, rmin: 300, rmax: 11000, tof: 24, fuse: 9, flareResist: 0.62, smoke: 5 },
  rdr: { burn: 6.0, thrust: 165, cd: 0.00020, maxG: 32, nav: 3.4, fov: 25, gimbal: 60, rmin: 1500, rmax: 40000, tof: 75, fuse: 12, active: 14000, chaffResist: 0.7, smoke: 6 },
};
// Per-missile differences on top of the family: longer motors (range), semi-active guidance (R-27ER needs the
// launcher's lock all the way to impact; no active seeker).
export const VARIANT = {
  'AIM-120C': {},
  'AIM-120D': { burn: 7.6, tof: 90, rmax: 50000, notch: 0.65 },
  'PL-15':    { burn: 8.4, tof: 95, rmax: 54000, active: 16000, notch: 0.7 },
  'R-27ER':   { burn: 7.0, thrust: 175, tof: 80, rmax: 44000, sarh: true, chaffResist: 0.55, notch: 1.4 },
};
export const missileSpec = (type, name) => ({ ...MISSILE[type], ...(VARIANT[name] || {}) });

export class Armament {
  constructor(ent, withMissiles = true) {
    const L = LOADOUT[ent.man.id] || LOADOUT.f16;
    this.gun = L.gun ? { ...L.gun, ammo: L.gun.rounds, acc: 0 } : null;
    this.ir = { name: L.ir[0], n: withMissiles ? L.ir[1] : 0, cd: 0 };
    this.rdr = { name: L.rdr[0], n: withMissiles ? L.rdr[1] : 0, cd: 0 };
    this.sel = 'ir';
    this.flares = 40;
    this.flareCd = 0;
    // visible pylon missiles to hide as they are fired
    this.nodes = { ir: [], rdr: [] };
    for (const w of ent.man.weapons || []) {
      const o = ent.jet.group.getObjectByName(w.node); if (!o) continue;
      if (/aim9|r73|pl10/.test(w.kind)) this.nodes.ir.push(o); else this.nodes.rdr.push(o);
    }
  }
  hideOne(type) { const o = this.nodes[type].find(n => n.visible); if (o) o.visible = false; }
}

// ------------------------------------------------------------------ effects
const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
const SPHERE = new THREE.SphereGeometry(1, 16, 12);
const MISSILE_GEO = (() => {
  const body = new THREE.CylinderGeometry(0.09, 0.09, 3.2, 8); body.rotateX(Math.PI / 2);
  return body;
})();
const MISSILE_MAT = new THREE.MeshStandardMaterial({ color: 0xdedcd4, roughness: 0.5 });

export class Combat {
  constructor(scene, game) {
    this.scene = scene; this.game = game;
    this.bullets = []; this.missiles = []; this.flares = []; this.fx = [];
    // tracer buffer
    this.maxB = 1200;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxB * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.tracers = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffc860, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracers.frustumCulled = false; scene.add(this.tracers);
    this.stats = { shots: 0, hits: 0 };
  }

  reset() {
    for (const m of this.missiles) this.disposeMissile(m);
    for (const f of this.flares) this.scene.remove(f.mesh);
    for (const f of this.fx) this.scene.remove(f.mesh), f.ribbon && this.scene.remove(f.ribbon.mesh);
    this.bullets = []; this.missiles = []; this.flares = []; this.fx = [];
  }

  // ---------------- guns
  fireGun(ent, dt, assistTarget, assist = 0) {
    const gun = ent.arm.gun; if (!gun || gun.ammo <= 0) return 0;
    gun.acc += dt * gun.rate;
    let n = 0;
    const { f, u, r } = ent.fm.axes();
    const muzzle = ent.jet.anchorWorld(ent.man.anchors.gun);
    let dir = f.clone();
    // aim assist (difficulty): bend the stream toward the lead point when the pipper is already close
    if (assistTarget && assist > 0) {
      const rel = assistTarget.fm.pos.clone().sub(muzzle), dist = rel.length(), tof = dist / (gun.v + ent.fm.out.V * 0.5);
      const lead = assistTarget.fm.pos.clone().addScaledVector(assistTarget.fm.vel, tof).sub(muzzle).normalize();
      const off = Math.acos(clamp(lead.dot(f), -1, 1));
      if (off < 0.05 * assist && dist < 1500) dir.lerp(lead, clamp(1 - off / (0.05 * assist), 0, 1) * 0.85).normalize();
    }
    (this.trigger ||= { blue: 0, red: 0 })[ent.team] += dt;
    while (gun.acc >= 1 && gun.ammo > 0) {
      gun.acc -= 1; gun.ammo--; n++;
      const d = dir.clone().addScaledVector(r, (Math.random() - 0.5) * 2 * gun.spread).addScaledVector(u, (Math.random() - 0.5) * 2 * gun.spread).normalize();
      const vel = ent.fm.vel.clone().addScaledVector(d, gun.v);
      const p = muzzle.clone().addScaledVector(vel, Math.random() * dt);
      this.bullets.push({ p, v: vel, life: 3.0, owner: ent, dmg: gun.dmg, prev: p.clone() });
      if (ent.isPlayer) this.stats.shots++;
    }
    return n;
  }

  // ---------------- missiles
  fireMissile(ent, type, target) {
    const a = ent.arm[type]; if (!a || a.n <= 0 || !target) return null;
    a.n--; ent.arm.hideOne(type);
    const spec = missileSpec(type, a.name);
    const { f, u } = ent.fm.axes();
    const p = ent.fm.pos.clone().addScaledVector(u, -1.2).addScaledVector(f, 1);
    const mesh = new THREE.Mesh(MISSILE_GEO, MISSILE_MAT);
    const flame = new THREE.Mesh(SPHERE, additive(0xffb060, 0.95)); flame.scale.set(0.25, 0.25, 0.9); flame.position.z = 1.9; mesh.add(flame);
    const ribbon = new Ribbon(300, 0.95, 0xf0ece4, 0.82, 4.6);
    this.scene.add(mesh, ribbon.mesh);
    const m = { type, spec, owner: ent, target, p, v: ent.fm.vel.clone().addScaledVector(f, 25), t: 0, mesh, flame, ribbon, lost: false,
                name: a.name, lastRib: -1, seekerActive: type === 'ir', decoy: null,
                supported: true, unsupT: 0, track: { p: target.fm.pos.clone(), v: target.fm.vel.clone(), t: this.game.t } };
    this.missiles.push(m);
    for (let i = 0; i < 10; i++) this.game.parts.add('smoke', p, ent.fm.vel.clone().multiplyScalar(0.5), 3.1, 1.8, [0.86, 0.84, 0.8], 3.2, 2, 0, 0.7);
    this.game.parts.add('fire', p, ent.fm.vel.clone().multiplyScalar(0.4), 4.5, 0.18, [1, 0.7, 0.3], 1.6, 1);
    target.threats.add(m);
    this.log({ ev: 'launch', type, team: ent.team, d: Math.round(target.fm.pos.distanceTo(ent.fm.pos)) });
    this.game.onLaunch?.(m);
    return m;
  }

  log(ev) { (this.events ||= []).push({ t: +this.game.t.toFixed(1), ...ev }); }

  disposeMissile(m) {
    if (!m.result) this.log({ ev: 'miss', type: m.type, team: m.owner.team, why: m.decoy ? 'decoyed' : m.lost ? (m.why || 'lost lock') : m.target?.alive === false ? 'target dead' : 'energy/tof' });
    this.scene.remove(m.mesh); m.target?.threats?.delete(m);
    this.fx.push({ ribbon: m.ribbon, t: 0, life: 6, mesh: null });      // smoke trail lingers
  }

  dropCountermeasures(ent) {
    if (ent.arm.flares <= 0 || ent.arm.flareCd > 0) return false;
    ent.arm.flares -= 2; ent.arm.flareCd = 0.35;
    const { u, r } = ent.fm.axes();
    for (const s of [-1, 1]) {
      const mesh = new THREE.Mesh(SPHERE, additive(0xfff4d0, 1)); mesh.scale.setScalar(2.1);
      const v = ent.fm.vel.clone().multiplyScalar(0.7).addScaledVector(r, s * 25).addScaledVector(u, -20);
      const f = { p: ent.fm.pos.clone(), v, t: 0, mesh, owner: ent };
      this.flares.push(f); this.scene.add(mesh);
      this.game.parts.add('fire', f.p, v, 3.6, 0.7, [1, 0.82, 0.38], 1.5, 1.1);
      this.game.parts.add('smoke', f.p, v.clone().multiplyScalar(0.4), 2.2, 1.4, [0.75, 0.72, 0.66], 2.8, 1.6, 0.4, 0.55);
    }
    // each live missile homing on this jet gets a chance to be decoyed / chaffed off
    for (const m of ent.threats) {
      if (m.decoy || m.lost) continue;
      const pd = this.game.diffFor(m.owner);
      const now = this.game.t;
      if (m.cmT && now - m.cmT < 1.8) continue;                 // the seeker re-acquires; one meaningful roll per ~2 s
      const d = m.p.distanceTo(ent.fm.pos);
      // IR: IRCCM seekers reject most flares; flares matter in the endgame (0.6-4 km)
      if (m.type === 'ir' && d < 4000 && d > 600) {
        m.cmT = now;
        if (Math.random() < (1 - m.spec.flareResist * pd.missileSkill) * 0.6) m.decoy = this.flares[this.flares.length - 1];
      } else if (m.type === 'rdr' && (m.seekerActive || m.spec.sarh)) {
        // chaff only works against an active seeker when the target is beaming (in the doppler notch)
        const los = ent.fm.pos.clone().sub(m.p).normalize(), v = ent.fm.vel.clone().normalize();
        m.cmT = now;
        if (Math.abs(v.dot(los)) < 0.35 && Math.random() < (1 - m.spec.chaffResist * pd.missileSkill) * 1.2) { m.lost = true; m.why = 'chaff'; }
      }
    }
    return true;
  }

  damage(ent, amount, by) {
    if (!ent.alive) return;
    const k = ent.isPlayer ? this.game.diff.dmgTaken : 1;
    ent.hp -= amount * k;
    ent.lastHitBy = by; ent.lastHitT = this.game.t; ent.hitFlash = 0.25;
    this.game.onDamaged?.(ent, amount * k, by);
    if (by?.isPlayer && ent !== by) this.game.onPlayerHit?.(ent);
    if (ent.hp <= 0) this.game.kill(ent, by);
  }

  explode(p, size = 1, vel = null) {
    this.game.parts.explosion(p, size, vel);
    this.game.onExplosion?.(p, size);
  }

  // ---------------- per-step update
  update(dt, ents, env) {
    // bullets
    for (const b of this.bullets) {
      b.prev.copy(b.p);
      b.v.y -= G * dt; b.v.multiplyScalar(1 - 0.04 * dt);
      b.p.addScaledVector(b.v, dt); b.life -= dt;
      for (const e of ents) {
        if (!e.alive || e === b.owner || e.team === b.owner.team) continue;
        const R = e.hitR;
        if (segSphere(b.prev, b.p, e.fm.pos, R)) {
          this.damage(e, b.dmg, b.owner); b.life = 0;
          (this.gunHits ||= { blue: 0, red: 0 })[b.owner.team]++;
          if (b.owner.isPlayer) this.stats.hits++;
          this.sparks(b.p);
          break;
        }
      }
      if (b.life > 0 && b.p.y < env.ground(b.p.x, b.p.z)) {
        b.life = 0;
        if (Math.random() < 0.35) {
          const w = env.water !== null && env.water !== undefined && env.terrain(b.p.x, b.p.z) < env.water;
          this.game.parts.dust(b.p, w ? 1.4 : 1, w ? [0.85, 0.9, 0.95] : [0.55, 0.48, 0.38]);
        }
      }
    }
    this.bullets = this.bullets.filter(b => b.life > 0);
    // flares
    for (const f of this.flares) {
      f.t += dt; f.v.multiplyScalar(1 - 1.2 * dt); f.v.y -= G * 0.6 * dt; f.p.addScaledVector(f.v, dt);
      f.mesh.position.copy(f.p); f.mesh.scale.setScalar(2.3 * (1 - f.t / 4) + 0.35);
      f.mesh.material.opacity = 1 - f.t / 4;
      if (f.t < 1.6 && Math.random() < 0.45) this.game.parts.add('fire', f.p, f.v.clone().multiplyScalar(0.15), 2.4, 0.22, [1, 0.78, 0.32], 1.3, 1.4);
    }
    this.flares = this.flares.filter(f => { if (f.t > 4) { this.scene.remove(f.mesh); return false; } return true; });
    for (const e of ents) if (e.arm) e.arm.flareCd = Math.max(0, e.arm.flareCd - dt);
    // missiles
    for (const m of this.missiles) this.stepMissile(m, dt, ents, env);
    this.missiles = this.missiles.filter(m => { if (m.dead) { this.disposeMissile(m); return false; } return true; });
  }

  stepMissile(m, dt, ents, env) {
    const s = m.spec; m.t += dt;
    const V = Math.max(m.v.length(), 1), vh = m.v.clone().divideScalar(V);
    const { rho } = atm(m.p.y);
    // target point: decoy flare, real target, or nothing
    let tp = null, tv = null;
    // radar missiles before pitbull: guided by the launcher's track over datalink (or its illumination, SARH).
    // Without support they fly to the last datalinked position, extrapolated, and search there when they go active.
    if (m.type === 'rdr' && !m.seekerActive && !m.lost && m.target?.alive && !m.decoy) {
      const sens = this.game.sensors;
      m.supported = sens ? sens.supports(m.owner, m.target, s.sarh) : true;
      if (m.supported) { m.track = { p: m.target.fm.pos.clone(), v: m.target.fm.vel.clone(), t: this.game.t }; m.unsupT = 0; }
      else if (s.sarh && (m.unsupT += dt) > 1.5) { m.lost = true; m.why = 'no illumination'; }          // illumination gone: semi-active missile goes ballistic
    }
    if (m.decoy && m.decoy.t < 4) { tp = m.decoy.p; tv = m.decoy.v; }
    else if (!m.lost && m.target?.alive) {
      if (m.type === 'rdr' && !m.seekerActive && !m.supported && m.track) { tp = m.track.p.clone().addScaledVector(m.track.v, this.game.t - m.track.t); tv = m.track.v; }
      else { tp = m.target.fm.pos; tv = m.target.fm.vel; }
    }
    if (m.type === 'rdr' && tp && !m.seekerActive && !s.sarh && !m.decoy && tp.distanceTo(m.p) < s.active * rcsK(m.target)) {
      if (m.supported) m.seekerActive = true;
      else {
        // inertial missile opens its seeker on the predicted point: the real target must be inside the seeker's cone
        const rt = m.target.fm.pos.clone().sub(m.p), dd = rt.length();
        if (dd < s.active * rcsK(m.target) * 1.25 && rt.divideScalar(dd).dot(vh) > Math.cos(s.fov * D2R)) m.seekerActive = true;
        else { m.lost = true; m.why = 'pitbull miss'; }
      }
    }
    // radar notch: target beaming (velocity across the line of sight) can break an active seeker's track. It works
    // best with ground clutter behind the target (seeker looking down); newer seekers (notch < 1) hold on better.
    // (semi-active missiles ride the launcher's doppler track: they notch the same way, only more easily)
    if (m.type === 'rdr' && (m.seekerActive || (s.sarh && m.supported)) && tp && !m.decoy) {
      const los = tp.clone().sub(m.p).normalize(), vt = tv.length();
      const clutter = los.y < -0.035 ? 1 : 0.35;
      if (vt > 50 && Math.abs(tv.clone().divideScalar(vt).dot(los)) < 0.15 && Math.random() < 0.15 * clutter * (s.notch ?? 1) * dt) { m.lost = true; m.why = 'notched'; }
    }
    let acc = new THREE.Vector3();
    if (tp) {
      const rv = tp.clone().sub(m.p), dist = rv.length(), rhat = rv.clone().divideScalar(dist);
      const off = Math.acos(clamp(rhat.dot(vh), -1, 1)) / D2R;
      if (off > s.gimbal) { m.lost = true; m.why = 'gimbal'; }
      else {
        const vrel = tv.clone().sub(m.v);
        const vc = -vrel.dot(rhat);
        const omega = new THREE.Vector3().crossVectors(rv, vrel).divideScalar(dist * dist);
        acc = new THREE.Vector3().crossVectors(omega, rhat).multiplyScalar(s.nav * Math.max(vc, 50));
        acc.y += G;                                                 // gravity compensation
        acc.addScaledVector(vh, -acc.dot(vh));                      // lateral only
        const gLim = s.maxG * G * clamp((V / 700) ** 2 * (rho / 0.6), 0.15, 1);
        if (acc.length() > gLim) acc.setLength(gLim);
        // proximity fuse, swept over this step (closing speeds of ~1 km/s cover 15+ m per frame)
        const r1 = rv.clone().addScaledVector(vrel, dt);
        const seg = r1.clone().sub(rv), tt = clamp(-rv.dot(seg) / Math.max(seg.lengthSq(), 1e-9), 0, 1);
        const miss = rv.clone().addScaledVector(seg, tt).length();
        if (miss < s.fuse) { m.p.addScaledVector(m.v, dt * tt); this.detonate(m, ents, miss); return; }
      }
    }
    // longitudinal: thrust, drag, gravity
    const thrust = m.t < s.burn ? s.thrust : 0;
    acc.addScaledVector(vh, thrust - s.cd * V * V * (rho / 1.225) * (1 + acc.length() / 200));
    acc.y -= G;
    m.v.addScaledVector(acc, dt);
    m.p.addScaledVector(m.v, dt);
    m.mesh.position.copy(m.p); m.mesh.lookAt(m.p.clone().sub(m.v));
    m.flame.visible = m.t < s.burn;
    if (m.t - m.lastRib > 0.045) {
      m.ribbon.push(m.p, m.t < s.burn + 1.5 ? 1 : 0.45, this.game.t); m.lastRib = m.t;
      if (m.t < s.burn + 2.2) this.game.parts.add('smoke', m.p, m.v.clone().multiplyScalar(0.04), 2.4 + m.t * 0.15, 1.6, [0.82, 0.8, 0.76], 2.8, 1.5, 0.2, 0.42);
    }
    if (m.t > s.tof || (m.t > s.burn + 1 && V < 220) || m.p.y < env.ground(m.p.x, m.p.z)) { if (m.p.y < env.ground(m.p.x, m.p.z) + 5) this.explode(m.p, 0.5); m.dead = true; }
  }

  detonate(m, ents, miss) {
    m.dead = true; m.result = 'hit';
    const onDecoy = !!(m.decoy && m.decoy.t < 4);
    this.log({ ev: onDecoy ? 'decoy-det' : 'hit', type: m.type, team: m.owner.team, d: Math.round(miss ?? 0),
               tgtD: Math.round(m.target ? m.target.fm.pos.distanceTo(m.p) : -1) });
    this.explode(m.p, 0.9);
    for (const e of ents) {
      if (!e.alive || e === m.owner) continue;
      // warhead: lethal core out to ~fuse radius, then fragments fall off (the homing target uses the true miss distance)
      const d = e === m.target && miss !== undefined ? miss : e.fm.pos.distanceTo(m.p), F = m.spec.fuse;
      const dmg = d <= F * 0.75 ? 160 : d <= F * 1.05 ? 160 - 50 * (d - F * 0.75) / (F * 0.3) : Math.max(0, 110 * (1 - (d - F * 1.05) / (F * 0.8)));
      if (dmg > 0) this.damage(e, dmg * (0.85 + Math.random() * 0.3), m.owner);
    }
  }

  sparks(p) { this.game.parts.spark(p); this.game.parts.spark(p.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5))); }

  // visuals that run every frame
  updateVisuals(dt, cam, now) {
    const pos = this.tracers.geometry.attributes.position.array;
    let i = 0;
    for (const b of this.bullets) {
      if (i >= this.maxB) break;
      const tail = b.p.clone().addScaledVector(b.v, -0.022);
      pos.set([tail.x, tail.y, tail.z, b.p.x, b.p.y, b.p.z], i * 6); i++;
    }
    this.tracers.geometry.setDrawRange(0, i * 2);
    this.tracers.geometry.attributes.position.needsUpdate = true;
    for (const m of this.missiles) m.ribbon.update(cam, now, m.spec.smoke);
    for (const f of this.fx) { f.t += dt; if (f.ribbon) f.ribbon.update(cam, now, 6); }
    this.fx = this.fx.filter(f => {
      if (f.t < f.life) return true;
      if (f.mesh) this.scene.remove(f.mesh); if (f.smoke) this.scene.remove(f.smoke); if (f.ribbon) this.scene.remove(f.ribbon.mesh);
      return false;
    });
  }
}

export function segSphere(a, b, c, r) {
  const ab = b.clone().sub(a), ac = c.clone().sub(a);
  const t = clamp(ac.dot(ab) / Math.max(ab.lengthSq(), 1e-9), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceToSquared(c) < r * r;
}
