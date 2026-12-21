// Flight-model performance check: derived numbers vs published / commonly cited figures.
// node tools/fmtest.mjs            -> table + pass/fail per metric (tolerance bands)
import fs from 'node:fs';
import * as A from '../src/aero.js';

const ids = ['f16', 'f22', 'f15', 'f18', 'f35', 'su27', 'j20'];
// reference bands [lo, hi]. Sources: manufacturer / service fact sheets and common reference works; turn rates are
// widely quoted approximations (sustained at ~3 km, best Mach), so the bands are deliberately wide.
const REF = {
  f16:  { vmaxSL: [1.10, 1.25], vmaxHi: [1.85, 2.1], superMil: [0, 1.05], turnS: [16, 21], vs: [58, 72], climb: [190, 300] },
  f22:  { vmaxSL: [1.15, 1.45], vmaxHi: [2.0, 2.3], superMil: [1.45, 1.8], turnS: [17, 24], vs: [52, 68], climb: [200, 320] },
  f15:  { vmaxSL: [1.10, 1.25], vmaxHi: [2.2, 2.55], superMil: [0, 1.0], turnS: [15, 20], vs: [55, 70], climb: [200, 320] },
  f18:  { vmaxSL: [0.95, 1.12], vmaxHi: [1.6, 1.85], superMil: [0, 1.0], turnS: [14, 19], vs: [52, 68], climb: [150, 250] },
  f35:  { vmaxSL: [0.95, 1.12], vmaxHi: [1.5, 1.65], superMil: [0, 1.0], turnS: [14, 19], vs: [55, 72], climb: [150, 260] },
  su27: { vmaxSL: [1.10, 1.25], vmaxHi: [2.1, 2.4], superMil: [0, 1.0], turnS: [17, 22], vs: [55, 70], climb: [220, 320] },
  j20:  { vmaxSL: [1.10, 1.30], vmaxHi: [1.85, 2.05], superMil: [1.2, 1.6], turnS: [15, 22], vs: [52, 70], climb: [180, 300] },
};

let fails = 0;
const rows = [];
for (const id of ids) {
  const man = JSON.parse(fs.readFileSync(new URL(`../models/${id}.json`, import.meta.url)));
  const P = A.params(man, false);                // clean airframe for the comparisons
  const mSL = A.vmax(P, 0, 1) / A.atm(0).a;
  const mHi = A.vmax(P, 11000, 1) / A.atm(11000).a;
  const mMil = A.vmax(P, 11000, 0) / A.atm(11000).a;
  let best = { rate: 0, n: 0, M: 0 };
  for (let M = 0.4; M <= 1.2; M += 0.02) { const t = A.sustainedTurn(P, 3000, M); if (t.rate > best.rate) best = { ...t, M }; }
  let inst = { rate: 0, M: 0 };
  for (let M = 0.3; M <= 1.2; M += 0.02) { const t = A.instTurn(P, 3000, M); if (t.rate > inst.rate) inst = { ...t, M }; }
  const vs = A.stallSpeed(P, 0, 0);
  const climb = A.climbRate(P, 0, 0.9, 1);
  const r = REF[id];
  const chk = (v, [lo, hi]) => { const ok = v >= lo && v <= hi; if (!ok) fails++; return `${v.toFixed(v > 20 ? 0 : 2)}${ok ? ' ' : '!'}`; };
  rows.push([id, chk(mSL, r.vmaxSL), chk(mHi, r.vmaxHi), chk(mMil < 1.0 ? 0 : mMil, r.superMil),
             `${chk(best.rate, r.turnS)}@M${best.M.toFixed(2)} ${best.n.toFixed(1)}g`, `${inst.rate.toFixed(0)}@M${inst.M.toFixed(2)}`,
             chk(vs, r.vs), chk(climb, r.climb), P.K.toFixed(3)]);
}
const head = ['jet', 'Mmax SL', 'Mmax 11km', 'supercruise', 'sust turn 3km °/s', 'inst °/s', 'Vstall m/s', 'climb m/s', 'K'];
const w = head.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)) + 2);
console.log(head.map((h, i) => h.padEnd(w[i])).join(''));
for (const r of rows) console.log(r.map((c, i) => String(c).padEnd(w[i])).join(''));
console.log(fails ? `\n${fails} metric(s) outside the reference band ('!')` : '\nall metrics inside the reference bands');
process.exitCode = fails ? 1 : 0;
