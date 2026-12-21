# CONTRAIL — modern jet air combat (v1.1)

A browser jet-combat game with seven Blender-built fighters, four 48 × 48 km eroded-terrain theatres, a flight model
checked against published performance, a radar / RWR / long-range-missile model, and seven game modes. Runs offline on Windows.

## Play

Double-click **`Play Contrail.cmd`**. It starts a local server on port 5210 and opens Edge on the
high-performance GPU. It uses Node.js if it is installed; if not, the built-in Windows PowerShell server
(`serve.ps1`), so no install is needed. To stop, close the minimised "Contrail server" window.

`Play Contrail Showcase.cmd` opens the showcase instead:
- a hangar with a turntable and a live control-surface rig,
- an airshow autopilot demo,
- the map atlas.

Requirements: Windows 10/11, Microsoft Edge or Chrome, and a discrete GPU (it runs at about 240 fps on an RTX 4080
Laptop GPU). Click the game window once to capture the mouse.

## Modes

| Mode | What you do |
|---|---|
| Dogfight | Waves of bandits (1–4 to start, growing each wave). Rearm between waves. Optional AI wingman. |
| Survival | One life. A bandit is added every second wave, and the enemy skill level goes up every second wave. Your score and best are kept. |
| Intercept | An H-6K bomber raid with escorts heads for your airbase. Scramble (runway or airborne) and kill every bomber before it reaches missile-release range. |
| Canyon Run | Time trial through 15 rings routed along the lowest ground of the map. A missed ring adds 5 s. Best times are kept per map. |
| Landing | You start fast and clean on a final approach. Configure, fly the 3° glidepath (PAPI lights and deviation bars) and land. Graded S–F on sink rate, aim point, centreline and speed. |
| Free flight | No threats. Take-offs, landings and manoeuvre practice with the full HUD. |
| Scenic | Just fly: no enemies, no weapons, and no crashes (ground contact fades out and puts you back in the air a few seconds earlier). Each theatre has 8–13 named landmarks found from the terrain (peaks, canyons, open water, rivers, villages, spire fields, the airbase); fly over them to discover them. Progress is kept per map. Try the flyby camera (V) and altitude hold (P). |

Dogfight and Survival have three **engagements**: Merge (bandits 13 km on the nose), BVR (about 36 km head-on: radar and long-range missiles first; the default) and Random (18–30 km at any bearing and heading). Each wave is announced with a bearing, range and altitude call.

There are four difficulty levels: Recruit, Regular, Veteran and Ace. They scale enemy G-tolerance, reaction time,
aim, missile use (tail-only vs all-aspect shots, lock time), flare and beam discipline, and seeker quality. On your
side they scale damage taken, gun aim assist and IR lock time.

## Controls

| Key | Action |
|---|---|
| Mouse | Aim: the jet flies toward the circle (mouse-aim instructor) |
| W / S, A / D, Q / E | Pitch, roll, yaw (any key overrides that axis) |
| Shift / Ctrl, 1…0 | Throttle; above 100% is afterburner |
| Left / right mouse | Gun / fire missile |
| R / T / X | Select IR or radar missile / radar lock (cycles contacts in the ±60° scan cone) / flares + chaff |
| G / F / B / Space | Gear / flaps / speedbrake / wheel brakes |
| V, C (hold) | Camera (chase, cockpit, orbit, flyby), free look |
| P | Altitude and heading hold (climbs over terrain ahead; the mouse looks around; any stick input disengages) |
| U / M / H / Esc / Enter | HUD declutter / mouse-aim on-off / help / pause / respawn |

A gamepad works too:
- left stick: pitch and roll
- triggers: throttle
- bumpers: yaw
- A: gun; B: missile; X: flares; Y: camera
- Back: gear; Start: pause; D-pad: target and weapon

