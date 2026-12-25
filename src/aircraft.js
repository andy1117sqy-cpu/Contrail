// Jet: a loaded Blender fighter (models/<id>.glb + .json manifest) with its control-surface mixer and effects.
// Every movable part's local X axis is its hinge (see blender/ac_lib.py for the sense conventions).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyPaint } from './paint.js';
import { LIVERY } from './liveries.js';

const loader = new GLTFLoader();
const cache = new Map();
const X = new THREE.Vector3(1, 0, 0);
const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const ROSTER = ['f22', 'f16', 'f15', 'f18', 'f35', 'su27', 'j20'];

async function fetchJet(id) {
  if (!cache.has(id)) {
    cache.set(id, Promise.all([loader.loadAsync(`models/${id}.glb`), fetch(`models/${id}.json`).then(r => r.json())]));
  }
  return cache.get(id);
}
export async function loadManifest(id) { return (await fetchJet(id))[1]; }

export async function loadJet(id, opts = {}) {
  const [gltf, man] = await fetchJet(id);
  return new Jet(gltf.scene.clone(true), man, opts);
}

// rate limits (deg/s) per role, so surfaces move like hydraulic actuators instead of snapping
const RATE = { stab: 60, canard: 60, aileron: 80, flaperon: 70, flap: 25, lef: 30, rudder: 70, nozzle: 45, speedbrake: 45,
               gear: 40, door: 120 };

