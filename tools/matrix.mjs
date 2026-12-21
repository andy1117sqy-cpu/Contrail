// Cross-airframe balance: Veteran AI flies jet A (blue) vs a Veteran AI in jet B (red), 1v1, N rounds each.
// node tools/matrix.mjs [rounds]     -> prints one JSON line per matchup and a summary table
import { execFileSync } from 'node:child_process';
const rounds = +(process.argv[2] || 4);
const start = process.argv[4] || 'merge';          // engagement: merge | bvr | random
// optional 3rd arg: "a:b,c:d" to run only those matchups
const pairs = process.argv[3] ? process.argv[3].split(',').map(s => s.split(':')) : [['f22', 'f16'], ['f22', 'su27'], ['f16', 'su27'], ['f15', 'su27'], ['f18', 'f35'], ['j20', 'f15'], ['f35', 'f16'], ['j20', 'su27']];
const rows = [];
for (const [a, b] of pairs) {
  const js = `await import('/tools/duel.js'); const r = await window.duel(${rounds}, 180, 'veteran');
    return { win: r.filter(x => x.redLeft === 0 && x.playerAlive).length, loss: r.filter(x => !x.playerAlive).length,
             draw: r.filter(x => x.redLeft > 0 && x.playerAlive).length, t: Math.round(r.reduce((s, x) => s + x.t, 0) / r.length) };`;
  try {
    const out = execFileSync('node', ['tools/play.mjs', '-', `auto=1&mode=dogfight&jet=${a}&map=strait&spawn=air&count=1&diff=veteran&enemy=${b}&start=${start}`, js],
                             { encoding: 'utf8', maxBuffer: 1 << 24, timeout: 900000 });
    const m = out.match(/RESULT (.*)/); const r = m ? JSON.parse(m[1]) : null;
    rows.push({ a, b, ...r }); console.log(JSON.stringify({ a, b, ...r }));
  } catch (e) { console.log(JSON.stringify({ a, b, error: String(e).slice(0, 200) })); }
}
console.log('\nmatchup        W-L-D   avg s');
for (const r of rows) console.log(`${(r.a + ' vs ' + r.b).padEnd(14)} ${r.win}-${r.loss}-${r.draw}   ${r.t}`);
