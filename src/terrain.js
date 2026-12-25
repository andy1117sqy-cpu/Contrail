// Map loading + rendering: heightmap mesh with albedo and procedural detail, sky dome, water, fog.
import * as THREE from 'three';

export async function loadMapMeta(id) { return fetch(`maps/${id}/meta.json`).then(r => r.json()); }
export async function loadAtlas() { return fetch('maps/atlas.json').then(r => r.json()); }

export class World {
  static async load(id, renderer, opts = {}) {
    const meta = await loadMapMeta(id);
    const [buf, tex, mask] = await Promise.all([
      fetch(`maps/${id}/height.bin`).then(r => r.arrayBuffer()),
      new THREE.TextureLoader().loadAsync(`maps/${id}/albedo.jpg`),
      new THREE.TextureLoader().loadAsync(`maps/${id}/masks.png`).catch(() => null),
    ]);
    return new World(meta, new Uint16Array(buf), tex, renderer, { ...opts, mask });
  }

  // scatter masks on the CPU: R vegetation, G rock, B river (0..1), row 0 = north
  maskAt(x, z) {
    if (!this.maskData) return [0, 0, 0];
    const n = this.maskN, s = this.size;
    const i = clampf(Math.round((x / s + 0.5) * (n - 1)), 0, n - 1), j = clampf(Math.round((z / s + 0.5) * (n - 1)), 0, n - 1);
    const k = (j * n + i) * 4, d = this.maskData;
    return [d[k] / 255, d[k + 1] / 255, d[k + 2] / 255];
  }

