// BVR probe (pasted via tools/play.mjs): one engagement flown by AIs, logging every launch (range, type, aspect),
// missile outcomes, pilot state time and first-detection ranges. window.bvrProbe(sec, playerDiff) -> summary
window.bvrProbe = async function (sec = 150, pd = 'veteran') {
  const g = window.__game, G = g.G;
  await window.duel(1, 1, pd);                          // reuse the duel harness to set up a fresh engagement
  const launches = [], firstSeen = {};
  const orig = G.combat.fireMissile.bind(G.combat);
  G.combat.fireMissile = (e, type, tgt) => {
    const m = orig(e, type, tgt);
    if (m) launches.push({ t: +G.t.toFixed(1), team: e.team, jet: e.man.id, type, name: m.name, d: Math.round(e.fm.pos.distanceTo(tgt.fm.pos)) });
    return m;
  };
  const P = G.player;
  let t = 0;
  while (t < sec) {
    g.run(1, 'ai'); t += 1;
    for (const e of G.ents) for (const o of e.radar?.contacts.keys() || []) {
      const k = e.team + ':' + e.man.id + '>' + o.man.id;
      if (!firstSeen[k]) firstSeen[k] = Math.round(e.fm.pos.distanceTo(o.fm.pos));
    }
    if (!P.alive || !G.ents.some(e => e.team === 'red' && e.alive)) break;
  }
  const ev = G.combat.events || [];
  return { t, playerAlive: P.alive, redAlive: G.ents.filter(e => e.team === 'red' && e.alive).length,
           launches, firstSeen, outcomes: ev.filter(e => e.ev === 'miss' || e.ev === 'hit').map(e => `${e.team[0]}:${e.type}:${e.ev}${e.why ? ':' + e.why : ''}`),
           pState: P.pilot?.stateT && Object.fromEntries(Object.entries(P.pilot.stateT).map(([k, v]) => [k, Math.round(v)])),
           rState: G.ents.filter(e => e.team === 'red').map(e => e.pilot?.stateT && Object.fromEntries(Object.entries(e.pilot.stateT).map(([k, v]) => [k, Math.round(v)]))) };
};