**Combat basics:**
- Guns: put the boresight on the lead ring.
- IR missiles: hold the reticle on a bandit until the growl turns to a steady tone.
- Radar missiles: press T to lock, then fire inside the dashed RMAX arc on the radar scope.
- Missile warning: beam the missile (put it at your 3 or 9 o'clock) and pump flares / chaff.

**Radar and BVR** (scope and RWR at the top right):
- Each jet's radar sees only inside ±60° of the nose, out to its range scaled by the target's signature: an F-22
  sees an F-16 at about 72 km, an F-16 sees an F-22 at about 25 km. Enemies appear on the HUD and minimap only once
  your radar, your wingman's radar (datalink) or your eyes (about 7 km) have them.
- A target flying across your beam with the ground behind it hides in the doppler notch; terrain blocks radar.
- Radar missiles fly on your radar track until they go active (PITBULL, shown under the scope). Lose the track (turn
  more than 60° away, or the target notches) and they fly blind to the predicted point. Crank: turn about 50° off
  after the shot to slow the closure while keeping the target on the scope. The R-27ER is semi-active and needs the
  lock until impact.
- RWR: amber codes are radars searching you, a red diamond means you are locked, a flashing red code or M is a
  missile in the air. Heat-seekers are silent until the missile-approach warner sees them inside about 8 km.
- Missiles: AIM-120D (50 km) and PL-15 (54 km) outrange AIM-120C (40 km) and R-27ER (44 km).
- Defending radar missiles: beam them and drop chaff, ideally low with the ground behind you (that is where the notch
  works best). Beaming at high altitude against a clear sky rarely breaks the lock.

## Aircraft

| Jet | Character |
|---|---|
| F-22A Raptor | Supercruise (M1.79 dry), pitch thrust vectoring, best sustained turn, lowest radar signature, APG-77 (longest-range radar), 2 AIM-9X + 6 AIM-120D |
| F-16C Viper | Light and agile, 9 G, M61 cannon |
| F-15C Eagle | Fastest at altitude (M2.25), big missile load |
| F/A-18E Super Hornet | High-AoA, slower, carrier-strong |
| F-35A Lightning II | Stealth multirole, APG-81, GAU-22 25 mm |
| Su-27 Flanker | Superb turner, GSh-30 30 mm, R-73 / R-27ER |
| J-20 Mighty Dragon | Canards, supercruise (M1.38), no gun, 4 PL-10 + 6 PL-15 (performance estimated) |

Eight liveries fit every jet: Service, Ghost Grey, Arctic, Desert, Splinter Blue, Woodland, Midnight and Display.

## Theatres

| Theatre | Character |
|---|---|
| Jade Strait | Archipelago and fishing villages |
| Red Mesa | Canyonlands with rivers, strata, hoodoos and buttes |
| Iron Alps | Peaks to 4,950 m and a glacial lake |
| Frost Fjords | Fjords and an overcast sky |

Every theatre has an airbase (3.2 km runway, hangars, shelters, tower) and a Day or Golden-hour sky.

## How it is built

| Part | Where |
|---|---|
| Aircraft | `blender/aircraft.py` + `ac_lib.py` + `specs.py` (Blender 5.2, procedural). Writes `models/<id>.glb` plus a JSON manifest (hinged parts, gear, anchors, paint scheme). |
| Props | `blender/props.py` → `models/props.glb` |
| Maps | `blender/maps.py` (numpy droplet erosion; airbase and approach corridors; masks; Cycles cards) → `maps/<id>/` |
| Game | `game.html` + `src/` (three.js r186, vendored, no build step) |
| Main modules | `aero.js` aerodynamics · `flight.js` flight model / FBW / ground · `weapons.js` · `radar.js` sensors / RWR · `ai.js` · `fx.js` effects · `modes.js` · `terrain.js` / `scatter.js` world |

Rebuild commands (from this folder):

```
blender -b --factory-startup --python-exit-code 1 --python blender/aircraft.py -- [--only f16] [--hero renders/hero]
blender -b --factory-startup --python-exit-code 1 --python blender/maps.py -- [--only mesa] [--card]
blender -b --factory-startup --python-exit-code 1 --python blender/props.py
```

Tests (Node + headless Edge):

| Command | Checks |
|---|---|
| `node tools/fmtest.mjs` | Performance vs published bands (all 49 pass) |
| `node tools/play.mjs <png or -> "<query>" "<js>"` | Scripted pilots from `tools/bots.js` |
| `node tools/balance.mjs [jet] [enemy] [rounds] [merge/bvr]` / `node tools/matrix.mjs [rounds] [a:b,...] [merge/bvr]` | Difficulty and airframe balance sims |

## Credits and notes

- three.js (MIT licence, `vendor/three/LICENSE`).
- All aircraft, props, terrain, textures and sounds are generated by this project's own scripts; there are no
  third-party art assets.
- Aircraft shapes and numbers follow public figures. J-20 and H-6K performance is estimated.
- **Known limits:**
  - No mid-air collisions.
  - Ground handling is simplified (no crosswind).
  - Voice callouts use the Windows speech voices.
