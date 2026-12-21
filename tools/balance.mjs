// Difficulty balance: a Regular-skill AI flies the player's jet against 1 enemy of each difficulty.
// node tools/balance.mjs [jet] [enemy] [rounds]
import { execFileSync } from 'node:child_process';
const [, , jet = 'f16', enemy = 'f16', rounds = '4'] = process.argv;
const rows = [];
for (const diff of ['recruit', 'regular', 'veteran', 'ace']) {
  const js = `await import('/tools/duel.js'); const r = await window.duel(${rounds}, 180, 'regular');
    return { win: r.filter(x => x.redLeft === 0 && x.playerAlive).length, loss: r.filter(x => !x.playerAlive).length,
             draw: r.filter(x => x.redLeft > 0 && x.playerAlive).length, t: Math.round(r.reduce((a, x) => a + x.t, 0) / r.length),
             redL: r.reduce((a, x) => a + x.launches.red, 0), redH: r.reduce((a, x) => a + x.hits.red, 0),
             bluL: r.reduce((a, x) => a + x.launches.blue, 0), bluH: r.reduce((a, x) => a + x.hits.blue, 0),
             gunR: r.reduce((a, x) => a + (x.gunHits?.red || 0), 0), gunB: r.reduce((a, x) => a + (x.gunHits?.blue || 0), 0) };`;
  const out = execFileSync('node', ['tools/play.mjs', '-', `auto=1&mode=dogfight&jet=${jet}&map=strait&spawn=air&count=1&diff=${diff}&enemy=${enemy}&start=${process.argv[6] || 'merge'}`, js],
                           { encoding: 'utf8', maxBuffer: 1 << 24 });
  const m = out.match(/RESULT (.*)/);
  rows.push({ diff, ...(m ? JSON.parse(m[1]) : { error: out.slice(-300) }) });
  console.log(JSON.stringify(rows[rows.length - 1]));
}
