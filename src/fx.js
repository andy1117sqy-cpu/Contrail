// Phase 6 visual effects: post-processing (bloom + G / damage / flare pass), billboard particles (fire, smoke, dust,
// sparks), cumulus / stratus cloud fields, wing vapour, transonic vapour cone, afterburner light.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ textures (generated)
function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const TEX = {
  puff: canvasTex(128, (g, s) => {                 // soft, lumpy smoke / cloud puff
    const id = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = x / s - 0.5, dy = y / s - 0.5, r = Math.sqrt(dx * dx + dy * dy) * 2;
      const n = 0.5 + 0.25 * Math.sin(x * 0.21 + Math.sin(y * 0.13) * 3) + 0.25 * Math.sin(y * 0.17 + Math.cos(x * 0.11) * 3);
      const a = clamp(1 - r, 0, 1) ** 1.6 * (0.65 + 0.35 * n);
      const i = (y * s + x) * 4; id.data[i] = id.data[i + 1] = id.data[i + 2] = 255; id.data[i + 3] = a * 255;
    }
    g.putImageData(id, 0, 0);
  }),
  glow: canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }),
};

// ------------------------------------------------------------------ instanced billboards (particles + clouds)
const BB_VS = `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aPS; attribute vec4 aCol; attribute float aRot;
varying vec2 vUv; varying vec4 vCol; varying float vDepth;
void main(){
  vUv = uv; vCol = aCol;
  vec4 mv = modelViewMatrix * vec4(aPS.xyz, 1.0);
  float c = cos(aRot), s = sin(aRot);
  vec2 p = (uv - 0.5) * aPS.w; mv.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const BB_FS = `
