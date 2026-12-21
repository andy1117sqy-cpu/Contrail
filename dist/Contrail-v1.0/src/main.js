// Contrail showcase: hangar (models + live control-surface rig), flight demo (flight model + airshow autopilot), atlas.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROSTER, loadJet, loadManifest, Ribbon } from './aircraft.js';
import { FlightModel, Autopilot } from './flight.js';
import { World, loadAtlas, loadMapMeta } from './terrain.js';
import { LIVERIES, swatch } from './liveries.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ renderer
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 900000);
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const loading = (on, txt = 'Loading') => { $('loading').textContent = txt; $('loading').classList.toggle('hidden', !on); };

// ------------------------------------------------------------------ manifests
const MAN = {};
await Promise.all(ROSTER.map(async id => { MAN[id] = await loadManifest(id); }));

// ================================================================== HANGAR
const H = { scene: new THREE.Scene(), jet: null, id: Q.get('jet') || 'f22', livery: Q.get('livery') || 'service', exercise: true, turn: false, t: 0 };
H.scene.background = new THREE.Color('#0e1318');
H.scene.environment = roomEnv;
H.scene.environmentIntensity = 0.38;
{
  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 96), new THREE.MeshStandardMaterial({ color: '#1a2027', roughness: 0.42, metalness: 0.25 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; H.scene.add(floor);
  const grid = new THREE.GridHelper(80, 40, 0x2b3644, 0x1d252f); grid.position.y = 0.01; H.scene.add(grid);
  const key = new THREE.DirectionalLight(0xfff3e0, 1.9); key.position.set(14, 22, 10); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  const rim = new THREE.DirectionalLight(0x8fc8ff, 1.4); rim.position.set(-16, 8, -14);
  H.scene.add(key, rim, new THREE.HemisphereLight(0xbfd6ee, 0x202428, 0.5));
}
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * 0.495; orbit.minDistance = 4; orbit.maxDistance = 70;

function fmtStats(m) {
  const p = m.perf, tw = (p.thrust_ab_kn * 1000) / (p.mass_kg * 9.81), wl = p.mass_kg / p.wing_m2;
  const cell = (k, v, u = '') => `<div><span>${k}</span><b>${v}<i>${u}</i></b></div>`;
  return cell('Length', m.dims.length.toFixed(1), 'm') + cell('Span', m.dims.span.toFixed(1), 'm') +
    cell('Height', m.dims.height.toFixed(2), 'm') + cell('Combat mass', (p.mass_kg / 1000).toFixed(1), 't') +
    cell('Thrust mil/AB', `${p.thrust_mil_kn}/${p.thrust_ab_kn}`, 'kN') + cell('T/W (AB)', tw.toFixed(2)) +
    cell('Wing loading', wl.toFixed(0), 'kg/m²') + cell('Roll rate', p.roll_dps, '°/s') +
    cell('G limit', '+' + p.g_max) + cell('Max AoA', p.aoa_max, '°') + cell('Max Mach', p.mach_max.toFixed(2)) +
    cell('Thrust vectoring', p.tvc === 'none' ? '—' : p.tvc) + cell('Moving parts', m.parts.length) + cell('Triangles', m.tris.toLocaleString());
}

function buildRoster() {
  $('rosterList').innerHTML = ROSTER.map(id => {
    const m = MAN[id];
    return `<div class="jet ${id === H.id ? 'on' : ''}" data-id="${id}"><div class="n">${m.name.split(' ')[0]}</div>
      <div class="o">${m.origin.toUpperCase()}</div><div class="k">${m.name.split(' ').slice(1).join(' ')}</div></div>`;
  }).join('');
  $('rosterList').querySelectorAll('.jet').forEach(el => el.onclick = () => selectHangarJet(el.dataset.id));
}

function buildLiveries() {
  $('sLiv').innerHTML = LIVERIES.map(l => `<button class="btn ${l.id === H.livery ? 'on' : ''}" data-liv="${l.id}" title="${l.note}">
    <i style="background:${swatch(l.scheme || MAN[H.id].paint)}"></i>${l.name}</button>`).join('');
  $('sLiv').querySelectorAll('.btn').forEach(b => b.onclick = () => { H.livery = b.dataset.liv; selectHangarJet(H.id, true); });
}
async function selectHangarJet(id, keepView = false) {
  H.id = id; buildRoster(); buildLiveries(); loading(true, 'Rolling out ' + MAN[id].name);
  const jet = await loadJet(id, { livery: H.livery });
  if (H.jet) H.scene.remove(H.jet.group);
  H.jet = jet;
  jet.group.position.y = -(MAN[id].anchors.ground_y ?? -1.7);
  jet.ctl.gear = $('bGear').classList.contains('on') ? 1 : 0;
  jet.gearT = jet.doorT = jet.ctl.gear;
  jet.setLoadout($('bLoad').classList.contains('on'));
  H.scene.add(jet.group);
  const m = MAN[id];
  $('sTitle').textContent = m.name; $('sSub').textContent = `${m.nick.toUpperCase()} · ${m.origin.toUpperCase()}` + (m.perf.est ? ' · EST. PERFORMANCE' : '');
  $('sStats').innerHTML = fmtStats(m);
  if (!keepView) setView('34');
  loading(false);
}

function setView(v) {
  if (!H.jet) return;
  const m = MAN[H.id], L = m.dims.length, gy = H.jet.group.position.y;
  const t = new THREE.Vector3(0, gy, 0);
  const P = {
    '34': [L * 1.0, gy + L * 0.36, -L * 0.82], top: [0.01, gy + L * 1.35, 0.01], side: [L * 1.25, gy + 0.4, 0],
    rear: [L * 0.32, gy + 1.0, L * 0.62], root: [L * 0.42, gy + L * 0.22, -L * 0.05], gear: [L * 0.42, 0.8, -L * 0.18],
    cockpit: [1.6, gy + 2.2, -L * 0.55],
  }[v];
  if (v === 'rear') t.z = L * 0.3;
  if (v === 'cockpit') t.set(0, gy + 0.9, -L * 0.25);
  if (v === 'gear') t.set(0, 0.8, 0);
  camera.position.set(...P); orbit.target.copy(t); orbit.update();
  document.querySelectorAll('#views .btn').forEach(b => b.classList.toggle('on', b.dataset.view === v));
}
document.querySelectorAll('#views .btn').forEach(b => b.onclick = () => setView(b.dataset.view));

const sliders = { iPitch: 'oPitch', iRoll: 'oRoll', iYaw: 'oYaw', iThr: 'oThr', iAoa: 'oAoa', iFlap: 'oFlap', iBrake: 'oBrake' };
for (const [i, o] of Object.entries(sliders)) $(i).oninput = () => { $(o).textContent = $(i).value; if (i !== 'iThr') setExercise(false); };
function setExercise(on) { H.exercise = on; $('bExercise').classList.toggle('on', on); }
$('bExercise').onclick = () => setExercise(!H.exercise);
$('bGear').onclick = () => { const on = !$('bGear').classList.contains('on'); $('bGear').classList.toggle('on', on); $('bGear').textContent = on ? 'Gear down' : 'Gear up'; };
$('bLoad').onclick = () => { $('bLoad').classList.toggle('on'); H.jet?.setLoadout($('bLoad').classList.contains('on')); };
$('bTurn').onclick = () => { H.turn = !H.turn; $('bTurn').classList.toggle('on', H.turn); };

function hangarTick(dt) {
  const jet = H.jet; if (!jet) return;
  H.t += dt;
  const c = jet.ctl, t = H.t;
  if (H.exercise) {   // a scripted sweep through every axis so each surface family visibly works
    const ph = (t % 24) / 24;
    c.pitch = Math.sin(t * 1.1) * (ph < 0.33 ? 1 : 0.25);
    c.roll = Math.sin(t * 1.3 + 1) * (ph >= 0.33 && ph < 0.66 ? 1 : 0.2);
    c.yaw = Math.sin(t * 0.9 + 2) * (ph >= 0.66 ? 1 : 0.15);
    c.aoa = 6 + 14 * (0.5 + 0.5 * Math.sin(t * 0.4));
    c.flap = Math.max(0, Math.sin(t * 0.25)) * 0.8;
    c.brake = Math.max(0, Math.sin(t * 0.3 + 2)) ** 2;
    const thr = 60 + 60 * (0.5 + 0.5 * Math.sin(t * 0.35));
    $('iThr').value = thr.toFixed(0); $('oThr').textContent = thr.toFixed(0);
    for (const [k, v] of [['iPitch', c.pitch], ['iRoll', c.roll], ['iYaw', c.yaw], ['iFlap', c.flap], ['iBrake', c.brake]]) {
      $(k).value = (v * 100).toFixed(0); $(sliders[k]).textContent = (v * 100).toFixed(0);
    }
    $('iAoa').value = c.aoa.toFixed(0); $('oAoa').textContent = c.aoa.toFixed(0);
  } else {
    c.pitch = +$('iPitch').value / 100; c.roll = +$('iRoll').value / 100; c.yaw = +$('iYaw').value / 100;
    c.aoa = +$('iAoa').value; c.flap = +$('iFlap').value / 100; c.brake = +$('iBrake').value / 100;
  }
  const thr = +$('iThr').value;
  c.throttle = Math.min(thr, 100) / 100; c.ab = clamp((thr - 100) / 20, 0, 1);
  c.gear = $('bGear').classList.contains('on') ? 1 : 0;
  if (H.turn) jet.group.rotation.y += dt * 0.25;
  jet.update(dt);
  // surface readout
  if ((H.t * 10 | 0) % 2 === 0) {
    const seen = new Set();
    $('surf').innerHTML = jet.parts.filter(p => !['door'].includes(p.role)).map(p => {
      const key = p.node.replace(/_[LR]$/, '');
      if (p.role === 'gear') { if (seen.has('gear')) return ''; seen.add('gear'); return `<div>gear<b>${(jet.gearT * 100).toFixed(0)}%</b></div>`; }
      return `<div>${p.node}<b>${p.angle >= 0 ? '+' : ''}${p.angle.toFixed(1)}</b></div>`;
    }).join('');
  }
  orbit.update();
}

// ================================================================== FLIGHT
const F = { scene: new THREE.Scene(), world: null, jet: null, fm: null, ap: null, jetId: Q.get('jet') || 'f16', mapId: Q.get('map') || 'strait',
            cam: Q.get('cam') || 'chase', smoke: true, slow: false, time: 0, acc: 0, camPos: new THREE.Vector3(), flyby: null, flybyT: 0 };
F.vort = [new Ribbon(110, 0.14, 0xffffff, 0.7), new Ribbon(110, 0.14, 0xffffff, 0.7)];
F.smokeR = new Ribbon(700, 0.9, 0xf4f4f2, 0.5, 4);
F.scene.add(F.vort[0].mesh, F.vort[1].mesh, F.smokeR.mesh);

async function startFlight() {
  loading(true, 'Preparing sortie');
  const [world, jet] = await Promise.all([
    F.world && F.world.meta.id === F.mapId ? F.world : World.load(F.mapId, renderer),
    loadJet(F.jetId)]);
  if (F.world !== world) {
    if (F.world) F.scene.remove(F.world.group);
    F.world = world; F.scene.add(world.group); F.scene.fog = world.fog;
    const envScene = new THREE.Scene(); envScene.add(world.sky.clone());
    F.scene.environment = pmrem.fromScene(envScene, 0, 1, 300000).texture;
    world.sun.castShadow = true; world.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(world.sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 10, far: 1200 });
    world.sun.shadow.bias = -0.0003; world.sun.shadow.normalBias = 0.03;
  }
  if (F.jet) F.scene.remove(F.jet.group);
  F.jet = jet; jet.ctl.gear = 0; jet.gearT = 0; jet.doorT = 0;
  jet.setLoadout(true);
  F.scene.add(jet.group);
  const m = MAN[F.jetId];
  F.fm = new FlightModel(m);
  const top = world.maxHeight();
  const cruise = Math.max(top + 1800, 2800);
  F.fm.reset(new THREE.Vector3(-world.size * 0.18, cruise, world.size * 0.12), Math.PI * 0.5, 240);
  F.ap = new Autopilot(F.fm, { cruiseAlt: cruise, center: new THREE.Vector3(0, 0, 0), radius: world.size * 0.28,
                                ground: (x, z) => world.ground(x, z) });
  F.time = 0; F.acc = 0; F.flyby = null;
  F.vort.forEach(r => r.clear()); F.smokeR.clear();
  placeChase(true);
  loading(false);
}