export class Jet {
  constructor(scene, man, opts = {}) {
    this.man = man;
    this.scheme = (opts.livery && LIVERY[opts.livery]?.scheme) || man.paint;
    this.group = new THREE.Group();
    this.group.name = 'jet-' + man.id;
    this.group.add(scene);
    this.root = scene.getObjectByName(man.id) || scene;
    this.rootInv = new THREE.Matrix4();
    this.parts = [];
    for (const p of man.parts) {
      const o = scene.getObjectByName(p.node);
      if (!o) continue;
      this.parts.push({ ...p, obj: o, base: o.quaternion.clone(), baseScale: o.scale.clone(), angle: 0 });
    }
    this.gearParts = this.parts.filter(p => p.role === 'gear');
    this.weapons = (man.weapons || []).map(w => scene.getObjectByName(w.node)).filter(Boolean);
    // materials: clone per instance, upgrade by name
    const mats = new Map();
    this.glow = []; this.lights = [];
    scene.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      const m0 = o.material;
      if (!mats.has(m0)) {
        const m = m0.clone();
        const n = m0.name || '';
        if (n === 'paint' && this.scheme) applyPaint(m, this.scheme, this);
        if (n === 'paint' || n === 'paint_dark' || n === 'paint_accent') {
          m.envMapIntensity = 1.28; m.roughness = Math.min(m.roughness ?? 0.55, 0.46); m.metalness = Math.max(m.metalness ?? 0.08, 0.12);
        }
        if (n === 'canopy' || n === 'hud') {
          m.transparent = true; m.depthWrite = false; m.envMapIntensity = 1.6; m.roughness = 0.04;
          m.opacity = n === 'canopy' ? Math.max(0.22, m.opacity) : 0.06;
          if (n === 'hud') { m.emissiveIntensity = 0; m.color.set(0x335544); }
        }
        if (n === 'glow_ab') { m.emissiveIntensity = 0.45; this.glow.push(m); }
        if (n.startsWith('light_')) { m.emissiveIntensity = 4; this.lights.push(m); }
        if (n === 'nozzle_hot' || n === 'nozzle') { m.metalness = 0.85; m.roughness = 0.38; }
        mats.set(m0, m);
      }
      o.material = mats.get(m0);
      if (o.material.transparent) { o.castShadow = false; o.renderOrder = 2; }
    });
    // controls (inputs) and smoothed actuator state
    this.ctl = { pitch: 0, roll: 0, yaw: 0, throttle: 0.6, ab: 0, aoa: 4, brake: 0, flap: 0, gear: 1 };
    this.gearT = 1; this.doorT = 1;
    this.flames = [];
    this.buildFlames();
    this.time = 0;
  }

  get id() { return this.man.id; }

  buildFlames() {
    for (const ex of this.man.anchors.exhaust || []) {
      const nozzle = this.group.getObjectByName(ex.node);
      if (!nozzle) continue;
      const fl = makeFlame(ex.r);
      fl.position.fromArray(ex.local);
      nozzle.add(fl);
      this.flames.push(fl);
    }
  }

  setLoadout(on) { for (const w of this.weapons) w.visible = on; }

  // ------------------------------------------------------------------ mixer: inputs -> surface angles (deg)
  target(p) {
    const c = this.ctl, [lo, hi] = p.lim;
    const sc = s => (s >= 0 ? s * hi : -s * lo);           // signed command -> angle inside the asymmetric limits
    const rs = p.side === 'R' ? -1 : p.side === 'L' ? 1 : 0;  // right roll: right TE up, left TE down
    switch (p.role) {
      case 'stab': return sc(clamp(-c.pitch * 0.9 + rs * c.roll * 0.45, -1, 1));
      case 'canard': return sc(clamp(c.pitch * 0.8 - c.aoa / 60, -1, 1));
      case 'aileron': return sc(clamp(rs * c.roll, -1, 1));
      case 'flaperon': return sc(clamp(rs * c.roll * 0.85 + c.flap * 0.7, -1, 1));
      case 'flap': return sc(clamp(c.flap, -1, 1));
      case 'lef': return clamp(c.aoa * 1.15 - 2 + c.flap * 12, lo, hi);
      case 'rudder': return sc(clamp(c.yaw, -1, 1));
      case 'nozzle': return hi > 0 ? sc(clamp(-c.pitch, -1, 1)) : 0;
      case 'speedbrake': return (Math.abs(lo) > Math.abs(hi) ? lo : hi) * c.brake;
      case 'gear': return (1 - this.gearT) * hi;
      case 'door': return this.doorT * hi;
    }
    return 0;
  }

  update(dt) {
    this.time += dt;
    const c = this.ctl;
    // gear sequence: doors open, legs travel, doors stay open while down
    const gTarget = c.gear ? 1 : 0;
    if (gTarget === 1) {
      this.doorT = Math.min(1, this.doorT + dt * 1.6);
      if (this.doorT > 0.9) this.gearT = Math.min(1, this.gearT + dt * 0.33);
    } else {
      this.gearT = Math.max(0, this.gearT - dt * 0.33);
      if (this.gearT < 0.02) this.doorT = Math.max(0, this.doorT - dt * 1.6);
    }
    for (const p of this.gearParts) p.obj.visible = this.gearT > 0.03 || this.doorT > 0.05;
    for (const p of this.parts) {
      const tgt = this.target(p);
      const r = (RATE[p.role] || 60) * dt;
      p.angle += clamp(tgt - p.angle, -r, r);
      if (p.role === 'gear') p.angle = this.target(p);
      if (p.role === 'door') p.angle = this.target(p);
      p.obj.quaternion.copy(p.base).multiply(new THREE.Quaternion().setFromAxisAngle(X, p.angle * D2R));
      if (p.role === 'nozzle') {           // nozzle petals open in afterburner
        const k = 1 + 0.10 * c.ab - 0.04 * (1 - c.throttle);
        p.obj.scale.set(p.baseScale.x * k, p.baseScale.y * k, p.baseScale.z);
      }
    }
    // afterburner glow + flame
    const heat = clamp(c.throttle * 0.35 + c.ab * 0.9, 0, 1.3);
    for (const m of this.glow) m.emissiveIntensity = 0.2 + heat * 8.5;
    for (const f of this.flames) {
      f.material.uniforms.uAB.value += (c.ab - f.material.uniforms.uAB.value) * Math.min(1, dt * 6);
      f.material.uniforms.uThr.value = c.throttle;
      f.material.uniforms.uTime.value = this.time;
      const a = f.material.uniforms.uAB.value;
      f.scale.z = f.userData.r * (2.6 + 12.5 * a + 1.8 * c.throttle) * (1 + 0.05 * Math.sin(this.time * 47));
      f.visible = a > 0.02 || c.throttle > 0.7;
    }
    const strobe = (this.time % 1.4) < 0.08;
    for (const m of this.lights) m.emissiveIntensity = m.name === 'light_white' ? (strobe ? 30 : 0.5) : 4;
    this.group.updateMatrixWorld(true);
    this.rootInv.copy(this.root.matrixWorld).invert();
  }

  // world-space anchors
  anchorWorld(arr, out = new THREE.Vector3()) { return out.fromArray(arr).applyMatrix4(this.root.matrixWorld); }
}

