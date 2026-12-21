// Contrail aerodynamics + propulsion (pure functions, no three.js: shared by the game and tools/fmtest.mjs).
// One parameter set per airframe: manifest perf (published) + the AERO table below (tuned so the derived performance
// lands near published figures; run `node tools/fmtest.mjs` after any change).

export const G = 9.80665;
const D2R = Math.PI / 180;

// cd0: subsonic zero-lift drag; mcrit: drag-rise Mach; wave: peak transonic CD0 multiplier; sup: supersonic CD0 multiplier
// clA: lift slope /rad; stall: CLmax AoA (deg); e: Oswald efficiency; ram: afterburner ram gain with Mach;
// milRam: dry thrust gain with Mach (supercruise engines higher); stores: CD0 per pair of external missiles
export const AERO = {
  f16:  { cd0: 0.0175, mcrit: 0.90, wave: 2.6, sup: 1.9, clA: 3.9, stall: 28, e: 1.10, ram: 0.70, milRam: 0.0, stores: 0.0012 },
  f22:  { cd0: 0.0155, mcrit: 0.93, wave: 2.2, sup: 1.7, clA: 3.7, stall: 34, e: 1.40, ram: 0.55, milRam: 0.55, stores: 0.0 },
  f15:  { cd0: 0.0205, mcrit: 0.92, wave: 2.1, sup: 1.22, clA: 3.8, stall: 30, e: 1.00, ram: 1.12, milRam: 0.0, stores: 0.0012 },
  f18:  { cd0: 0.0225, mcrit: 0.88, wave: 2.6, sup: 1.8, clA: 4.1, stall: 34, e: 1.15, ram: 0.86, milRam: 0.0, stores: 0.0012 },
  f35:  { cd0: 0.0185, mcrit: 0.87, wave: 2.7, sup: 1.95, clA: 3.8, stall: 32, e: 1.60, ram: 0.72, milRam: 0.0, stores: 0.0 },
  su27: { cd0: 0.0185, mcrit: 0.90, wave: 2.35, sup: 1.33, clA: 4.0, stall: 30, e: 1.10, ram: 0.94, milRam: 0.0, stores: 0.0014 },
  h6k:  { cd0: 0.0210, mcrit: 0.78, wave: 3.0, sup: 2.0, clA: 4.6, stall: 15, e: 0.85, ram: 0.0, milRam: 0.10, stores: 0.0015 },
  j20:  { cd0: 0.0170, mcrit: 0.90, wave: 2.5, sup: 1.8, clA: 3.8, stall: 32, e: 1.20, ram: 0.54, milRam: 0.62, stores: 0.0 },
};

export function params(man, stores = true) {
  const p = man.perf, a = AERO[man.id] || AERO.f16;
  const wingSpan = man.dims.span - (man.weapons?.some(w => /aim9|r73|pl10/.test(w.kind)) ? 0.5 : 0);
  const AR = wingSpan * wingSpan / p.wing_m2;
  const nStores = stores ? (man.weapons || []).length / 2 : 0;
  return {
    id: man.id, m: p.mass_kg, S: p.wing_m2, AR, K: 1 / (Math.PI * AR * a.e),
    cd0: a.cd0 + a.stores * nStores, mcrit: a.mcrit, wave: a.wave, sup: a.sup,
    clA: a.clA, aStall: a.stall * D2R, ram: a.ram, milRam: a.milRam,
    Tmil: p.thrust_mil_kn * 1000, Tab: p.thrust_ab_kn * 1000,
    gmax: p.g_max, aoaMax: p.aoa_max * D2R, roll: p.roll_dps * D2R, machMax: p.mach_max, tvc: p.tvc !== 'none',
  };
}

// ISA troposphere + exponential stratosphere
export function atm(h) {
  h = Math.max(h, -500);
  let T, rho;
  if (h < 11000) { T = 288.15 - 0.0065 * h; rho = 1.225 * Math.pow(T / 288.15, 4.2559); }
  else { T = 216.65; rho = 0.36392 * Math.exp(-(h - 11000) / 6341.6); }
  return { rho, a: Math.sqrt(1.4 * 287.05 * T), sigma: rho / 1.225 };
}