function placeChase(snap) {
  const { f, u } = F.fm.axes();
  const L = MAN[F.jetId].dims.length;
  const want = F.fm.pos.clone().addScaledVector(f, -L * 2.3).add(new THREE.Vector3(0, L * 0.55, 0));
  if (snap) F.camPos.copy(want);
}

const STEP = 1 / 120;
function flightTick(dt) {
  if (!F.fm) return;
  const scale = F.slow ? 0.5 : 1;
  F.acc += Math.min(dt, 0.1) * scale;
  let inp = null;
  while (F.acc >= STEP) {
    inp = F.ap.update(STEP);
    F.fm.step(STEP, { ...inp, gearT: 0 }, null);
    F.time += STEP; F.acc -= STEP;
  }
  const fm = F.fm, o = fm.out, jet = F.jet;
  jet.group.position.copy(fm.pos); jet.group.quaternion.copy(fm.quat);
  if (inp) Object.assign(jet.ctl, { pitch: inp.pitch, roll: inp.roll, yaw: inp.yaw + clamp(o.beta * 4, -0.3, 0.3), throttle: inp.throttle,
                                    ab: inp.ab, brake: inp.brake, aoa: o.alpha * 180 / Math.PI, flap: smooth(160, 110, o.V), gear: 0 });
  jet.update(dt * scale);
  // effects
  const m = MAN[F.jetId];
  const tips = m.anchors.wingtips || [];
  const vs = Math.max(smooth(3.5, 7, o.nz), smooth(12, 22, Math.abs(o.alpha * 57.3))) * smooth(120, 180, o.V);
  tips.slice(0, 2).forEach((tp, i) => F.vort[i].push(jet.anchorWorld(tp), vs, F.time));
  const ex = m.anchors.exhaust || [];
  if (F.smoke && ex.length && (F.smokeR.lastT === undefined || F.time - F.smokeR.lastT > 0.06)) {
    const p = new THREE.Vector3();
    ex.forEach(e => p.add(new THREE.Vector3().fromArray(e.pos)));
    p.divideScalar(ex.length).add(new THREE.Vector3(0, 0, 2));
    F.smokeR.push(jet.anchorWorld(p.toArray()), 1, F.time); F.smokeR.lastT = F.time;
  }
  F.smokeR.mesh.visible = F.smoke;
  // sun shadow follows the jet
  const w = F.world; w.sun.target.position.copy(fm.pos); w.sun.position.copy(fm.pos).addScaledVector(w.sunDir(), 600);
  updateFlightCamera(dt);
  F.vort.forEach(r => r.update(camera.position, F.time, 1.4));
  F.smokeR.update(camera.position, F.time, 40);
  // HUD
  const { f } = fm.axes();
  $('hMan').textContent = F.ap.name;
  $('hSpd').textContent = (o.V * 1.94384 * Math.sqrt(Math.exp(-fm.pos.y / 8800))).toFixed(0);
  $('hMach').textContent = 'M ' + o.mach.toFixed(2);
  $('hAlt').textContent = Math.round(fm.pos.y * 3.28084).toLocaleString();
  $('hAgl').textContent = 'AGL ' + Math.round((fm.pos.y - w.ground(fm.pos.x, fm.pos.z)) * 3.28084).toLocaleString();
  $('hG').textContent = o.nz.toFixed(1);
  $('hAoa').textContent = (o.alpha * 57.2958).toFixed(1);
  $('hHdg').textContent = String(Math.round(((Math.atan2(f.x, -f.z) * 57.2958) + 360) % 360)).padStart(3, '0');
  $('hThr').textContent = Math.round(jet.ctl.throttle * 100) + '%';
  $('hAb').textContent = jet.ctl.ab > 0.5 ? 'AFTERBURNER' : '';
}

