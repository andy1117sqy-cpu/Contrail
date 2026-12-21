// Flight model (validated aero in src/aero.js) + ground handling + demo autopilot.
// three.js body axes: right +X, up +Y, forward -Z. Body rates: q = pitch (nose up), p = roll (right wing down), r = yaw (nose right).
import * as THREE from 'three';
import * as A from './aero.js';

const G = A.G, D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const Y = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0);

export class FlightModel {
  constructor(man, { stores = true } = {}) {
    this.man = man;
    this.P = A.params(man, stores);
    const P = this.P;
    this.m = P.m; this.S = P.S; this.gmax = P.gmax; this.aoaMax = P.aoaMax; this.rollMax = P.roll; this.tvc = P.tvc;
    this.wheels = (man.anchors.wheels || []).map(w => ({ ...w, v: new THREE.Vector3().fromArray(w.pos) }));
    this.gearH = -(man.anchors.ground_y ?? -1.7);                  // CG height above the ground, gear down
    const mains = this.wheels.filter(w => !w.nose);
    this.mainAft = mains.length ? mains[0].v.z : 1.0;               // mains this far aft of the CG (m)
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(0, 0, -220);
    this.quat = new THREE.Quaternion();
    this.rate = new THREE.Vector3();                                // (q, p, r) rad/s
    this.onGround = false; this.crashed = null; this.gearT = 0;
    this.g = { psi: 0, theta: 0, u: 0 };                            // ground-run state
    this.out = { alpha: 0, beta: 0, nz: 1, mach: 0, V: 0, qd: 0, thrust: 0, agl: 1e9, stall: false, sink: 0 };
    this._f = new THREE.Vector3(); this._u = new THREE.Vector3(); this._r = new THREE.Vector3();
  }

  reset(pos, headingRad, speed) {
    this.pos.copy(pos);
    this.quat.setFromAxisAngle(Y, -headingRad);
    this.vel.set(0, 0, -speed).applyQuaternion(this.quat);
    this.rate.set(0, 0, 0); this.onGround = false; this.crashed = null;
  }
  // parked on a runway at ground height h
  resetGround(x, z, h, headingRad) {
    this.onGround = true; this.crashed = null; this.gearT = 1;
    this.g = { psi: headingRad, theta: 0, u: 0 };
    this.pos.set(x, h + this.gearH, z);
    this.vel.set(0, 0, 0); this.rate.set(0, 0, 0);
    this.groundQuat();
  }
  groundQuat() {
    this.quat.setFromAxisAngle(Y, -this.g.psi).multiply(new THREE.Quaternion().setFromAxisAngle(XA, this.g.theta));
  }

  axes() {
    this._f.set(0, 0, -1).applyQuaternion(this.quat);
    this._u.set(0, 1, 0).applyQuaternion(this.quat);
    this._r.set(1, 0, 0).applyQuaternion(this.quat);
    return { f: this._f, u: this._u, r: this._r };
  }
  attitude() {
    const { f, u, r } = this.axes();
    return { bank: Math.atan2(-r.y, u.y), pitch: Math.asin(clamp(f.y, -1, 1)), heading: Math.atan2(f.x, -f.z) };
  }

  // env: { ground(x,z) -> terrain height, water: number|null }
  step(dt, inp, env) {
    if (this.crashed) return this.out;
    this.gearT = inp.gearT ?? this.gearT;
    if (this.onGround) return this.groundStep(dt, inp, env);
    return this.airStep(dt, inp, env);
  }

  aeroForces(alpha, beta, V, vhat, f, u, r, inp) {
    const P = this.P, { rho, a } = A.atm(this.pos.y), M = V / a, qd = 0.5 * rho * V * V, qS = qd * P.S;
    const flap = clamp(inp.flap || 0, 0, 1);
    const cl = A.CL(P, alpha, flap);
    const cd = A.CD(P, M, cl, alpha, 0.07 * (inp.brake || 0) + 0.025 * this.gearT + 0.02 * flap);
    const T = A.thrust(P, this.pos.y, M, inp.throttle, inp.ab);
    return { M, qd, qS, cl, cd, T };
  }

