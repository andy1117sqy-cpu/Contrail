// Player input: mouse-aim instructor (default), keyboard axes (override per axis), gamepad.
import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const D2R = Math.PI / 180;

export const BINDINGS = [
  ['Mouse', 'Aim: the jet flies toward the reticle'], ['W / S', 'Pitch down / up'], ['A / D', 'Roll left / right'],
  ['Q / E', 'Yaw left / right'], ['Shift / Ctrl', 'Throttle up / down (above 100% = afterburner)'],
  ['1 … 0', 'Throttle 10 … 100%'], ['Left mouse', 'Gun'], ['Right mouse', 'Fire missile'], ['R', 'Select IR / radar missile'],
  ['T', 'Radar: lock / cycle contacts in the ±60° scan cone'], ['X', 'Flares + chaff'], ['G', 'Landing gear'], ['F', 'Flaps (up / half / full)'], ['B', 'Speedbrake'],
  ['Space', 'Wheel brakes'], ['V', 'Camera: chase / cockpit / orbit / flyby'], ['C (hold)', 'Free look'], ['P', 'Altitude + heading hold (mouse looks around)'], ['Enter', 'Respawn'],
  ['M', 'Mouse aim on / off'], ['U', 'HUD: full / minimal / off'], ['H', 'Help'], ['Esc', 'Pause'],
];