  constructor(meta, raw, albedo, renderer, opts = {}) {
    // time of day: 'day' (map default) or 'dusk' (golden hour: low sun swung toward the map's west, warm haze)
    meta = { ...meta, sun: { ...meta.sun }, fog: { ...meta.fog } };
    this.tod = opts.tod || 'day';
    if (this.tod === 'dusk') {
      meta.sun.elev = 6; meta.sun.az = 255;
      meta.fog.color = '#' + new THREE.Color(meta.fog.color).lerp(new THREE.Color('#e0a27a'), 0.6).getHexString();
      meta.sky = '#' + new THREE.Color(meta.sky).multiplyScalar(0.55).lerp(new THREE.Color('#3b5a8c'), 0.4).getHexString();
    }
    this.humidity = { temperate: 1, desert: 0.25, alpine: 0.65, arctic: 0.9 }[meta.biome] ?? 0.6;
    if (opts.mask) {
      const img = opts.mask.image, c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      this.maskData = g.getImageData(0, 0, img.width, img.height).data; this.maskN = img.width;
      opts.mask.colorSpace = THREE.NoColorSpace;
    }
    this.meta = meta;
    const N = meta.n, size = meta.size;
    this.N = N; this.size = size;
    this.h = new Float32Array(N * N);
    const k = (meta.hmax - meta.hmin) / 65535;
    for (let i = 0; i < raw.length; i++) this.h[i] = meta.hmin + raw[i] * k;
    this.group = new THREE.Group();
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.anisotropy = renderer.capabilities.getMaxAnisotropy();
    albedo.wrapS = albedo.wrapT = THREE.ClampToEdgeWrapping;
    // terrain mesh: the game uses N-1 segments so vertices sit exactly on the height samples used for collision
    const M = opts.seg || 512;
    const geo = new THREE.PlaneGeometry(size, size, M, M);
    geo.rotateX(-Math.PI / 2);                     // plane in XZ; PlaneGeometry row 0 is +Y -> after rotation -Z (north)
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.height(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    const uv = geo.attributes.uv;                  // u east, v: 1 at north -> flipY texture convention
    const sunDir = this.sunDir();
    this.fogColor = new THREE.Color(meta.fog.color);
    const mat = new THREE.MeshStandardMaterial({ map: albedo, roughness: 0.95, metalness: 0 });
    const biome = { temperate: 0, desert: 1, alpine: 2, arctic: 3 }[meta.biome] ?? 0;
    const maskTex = opts.mask || new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uMask = { value: maskTex };
      sh.uniforms.uBiome = { value: biome };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec2 vTUv;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz; vTUv = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vWP; varying vec2 vTUv; uniform sampler2D uMask; uniform int uBiome;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
        // procedural micro-relief (metres) for bump lighting; strata ledges on desert cliffs
        float relief(vec3 p, float steep){
          float r = vn(p.xz / 6.0) * 0.5 + vn(p.xz / 27.0) * 1.6 + vn(p.xz / 110.0) * 5.0;
          if (uBiome == 1) { float y = p.y + vn(p.xz / 80.0) * 6.0;
            r += steep * (smoothstep(0.42, 0.58, vn(vec2(y / 11.0, 0.5))) * 2.2 + vn(vec2(y / 2.3, 3.7)) * 0.5
                          + vn(vec2((p.x + p.z) / 3.0, p.y / 18.0)) * 0.7); }
          if (uBiome >= 2) r += steep * vn(vec2(p.x - p.z, p.y) / 9.0) * 2.5;
          return r;
        }
        vec3 bumpN(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection){
          vec3 vSigmaX = dFdx(surf_pos), vSigmaY = dFdy(surf_pos), vN = surf_norm;
          vec3 R1 = cross(vSigmaY, vN), R2 = cross(vN, vSigmaX);
          float fDet = dot(vSigmaX, R1) * faceDirection;
          vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
          return normalize(abs(fDet) * surf_norm - vGrad);
        }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 wN = normalize(cross(dFdx(vWP), dFdy(vWP)));
          float steep = 1.0 - smoothstep(0.55, 0.85, abs(wN.y));
          float d1 = vn(vWP.xz / 23.0), d2 = vn(vWP.xz / 4.7), d3 = vn(vWP.xz / 140.0);
          diffuseColor.rgb *= 0.82 + 0.21 * d1 + 0.13 * (d2 - 0.5) + 0.19 * (d3 - 0.5);
          if (uBiome == 1) {                                          // desert: strata colour + varnish streaks on walls
            float yy = vWP.y + vn(vWP.xz / 80.0) * 6.0;
            float thick = vn(vec2(yy / 11.0, 0.5)), thin = vn(vec2(yy / 2.3, 3.7)), tone = vn(vec2(yy / 37.0, 9.1));
            vec3 layer = mix(vec3(1.10, 0.97, 0.88), vec3(0.78, 0.66, 0.62), smoothstep(0.38, 0.62, thick));
            layer *= mix(vec3(1.0), vec3(1.05, 0.92, 0.98), tone) * (0.92 + 0.16 * thin);
            float streak = vn(vec2((vWP.x + vWP.z) / 4.0, vWP.y / 60.0));       // desert varnish runs down the walls
            diffuseColor.rgb *= mix(vec3(1.0), layer * (0.78 + 0.28 * streak), steep);
          } else {
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 0.9, 0.88) * (0.85 + 0.3 * d2), steep * 0.6);
          }
          vec4 tm = texture2D(uMask, vTUv);
          float river = smoothstep(0.3, 0.65, tm.b);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.07, 0.075), river);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.06, river);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { float fade = 1.0 - smoothstep(600.0, 3500.0, length(vViewPosition));
            float hb = relief(vWP, steep) * (1.0 - river);
            vec2 dH = vec2(dFdx(hb), dFdy(hb)) * fade * 1.4;
            normal = bumpN(-vViewPosition, normal, dH, faceDirection); }`);
    };
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.group.add(this.terrain);
    // water
    if (meta.water !== null && meta.water !== undefined) {
      const wg = new THREE.PlaneGeometry(1500000, 1500000); wg.rotateX(-Math.PI / 2);    // reaches the true horizon
      const wm = new THREE.MeshStandardMaterial({ color: 0x0b2632, roughness: 0.1, metalness: 0.0, envMapIntensity: 1.2 });
      this.waterTime = { value: 0 };
      wm.onBeforeCompile = (sh) => {       // animated wind waves: three gerstner-ish height fields -> bump normal
        sh.uniforms.uT = this.waterTime;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWW;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vWW; uniform float uT;
          float wav(vec2 p){ return sin(dot(p, vec2(0.021, 0.013)) + uT * 0.9) * 0.6 + sin(dot(p, vec2(-0.037, 0.051)) + uT * 1.4) * 0.35
                               + sin(dot(p, vec2(0.11, -0.07)) + uT * 2.3) * 0.12 + sin(dot(p, vec2(-0.23, -0.19)) + uT * 3.1) * 0.06; }
          vec3 wbump(vec3 sp, vec3 sn, vec2 dH){ vec3 sx = dFdx(sp), sy = dFdy(sp); vec3 r1 = cross(sy, sn), r2 = cross(sn, sx);
            float det = dot(sx, r1); return normalize(abs(det) * sn - sign(det) * (dH.x * r1 + dH.y * r2)); }`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            { float fade = 1.0 - smoothstep(800.0, 9000.0, length(vViewPosition));
              float hh = wav(vWW.xz) * 1.6; normal = wbump(-vViewPosition, normal, vec2(dFdx(hh), dFdy(hh)) * fade); }`);
      };
      this.water = new THREE.Mesh(wg, wm);
      this.water.position.y = meta.water;
      this.group.add(this.water);
    }
    // far skirt so the map edge never shows the void
    const sk = new THREE.PlaneGeometry(1500000, 1500000); sk.rotateX(-Math.PI / 2);
    const avg = this.averageColor(albedo);
    const skirt = new THREE.Mesh(sk, new THREE.MeshStandardMaterial({ color: avg, roughness: 1 }));
    skirt.position.y = meta.water ?? this.percentile(0.15) - 25;
    if (meta.water !== null && meta.water !== undefined) skirt.visible = false;
    this.group.add(skirt);
    // sky dome
    this.sky = makeSky(meta, sunDir);
    this.group.add(this.sky);
    this.sun = new THREE.DirectionalLight(this.tod === 'dusk' ? 0xffb070 : 0xfff1dc, this.tod === 'dusk' ? 2.7 : 3.28);
    this.sun.position.copy(sunDir).multiplyScalar(5000);
    this.hemi = new THREE.HemisphereLight(new THREE.Color(meta.sky), avg, this.tod === 'dusk' ? 0.57 : 0.92);
    this.group.add(this.sun, this.sun.target, this.hemi);
    this.fog = new THREE.FogExp2(this.fogColor, meta.fog.density * 0.82);
  }

  // 3D runway strip (asphalt, threshold bars, designators, centreline, touchdown zone, edge lights)
  addRunway() {
    const b = this.meta.airbase; if (!b) return null;
    const L = b.length, W = 45;
    const c = document.createElement('canvas'); c.width = 128; c.height = 4096;
    const g = c.getContext('2d');
    g.fillStyle = '#2c2e31'; g.fillRect(0, 0, 128, 4096);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},0.05)`; g.fillRect(Math.random() * 128, Math.random() * 4096, 2, 6); }
    g.fillStyle = '#e8e8e2';
    const px = 4096 / L;                                                // pixels per metre along the runway
    g.fillRect(4, 0, 3, 4096); g.fillRect(121, 0, 3, 4096);          // edge lines
    for (const end of [0, 1]) {
      const y0 = end ? 4096 - 6 * px : 6 * px, dir = end ? -1 : 1;
      for (let k = 0; k < 8; k++) g.fillRect(12 + k * 13.5, y0, 8, dir * 30 * px);   // piano keys
      g.save(); g.translate(64, y0 + dir * 48 * px); if (end) g.rotate(Math.PI);
      g.font = 'bold 44px sans-serif'; g.textAlign = 'center';
      g.fillText(b.ori === 'EW' ? (end ? '27' : '09') : (end ? '36' : '18'), 0, 0); g.restore();
      for (let k = 0; k < 3; k++) { const yy = y0 + dir * (150 + k * 150) * px; g.fillRect(22, yy, 18, dir * 22 * px); g.fillRect(88, yy, 18, dir * 22 * px); }
    }
    for (let y = 90 * px; y < 4096 - 90 * px; y += 60 * px) g.fillRect(62, y, 4, 30 * px);   // centreline dashes
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 16;
    const geo = new THREE.PlaneGeometry(W, L); geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
    m.position.set(b.x, b.y + 0.06, b.z);
    if (b.ori === 'EW') m.rotation.y = Math.PI / 2;
    m.receiveShadow = true;
    this.group.add(m);
    // edge lights (instanced)
    const n = Math.floor(L / 60) * 2;
    const lg = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 6, 4), new THREE.MeshBasicMaterial({ color: 0xfff2c0 }), n);
    const M4 = new THREE.Matrix4(); let i = 0;
    for (let s = -L / 2; s < L / 2 && i < n; s += 60) for (const side of [-1, 1]) {
      const along = new THREE.Vector3(b.ori === 'EW' ? s : 0, 0, b.ori === 'EW' ? 0 : s);
      const across = new THREE.Vector3(b.ori === 'EW' ? 0 : side * (W / 2 + 1.5), 0, b.ori === 'EW' ? side * (W / 2 + 1.5) : 0);
      M4.makeTranslation(b.x + along.x + across.x, b.y + 0.5, b.z + along.z + across.z); lg.setMatrixAt(i++, M4);
    }
    this.group.add(lg);
    this.runway = { ...b, W, dir: b.ori === 'EW' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1) };
    return this.runway;
  }

  sunDir() {
    const e = this.meta.sun.elev * Math.PI / 180, a = this.meta.sun.az * Math.PI / 180;
    // compass az (0 = north = -Z, 90 = east = +X)
    return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
  }

  averageColor(tex) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 16;
      const g = c.getContext('2d'); g.drawImage(tex.image, 0, 0, 16, 16);
      const d = g.getImageData(0, 0, 16, 16).data; let r = 0, gg = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4; return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
    } catch { return new THREE.Color(0x777766); }
  }

  percentile(p) { const s = Array.from(this.h.filter((_, i) => i % 97 === 0)).sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; }

  // bilinear height at world (x, z); row 0 = north (z = -size/2)
  height(x, z) {
    const N = this.N, s = this.size;
    const fx = clampf((x / s + 0.5) * (N - 1), 0, N - 1.001), fz = clampf((z / s + 0.5) * (N - 1), 0, N - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const h = this.h, a = h[j * N + i], b = h[j * N + i + 1], c = h[(j + 1) * N + i], d = h[(j + 1) * N + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  ground(x, z) { const w = this.meta.water; const h = this.height(x, z); return w === null || w === undefined ? h : Math.max(h, w); }
  maxHeight() { let m = -1e9; for (let i = 0; i < this.h.length; i += 7) m = Math.max(m, this.h[i]); return m; }
}

const clampf = (v, a, b) => Math.max(a, Math.min(b, v));

function makeSky(meta, sunDir) {
  const geo = new THREE.SphereGeometry(150000, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uZen: { value: new THREE.Color(meta.sky).multiplyScalar(0.72) }, uHor: { value: new THREE.Color(meta.fog.color) },
                uSun: { value: sunDir.clone() }, uDusk: { value: meta.sun.elev < 12 ? 1 : 0 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform vec3 uZen, uHor, uSun; uniform float uDusk; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.0);
        vec3 hor = mix(uHor, vec3(1.0, 0.78, 0.52), uDusk * 0.16);
        vec3 c = mix(hor, uZen, pow(smoothstep(0.0, 0.6, h), 0.7));   // below the horizon: exactly the fog colour
        float haze = pow(1.0 - h, 4.2);
        c += vec3(1.0, 0.86, 0.62) * haze * uDusk * 0.08;
        float s = max(dot(d, normalize(uSun)), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 1000.0) * 9.0 + pow(s, 14.0) * 0.26);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false; m.renderOrder = -10;
  m.onBeforeRender = (r, s, cam) => m.position.copy(cam.position);
  return m;
}
