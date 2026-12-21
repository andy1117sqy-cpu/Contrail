// AI fighter pilot: a BFM state machine that picks an aim direction and flies it through the same instructor the
// player's mouse-aim uses, then decides throttle, guns, missiles and countermeasures. Difficulty scales everything.
import * as THREE from 'three';
import { instruct } from './input.js';
import { MISSILE, missileSpec } from './weapons.js';
import { detectableThreats } from './radar.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// g: fraction of the jet's G available to the AI; react: re-plan period (s); noise: aim error (deg);
// gunTol: pipper tolerance (deg); irCd / rdrCd: missile cooldowns (s); flare: chance to react with flares;
// beam: chance to beam / notch radar missiles; missileSkill: AI missiles' resistance to countermeasures;
// player side: dmgTaken, assist (gun aim-assist strength), lockTime (s) for the player's IR seeker
export const DIFFICULTY = {
  recruit: { name: 'Recruit', blurb: 'Enemies pull gently, aim loosely, rarely fire missiles. You take half damage and get strong aim assist.',
             g: 0.55, react: 0.9, noise: 3.2, gunTol: 3.0, gunRange: 650, irCd: 28, rdrCd: 1e9, flare: 0.3, beam: 0.0, missileSkill: 0.5,
             allAspect: false, aiLock: 2.6, bvrK: 0.5, crank: false,
             dmgTaken: 0.5, assist: 1.0, lockTime: 0.5, maxEnemies: 2 },
  regular: { name: 'Regular', blurb: 'Competent wingmen of the line. Short-range missiles and some radar shots. Mild aim assist.',
             g: 0.75, react: 0.55, noise: 1.7, gunTol: 2.0, gunRange: 800, irCd: 13, rdrCd: 26, flare: 0.6, beam: 0.25, missileSkill: 0.8,
             allAspect: false, aiLock: 1.6, bvrK: 0.55, crank: false,
             dmgTaken: 0.8, assist: 0.5, lockTime: 0.8, maxEnemies: 4 },
  veteran: { name: 'Veteran', blurb: 'Hard turns, lag pursuit, disciplined flares and beam defence. No aim assist.',
             g: 0.9, react: 0.32, noise: 0.9, gunTol: 1.4, gunRange: 900, irCd: 10, rdrCd: 20, flare: 0.85, beam: 0.55, missileSkill: 1.0,
             allAspect: true, aiLock: 1.0, bvrK: 0.7, crank: true,
             dmgTaken: 1.0, assist: 0.0, lockTime: 1.0, maxEnemies: 6 },
  ace:     { name: 'Ace', blurb: 'Full-G energy fighters who notch your radar missiles and punish every mistake.',
             g: 1.0, react: 0.18, noise: 0.45, gunTol: 1.0, gunRange: 1000, irCd: 7, rdrCd: 13, flare: 0.95, beam: 0.85, missileSkill: 1.15,
             allAspect: true, aiLock: 0.6, bvrK: 0.8, crank: true,
             dmgTaken: 1.2, assist: 0.0, lockTime: 1.2, maxEnemies: 6 },
};

// Bomber: holds altitude and speed straight for its destination with gentle banking; pumps flares when shot at.
export class BomberPilot {
  constructor(ent, game, o) { this.e = ent; this.game = game; this.o = o; this.flareT = 0; this.fireGun = false; this.state = 'transit'; }
  update(dt) {
    const fm = this.e.fm, o = this.o;
    this.flareT -= dt;
    const to = o.dest.clone().sub(fm.pos); to.y = 0;
    const aim = to.normalize();
    aim.y = clamp((o.alt - fm.pos.y) / 3000 - fm.vel.y / 400, -0.15, 0.15);
    aim.normalize();
    const c = instruct(fm, aim);
    let threat = false;
    for (const m of this.e.threats) if (!m.lost && !m.decoy && m.p.distanceTo(fm.pos) < 4000) threat = true;
    if (threat && this.flareT <= 0) { this.flareT = 1.2; if (Math.random() < o.flare) this.game.combat.dropCountermeasures(this.e); }
    const att = fm.attitude();
    const roll = clamp(c.roll, -0.5, 0.5) - (Math.abs(att.bank) > 0.45 ? Math.sign(att.bank) * 0.6 : 0);
    return { pitch: clamp(c.pitch, -0.4, 0.4), roll, yaw: c.yaw * 0.5, throttle: clamp(0.75 + (o.speed - fm.out.V) * 0.02, 0.3, 1), ab: 0,
             brake: 0, flap: 0, wheelBrake: 0, gear: 0 };
  }
}