  airStep(dt, inp, env) {
    const P = this.P, { f, u, r } = this.axes();
    const V = Math.max(this.vel.length(), 1);
    const vhat = this.vel.clone().divideScalar(V);
    const alpha = Math.atan2(-this.vel.dot(u), this.vel.dot(f));
    const beta = Math.asin(clamp(this.vel.dot(r) / V, -1, 1));
    const { M, qd, qS, cl, cd, T } = this.aeroForces(alpha, beta, V, vhat, f, u, r, inp);
    const liftDir = new THREE.Vector3().crossVectors(r, vhat).normalize();
    const F = new THREE.Vector3()
      .addScaledVector(liftDir, qS * cl).addScaledVector(vhat, -qS * cd).addScaledVector(r, -qS * 0.6 * beta).addScaledVector(f, T);
    const aero = F.clone();
    F.y -= this.m * G;
    const acc = F.divideScalar(this.m);
    this.vel.addScaledVector(acc, dt);
    this.pos.addScaledVector(this.vel, dt);
    // ---- fly-by-wire: AoA command with G / AoA limits, roll-rate command, sideslip null
    const authority = clamp(qd / 14000, this.tvc ? 0.6 : 0.1, 1);
    const cosg = Math.sqrt(Math.max(0, 1 - vhat.y * vhat.y));
    const qSa = Math.max(qS * P.clA, 1);
    const a1g = clamp(this.m * G * cosg * Math.max(u.y, 0.2) / qSa, -0.05, this.aoaMax);
    const aG = (this.gmax * this.m * G) / qSa;
    const aLim = this.tvc ? this.aoaMax : Math.min(this.aoaMax, P.aStall * 1.05);
    const aMax = Math.min(aLim, Math.max(aG, a1g + 0.02));
    const aMin = Math.max(-12 * D2R, -(3 * this.m * G) / qSa);
    const st = inp.pitch;
    const aT = st >= 0 ? a1g + st * (aMax - a1g) : a1g + (-st) * (aMin - a1g);
    const aPerp = acc.clone().addScaledVector(vhat, -acc.dot(vhat)).dot(liftDir);
    const qCmd = clamp(aPerp / V + 3.4 * authority * (aT - alpha), -1.3, 1.3);
    const rollAuth = clamp(qd / 9000, 0.2, 1) * (1 - 0.55 * smooth(15 * D2R, 40 * D2R, alpha));
    const pCmd = inp.roll * this.rollMax * rollAuth;
    const rCmd = inp.yaw * 0.4 * clamp(qd / 9000, 0.3, 1) + 2.2 * beta;
    const k = (tau) => Math.min(1, dt / tau);
    this.rate.x += (qCmd - this.rate.x) * k(0.12);
    this.rate.y += (pCmd - this.rate.y) * k(0.11);
    this.rate.z += (rCmd - this.rate.z) * k(0.25);
    const w = new THREE.Vector3(this.rate.x, -this.rate.z, -this.rate.y);
    const ang = w.length() * dt;
    if (ang > 1e-9) this.quat.multiply(new THREE.Quaternion().setFromAxisAngle(w.normalize(), ang)).normalize();
    // ---- outputs
    const o = this.out;
    o.alpha = alpha; o.beta = beta; o.mach = M; o.V = V; o.qd = qd; o.thrust = T; o.cl = cl;
    o.nz = aero.dot(u) / (this.m * G);
    o.stall = Math.abs(alpha) > P.aStall * 0.95 && !this.tvc || V < A.stallSpeed(P, this.pos.y, inp.flap || 0) * 1.02;
    o.sink = -this.vel.y;
    // ---- contact
    if (env) this.contact(env, inp);
    return o;
  }

  lowestWheel(env) {
    let best = 1e9;
    for (const w of this.wheels) {
      const p = w.v.clone().applyQuaternion(this.quat).add(this.pos);
      best = Math.min(best, p.y - env.ground(p.x, p.z));
    }
    return best;
  }

  contact(env, inp) {
    const h = env.ground(this.pos.x, this.pos.z);
    this.out.agl = this.pos.y - this.gearH - h;
    const water = env.water !== null && env.water !== undefined && env.terrain(this.pos.x, this.pos.z) < env.water;
    const att = this.attitude();
    // gear contact -> touchdown or gear collapse
    if (this.gearT > 0.97 && !water && this.wheels.length && this.lowestWheel(env) < 0) {
      const sink = -this.vel.y;
      if (sink < 4.6 && Math.abs(att.bank) < 14 * D2R && att.pitch > -4 * D2R && att.pitch < 17 * D2R) {
        const hv = new THREE.Vector3(this.vel.x, 0, this.vel.z);
        this.onGround = true;
        this.g = { psi: att.heading, theta: Math.max(0, att.pitch), u: hv.length() };
        this.rate.set(0, 0, 0);
        this.out.touchdown = { sink, t: performance.now() };
        return;
      }
      return this.crash(sink > 4.6 ? 'Hard landing — gear collapsed' : 'Landing attitude out of limits');
    }
    // airframe contact (belly, wing, water)
    const clear = this.pos.y - h - (this.gearT > 0.97 ? this.gearH * 0.6 : this.gearH * 0.55);
    if (clear < 0) this.crash(water ? 'Splashed into the sea' : 'Impacted terrain');
  }

