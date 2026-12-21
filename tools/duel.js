// Balance sim (pasted into game.html via tools/play.mjs): the player's jet is flown by an AI of difficulty `pd`
// against S.count enemies of difficulty S.diff. Runs `rounds` engagements of up to `sec` seconds; returns outcomes.
window.duel = async function (rounds = 4, sec = 150, pd = 'regular') {
  const g = window.__game, G = g.G, out = [];
  // the page's own animation loop must not tick the game while we await (it double-spawned the wave: 2v1 duels)
  G.running = false;
  // an auto-started sortie may still be loading its first wave: let it land before we clear the field
  for (let k = 0; k < 100 && (G.spawning || G.waveState === 'spawn'); k++) await new Promise(r => setTimeout(r, 50));
  for (let r = 0; r < rounds; r++) {
    for (let k = 0; k < 100 && G.spawning; k++) await new Promise(q => setTimeout(q, 50));
    // fresh engagement: clear enemies, respawn player airborne, spawn the wave immediately
    for (const e of [...G.ents]) if (!e.isPlayer) { G.scene.remove(e.jet.group, e.smoke.mesh); }
    G.ents = [G.player]; G.combat.reset(); G.combat.events = []; G.combat.gunHits = { blue: 0, red: 0 };
    G.waveState = 'none'; G.wave = 0; G.score.kills = 0; G.score.deaths = 0;
    g.S.spawn = 'air'; await g.spawn();
    g.autopilot(pd);
    // spawn() set waveState = 'spawn'; one tick starts the (async) wave, then wait for it
    G.waveState = 'spawn'; g.run(1 / 60, 'ai');
    for (let k = 0; k < 100 && (G.waveState !== 'active' || G.spawning); k++) await new Promise(r => setTimeout(r, 50));
    let t = 0;
    while (t < sec) {
      g.run(5, 'ai'); t += 5;
      const red = G.ents.filter(e => e.team === 'red' && e.alive).length;
      if (!G.player.alive || red === 0) break;
    }
    const ev = G.combat.events || [];
    const cnt = (f) => ev.filter(f).length;
    out.push({ round: r, t, playerAlive: G.player.alive, kills: G.score.kills, reds: G.ents.filter(e => e.team === 'red').length,
      redLeft: G.ents.filter(e => e.team === 'red' && e.alive).length,
      launches: { blue: cnt(e => e.ev === 'launch' && e.team === 'blue'), red: cnt(e => e.ev === 'launch' && e.team === 'red') },
      hits: { blue: cnt(e => e.ev === 'hit' && e.team === 'blue'), red: cnt(e => e.ev === 'hit' && e.team === 'red') },
      maxReds: Math.max(...[1, G.ents.filter(e => e.team === 'red').length]),
      why: G.player.alive ? '' : document.getElementById('crashWhy').textContent,
      redHp: G.ents.filter(e => e.team === 'red').map(e => Math.round(e.hp)).join('/'),
      blueCrash: G.player.fm.crashed || '', redCrash: G.ents.filter(e => e.team === 'red').map(e => e.fm.crashed || '').join('/'),
      misses: ev.filter(e => e.ev === 'miss').map(e => e.team[0] + ':' + e.type + ':' + e.why),
      gunHits: G.combat.gunHits, trigger: G.combat.trigger, hp: Math.round(G.player.hp) });
    G.combat.trigger = { blue: 0, red: 0 };
  }
  return out;
};
