// Scripted pilots for tools/play.mjs (pasted into the page). Each returns the Controls.update() input shape.
// takeoff(): full AB, rotate at 1.2 Vs, gear up at 30 m, climb at 12 deg, then a 60-deg bank turn.
window.BOTS = {
  takeoff(log) {
    const g = window.__game, fm = g.G.player.fm;
    const P = fm.P; let t = 0, gear = 1, phase = 'roll';
    return (dt) => {
      t += dt;
      const o = fm.out, att = fm.attitude(), vs = Math.sqrt(2 * P.m * 9.81 / (1.225 * P.S * (P.clA * P.aStall * 0.92 + 0.35 * 0.5)));
      const inp = { pitch: 0, roll: 0, yaw: 0, throttle: 1, ab: 1, brake: 0, flap: 0.5, wheelBrake: 0, gear };
      if (fm.onGround) { phase = 'roll'; if (o.V > vs * 1.2) inp.pitch = 0.55; }
      else {
        const agl = fm.pos.y - g.G.world.ground(fm.pos.x, fm.pos.z);
        if (agl > 30) { gear = 0; inp.gear = 0; inp.flap = 0; }
        inp.pitch = Math.max(-1, Math.min(1, (12 * Math.PI / 180 - att.pitch) * 3));
        inp.roll = Math.max(-1, Math.min(1, -att.bank * 2));
        if (t > 40) { inp.roll = Math.max(-1, Math.min(1, (60 * Math.PI / 180 - att.bank) * 2)); inp.pitch = 0.5; phase = 'turn'; }
      }
      if (log && Math.round(t * 60) % 300 === 0) log.push({ t: +t.toFixed(1), phase, ...g.report() });
      return inp;
    };
  },
  // landing: start on a 3-degree glide path 6 km out, gear + full flaps, ~1.3 Vs, flare at 8 m
  approach(log) {
    const g = window.__game, fm = g.G.player.fm, rw = g.G.mode?.rw || g.G.world.runway, P = fm.P; let t = 0;
    const rho = 1.225 * Math.pow(1 - 2.2558e-5 * rw.y, 4.2559);       // field elevation density
    const vs = Math.sqrt(2 * P.m * 9.81 / (rho * P.S * (P.clA * P.aStall * 0.92 + 0.35)));
    const vapp = vs * 1.3, td = { x: rw.x - rw.dir.x * (rw.length / 2 - 400), z: rw.z - rw.dir.z * (rw.length / 2 - 400) };
    return (dt) => {
      t += dt;
      const o = fm.out, att = fm.attitude();
      const inp = { pitch: 0, roll: 0, yaw: 0, throttle: 0.6, ab: 0, brake: 0, flap: 1, wheelBrake: 0, gear: 1 };
      if (fm.onGround) { inp.throttle = 0; inp.wheelBrake = o.V < 60 ? 1 : 0.3; inp.brake = 1; return inp; }
      const dx = td.x - fm.pos.x, dz = td.z - fm.pos.z, dist = dx * rw.dir.x + dz * rw.dir.z;
      const lat = dx * -rw.dir.z + dz * rw.dir.x;              // + = touchdown point to the right... cross-track
      const hgt = fm.pos.y - fm.gearH - rw.y;
      const gs = Math.max(0, dist) * Math.tan(3 * Math.PI / 180);
      const flare = hgt < 9;
      const vsCmd = flare ? -0.7 - hgt * 0.1 : Math.max(-14, Math.min(4, (gs - hgt) * 0.25 - o.V * Math.sin(3 * Math.PI / 180)));
      inp.pitch = Math.max(-1, Math.min(1, (vsCmd - fm.vel.y) * 0.08 + (flare ? 0 : 0.05)));
      if (flare && att.pitch > 11 * Math.PI / 180) inp.pitch = Math.min(inp.pitch, -0.2);   // never past touchdown attitude
      const hdgT = Math.atan2(rw.dir.x, -rw.dir.z) + Math.max(-0.35, Math.min(0.35, -lat * 0.004));
      const herr = Math.atan2(Math.sin(hdgT - att.heading), Math.cos(hdgT - att.heading));
      inp.roll = Math.max(-1, Math.min(1, (Math.max(-0.4, Math.min(0.4, herr * 3)) - att.bank) * 2.5));
      inp.throttle = Math.max(0.05, Math.min(1, 0.55 + (vapp - o.V) * 0.05));
      inp.brake = o.V > vapp + 8 ? 1 : 0;
      if (flare) inp.throttle = 0;
      if (log && Math.round(t * 60) % 120 === 0) log.push({ t: +t.toFixed(1), dist: Math.round(dist), hgt: +hgt.toFixed(1), lat: Math.round(lat), ...g.report() });
      return inp;
    };
  },
};