export function CL(P, alpha, flap = 0) {
  const s = Math.sign(alpha), x = Math.abs(alpha);
  const a0 = P.aStall, clmax = P.clA * a0 * 0.92;          // gentle top of the lift curve
  let cl;
  if (x <= a0 * 0.75) cl = P.clA * x;
  else if (x <= a0) { const t = (x - a0 * 0.75) / (a0 * 0.25); cl = P.clA * a0 * 0.75 + (clmax - P.clA * a0 * 0.75) * Math.sin(t * Math.PI / 2); }
  else cl = clmax * Math.max(0.45, 1 - (x - a0) / (Math.PI / 2 - a0) * 0.85);   // post-stall
  return s * cl + flap * 0.35 * Math.cos(alpha);
}
export function CLmax(P, flap = 0) { return P.clA * P.aStall * 0.92 + flap * 0.35; }

export function CD0(P, M) {
  let k;
  if (M < P.mcrit) k = 1;
  else if (M < 1.1) { const t = (M - P.mcrit) / (1.1 - P.mcrit); k = 1 + (P.wave - 1) * Math.sin(t * Math.PI / 2); }
  else k = P.sup + (P.wave - P.sup) * Math.exp(-(M - 1.1) * 4);
  let cd = P.cd0 * k;
  if (M > P.machMax) cd += 0.25 * (M - P.machMax);          // structural / inlet limit: a soft wall
  return cd;
}

export function CD(P, M, cl, alpha, extra = 0) {
  const K = P.K * (M > 1 ? 1 + 0.9 * (M - 1) : 1);
  return CD0(P, M) + K * cl * cl + 0.9 * Math.pow(Math.max(0, Math.abs(alpha) - P.aStall * 0.6), 2) + extra;
}

// Installed thrust. Ram gain is suppressed at low altitude (engines there are held back by compressor-face
// temperature / pressure limits), which is what caps real fighters near Mach 1.1-1.2 at sea level.
export function thrust(P, h, M, thr, ab) {
  const { sigma } = atm(h);
  const inst = 0.9;
  const dry = P.Tmil * Math.min(Math.max(thr, 0), 1) * Math.pow(sigma, 0.95) * (1 + P.milRam * M * (1.25 - 0.85 * sigma) - 0.1 * M * M);
  const wet = (P.Tab - P.Tmil) * Math.min(Math.max(ab, 0), 1) * Math.pow(sigma, 0.8) * (1 + P.ram * M * (1.25 - 0.85 * sigma));
  return Math.max(0, (dry + wet) * inst);
}

// ------------------------------------------------------------------ analytic performance (for tools/fmtest.mjs)
export function stallSpeed(P, h = 0, flap = 0) {
  return Math.sqrt(2 * P.m * G / (atm(h).rho * P.S * CLmax(P, flap)));
}
// level-flight excess thrust at speed V (N)
function excess(P, h, V, ab) {
  const { rho, a } = atm(h), M = V / a, q = 0.5 * rho * V * V;
  const cl = P.m * G / (q * P.S);
  const alpha = cl / P.clA;
  return thrust(P, h, M, 1, ab) - q * P.S * CD(P, M, cl, alpha);
}
export function vmax(P, h, ab = 1) {
  const { a } = atm(h);
  let lo = 150, hi = 3.2 * a;
  if (excess(P, h, hi, ab) > 0) return hi;
  // highest V with positive excess thrust (scan down, then bisect)
  let v = hi;
  while (v > lo && excess(P, h, v, ab) < 0) v -= 5;
  if (v <= lo) return NaN;
  let a1 = v, b1 = v + 5;
  for (let i = 0; i < 40; i++) { const m = (a1 + b1) / 2; if (excess(P, h, m, ab) > 0) a1 = m; else b1 = m; }
  return a1;
}
export function sustainedTurn(P, h, M, ab = 1) {
  const { rho, a } = atm(h), V = M * a, q = 0.5 * rho * V * V, qS = q * P.S;
  const T = thrust(P, h, M, 1, ab);
  // CL where drag = thrust (ignore the high-AoA term inside the usable range)
  const K = P.K * (M > 1 ? 1 + 0.9 * (M - 1) : 1);
  const clT = Math.sqrt(Math.max(0, (T / qS - CD0(P, M)) / K));
  const n = Math.min(qS * Math.min(clT, CLmax(P)) / (P.m * G), P.gmax);
  if (n <= 1) return { n, rate: 0 };
  return { n, rate: G * Math.sqrt(n * n - 1) / V / D2R };
}
export function instTurn(P, h, M) {
  const { rho, a } = atm(h), V = M * a, qS = 0.5 * rho * V * V * P.S;
  const n = Math.min(qS * CLmax(P) / (P.m * G), P.gmax);
  return { n, rate: n > 1 ? G * Math.sqrt(n * n - 1) / V / D2R : 0 };
}
export function climbRate(P, h, M, ab = 1) {
  const V = M * atm(h).a;
  return excess(P, h, V, ab) * V / (P.m * G);
}