  crash(reason) { this.crashed = reason; this.vel.set(0, 0, 0); this.rate.set(0, 0, 0); }

  groundStep(dt, inp, env) {
    const P = this.P, g = this.g;
    const h = env.ground(this.pos.x, this.pos.z);
    const { rho, a } = A.atm(h), V = Math.abs(g.u), M = V / a;
    const alpha = g.theta;
    const flap = clamp(inp.flap || 0, 0, 1);
    const qd = 0.5 * rho * V * V, qS = qd * P.S;
    const cl = A.CL(P, alpha, flap), cd = A.CD(P, M, cl, alpha, 0.07 * (inp.brake || 0) + 0.025 + 0.02 * flap);
    const L = qS * cl, D = qS * cd, W = this.m * G;
    const T = A.thrust(P, h, M, inp.throttle, inp.ab);
    const N = Math.max(0, W - L);
    const mu = 0.02 + 0.5 * clamp(inp.wheelBrake || 0, 0, 1);
    let du = (T - D) / this.m;
    const fr = mu * N / this.m;
    du -= Math.sign(g.u || du) * fr;
    if (Math.abs(g.u) < 0.3 && Math.abs(T - D) < mu * N) { g.u = 0; du = 0; }   // static friction holds it
    g.u = Math.max(-3, g.u + du * dt);
    // nose-wheel steering (strong when slow) + rudder (fast)
    const steer = (inp.yaw || 0) + 0.35 * (inp.roll || 0);
    g.psi += steer * (V < 25 ? 0.45 * Math.min(1, V / 3) : 0.45 * 25 / V + 0.02) * dt * Math.sign(g.u || 1);
    // rotation about the main gear
    const vs = A.stallSpeed(P, h, flap);
    const tmax = 14 * D2R;
    if (inp.pitch > 0.05 && V > vs * 0.72) g.theta = Math.min(tmax, g.theta + inp.pitch * 8 * D2R * dt);
    else g.theta = Math.max(0, g.theta - 3.5 * D2R * dt);
    const fwd = new THREE.Vector3(Math.sin(g.psi), 0, -Math.cos(g.psi));
    this.pos.addScaledVector(fwd, g.u * dt);
    const hNew = env.ground(this.pos.x, this.pos.z);
    this.pos.y = hNew + this.gearH * Math.cos(g.theta) + this.mainAft * Math.sin(g.theta);
    this.vel.copy(fwd).multiplyScalar(g.u);
    this.groundQuat();
    const o = this.out;
    o.alpha = alpha; o.beta = 0; o.mach = M; o.V = V; o.qd = qd; o.thrust = T; o.nz = 1; o.stall = false; o.sink = 0; o.cl = cl;
    o.agl = 0;
    // off a cliff or into water while rolling
    if (env.water !== null && env.water !== undefined && env.terrain(this.pos.x, this.pos.z) < env.water) return this.crash('Ran into the sea'), o;
    // liftoff
    if (L > W * 1.02 && g.u > 0) {
      this.onGround = false;
      this.vel.copy(fwd).multiplyScalar(g.u); this.vel.y = 0.5;
      this.out.liftoff = performance.now();
    }
    return o;
  }
}

// ------------------------------------------------------------------ demo autopilot: an airshow routine (showcase)
export const ROUTINE = ['level', 'aileron roll', 'level', 'loop', 'level', 'break turn', 'level', 'immelmann', 'level',
                        'split-s', 'level', 'barrel roll'];

export class Autopilot {
  constructor(fm, opts) {
    this.fm = fm; this.o = opts;            // { cruiseAlt, center: Vector3, radius, ground(x,z) }
    this.i = 0; this.t = 0; this.acc = 0; this.phase = 0;
    this.name = ROUTINE[0];
  }
  state() {
    const { f, u, r } = this.fm.axes();
    return { bank: Math.atan2(-r.y, u.y), pitch: Math.asin(clamp(f.y, -1, 1)), heading: Math.atan2(f.x, -f.z), f, u, r };
  }
  next() { this.i = (this.i + 1) % ROUTINE.length; this.name = ROUTINE[this.i]; this.t = 0; this.acc = 0; this.phase = 0; }
  skip() { this.next(); }