#include <logdepthbuf_pars_fragment>
uniform sampler2D uTex; uniform vec3 uFog; uniform float uFogD; uniform float uAdd; uniform float uNear;
varying vec2 vUv; varying vec4 vCol; varying float vDepth;
void main(){
  #include <logdepthbuf_fragment>
  vec4 t = texture2D(uTex, vUv);
  float f = 1.0 - exp(-pow(uFogD * vDepth, 2.0));
  float a = t.a * vCol.a * smoothstep(uNear * 0.4, uNear, vDepth);   // fade puffs that touch the camera
  vec3 col = vCol.rgb * t.rgb;
  if (uAdd > 0.5) gl_FragColor = vec4(col * a * (1.0 - f), a * (1.0 - f));
  else gl_FragColor = vec4(mix(col, uFog, f), a);
}`;

export class Billboards {
  constructor(max, { additive = false, tex = TEX.puff, near = 2 } = {}) {
    this.max = max; this.n = 0;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    this.ps = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.rot = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPS', this.ps); g.setAttribute('aCol', this.col); g.setAttribute('aRot', this.rot);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: BB_VS, fragmentShader: BB_FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uTex: { value: tex }, uFog: { value: new THREE.Color(0xaabbcc) }, uFogD: { value: 0 }, uAdd: { value: additive ? 1 : 0 }, uNear: { value: near } },
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.g = g;
  }
  setFog(fog) { if (fog) { this.mat.uniforms.uFog.value.copy(fog.color); this.mat.uniforms.uFogD.value = fog.density; } }
  write(list) {        // list of {p, size, r, g, b, a, rot}
    const n = Math.min(list.length, this.max), ps = this.ps.array, c = this.col.array, ro = this.rot.array;
    for (let i = 0; i < n; i++) {
      const q = list[i];
      ps[i * 4] = q.p.x; ps[i * 4 + 1] = q.p.y; ps[i * 4 + 2] = q.p.z; ps[i * 4 + 3] = q.size;
      c[i * 4] = q.r; c[i * 4 + 1] = q.g; c[i * 4 + 2] = q.b; c[i * 4 + 3] = q.a; ro[i] = q.rot || 0;
    }
    this.g.instanceCount = n; this.n = n;
    this.ps.needsUpdate = this.col.needsUpdate = this.rot.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ particle system (CPU-simulated)
export class Particles {
  constructor(scene) {
    this.fire = new Billboards(2500, { additive: true, tex: TEX.glow, near: 0.5 });
    this.smoke = new Billboards(3000, { tex: TEX.puff, near: 1.5 });
    scene.add(this.fire.mesh, this.smoke.mesh);
    this.list = [];
    this.debris = [];
    this.scene = scene;
    this.debrisGeo = new THREE.BoxGeometry(0.6, 0.25, 1.2);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.8 });
  }
  setFog(f) { this.fire.setFog(f); this.smoke.setFog(f); }
  // kind: 'fire' (additive) | 'smoke'
  add(kind, p, v, size, life, color, grow = 1, drag = 1, buoy = 0, alpha = 1) {
    if (this.list.length > 5200) return;
    this.list.push({ kind, p: p.clone(), v: v.clone(), size, s0: size, life, t: 0, color, grow, drag, buoy, alpha, rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 1.5 });
  }
  explosion(p, size = 1, vel = null) {
    const base = vel ? vel.clone().multiplyScalar(0.3) : new THREE.Vector3();
    const R = () => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.4, Math.random() - 0.5).normalize();
    for (let i = 0; i < 34 * size; i++) this.add('fire', p, R().multiplyScalar(22 + Math.random() * 82 * size).add(base), (7 + Math.random() * 12) * size, 0.65 + Math.random() * 0.8, [1, 0.52 + Math.random() * 0.35, 0.16], 2.4, 2.4);
    for (let i = 0; i < 8; i++) this.add('fire', p, base, 32 * size, 0.22 + i * 0.03, [1, 0.92, 0.72], 1.9, 1);       // flash
    for (let i = 0; i < 26 * size; i++) this.add('smoke', p, R().multiplyScalar(8 + Math.random() * 32 * size).add(base), (9 + Math.random() * 10) * size, 4.2 + Math.random() * 4.2, [0.18, 0.16, 0.15], 3.6, 1.35, 4.2, 0.88);
    for (let i = 0; i < 10 * size; i++) {          // debris chunks with smoking trails
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMat); m.position.copy(p);
      this.scene.add(m);
      this.debris.push({ m, v: R().multiplyScalar(30 + Math.random() * 90).add(base), w: new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(8), t: 0 });
    }
  }
  dust(p, size = 1, color = [0.55, 0.48, 0.38]) {
    for (let i = 0; i < 4; i++) this.add('smoke', p, new THREE.Vector3((Math.random() - 0.5) * 6, 4 + Math.random() * 6, (Math.random() - 0.5) * 6), 3 * size, 1.6, color, 3, 2, 1, 0.7);
  }
  spark(p) { this.add('fire', p, new THREE.Vector3(), 2.5, 0.12, [1, 0.85, 0.5], 1, 0); }
  update(dt, cam, ground) {
    const fire = [], smoke = [];
    for (const q of this.list) {
      q.t += dt;
      const k = q.t / q.life;
      q.v.multiplyScalar(Math.exp(-q.drag * dt)); q.v.y += q.buoy * dt;
      q.p.addScaledVector(q.v, dt); q.rot += q.spin * dt;
      q.size = q.s0 * (1 + (q.grow - 1) * Math.min(1, k * 1.5));
      const a = q.alpha * (q.kind === 'fire' ? (1 - k) ** 1.5 : Math.min(1, q.t * 6) * (1 - k));
      const fade = q.kind === 'fire' ? 1 - k * 0.6 : 1;
      (q.kind === 'fire' ? fire : smoke).push({ p: q.p, size: q.size, r: q.color[0] * fade, g: q.color[1] * fade, b: q.color[2] * fade, a, rot: q.rot,
                                                 d: q.p.distanceToSquared(cam) });
    }
    this.list = this.list.filter(q => q.t < q.life);
    smoke.sort((a, b) => b.d - a.d);
    this.fire.write(fire); this.smoke.write(smoke);
    for (const d of this.debris) {
      d.t += dt; d.v.y -= 9.81 * dt; d.v.multiplyScalar(Math.exp(-0.3 * dt));
      d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt;
      if (Math.random() < dt * 20) this.add('smoke', d.m.position, new THREE.Vector3(), 2.5, 1.5, [0.2, 0.19, 0.18], 3, 1, 1, 0.6);
      if (d.m.position.y < ground(d.m.position.x, d.m.position.z)) d.t = 99;
    }
    this.debris = this.debris.filter(d => { if (d.t > 6) { this.scene.remove(d.m); return false; } return true; });
  }
}

// ------------------------------------------------------------------ clouds
const CLOUDS = {   // per-biome recipe: cumulus clusters + optional stratus deck (altitudes in metres above sea)
  temperate: { cu: 70, base: [1500, 2300], size: [500, 1100], deck: null, tint: [1, 1, 1] },
  desert:    { cu: 18, base: [4200, 5200], size: [400, 800], deck: null, tint: [1, 0.97, 0.94] },
  alpine:    { cu: 80, base: [3600, 4800], size: [600, 1200], deck: null, tint: [1, 1, 1] },
  arctic:    { cu: 35, base: [1300, 2000], size: [500, 900], deck: { alt: 2600, n: 260, size: 900 }, tint: [0.92, 0.95, 1] },
};
export class Clouds {
  constructor(world, density = 1) {
    const rec = CLOUDS[world.meta.biome] || CLOUDS.temperate;
    this.puffs = [];
    const rng = mulberry([...world.meta.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 3));
    const S = world.size * 1.3, sun = world.sunDir();
    const lit = new THREE.Color(1, 0.98, 0.95).multiplyScalar(world.tod === 'dusk' ? 1.0 : 1.05);
    if (world.tod === 'dusk') lit.setRGB(1.0, 0.72, 0.5);
    const shade = new THREE.Color(world.meta.sky).multiplyScalar(0.55).lerp(new THREE.Color(0.55, 0.58, 0.65), 0.5);
    const nCu = Math.round(rec.cu * density);
    for (let c = 0; c < nCu; c++) {
      const cx = (rng() - 0.5) * S, cz = (rng() - 0.5) * S;
      const base = rec.base[0] + rng() * (rec.base[1] - rec.base[0]);
      if (world.height(cx, cz) > base - 200) continue;
      const R = rec.size[0] + rng() * (rec.size[1] - rec.size[0]);
      const n = 14 + Math.floor(rng() * 22);
      for (let i = 0; i < n; i++) {
        const a = rng() * 6.28, r = Math.sqrt(rng()) * R, h = Math.pow(rng(), 1.6) * R * 0.7 * (1 - r / R * 0.6);
        const p = new THREE.Vector3(cx + Math.cos(a) * r, base + h, cz + Math.sin(a) * r * 0.8);
        const nrm = new THREE.Vector3(Math.cos(a) * r / R, h / R + 0.2, Math.sin(a) * r / R).normalize();
        const l = clamp(0.55 + 0.45 * nrm.dot(sun) + h / R * 0.25, 0, 1.15);
        const col = shade.clone().lerp(lit, l);
        this.puffs.push({ p, size: R * (0.45 + rng() * 0.45), r: col.r * rec.tint[0], g: col.g * rec.tint[1], b: col.b * rec.tint[2], a: 0.55 + rng() * 0.3, rot: rng() * 6.28 });
      }
    }
    if (rec.deck && density > 0) {
      for (let i = 0; i < rec.deck.n * density; i++) {
        const p = new THREE.Vector3((rng() - 0.5) * S, rec.deck.alt + (rng() - 0.5) * 120, (rng() - 0.5) * S);
        const col = shade.clone().lerp(lit, 0.75 + rng() * 0.2);
        this.puffs.push({ p, size: rec.deck.size * (0.7 + rng() * 0.6), r: col.r, g: col.g, b: col.b, a: 0.42, rot: rng() * 6.28 });
      }
    }
    this.bb = new Billboards(Math.max(1, this.puffs.length), { tex: TEX.puff, near: 60 });
    this.mesh = this.bb.mesh; this.mesh.renderOrder = 1;
    this.frame = 0;
  }
  update(cam, fog) {
    if (this.frame++ % 12 !== 0) return;               // re-sort a few times a second
    for (const q of this.puffs) q.d = q.p.distanceToSquared(cam);
    this.puffs.sort((a, b) => b.d - a.d);
    this.bb.setFog(fog);
    this.bb.write(this.puffs);
  }
  // fraction of "inside cloud" at a point (for the canopy fogging / audio)
  density(p) { let d = 0; for (const q of this.puffs) { const r = q.size * 0.4; if (Math.abs(q.p.y - p.y) < r && q.p.distanceToSquared(p) < r * r) d += 0.25; } return Math.min(1, d); }
}
function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------------ per-jet aero effects: wing vapour, vapour cone, AB light
const VAPOR_FS = `
#include <logdepthbuf_pars_fragment>
uniform float uI, uT; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  #include <logdepthbuf_fragment>
  float streak = n(vec2(vUv.x * 9.0, vUv.y * 2.0 - uT * 6.0)) * 0.6 + n(vec2(vUv.x * 23.0, vUv.y * 5.0 - uT * 11.0)) * 0.4;
  float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.7, vUv.x) * smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
  gl_FragColor = vec4(vec3(1.0), uI * edge * (0.25 + 0.75 * streak) * 0.55);
}`;
const VAPOR_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#include <logdepthbuf_vertex>
}`;
export class AeroFX {
  constructor(jet, isPlayer) {
    const m = jet.man, tips = m.anchors.wingtips || [[5, 0, 0], [-5, 0, 0]];
    this.jet = jet; this.t = 0;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VAPOR_VS, fragmentShader: VAPOR_FS, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, uniforms: { uI: { value: 0 }, uT: { value: 0 } } });
    // vapour sheets over each wing: root (x ~ 1 m) to tip, from the LE region back past the TE (three: +z = aft)
    const L = m.dims.length;
    for (const tp of tips.slice(0, 2)) {
      const sx = Math.sign(tp[0]), y = tp[1] + 0.25;
      const g = new THREE.BufferGeometry();
      const v = [sx * 1.0, y + 0.15, tp[2] - L * 0.22, sx * 1.0, y + 0.35, tp[2] + L * 0.18, tp[0] * 0.92, y, tp[2] - 0.8, tp[0] * 0.92, y + 0.1, tp[2] + 1.6];
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1], 2));
      g.setIndex([0, 1, 2, 2, 1, 3]);
      const mesh = new THREE.Mesh(g, this.mat); mesh.frustumCulled = false; mesh.renderOrder = 3;
      jet.root.add(mesh);
    }
    // transonic vapour cone: an open cone shell around the fuselage mid-section
    const R = m.dims.span * 0.42;
    const cg = new THREE.CylinderGeometry(R * 0.25, R, L * 0.45, 32, 1, true, 0, Math.PI * 2);
    cg.rotateX(-Math.PI / 2);
    const cu = cg.attributes.uv; for (let i = 0; i < cu.count; i++) cu.setXY(i, cu.getX(i), 1 - cu.getY(i));
    this.coneMat = this.mat.clone(); this.coneMat.uniforms = { uI: { value: 0 }, uT: this.mat.uniforms.uT };
    this.cone = new THREE.Mesh(cg, this.coneMat); this.cone.position.z = L * 0.1; this.cone.frustumCulled = false; this.cone.renderOrder = 3;
    jet.root.add(this.cone);
    // afterburner light (player only: one light keeps the shader count small)
    if (isPlayer) {
      const ex = m.anchors.exhaust?.[0]?.pos || [0, 0, L * 0.5];
      this.light = new THREE.PointLight(0xff8a3a, 0, 60, 1.6);
      this.light.position.set(0, ex[1], ex[2] + 3);
      jet.root.add(this.light);
    }
  }
  update(dt, fm, humidity, ab) {
    this.t += dt;
    const o = fm.out;
    const wing = smooth(3.8, 7.5, o.nz) * smooth(0.45, 0.75, o.mach) * humidity + smooth(14, 24, Math.abs(o.alpha) * 57.3) * smooth(0.3, 0.55, o.mach) * humidity * 0.7;
    this.mat.uniforms.uI.value += (clamp(wing, 0, 1) - this.mat.uniforms.uI.value) * Math.min(1, dt * 8);
    this.mat.uniforms.uT.value = this.t;
    // shock-collar condensation: a narrow band around Mach 0.99, in moist air, thinning with altitude
    const cone = clamp(1 - Math.abs(o.mach - 0.99) / 0.045, 0, 1) * humidity * smooth(9000, 3500, fm.pos.y);
    this.coneMat.uniforms.uI.value += (cone * 0.8 - this.coneMat.uniforms.uI.value) * Math.min(1, dt * 10);
    if (this.light) this.light.intensity = ab * 220;
  }
}