export class Controls {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouseAim = true; this.sens = 0.0022; this.invert = false;
    this.aimYaw = 0; this.aimPitch = 0;            // world-space aim direction (heading, elevation)
    this.lookYaw = 0; this.lookPitch = 0;          // free-look offsets
    this.throttle = 0.0; this.flap = 0; this.brake = 0; this.gear = 1;
    this.axes = { pitch: 0, roll: 0, yaw: 0 };
    this.events = [];
    this.locked = false;
    addEventListener('keydown', e => {
      if (e.repeat) { if (!['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'].includes(e.code)) return; }
      this.keys.add(e.code);
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Control')) e.preventDefault();
      const ev = { KeyG: 'gear', KeyF: 'flap', KeyB: 'brake', KeyV: 'camera', Enter: 'respawn', NumpadEnter: 'respawn', KeyH: 'help',
                   Escape: 'pause', KeyM: 'mouseaim', KeyR: 'weapon', KeyT: 'target', KeyX: 'flares', KeyU: 'hud', KeyP: 'hold' }[e.code];
      if (ev && !e.repeat) this.fire(ev);
      if (/^Digit\d$/.test(e.code) && !e.repeat) { const d = +e.code.slice(5); this.throttle = (d === 0 ? 10 : d) / 10; }
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('click', () => { if (!this.locked && this.wantLock) canvas.requestPointerLock?.(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    addEventListener('mousemove', e => {
      if (!this.locked) return;
      const dx = e.movementX * this.sens, dy = e.movementY * this.sens * (this.invert ? -1 : 1);
      if (this.keys.has('KeyC') || this.cockpitLook || this.hold) { this.lookYaw += dx; this.lookPitch = clamp(this.lookPitch - dy, -1.3, 1.3); return; }
      this.aimYaw += dx; this.aimPitch = clamp(this.aimPitch - dy, -1.45, 1.45);
    });
    addEventListener('mousedown', e => { if (!this.locked) return; if (e.button === 0) this.trigger = true; if (e.button === 2) this.fire('missile'); });
    addEventListener('mouseup', e => { if (e.button === 0) this.trigger = false; });
    addEventListener('contextmenu', e => e.preventDefault());
  }

  fire(ev) {
    if (ev === 'gear') this.gear = this.gear ? 0 : 1;
    if (ev === 'flap') this.flap = this.flap >= 1 ? 0 : this.flap + 0.5;
    if (ev === 'brake') this.brake = this.brake ? 0 : 1;
    if (ev === 'mouseaim') this.mouseAim = !this.mouseAim;
    this.events.push(ev);
  }
  take() { const e = this.events; this.events = []; return e; }

  aimDir(out = new THREE.Vector3()) {
    const cp = Math.cos(this.aimPitch);
    return out.set(Math.sin(this.aimYaw) * cp, Math.sin(this.aimPitch), -Math.cos(this.aimYaw) * cp);
  }
  syncAimToNose(fm) {
    const a = fm.attitude(); this.aimYaw = a.heading; this.aimPitch = a.pitch;
  }

  // ------------------------------------------------------------------ per-frame
  update(dt, fm) {
    const k = this.keys;
    // throttle
    if (k.has('ShiftLeft') || k.has('ShiftRight')) this.throttle = Math.min(1.2, this.throttle + dt * 0.45);
    if (k.has('ControlLeft') || k.has('ControlRight')) this.throttle = Math.max(0, this.throttle - dt * 0.45);
    if (!k.has('KeyC') && !this.hold) { this.lookYaw *= Math.exp(-dt * 6); this.lookPitch *= Math.exp(-dt * 6); }
    const kp = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0);
    const kr = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const ky = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    if (this.hold && (kp || kr || ky)) { this.hold = null; this.events.push('holdoff'); this.syncAimToNose(fm); }
    // instructor: altitude / heading hold, else mouse aim
    let ins = { pitch: 0, roll: 0, yaw: 0 };
    if (this.hold) {
      const h = this.hold;
      // climb over rising terrain: raise the held altitude above what lies ahead, and climb steeply when it is close
      const ga = this.groundAhead ? this.groundAhead(fm) : -1e9;
      h.alt = Math.max(h.alt, ga + 450);
      const urgent = ga + 300 > fm.pos.y, wall = this.groundNear ? this.groundNear(fm) + 150 > fm.pos.y : false;
      const dir = new THREE.Vector3(Math.sin(h.hdg), clamp((h.alt - fm.pos.y) / 1200 - fm.vel.y / 150, -0.2, wall ? 1.6 : urgent ? 0.7 : 0.3), -Math.cos(h.hdg)).normalize();
      ins = instruct(fm, dir); this.aimYaw = h.hdg; this.aimPitch = Math.asin(dir.y);
    } else if (this.mouseAim) ins = this.instruct(fm);
    else this.syncAimToNose(fm);
    // keyboard axes override
    const ramp = (cur, tgt) => cur + clamp(tgt - cur, -dt * 5, dt * 5);
    this.axes.pitch = kp ? ramp(this.axes.pitch, kp) : ins.pitch;
    this.axes.roll = kr ? ramp(this.axes.roll, kr) : ins.roll;
    this.axes.yaw = ky ? ramp(this.axes.yaw, ky) : ins.yaw;
    if ((kp || kr) && this.mouseAim) this.keyHold = 0.6;              // let the keys win; re-aim at the nose afterwards
    if (this.keyHold > 0) { this.keyHold -= dt; if (this.keyHold <= 0 || kp || kr) this.syncAimToNose(fm); }
    // gamepad
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (gp) {
      const dz = (v) => Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88;
      const gx = dz(gp.axes[0] || 0), gy = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0);
      if (gx || gy) { this.axes.roll = gx; this.axes.pitch = gy; this.syncAimToNose(fm); if (this.hold) { this.hold = null; this.events.push('holdoff'); } }
      const yb = (gp.buttons[5]?.value || 0) - (gp.buttons[4]?.value || 0);
      if (yb || rx) this.axes.yaw = yb || rx;
      const tu = gp.buttons[7]?.value || 0, td = gp.buttons[6]?.value || 0;
      this.throttle = clamp(this.throttle + (tu - td) * dt * 0.5, 0, 1.2);
      this.gpPrev = this.gpPrev || [];
      const press = (i) => gp.buttons[i]?.pressed && !this.gpPrev[i];
      if (press(2)) this.fire('flares'); if (press(1)) this.fire('missile'); if (press(3)) this.fire('camera');
      if (press(8)) this.fire('gear'); if (press(9)) this.fire('pause'); if (press(12)) this.fire('target'); if (press(13)) this.fire('weapon');
      this.gpWheel = gp.buttons[0]?.pressed; this.gpTrigger = gp.buttons[0]?.pressed;
      this.gpPrev = gp.buttons.map(b => b.pressed);
    }
    return {
      pitch: clamp(this.axes.pitch, -1, 1), roll: clamp(this.axes.roll, -1, 1), yaw: clamp(this.axes.yaw, -1, 1),
      throttle: Math.min(this.throttle, 1), ab: clamp((this.throttle - 1) / 0.2, 0, 1),
      brake: this.brake, flap: this.flap, wheelBrake: (k.has('Space') || this.gpWheel) ? 1 : 0, gear: this.gear,
      gun: !!(this.trigger || this.gpTrigger),
    };
  }

  instruct(fm) { return instruct(fm, this.aimDir()); }
}

// Mouse-aim "instructor" (also flies the AI): bank the lift vector onto the target direction and pull;
// fine-align with pitch / yaw near the nose.
export function instruct(fm, aimDir) {
  {
    const t = aimDir.clone().applyQuaternion(fm.quat.clone().invert());       // target in body axes
    const fwd = -t.z;
    const off = Math.acos(clamp(fwd, -1, 1));
    const pitchErr = Math.atan2(t.y, -t.z), yawErr = Math.atan2(t.x, -t.z);
    const rollErr = Math.atan2(t.x, t.y);
    const att = fm.attitude();
    if (fm.onGround) {
      return { pitch: clamp(pitchErr * 4, -1, 1), roll: 0, yaw: clamp(yawErr * 3, -1, 1) };
    }
    const w = smooth(2.5 * D2R, 10 * D2R, off);
    // far off the nose: roll so the target is "above" the canopy, then pull
    const rollFar = clamp(rollErr * 2.2 - fm.rate.y * 0.15, -1, 1);
    const pullFar = clamp(off * 2.0, 0, 1) * smooth(0.2, 0.9, Math.cos(rollErr));
    // near the nose: wings toward a coordinated bank, pitch and rudder on the error (with rate damping)
    const bankT = clamp(yawErr * 10, -0.9, 0.9);
    const rollNear = clamp((bankT - att.bank) * 2.2 - fm.rate.y * 0.2, -1, 1);
    const pitchNear = clamp(pitchErr * 12 - fm.rate.x * 0.6 + Math.max(0, 1 / Math.max(Math.cos(att.bank), 0.5) - 1) * 0.3, -1, 1);
    return {
      roll: rollFar * w + rollNear * (1 - w),
      pitch: pullFar * w + pitchNear * (1 - w),
      yaw: clamp(yawErr * 10 - fm.rate.z * 0.5, -1, 1) * (1 - w) * 0.8,
    };
  }
}