  update(dt) {
    const fm = this.fm, s = this.state(), o = fm.out, V = Math.max(o.V, 1);
    const inp = { pitch: 0, roll: 0, yaw: 0, throttle: 0.85, ab: 0, brake: 0 };
    this.t += dt;
    const holdBank = (b) => clamp((wrap(b - s.bank)) * 2.2 - fm.rate.y * 0.25, -1, 1);
    const speedHold = (vt) => { inp.throttle = clamp(0.7 + (vt - V) * 0.03, 0.3, 1); inp.ab = V < vt - 25 ? 1 : 0; };
    const agl = fm.pos.y - this.o.ground(fm.pos.x, fm.pos.z);
    switch (this.name) {
      case 'level': {
        const dx = this.o.center.x - fm.pos.x, dz = this.o.center.z - fm.pos.z;
        const far = Math.hypot(dx, dz) > this.o.radius;
        const hd = Math.atan2(dx, -dz);
        const bankT = far ? clamp(wrap(hd - s.heading) * 1.4, -1.0, 1.0) : 0;
        inp.roll = holdBank(bankT);
        const vs = clamp((this.o.cruiseAlt - fm.pos.y) * 0.06, -45, 60);
        inp.pitch = clamp((vs - fm.vel.y) * 0.03 + (1 / Math.max(Math.cos(s.bank), 0.4) - 1) * 0.35, -0.6, 0.8);
        speedHold(250);
        const settled = Math.abs(this.o.cruiseAlt - fm.pos.y) < 350 && V > 225 && !far && Math.abs(s.bank) < 0.15;
        if ((this.t > 3.5 && settled) || this.t > 16) this.next();
        break;
      }
      case 'aileron roll': {
        inp.roll = 1; inp.pitch = 0.12; speedHold(260);
        this.acc += fm.rate.y * dt;
        if (this.acc > 2 * Math.PI - 0.25) this.next();
        break;
      }
      case 'barrel roll': {
        inp.pitch = 0.42; inp.roll = 0.38; speedHold(260);
        this.acc += fm.rate.y * dt;
        if (this.acc > 2 * Math.PI - 0.2 || this.t > 14) this.next();
        break;
      }
      case 'loop': {
        if (this.phase === 0) { speedHold(300); inp.roll = holdBank(0); inp.pitch = 0.05; if (V > 285 || this.t > 8) { this.phase = 1; this.acc = 0; } break; }
        inp.ab = 1; inp.throttle = 1; inp.pitch = 0.8; inp.roll = clamp(-fm.rate.y * 0.3, -0.2, 0.2);
        this.acc += fm.rate.x * dt;
        if (this.acc > 2 * Math.PI - 0.3 || this.t > 30) this.next();
        break;
      }
      case 'immelmann': {
        if (this.phase === 0) { speedHold(300); inp.roll = holdBank(0); if (V > 285 || this.t > 8) { this.phase = 1; this.acc = 0; } break; }
        if (this.phase === 1) {
          inp.ab = 1; inp.throttle = 1; inp.pitch = 0.85;
          this.acc += fm.rate.x * dt;
          if (this.acc > Math.PI - 0.15) this.phase = 2;
          break;
        }
        inp.throttle = 1; inp.roll = 1; inp.pitch = 0.05;
        if (Math.abs(s.bank) < 0.25 && s.u.y > 0) this.next();
        if (this.t > 30) this.next();
        break;
      }
      case 'split-s': {
        if (agl < 3200 && this.phase < 2) { this.next(); break; }
        if (this.phase === 0) { inp.throttle = 0.5; inp.roll = 1; if (Math.abs(s.bank) > 2.9) { this.phase = 1; this.acc = 0; } break; }
        if (this.phase === 1) {
          inp.throttle = 0.6; inp.brake = 0.6; inp.pitch = 0.9; inp.roll = clamp(-fm.rate.y * 0.3, -0.2, 0.2);
          this.acc += fm.rate.x * dt;
          if (this.acc > Math.PI - 0.25 || (s.pitch > -0.05 && this.acc > 2.0)) this.next();
        }
        if (this.t > 25) this.next();
        break;
      }
      case 'break turn': {
        const dir = (this.i % 4 < 2) ? 1 : -1;
        inp.roll = holdBank(dir * 80 * D2R);
        inp.pitch = Math.abs(s.bank) > 60 * D2R ? 1 : 0.2;
        inp.ab = 1; inp.throttle = 1;
        if (this.t > 7.5) this.next();
        break;
      }
    }
    if (agl < 700 && fm.vel.y < 0) { inp.roll = holdBank(0); inp.pitch = Math.abs(s.bank) < 0.6 ? 1 : 0.2; inp.ab = 1; inp.brake = 0; }
    return inp;
  }
}