function updateFlightCamera(dt) {
  const fm = F.fm, { f, u } = fm.axes(), L = MAN[F.jetId].dims.length, k = 1 - Math.exp(-dt * 5);
  const p = fm.pos;
  if (F.cam === 'chase') {
    const want = p.clone().addScaledVector(f, -L * 2.3).add(new THREE.Vector3(0, L * 0.5, 0)).addScaledVector(u, L * 0.15);
    F.camPos.lerp(want, k);
    camera.position.copy(F.camPos); camera.up.set(0, 1, 0); camera.lookAt(p.clone().addScaledVector(f, L * 0.8));
    camera.fov = 50;
  } else if (F.cam === 'orbit') {
    const a = F.time * 0.25;
    camera.position.set(p.x + Math.cos(a) * L * 2.6, p.y + L * 0.7, p.z + Math.sin(a) * L * 2.6);
    camera.up.set(0, 1, 0); camera.lookAt(p); camera.fov = 45;
  } else if (F.cam === 'flyby') {
    F.flybyT -= dt;
    if (!F.flyby || F.flybyT <= 0 || F.flyby.distanceTo(p) > 1500) {
      const side = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
      F.flyby = p.clone().addScaledVector(fm.vel, 2.6).addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * 30).add(new THREE.Vector3(0, -8, 0));
      F.flybyT = 5.5;
    }
    camera.position.copy(F.flyby); camera.up.set(0, 1, 0); camera.lookAt(p);
    camera.fov = clamp(18 + F.flyby.distanceTo(p) * 0.08, 18, 55);
  } else {   // cockpit
    const eye = F.jet.anchorWorld(MAN[F.jetId].anchors.eye);
    camera.position.copy(eye); camera.up.copy(u); camera.lookAt(eye.clone().addScaledVector(f, 100)); camera.fov = 70;
  }
  camera.near = F.cam === 'cockpit' ? 0.05 : 0.5;
  camera.updateProjectionMatrix();
}