// ------------------------------------------------------------------ afterburner flame (additive, shock diamonds)
const FLAME_VS = `
#include <common>
#include <logdepthbuf_pars_vertex>
varying float vZ; varying vec3 vN; varying vec3 vV;
void main(){ vZ = position.z; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FLAME_FS = `
#include <logdepthbuf_pars_fragment>
uniform float uAB, uThr, uTime, uInner; varying float vZ; varying vec3 vN; varying vec3 vV;
void main(){
  #include <logdepthbuf_fragment>
  float z = clamp(vZ, 0.0, 1.0);
  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.4);
  float diamonds = 0.5 + 0.5 * smoothstep(0.5, 1.0, sin(z * 34.0 - uTime * 3.0) * (1.0 - z));
  float fade = pow(1.0 - z, 1.45);
  vec3 core = vec3(0.82, 0.92, 1.0), mid = vec3(1.0, 0.58, 0.16), tip = vec3(1.0, 0.28, 0.04);
  vec3 col = mix(core, mid, smoothstep(0.04, 0.38, z)); col = mix(col, tip, smoothstep(0.42, 1.0, z));
  float ab = uAB; float dry = 0.12 * smoothstep(0.7, 1.0, uThr) * (1.0 - ab);
  float a = (ab * (uInner > 0.5 ? 1.35 : 0.72) * diamonds + dry) * fade * edge;
  gl_FragColor = vec4(col * a * 2.8, a);
}`;
function makeFlame(r) {
  const g = new THREE.Group();
  g.userData.r = r;
  const shared = { uAB: { value: 0 }, uThr: { value: 0 }, uTime: { value: 0 } };
  const mk = (rad0, rad1, inner) => {
    // the cylinder's local Y becomes the flame axis: after rotateX(+90deg) it points along +Z (aft), 0 at the nozzle
    const geo = new THREE.CylinderGeometry(rad1, rad0, 1, 28, 24, true);    // top (y=1, tip) narrow, bottom wide
    geo.translate(0, 0.5, 0); geo.rotateX(Math.PI / 2);
    const m = new THREE.ShaderMaterial({ vertexShader: FLAME_VS, fragmentShader: FLAME_FS, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { ...shared, uInner: { value: inner ? 1 : 0 } } });
    const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; return mesh;
  };
  const outer = mk(r * 0.92, r * 0.25, false), inner = mk(r * 0.62, r * 0.05, true);
  inner.scale.set(1, 1, 0.75);
  g.add(outer, inner);
  g.material = { uniforms: shared };               // driver handle for update()
  g.scale.set(1, 1, r * 3);
  return g;
}

// ------------------------------------------------------------------ ribbon trail (wingtip vortices, smoke)
export class Ribbon {
  constructor(max = 120, width = 0.25, color = 0xffffff, opacity = 0.5, grow = 0) {
    this.max = max; this.width = width; this.grow = grow; this.pts = []; this.opacity = opacity;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(max * 2), 1).setUsage(THREE.DynamicDrawUsage));
    const edge = new Float32Array(max * 2);
    for (let i = 0; i < max; i++) { edge[i * 2] = 0; edge[i * 2 + 1] = 1; }
    geo.setAttribute('edge', new THREE.BufferAttribute(edge, 1));
    const idx = [];
    for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float alpha; attribute float edge; varying float vA; varying float vE;
        void main(){ vA = alpha; vE = edge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform vec3 uColor; uniform float uOpacity; varying float vA; varying float vE;
        void main(){
        #include <logdepthbuf_fragment>
        float soft = pow(sin(3.14159 * vE), 1.6);          // round cross-section: transparent edges
        gl_FragColor = vec4(uColor, vA * uOpacity * soft); }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.geo = geo;
  }
  clear() { this.pts.length = 0; }
  push(p, strength, t) {
    this.pts.push({ p: p.clone(), s: strength, t });
    if (this.pts.length > this.max) this.pts.shift();
  }
  update(camPos, now, life) {
    const pos = this.geo.attributes.position.array, al = this.geo.attributes.alpha.array;
    const n = this.pts.length;
    const side = new THREE.Vector3(), tan = new THREE.Vector3(), toC = new THREE.Vector3();
    for (let i = 0; i < this.max; i++) {
      const k = Math.min(i, n - 1);
      if (n < 2) { al[i * 2] = al[i * 2 + 1] = 0; continue; }
      const P = this.pts[k];
      const A = this.pts[Math.max(0, k - 1)].p, B = this.pts[Math.min(n - 1, k + 1)].p;
      tan.subVectors(B, A).normalize();
      toC.subVectors(camPos, P.p).normalize();
      side.crossVectors(tan, toC).normalize();
      const age = (now - P.t) / life;
      const w = this.width * (1 + this.grow * age);
      pos.set([P.p.x + side.x * w, P.p.y + side.y * w, P.p.z + side.z * w], i * 6);
      pos.set([P.p.x - side.x * w, P.p.y - side.y * w, P.p.z - side.z * w], i * 6 + 3);
      const a = i < n ? Math.max(0, 1 - age) * P.s * Math.min(1, k / 3) : 0;
      al[i * 2] = al[i * 2 + 1] = a;
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.alpha.needsUpdate = true;
  }
}