// ------------------------------------------------------------------ post-processing
const POST_FS = `
uniform sampler2D tDiffuse; uniform float uBlack, uRed, uHit, uTime, uCloud; uniform vec2 uSun; uniform float uSunVis, uAspect;
varying vec2 vUv;
float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
void main(){
  vec4 c = texture2D(tDiffuse, vUv);
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  float r = length(q);
  // sun flare (ghosts along the sun -> centre axis), occlusion computed on the CPU
  if (uSunVis > 0.0) {
    vec2 s = (uSun - 0.5) * vec2(uAspect, 1.0);
    for (int i = 1; i <= 4; i++) {
      vec2 gp = s * (1.0 - float(i) * 0.55);
      float g = smoothstep(0.06 + float(i) * 0.012, 0.0, length(q - gp));
      c.rgb += vec3(0.9, 0.75, 0.55) * g * 0.05 * uSunVis;
    }
    c.rgb += vec3(1.0, 0.9, 0.75) * smoothstep(0.35, 0.0, length(q - s)) * 0.12 * uSunVis;
  }
  // inside cloud: milky whiteout
  c.rgb = mix(c.rgb, vec3(0.86, 0.88, 0.9), uCloud * 0.85);
  // G effects: greyout -> tunnel vision -> blackout; redout under negative G
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  c.rgb = mix(c.rgb, vec3(lum), smoothstep(0.1, 0.6, uBlack) * 0.8);
  float tunnel = smoothstep(0.85 - uBlack * 0.75, 0.25 - uBlack * 0.4, r);
  c.rgb *= mix(1.0, tunnel, smoothstep(0.2, 0.9, uBlack));
  c.rgb *= 1.0 - smoothstep(0.85, 1.0, uBlack);
  c.rgb = mix(c.rgb, vec3(0.55, 0.02, 0.02) * (0.4 + lum), uRed * 0.7);
  // hit flash at the screen edge
  c.rgb = mix(c.rgb, vec3(0.9, 0.08, 0.05), uHit * smoothstep(0.35, 0.85, r) * 0.7);
  // light vignette + film grain
  c.rgb *= 1.0 - smoothstep(0.55, 1.15, r) * 0.35;
  c.rgb += (rnd(vUv * 731.0) - 0.5) * 0.012;
  gl_FragColor = c;
}`;
export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    this.render = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.36, 0.42, 0.93);
    this.post = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uBlack: { value: 0 }, uRed: { value: 0 }, uHit: { value: 0 }, uTime: { value: 0 },
      uCloud: { value: 0 }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uSunVis: { value: 0 }, uAspect: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: POST_FS });
    this.composer.addPass(this.render); this.composer.addPass(this.bloom); this.composer.addPass(this.post); this.composer.addPass(new OutputPass());
    this.enabled = true;
  }
  setScene(scene, camera) { this.render.scene = scene; this.render.camera = camera; }
  setSize(w, h) { this.composer.setSize(w, h); this.post.uniforms.uAspect.value = w / h; }
  draw(scene, camera, u) {
    if (!this.enabled) { this.renderer.render(scene, camera); return; }
    Object.entries(u).forEach(([k, v]) => { if (this.post.uniforms[k]) { if (v?.isVector2) this.post.uniforms[k].value.copy(v); else this.post.uniforms[k].value = v; } });
    this.bloom.enabled = u.bloom !== false;
    this.render.scene = scene; this.render.camera = camera;
    this.composer.render();
  }
}