function fillSelect(sel, items, cur) { sel.innerHTML = items.map(([v, t]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${t}</option>`).join(''); }
document.querySelectorAll('#fbar [data-cam]').forEach(b => b.onclick = () => {
  F.cam = b.dataset.cam; document.querySelectorAll('#fbar [data-cam]').forEach(x => x.classList.toggle('on', x === b));
  if (F.cam === 'chase') placeChase(true);
});
$('fSmoke').onclick = () => { F.smoke = !F.smoke; $('fSmoke').classList.toggle('on', F.smoke); if (!F.smoke) F.smokeR.clear(); };
$('fSkip').onclick = () => F.ap?.skip();
$('fSlow').onclick = () => { F.slow = !F.slow; $('fSlow').classList.toggle('on', F.slow); };
$('fJet').onchange = () => { F.jetId = $('fJet').value; startFlight(); };
$('fMap').onchange = () => { F.mapId = $('fMap').value; startFlight(); };

// ================================================================== ATLAS
const ATLAS = await loadAtlas();
const METAS = {};
await Promise.all(ATLAS.map(async a => { METAS[a.id] = await loadMapMeta(a.id); }));
function buildAtlas() {
  $('cards').innerHTML = ATLAS.map(a => {
    const m = METAS[a.id], b = m.airbase;
    const bx = b ? ((b.x / m.size + 0.5) * 100).toFixed(1) : 0, bz = b ? ((b.z / m.size + 0.5) * 100).toFixed(1) : 0;
    return `<div class="card"><div class="img" style="background-image:url(maps/${a.id}/card.jpg)">
        <div class="mini" style="background-image:url(maps/${a.id}/minimap.jpg)">${b ? `<div class="base" style="left:${bx}%;top:${bz}%"></div>` : ''}</div></div>
      <div class="body"><div class="name">${m.name}</div><button class="btn fly" data-map="${a.id}">Fly here ›</button>
        <div class="blurb">${m.blurb}</div>
        <div class="facts"><div><span>AREA</span>${m.size / 1000}×${m.size / 1000} km</div><div><span>PEAK</span>${Math.round(m.hmax).toLocaleString()} m</div>
          <div><span>WATER</span>${m.water === null ? 'none' : m.water + ' m'}</div><div><span>AIRBASE</span>${b ? Math.round(b.y) + ' m · ' + (b.ori === 'EW' ? '09/27' : '18/36') : '—'}</div>
          <div><span>SUN</span>${m.sun.elev}° / ${m.sun.az}°</div></div></div></div>`;
  }).join('');
  $('cards').querySelectorAll('.fly').forEach(b => b.onclick = () => { F.mapId = b.dataset.map; fillSelect($('fMap'), ATLAS.map(a => [a.id, a.name]), F.mapId); showTab('flight', true); });
}

// ================================================================== tabs + loop
let tab = 'hangar';
async function showTab(t, restart = false) {
  tab = t;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  for (const n of ['hangar', 'flight', 'atlas']) $('tab-' + n).classList.toggle('hidden', n !== t);
  orbit.enabled = t === 'hangar';
  canvas.style.visibility = t === 'atlas' ? 'hidden' : 'visible';
  if (t === 'flight' && (!F.fm || restart)) await startFlight();
  if (t === 'hangar') { camera.up.set(0, 1, 0); camera.fov = 35; camera.near = 0.1; camera.updateProjectionMatrix(); setView('34'); }
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

buildRoster(); buildAtlas();
fillSelect($('fJet'), ROSTER.map(id => [id, MAN[id].name]), F.jetId);
fillSelect($('fMap'), ATLAS.map(a => [a.id, a.name]), F.mapId);
await selectHangarJet(H.id);
if (Q.get('view')) setView(Q.get('view'));
if (Q.get('exercise') === '0') setExercise(false);
if (Q.get('mode')) await showTab(Q.get('mode'));
if (Q.get('cam')) document.querySelector(`#fbar [data-cam="${Q.get('cam')}"]`)?.click();

const clock = new THREE.Clock();
let frames = 0;
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (tab === 'hangar') { hangarTick(dt); renderer.render(H.scene, camera); }
  else if (tab === 'flight') { flightTick(dt); renderer.render(F.scene, camera); }
  frames++;
  requestAnimationFrame(loop);
}
loop();

// test hooks (headless Edge harness)
window.__app = { H, F, MAN, setView, showTab, fastForward(sec) { for (let i = 0; i < sec * 30; i++) flightTick(1 / 30); } };
window.__report = () => ({ tab, frames, jet: tab === 'flight' ? F.jetId : H.id, maneuver: F.ap?.name,
  alt: F.fm?.pos.y, V: F.fm?.out.V, nz: F.fm?.out.nz, calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
window.__ready = true;