export class AIPilot {
  constructor(ent, game, diff, opts = {}) {
    this.escort = opts.escort || null;
    this.e = ent; this.game = game; this.d = diff;
    this.aim = ent.fm.axes().f.clone();
    this.want = this.aim.clone();
    this.plan = 0; this.state = 'engage'; this.irLock = 0; this.cd = { ir: 4 + Math.random() * 6, rdr: 8 + Math.random() * 8 };
    this.fireGun = false; this.noise = new THREE.Vector3();
    this.flareT = 0; this.beamSide = Math.random() < 0.5 ? 1 : -1;
  }

  pickTarget() {
    let best = null, bd = 1e12;
    for (const o of this.game.ents) {
      if (!o.alive || o.team === this.e.team) continue;
      const d = o.fm.pos.distanceToSquared(this.e.fm.pos);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  update(dt) {
    const e = this.e, fm = e.fm, d = this.d, game = this.game;
    const { f, u } = fm.axes();
    const V = fm.out.V;
    this.cd.ir -= dt; this.cd.rdr -= dt; this.plan -= dt; this.flareT -= dt;
    const tgt = e.target = (e.target?.alive ? e.target : null) || this.pickTarget();
    const inp = { pitch: 0, roll: 0, yaw: 0, throttle: 1, ab: 0, brake: 0, flap: 0, wheelBrake: 0, gear: 0 };
    const up = new THREE.Vector3(0, 1, 0);
    // ---------------- threat: closest missile homing on me that my warning systems can see
    let threat = null, td = 1e9;
    for (const m of detectableThreats(e)) { const dd = m.p.distanceTo(fm.pos); if (dd < td) { td = dd; threat = m; } }
    // radar missiles are defended earlier by good pilots (notch before the seeker goes active)
    const defR = threat?.type === 'rdr' ? (d.beam > 0.5 ? 16000 : 10000) : 9000;
    let aim;
    // escorts stay with their bomber until a hostile closes inside 16 km
    const esc = this.escort?.alive ? this.escort : null;
    const tgtD = tgt ? tgt.fm.pos.distanceTo(fm.pos) : 1e9;
    if (esc && tgtD > 16000 && !(threat && td < defR)) {
      this.state = 'escort';
      const ef = esc.fm.axes().f, er = esc.fm.axes().r;
      const slot = esc.fm.pos.clone().addScaledVector(er, 1200 * (this.e.uid % 2 ? 1 : -1)).addScaledVector(ef, -400).add(up.clone().multiplyScalar(500));
      const to = slot.clone().sub(fm.pos), d = to.length();
      aim = d > 300 ? to.normalize().lerp(ef, 0.3).normalize() : ef.clone();
      inp.throttle = clamp(0.7 + (d - 300) / 4000 + (esc.fm.out.V - V) * 0.01, 0.4, 1); inp.ab = d > 4000 ? 1 : 0;
      this.fireGun = false;
    } else if (threat && td < defR) {
      this.state = 'defend';
      const los = threat.p.clone().sub(fm.pos).normalize();
      // beam: put the missile at 3 or 9 o'clock, nose slightly low; better pilots beam earlier and harder
      const side = new THREE.Vector3().crossVectors(los, up).normalize().multiplyScalar(this.beamSide);
      aim = side.addScaledVector(up, -0.15).normalize();
      if (Math.random() > d.beam) aim = f.clone().lerp(aim, 0.4).normalize();      // weak defence: half-hearted turn
      inp.ab = threat.type === 'ir' ? 0 : 1;                                          // cold engines vs IR
      inp.throttle = threat.type === 'ir' ? 0.75 : 1;
      if (td < 4000 && this.flareT <= 0) {
        this.flareT = 1.4;
        if (Math.random() < d.flare) game.combat.dropCountermeasures(e);
      }
    } else if (tgt) {
      this.state = 'engage';
      const rel = tgt.fm.pos.clone().sub(fm.pos), dist = rel.length(), los = rel.clone().divideScalar(dist);
      const closure = -tgt.fm.vel.clone().sub(fm.vel).dot(los);
      const ata = Math.acos(clamp(los.dot(f), -1, 1));
      const gun = e.arm.gun;
      if (dist < 1800 && gun) {                                                      // lead pursuit for the gun
        const tof = dist / (gun.v + V * 0.3);
        aim = tgt.fm.pos.clone().addScaledVector(tgt.fm.vel, tof).add(new THREE.Vector3(0, 4.9 * tof * tof, 0)).sub(fm.pos).normalize();
        inp.throttle = closure > 120 ? 0.55 : 1; inp.brake = closure > 200 && dist < 900 ? 1 : 0;
      } else if (dist < 4500 && closure > 160 && ata < 0.6) {                        // lag to avoid the overshoot
        aim = tgt.fm.pos.clone().addScaledVector(tgt.fm.vel, -1.5).sub(fm.pos).normalize();
      } else if (dist > 9000) {
        // BVR. After a radar shot, crank: hold the target ~48 deg off the nose (inside the radar gimbal, so the missile
        // keeps its datalink) while cutting the closure. Otherwise close on the target, climbing for missile energy.
        const gm = this.guiding;
        if (d.crank && gm && !gm.dead && !gm.lost && !gm.seekerActive) {
          this.state = 'crank';
          aim = new THREE.Vector3(los.x, 0, los.z).normalize().applyAxisAngle(up, this.beamSide * 48 * D2R);
          inp.ab = 0; inp.throttle = 1;
        } else {
          aim = tgt.fm.pos.clone().addScaledVector(tgt.fm.vel, Math.min(dist / 900, 6)).sub(fm.pos).normalize();
          const wantAlt = Math.max(tgt.fm.pos.y, 5500);
          aim.y = clamp(aim.y + (wantAlt - fm.pos.y) / 9000, -0.3, 0.35); aim.normalize();
          inp.ab = V < 320 ? 1 : 0;
        }
      } else {
        aim = tgt.fm.pos.clone().addScaledVector(tgt.fm.vel, Math.min(dist / 900, 3)).sub(fm.pos).normalize();
        inp.ab = V < 300 || dist > 6000 ? 1 : 0;
      }
      // weapons
      const leadDir = gun && tgt.fm.pos.clone().addScaledVector(tgt.fm.vel, dist / (gun.v + V * 0.3)).sub(fm.pos).normalize();
      const leadOff = gun ? Math.acos(clamp(leadDir.dot(f), -1, 1)) : 9;
      // tracking shot inside gun range, or a snapshot (wider tolerance) when very close
      this.fireGun = !!gun && ((dist < d.gunRange && leadOff < d.gunTol * D2R) || (dist < d.gunRange * 0.6 && leadOff < d.gunTol * 2.2 * D2R));
      this.pullForShot = !!gun && dist < 1600 && ata < 35 * D2R;
      // IR: seeker on the target inside its cone and range, held for a moment
      // IR shots inside the no-escape-ish zone: shorter when the target is not tail-on
      const tailOn = tgt.fm.axes().f.dot(los) > 0.3;
      const irMax = MISSILE.ir.rmax * (tailOn ? 0.62 : 0.45) * (0.8 + 0.2 * d.g);
      const irOk = e.arm.ir.n > 0 && dist < irMax && dist > 600 && ata < 18 * D2R && (d.allAspect || tailOn);
      this.irLock = irOk ? this.irLock + dt : 0;
      if (irOk && this.irLock > d.aiLock && this.cd.ir <= 0) { game.combat.fireMissile(e, 'ir', tgt); this.cd.ir = d.irCd * (0.8 + Math.random() * 0.4); }
      // radar shots need my own radar track (stealthy targets are seen late) and fly out to a share of the missile's Rmax
      const rspec = missileSpec('rdr', e.arm.rdr.name);
      const tracked = game.sensors ? game.sensors.tracks(e, tgt) : true;
      const busy = this.guiding && !this.guiding.dead && !this.guiding.lost && !this.guiding.seekerActive && this.guiding.target === tgt;
      // shot discipline: one long opening shot, then follow-ups only from closer in, and never into the notch from far out
      const shots = (this.shots ||= new Map()).get(tgt) || 0;
      // (bombers don't manoeuvre or notch: shoot them as soon as the missile can reach)
      const big = tgt.role === 'bomber';
      const shotR = rspec.rmax * d.bvrK * (shots === 0 || big ? 1 : 0.5);
      const tv = tgt.fm.vel.length(), hotCold = big ? 1 : tv > 50 ? Math.abs(tgt.fm.vel.dot(los)) / tv : 1;
      const rdrOk = e.arm.rdr.n > 0 && tracked && !busy && dist < shotR && dist > 4000 && ata < 30 * D2R && (hotCold > 0.45 || dist < 10000);
      if (rdrOk && this.cd.rdr <= 0) {
        const m = game.combat.fireMissile(e, 'rdr', tgt);
        if (m) { this.guiding = m; this.shots.set(tgt, shots + 1); if (rspec.sarh) e.radar.lock = tgt; }
        this.cd.rdr = d.rdrCd * (0.8 + Math.random() * 0.4);
      }
      // energy: below corner-ish speed, unload slightly and light the burner
      if (V < 190) { inp.ab = 1; aim = aim.clone().addScaledVector(up, -0.25).normalize(); }
    } else {
      this.state = 'patrol'; aim = f.clone(); aim.y = 0; aim.normalize(); inp.throttle = 0.8; this.fireGun = false;
    }
    // ---------------- terrain + map edge safety
    const ahead = fm.pos.clone().addScaledVector(fm.vel, 5);
    const gnd = Math.max(game.env.ground(ahead.x, ahead.z), game.env.ground(fm.pos.x, fm.pos.z));
    const agl = Math.min(fm.pos.y, ahead.y) - gnd;
    const floor = 700 + Math.max(0, -fm.vel.y) * 4;                       // more margin when diving
    if (agl < floor) {
      aim = aim.clone(); aim.y = Math.max(aim.y, 0.3 + (floor - agl) / floor); aim.normalize();
      this.fireGun = this.fireGun && agl > 300; this.pullForShot = true;     // full-G recovery
    }
    const half = game.world.size * 0.42;
    if (Math.abs(fm.pos.x) > half || Math.abs(fm.pos.z) > half) aim = aim.clone().lerp(new THREE.Vector3(-fm.pos.x, 0, -fm.pos.z).normalize(), 0.6).normalize();
    // ---------------- reaction time + aim noise: re-plan the "want" direction periodically, slew toward it
    if (this.plan <= 0) {
      this.plan = d.react * (0.7 + Math.random() * 0.6);
      const n = d.noise * D2R;
      this.noise.set((Math.random() - 0.5) * 2 * n, (Math.random() - 0.5) * 2 * n, (Math.random() - 0.5) * 2 * n);
    }
    this.want.copy(aim).add(this.noise).normalize();
    this.aim.lerp(this.want, 1 - Math.exp(-dt * 14)).normalize();          // skill lives in the noise, not in slew lag
    (this.stateT ||= {})[this.state] = (this.stateT[this.state] || 0) + dt;      // diagnostics (balance sims)
    const c = instruct(fm, this.aim);
    const gk = this.state === 'engage' && this.pullForShot ? d.g + (1 - d.g) * 0.6 : this.state === 'defend' ? Math.min(1, d.g + 0.1) : d.g;
    inp.pitch = clamp(c.pitch, -1, 1) * (c.pitch > 0 ? gk : 1);
    inp.roll = c.roll; inp.yaw = c.yaw;
    return inp;
  }
}
