// World props: Blender prop kit (models/props.glb) instanced around the camera from the map masks
// (R vegetation, G rock, B river), plus fixed airbase infrastructure and villages.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const CHUNK = 1000, RADIUS = 5200;

function rng(seed) {     // mulberry32
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// biome recipes: which props come from the vegetation / rock masks, with per-km2 maxima and tint ranges
// tints multiply the baked vertex colours, so they stay near white (hue shifts only)
const RECIPES = {
  temperate: { veg: [['broadleaf', 0.55, '#f2ffe0'], ['conifer_a', 0.45, '#ffffff']], vegMax: 170,
               rock: [['boulder_a', 0.7, '#ffffff'], ['boulder_b', 0.3, '#f0f0ea']], rockMax: 40 },
  desert:    { veg: [['juniper', 0.65, '#ffffff'], ['sage', 0.35, '#fff6e0']], vegMax: 150,
               riparian: [['broadleaf', 1, '#fff4c8']],
               rock: [['boulder_a', 0.55, '#ffc49c'], ['boulder_b', 0.3, '#ffb48a'], ['hoodoo', 0.15, '#ffffff']], rockMax: 55 },
  alpine:    { veg: [['conifer_a', 0.5, '#ffffff'], ['conifer_b', 0.5, '#eef6ee']], vegMax: 190,
               rock: [['boulder_b', 0.7, '#ffffff'], ['boulder_a', 0.3, '#f4f6f8']], rockMax: 45 },
  arctic:    { veg: [['conifer_b', 0.7, '#e8f0ea'], ['conifer_a', 0.3, '#f0f4f0']], vegMax: 120,
               rock: [['boulder_b', 0.6, '#f0f4f8'], ['boulder_a', 0.4, '#ffffff']], rockMax: 40 },
};

export class Scatter {
  static async load(world) {
    const gltf = await new GLTFLoader().loadAsync('models/props.glb');
    return new Scatter(world, gltf.scene);
  }

  constructor(world, scene) {
    this.world = world; this.group = new THREE.Group(); this.group.name = 'scatter';
    this.recipe = RECIPES[world.meta.biome] || RECIPES.temperate;
    this.seed = [...world.meta.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    this.geo = {};
    scene.traverse(o => { if (o.isMesh) this.geo[o.name] = o.geometry; });   // one primitive per prop node
    this.meshes = {}; this.chunks = new Map(); this.key = '';
    this.excl = [];
    this.buildAirbase();
    this.buildFixed();
  }

  mesh(name, cap) {
    if (this.meshes[name] && this.meshes[name].instanceMatrix.count >= cap) return this.meshes[name];
    if (this.meshes[name]) { this.group.remove(this.meshes[name]); this.meshes[name].dispose(); }
    const m = new THREE.InstancedMesh(this.geo[name], this.mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
    this.meshes[name] = m; this.group.add(m);
    return m;
  }

  excluded(x, z) {
    for (const e of this.excl) {
      const dx = x - e.x, dz = z - e.z;
      const a = dx * e.ax + dz * e.az, b = -dx * e.az + dz * e.ax;
      if (Math.abs(a) < e.hl && Math.abs(b) < e.hw) return true;
    }
    return false;
  }

  // ---- chunk content (deterministic per chunk)
  chunk(cx, cz) {
    const w = this.world, R = this.recipe, r = rng(this.seed ^ (cx * 73856093) ^ (cz * 19349663));
    const items = [];
    const water = w.meta.water;
    const pick = (list) => { let u = r(), acc = 0; for (const it of list) { acc += it[1]; if (u <= acc) return it; } return list[list.length - 1]; };
    const place = (list, x, z, sMin, sMax, sink = 0.2) => {
      const it = pick(list), h = w.height(x, z);
      if (water !== null && water !== undefined && h < water + 2) return;
      const s = sMin + r() * (sMax - sMin);
      const tint = new THREE.Color(it[2]).multiplyScalar(1.15 + r() * 0.45);   // vertex colours are dark linear values
      items.push({ name: it[0], x, y: h - sink * s, z, s, ry: r() * Math.PI * 2, tint });
    };
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    for (let i = 0; i < R.vegMax; i++) {
      const x = x0 + r() * CHUNK, z = z0 + r() * CHUNK;
      const [veg, , riv] = w.maskAt(x, z);
      if (riv > 0.3 || this.excluded(x, z)) continue;
      if (r() > veg) continue;
      const nearRiver = R.riparian && w.maskAt(x + 60, z)[2] + w.maskAt(x - 60, z)[2] + w.maskAt(x, z + 60)[2] + w.maskAt(x, z - 60)[2] > 0.3;
      place(nearRiver ? R.riparian : R.veg, x, z, 0.8, 1.5, 0.05);
    }
    for (let i = 0; i < R.rockMax; i++) {
      const x = x0 + r() * CHUNK, z = z0 + r() * CHUNK;
      const [, rock, riv] = w.maskAt(x, z);
      if (riv > 0.3 || this.excluded(x, z) || r() > rock) continue;
      place(R.rock, x, z, 0.6, 1.8, 0.35);
    }
    return items;
  }

  // ---- fixed: airbase buildings, villages (temperate coast), desert spires
  buildAirbase() {
    const b = this.world.meta.airbase; if (!b) return;
    const ax = b.ori === 'EW' ? 1 : 0, az = b.ori === 'EW' ? 0 : -1;           // along the runway
    const sx = b.ori === 'EW' ? 0 : 1, sz = b.ori === 'EW' ? 1 : 0;            // apron side (matches maps.py paint)
    this.excl.push({ x: b.x, z: b.z, ax, az, hl: b.length / 2 + 400, hw: 380 });
    const fixed = [];
    const at = (along, side, name, rot = 0, s = 1) => {
      const x = b.x + ax * along + sx * side, z = b.z + az * along + sz * side;
      fixed.push({ name, x, y: this.world.height(x, z), z, s, ry: Math.atan2(sx, sz) + rot, tint: new THREE.Color(0xffffff) });
    };
    for (let k = 0; k < 4; k++) at(-420 + k * 70, 230, 'hangar', Math.PI);
    for (let k = 0; k < 6; k++) at(160 + k * 52, 215, 'shelter', Math.PI);
    at(-40, 175, 'tower'); at(560, 240, 'radar');
    for (let k = 0; k < 3; k++) at(-700 - k * 30, 260 + (k % 2) * 28, 'tank');
    this.addFixed(fixed);
  }

  buildFixed() {
    const w = this.world, r = rng(this.seed * 7 + 1), fixed = [];
    this.villages = []; this.spires = [];                                        // landmark candidates (Scenic mode)
    if (w.meta.biome === 'temperate' || w.meta.biome === 'arctic') {             // fishing villages on gentle coast
      let tries = 0, made = 0;
      while (made < (w.meta.biome === 'temperate' ? 14 : 6) && tries++ < 4000) {
        const x = (r() - 0.5) * w.size * 0.9, z = (r() - 0.5) * w.size * 0.9;
        const h = w.height(x, z);
        if (h < 6 || h > 90 || this.excluded(x, z)) continue;
        const sl = Math.abs(w.height(x + 40, z) - w.height(x - 40, z)) + Math.abs(w.height(x, z + 40) - w.height(x, z - 40));
        if (sl > 14) continue;
        const n = 10 + Math.floor(r() * 30);
        for (let k = 0; k < n; k++) {
          const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 260, hx = x + Math.cos(a) * d, hz = z + Math.sin(a) * d;
          const hh = w.height(hx, hz); if (hh < 3) continue;
          fixed.push({ name: r() < 0.65 ? 'house_a' : 'house_b', x: hx, y: hh - 0.3, z: hz, s: 0.9 + r() * 0.3, ry: Math.round(r() * 4) * Math.PI / 2 + (r() - 0.5) * 0.3,
                       tint: new THREE.Color().setHSL(0.08, 0.15, 0.85 + r() * 0.15) });
        }
        this.villages.push({ x, z, n });
        made++;
      }
    }
    if (w.meta.biome === 'desert') {                                              // tall sandstone spires at cliff feet
      let tries = 0, made = 0;
      while (made < 90 && tries++ < 6000) {
        const x = (r() - 0.5) * w.size * 0.95, z = (r() - 0.5) * w.size * 0.95;
        const [, rock, riv] = w.maskAt(x, z);
        if (rock < 0.55 || riv > 0.1 || this.excluded(x, z)) continue;
        fixed.push({ name: 'pillar', x, y: w.height(x, z) - 3, z, s: 0.6 + r() * 0.9, ry: r() * 6.28, tint: new THREE.Color(0xffffff) });
        this.spires.push({ x, z });
        made++;
      }
    }
    this.addFixed(fixed);
  }

  addFixed(items) {
    const by = {};
    for (const it of items) (by[it.name] ||= []).push(it);
    for (const [name, list] of Object.entries(by)) {
      if (!this.geo[name]) continue;
      const m = new THREE.InstancedMesh(this.geo[name], this.mat, list.length);
      m.castShadow = true; m.receiveShadow = true;
      list.forEach((it, i) => { m.setMatrixAt(i, mat4(it)); m.setColorAt(i, it.tint); });
      m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.group.add(m);
    }
  }

  // ---- per-frame: rebuild instance buffers when the camera moves to another chunk
  update(pos) {
    const cx = Math.floor(pos.x / CHUNK), cz = Math.floor(pos.z / CHUNK);
    const key = cx + ',' + cz;
    if (key === this.key) return;
    this.key = key;
    const nR = Math.ceil(RADIUS / CHUNK), want = new Set(), half = this.world.size / 2;
    for (let i = -nR; i <= nR; i++) for (let j = -nR; j <= nR; j++) {
      const kx = cx + i, kz = cz + j;
      if (Math.hypot(i, j) * CHUNK > RADIUS + CHUNK) continue;
      if (kx * CHUNK > half || (kx + 1) * CHUNK < -half || kz * CHUNK > half || (kz + 1) * CHUNK < -half) continue;
      const k = kx + ',' + kz; want.add(k);
      if (!this.chunks.has(k)) this.chunks.set(k, this.chunk(kx, kz));
    }
    for (const k of [...this.chunks.keys()]) if (!want.has(k)) this.chunks.delete(k);
    const by = {};
    for (const items of this.chunks.values()) for (const it of items) (by[it.name] ||= []).push(it);
    for (const m of Object.values(this.meshes)) m.count = 0;
    for (const [name, list] of Object.entries(by)) {
      if (!this.geo[name]) continue;
      const m = this.mesh(name, Math.ceil(list.length * 1.3) + 16);
      list.forEach((it, i) => { m.setMatrixAt(i, mat4(it)); m.setColorAt(i, it.tint); });
      m.count = list.length;
      m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  stats() { let n = 0; for (const m of Object.values(this.meshes)) n += m.count; return { instances: n, chunks: this.chunks.size }; }
}

const _q = new THREE.Quaternion(), _y = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function mat4(it) {
  _q.setFromAxisAngle(_y, it.ry); _p.set(it.x, it.y, it.z); _s.setScalar(it.s);
  return new THREE.Matrix4().compose(_p, _q, _s);
}
