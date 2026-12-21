# CONTRAIL — modern jet air-combat game

Browser game (three.js 0.186, vendored, offline) with Blender-built aircraft and Blender/numpy-built terrain.
Arcade-sim hybrid: a real energy/lift/drag model under a fly-by-wire rate controller, so jets feel
heavy and distinct, but a newcomer can still point and shoot.

Stage gate (user request): **plan → models → showcase → user review → full game.**
Nothing past Phase 3 is built until the user has seen the showcase.

---

## 1. Pillars

1. **Motion first.** Every jet moves the way the real one does. Its control surfaces deflect from the
   flight-control laws, not a canned animation. That means flaperons, stabilators, rudders, leading-edge
   flaps, canards, thrust-vectoring nozzles, airbrakes, and afterburner nozzles that open.
2. **Distinct airframes.** Each type has its own real dimensions and its own performance numbers: thrust,
   mass, wing area, roll rate, G limit, AoA limit, and whether it has TVC. That makes an F-16 and an F-22 fight differently.
3. **Readable air combat.** Lead-computing gunsight, missile seeker cones, flares, and RWR. There is a
   third-person chase camera and a cockpit-style HUD view.
4. **Big skies, real terrain.** The maps are 64 km × 64 km of eroded heightmap terrain. You can fly low in the canyons.

## 2. Roster (Phase 1 models)

| ID | Aircraft | Role in game | Signature motion parts |
|---|---|---|---|
| f22 | F-22A Raptor | 5th-gen air dominance | 2D TVC (pitch) nozzles, canted twin rudders, flaperons, all-moving stabs, LEFs, weapon-bay doors |
| f16 | F-16C Fighting Falcon | agile 4th-gen | single rudder, flaperons, stabilators, LEFs, split speedbrake, wingtip AIM-9s |
| f15 | F-15C Eagle | heavy interceptor | big dorsal speedbrake, twin rudders, ailerons + flaps, stabilators |
| f18 | F/A-18E Super Hornet | carrier multirole | LEX, canted tails, LEF/TEF schedule, rudder toe-in |
| f35 | F-35A Lightning II | stealth multirole | DSI intake, canted tails, single nozzle |
| su27 | Su-27 Flanker | the classic adversary | dorsal speedbrake, twin tails, wide-set engine nacelles, LE slats |
| j20 | J-20 Mighty Dragon | canard stealth fighter | all-moving canards, all-moving ventral fins, DSI |

Real dimensions in metres; nose along +Z (three.js), up +Y.

## 3. Model pipeline (Blender 5.2, `blender/`)

- `ac_lib.py`: generic parametric builders.
  - **Fuselage loft.** Stations along the length, each a superellipse section with width,
    top and bottom height, camber and chine sharpness. Builds a smooth or faceted (stealth) body.
  - **Lifting surfaces.** Wings and tails are polyline planforms with NACA-like thickness. They are split into
    cells along span × chord, so each control surface comes out as its **own object**, with its origin and
    local X axis on the real hinge line.
  - **Parts.** Intakes (caret, chin, rectangular, nacelle, DSI bump), nozzles (round with petals, 2D
    rectangular), canopy plus pilot, missiles, pylons, and nav-light markers.
- `aircraft.py`: one spec dict per jet → build → `models/<id>.glb` + `models/<id>.json`.
  - The JSON is the part manifest: role of each movable part, deflection limits, hinge sense,
    nozzle and AB anchor points, gun port, weapon stations, and camera anchors.
- Materials by name (the app swaps in its own shaders): `paint`, `paint_dark`, `paint_accent`, `canopy`,
  `metal`, `nozzle`, `intake`, `tire`, `glow_ab`, `pilot`, `missile`.
- Budget: ≤ 30 k triangles and ≤ 1.5 MB per jet; verified with `glb_report.py`.
- Hero renders (Cycles) → `showcase/img/<id>.jpg` for the hangar cards.

## 4. Atlas (`blender/maps.py`, numpy inside Blender)

Each map is a 64 km square heightmap at 1024², built from domain-warped ridged noise and then grid
hydraulic + thermal erosion. Outputs are `maps/<id>/height.bin` (uint16), `albedo.jpg` (biome
colouring from height, slope and moisture), `meta.json`, and a Cycles preview card rendered from the displaced mesh.

| ID | Name | Character |
|---|---|---|
| strait | Jade Strait | green archipelago and open sea, islands for masking |
| mesa | Red Mesa | desert plateau cut by deep river canyons, for canyon runs |
| alps | Iron Alps | snow peaks to 4 km, glacial valleys and lakes |
| fjord | Frost Fjords | sheer fjords into a cold sea, polar light |

Later: an open-ocean carrier map, and night or dusk variants of each map.

## 5. Flight model (`src/flight.js`, shared by showcase and game)

- **State:** position, orientation quaternion, velocity, angular rate, fuel, G.
- **Forces:** thrust (mil/AB with an altitude lapse), lift `CL(α)` with stall break, drag `CD0 + k·CL²`
  plus wave-drag rise near Mach 1, gravity, and side force from β.
- **FBW layer:** the stick commands pitch rate (G-limited, AoA-limited) and roll rate, with per-type limits;
  rudder commands yaw with β damping. TVC jets keep pitch authority at low speed and hold a higher AoA limit.
- **Surface mixer:** commanded moments → stabilator, flaperon/aileron, rudder, canard, TVC, plus schedules
  (LEF and TEF vs. AoA and Mach, speedbrake, AB nozzle area vs. throttle).
  The mixer output drives the GLB parts **and** feeds back as a visual check of the motion.
- **Effects:** afterburner cone with shock diamonds, heat haze, wingtip vortices above about 5 G, vapour over the
  LEX at high AoA, contrails above 8 km, and the sound of engine spool and wind.

## 6. Game (Phase 4+, after showcase review)

- **Modes:** Dogfight (1v1 to 4v4), Free Flight, Intercept (bombers and escorts), and Survival waves.
- **Weapons:** gun (lead-computing pipper), IR missiles (seeker cone, flares defeat), radar missiles (lock, RWR).
- **AI:** energy-aware BFM state machine (pursuit, lag, defend, extend), skill levels, and sparse enemies by default.
- **Cameras:** chase, cockpit/HUD, padlock look, and a cinematic replay of a kill.
- **UI:** hangar (jet + loadout), atlas (map, time of day, weather), and a pause/settings menu.
  Controls: mouse aim or keyboard/gamepad stick.
- **Tests:** headless-Edge harness (`tools/play.mjs`), and a bot-vs-bot sim for balance between airframes.

## 7. Phases

| # | Phase | Output |
|---|---|---|
| 0 | Plan | this file |
| 1 | Fighter models | `blender/*.py` → `models/*.glb/json`, hero renders |
| 2 | Atlas | `blender/maps.py` → `maps/*`, preview cards |
| 3 | **Showcase** | `showcase.html`: hangar turntable, live control-surface rig, maneuver demo over each map, atlas |
| — | **User review** | stop here, collect feedback |
| 4 | Flight model tuning + controls | playable free flight |
| 5 | Weapons, AI, dogfight mode | first playable combat |
| 6 | Effects, audio, HUD polish | |
| 7 | More modes, balance sims, packaging | `Play Contrail.cmd` |

## 8. Progress log

- 2026-11-22: plan written.
- 2026-11-23: Phase 1 models built and refined (user asked for more realism and a check of joints and wings).
  - **Joints.** Static wing, LEX, fin and ventral roots are sunk 0.35 m into the fuselage, so no seams open.
    Intake trunks now run aft and blend into the wing root.
  - **Hinges.** Verified with a deflection render: every control surface rotates about its own hinge line.
  - **Details added:**
    - Petal nozzles with recessed seams. The F-35 and J-20 have serrated exits; the F-22 has saw-tooth 2D flaps.
      Every nozzle has an AB liner, a glowing flameholder and a tail cone.
    - Landing gear (oleo, torque link, single and twin wheels) as retracting parts, with auto-placed bay doors.
    - Cockpit: coaming, MFD, HUD glass, side consoles, ejection seat. Hollow canopy bows.
    - Probes, blade antennas, fin-tip pods, the F-16 drag-chute housing, and the Su-27 IRST and tail stinger.
    - F-15 and F/A-18 intake splitter plates, DSI bumps, EOTS windows, the F-35 gun bulge and the F-15 stab dogtooth.
  - **Paint schemes.** `blender/paint.py` renders each livery from object-space position and normal. The scheme
    dict is written into `models/<id>.json`, and the three.js shader must reproduce the same formula.
  - **Checks.** Heights match published figures (with gear). glb_report gives 7 GLBs, 2.6 MB, 92k triangles,
    0 over budget.
  - **Renders:** `renders/hero/<id>.jpg`, `_rear.jpg` and `_flight.jpg`; `renders/audit/` (close-ups, gear, deflection);
    `renders/views/` (ortho three-views).
  - **Build command:** `blender -b --factory-startup --python-exit-code 1 --python blender/aircraft.py -- [--only ids]
    [--audit DIR] [--hero DIR] [--views DIR]`
- 2026-11-23: Phase 2 atlas built. Four 48 km maps (strait, mesa, alps, fjord).
  - **Erosion.** The grid pipe-model erosion barely moved material, so it was replaced by vectorized droplet
    erosion (`droplets()`). Without the `maxcut` cap, shared channels ran into kilometre-deep pits.
  - **Outputs** per map: `height.bin` (1024², uint16), a 2048² albedo, a hillshaded minimap, a Cycles `card.jpg`
    (with far-field plane and haze volume), and `meta.json` with an auto-sited 3.2 km airbase.
  - **Command:** `blender -b --factory-startup --python-exit-code 1 --python blender/maps.py -- [--only ids] [--card]`
    takes about 4 s per map, plus about 20 s per card.
- 2026-11-23: Phase 3 showcase built: `showcase.html` with `src/` (three r186 vendored in `vendor/three`,
  served by `serve.mjs` on 5210).
  - **Launch:** `Play Contrail Showcase.cmd`, or the "contrail" entry in launch.json.
  - **Hangar:** roster and spec sheet, live control-surface mixer (sliders or auto exercise), gear and door
    sequence, loadout, camera presets.
  - **Flight demo:**
    - `src/flight.js` flight model (AoA-command FBW, G and AoA limits, wave and high-AoA drag).
    - Airshow autopilot: aileron roll, loop, break turn, Immelmann, split-S, barrel roll.
    - AB flames, vortex and smoke ribbons, HUD, and chase / orbit / fly-by / cockpit cameras.
  - **Atlas:** cards with minimap and airbase marker; "Fly here" opens the flight demo on that map.
  - **Paint:** `src/paint.js` ports the Blender liveries to GLSL in airframe space.
  - **Test:** `node tools/shot.mjs <out.png> "<query>" <waitSec> "<js>" 1600 900` (headless Edge on the RTX).
    Query hooks: `mode=flight&jet=f22&map=mesa&cam=orbit`. JS hooks: `window.__app.fastForward(sec)`,
    `__app.F.ap.name='loop'`.
  - **Measured:** about 550k triangles and about 100–150 draw calls in flight. Level flight trims at 1.05 G;
    the Su-27 loop pulls about 4.6 G.
  - **Known gaps:**
    - Map edges end in a flat fogged sea or land plane.
    - No insignia.
    - Gear legs poke out when retracted (hidden in the app).
    - Flight model numbers are tuned by feel, not validated against real performance charts.
- 2026-11-23: Phase 4 built: playable free flight in `game.html` + `src/game.js`, launched with `Play Contrail.cmd`.
  - **Aero.** `src/aero.js` holds the per-jet AERO table, ISA atmosphere, CL with stall, CD (wave, supersonic,
    high-AoA, stores) and an installed-thrust lapse.
  - **Performance check.** `node tools/fmtest.mjs` compares derived performance with published bands; all 49
    pass. Examples: F-16 M1.23 at sea level / M1.91 at 11 km, F-22 supercruise M1.79, F-15 M2.25, stall 53–66 m/s.
  - **Flight model.** `src/flight.js` uses AoA-command FBW plus ground handling:
    - Wheel contacts are exported from Blender (`anchors.wheels`).
    - On the ground: rolling and braking friction, nosewheel steering, rotation about the mains, liftoff.
    - Touchdown checks sink < 4.6 m/s, bank < 14° and pitch −4…17°; anything else is a gear collapse or tail strike.
    - Belly, terrain and water impacts crash.
  - **Controls.** `src/input.js` provides mouse-aim (bank-and-pull far off the nose, direct pitch and rudder near it),
    keyboard axes that override the instructor, gamepad, throttle with an AB detent, gear, flaps, speedbrake,
    wheel brakes and free look.
  - **Game.** Menu (jet / theatre / start / loadout), runway mesh with markings and edge lights, and full-res
    terrain (1023 segments, matching collision). HUD: aim reticle, boresight, FPM, cockpit pitch ladder,
    KCAS / Mach / alt / radar alt / VS, heading tape, throttle / G / AoA, status lights, warnings (PULL UP, STALL,
    OVER-G, GEAR), minimap. Plus synthesized engine / AB / wind / warning audio, contrails above 8 km, vortices,
    crash fireball, pause and settings.
  - **Tests.** `node tools/play.mjs <png|-> "<query>" "<js>"` with `tools/bots.js` (takeoff, approach).
    - F-16 takeoff: liftoff ~13 s, gear up, climb.
    - Approaches for F-16 / F-22 / Su-27 / F-18 land and stop: 142–159 kt at 10–13° AoA, rollout 0.9–1.2 km.
    - Mouse-aim: a 90° reversal converges in ~6 s at the G limit; a 3° step settles in 0.75 s.
  - **Known gaps:**
    - No weapons or enemies yet (Phase 5).
    - No fuel model.
    - Ground handling is kinematic (no crosswind or tyre physics).
    - The mouse-aim and keyboard feel needs a human playtest.
- 2026-11-23, after the user's playtest: they liked the jets, and asked for more map detail (especially Red
  Mesa) and selectable colours, then an automatic start on Phase 5 with difficulty levels.
  - **Maps.**
    - `blender/props.py` builds a 16-prop kit (`models/props.glb`, 1.6k triangles, vertex colours): conifers,
      broadleaf, juniper, sage, boulders, hoodoo, sandstone pillar, hangar, shelter, tower, tank, radar, houses.
    - `maps.py` writes `masks.png` (R vegetation, G rock, B river). Red Mesa adds canyon-floor rivers, multi-tone
      strata, varnish, caprock, dunes and juniper patches.
    - The `src/terrain.js` shader adds three-scale procedural bump, world-space strata beds and ledges on desert
      cliffs, varnish streaks, rock tint on steep slopes, and glossy rivers from the mask.
    - `src/scatter.js` instances props in 1 km chunks within 5.2 km of the camera. It also lays out the fixed
      airbase (hangars, shelters, tower, fuel farm, radar), coastal villages and desert spires.
  - **Liveries.** `src/liveries.js` has 8 schemes: Service, Ghost Grey, Arctic, Desert, Splinter Blue,
    Woodland, Midnight, Display. There are pickers in the game menu and the showcase hangar; enemies wear
    random aggressor schemes.
- 2026-11-23: Phase 5 built.
  - **Weapons** (`src/weapons.js`):
    - Per-jet guns and missiles: M61, GAU-22, GSh-30; the J-20 has no gun. AIM-9X, AIM-120, R-73, R-27ER, PL-10, PL-15.
    - Ballistic tracers with segment hit tests.
    - IR missiles: proportional navigation, boost / coast, gimbal limit, swept proximity fuse, flare decoys with
      IRCCM (one roll per ~2 s, endgame only).
    - Radar missiles: midcourse, then an active seeker; notch and chaff work only when the target beams.
    - Warhead falloff, battle-damage smoke, wrecks and explosions.
  - **AI** (`src/ai.js`): a BFM state machine (engage / defend / recover) that flies through the same instructor
    as mouse-aim. Four difficulties scale G, reaction, aim noise, gun tolerance, missile cooldowns, all-aspect
    shots, lock time, flare and beam discipline, and seeker quality. On the player's side they scale damage
    taken, gun aim assist and IR lock time.
  - **Game** (`src/game.js` rewritten around entities):
    - Dogfight mode: waves that grow each round, enemy type, count 1–4, optional AI wingman, result screen,
      and rearm between waves.
    - Combat HUD: target diamonds and ranges, off-screen arrows, gun lead ring, helmet-cued IR seeker circle and
      lock, target data line, weapons panel, airframe health, RWR with missile bearings, MISSILE warning, kill feed.
    - Audio: gun, launch, flare, hit, explosions, IR growl and lock tone, missile-warning beeps.
    - Controls: LMB gun, RMB missile, R weapon select, T target, X flares, Enter respawn.
  - **Tests:**
    - `node tools/balance.mjs [jet] [enemy] [rounds]` uses `tools/duel.js` to run AI-flown player duels.
    - Result: Regular player bot vs Recruit 2W-0L, vs Ace 0W-5L. The middle levels are noisy at 6 rounds.
    - About 240 fps headless with 6 jets.
    - Takeoff and landing regressions pass, and fmtest is still all in band.
  - **Fixed along the way:**
    - Fuse tunnelling (fixed with a swept closest-approach fuse).
    - The flare roll per release was too generous.
    - The AI aim-slew lag prevented gun solutions.
    - Warhead damage at the fuse edge was too low.
- 2026-11-23: Phase 6 built: effects, audio and HUD polish.
  - **Post-processing** (`src/fx.js`, `PostFX`): bloom, then a custom pass for G greyout → tunnel vision →
    blackout (from sustained G above 6.5), redout (below −2 G), hit flash, CPU-occluded sun flare ghosts,
    cloud whiteout, vignette and grain. "Post-processing off" is a fast path.
  - **Clouds:** billboard cumulus clusters lit by the sun, per biome. The fjord map adds a stratus deck.
    Puffs are depth-sorted a few times a second and fogged; density is Off / Normal / Dense.
  - **Particles:** fire, smoke and sparks with fog, used for explosions (fire, flash, smoke column, debris with
    smoke trails), muzzle flash, gun-impact dust or spray, and missile launch smoke.
  - **AeroFX** per jet: scrolling wing vapour sheets (G × Mach × humidity, plus high AoA), a transonic vapour
    cone near Mach 0.99, and the player's afterburner point light.
  - **World:** Golden Hour time of day (low warm sun, warm haze, darker sky), and animated wind waves with sun
    glint on water.
  - **Audio:**
    - Rate-of-fire gun buzz; afterburner crackle; buffet rumble with AoA.
    - Other jets: panned, distance-attenuated engines with Doppler.
    - Sonic boom on going supersonic; explosion sound delayed by distance (343 m/s); impact thuds.
    - Voice callouts via speechSynthesis: Fox two/three, missile launch, pull up, stall, splash one, damage,
      wingman down.
  - **HUD:**
    - Cockpit view: a glass-frame HUD with scrolling KCAS and ALT tapes, bank scale, and G / Mach / AoA and
      weapons block.
    - Incoming-missile markers and edge arrows; a hit-direction arc.
    - U cycles full / minimal / off.
    - Pause-menu settings (voice, bloom, clouds, post-FX) are saved in localStorage.
  - **Verified:** 240 fps headless with 6 jets, clouds and bloom. Takeoff, landing, fmtest, the dogfight duel
    harness and the showcase all still pass.
- **Known gaps / next:**
  - The audio mix and voice callouts need a human ear (headless runs are silent).
  - Difficulty middle levels need more sims or a human playtest.
  - No mid-air collisions.
  - Enemies spawn only head-on.
  - No campaign or missions yet (Phase 7).
  - Phase 6 (effects and audio polish) is partly pulled forward.
- 2026-11-23: Phase 7 built: more modes, balance sims and packaging. This is v1.0.
  - **H-6K bomber** (`specs.py`, est. perf) plus a cruise-missile store, used as the raid aircraft. `BomberPilot` AI.
  - **Modes** (`src/modes.js`; hooks place/start/update/hud/onKill/onPlayerDeath/onTouchdown):
    - Survival: one life, growing and improving waves.
    - Intercept: an H-6K raid with escorts heads for your base; you scramble and kill the bombers before missile release.
    - Canyon Run: a gate time trial routed along the lowest ground; a missed gate costs +5 s.
    - Landing: a 10 km final down the clearest 3° approach, graded S–F on sink rate, centreline, speed and touchdown point.
  - **Service Record** strip on the menu: best survival wave, canyon times, landing grade (localStorage).
  - **Maps:** `maps.py` cuts 5 km approach corridors (2.5° obstacle-clearance surface) off every runway end.
  - **Balance harness fixes.** The three bugs that made every earlier Phase 5 number red-biased:
    - The rAF loop ticked during awaits and double-spawned the wave.
    - An async wave arrived mid-round.
    - A stale `P.target` pointed at a removed red.
  - **Difficulty ladder** (Regular AI as player vs 1 enemy, F-16 v F-16, 8 rounds; W-L-D):
    - Recruit 7-0-1, Regular 4-2-2, Veteran 0-8-0, Ace 1-6-1.
    - Veteran and Ace are indistinguishable at this sample size.
  - **Airframe matrix** (Veteran v Veteran, 6 rounds; before stealth):
    - F-22 v F-16 1-1-4; F-22 v Su-27 1-4-1; F-16 v Su-27 2-4-0; F-15 v Su-27 3-1-2.
    - F/A-18 v F-35 2-0-4; J-20 v F-15 4-1-1; F-35 v F-16 1-0-5; J-20 v Su-27 1-3-2.
    - The Su-27's 4 all-aspect IR missiles dominate the merge.
  - **Stealth:** a radar-signature factor (`STEALTH` in weapons.js: F-22 0.55, F-35 0.62, J-20 0.68). It scales the
    radar launch range against the jet (AI and player) and the active seeker's acquisition range.
    - Re-run: F-22 v Su-27 still 1-4-1. Dogfight waves spawn about 10 km head-on, inside the stealth-reduced 12 km
      launch range, so there is no BVR phase. The merge decides the fight, and the side with more all-aspect IR
      missiles wins it (Su-27 4 × R-73 vs F-22 2 × AIM-9X).
    - A per-second trace shows the F-22 AI is not broken: it fires and wins some rounds.
    - Six-round samples carry about ±2 wins of noise.
    - Option (not done): a "BVR start" spawn at about 30 km, where stealth and AIM-120D range would matter.
  - **Packaging:**
    - `serve.ps1` is a PowerShell HttpListener fallback, so the game runs without Node.
    - `Play Contrail.cmd` and `Play Contrail Showcase.cmd`; `README.md`.
    - `tools/package.mjs` builds `dist/Contrail-v1.0` plus a zip.
- 2026-11-24: v1.1 adds radar and BVR combat (the top item from the post-v1.0 review) and a Scenic mode, at the user's request.
  - **Sensors** (`src/radar.js`):
    - Per-jet radar range (APG-77 72 km … APG-68 46 km) × the target's signature (`STEALTH`).
    - A ±60° scan cone, terrain masking, and a doppler notch (beaming plus look-down).
    - Contact memory, a lock that drops when the track goes stale, a blue datalink, and visual range (7 km).
    - An RWR picture: search, lock, launch, active.
    - Hostiles show on the HUD and minimap only when known.
  - **HUD:** a radar sector scope (contacts with altitude, wingman datalink, dashed RMAX arc, own-missile DL/INERTIAL/PITBULL status) and an RWR scope with codes. RWR tones: a chirp for a new search radar, a pulse while locked.
  - **Missiles:** `VARIANT` table (AIM-120D 50 km, PL-15 54 km, R-27ER semi-active 44 km).
    - Radar missiles need the launcher's track until pitbull; without it they fly inertial to the predicted point and must find the target in the seeker cone.
    - The notch needs ground clutter for full effect. Newer seekers resist it.
    - Semi-active missiles notch and chaff more easily.
  - **AI:**
    - Radar shots need its own track. Shot discipline: one opening shot at bvrK × Rmax, follow-ups at half that, no long shots into a beaming target. Bombers are exempt.
    - Veteran and Ace crank about 48° to support their missile; everyone climbs for energy at BVR.
    - Defends radar missiles from 16 km (Veteran and Ace).
  - **Engagements** for Dogfight and Survival: Merge 13 km, BVR 36 km (default), Random 18–30 km at any bearing. Each comes with a bearing / range / angels call.
  - **Scenic mode:**
    - Clean jet, no enemies. Ground contact fades out and restores a safe point from a few seconds earlier.
    - 8–13 landmarks per map, found procedurally (peaks, valleys, open water, rivers, villages, spire fields, airbase) and named per biome. Markers and minimap diamonds; discoveries are saved.
  - **Everywhere:** a flyby camera (V cycles to it; fixed spot ahead, auto-zoom, minimal HUD) and an altitude / heading hold (P). The hold looks ahead 15 s and pulls hard at walls within 4 s; tested over Alps peaks 6/6, minimum clearance 190–300 m.
  - **Bugs found by the sims and fixed:**
    - Semi-active R-27ER was immune to the notch and to chaff.
    - The active-seeker notch ignored geometry (20%/s whenever beaming).
    - The AI wasted every AIM-120D at long range on beaming targets.
  - **Balance (Veteran v Veteran, BVR, W-L-D):**
    - F-22 v Su-27: 5-7-0 over 12 rounds (roughly even).
    - Six-round matchups: J-20 v Su-27 5-1, F-15 v Su-27 5-1, F-16 v Su-27 3-2-1, F-22 v F-16 0-1-5 (long draws), F-35 v F-16 2-2-2.
    - Difficulty ladder (BVR, 8 rounds): Recruit 6-0-2, Regular 3-3-2, Veteran 0-6-2, Ace 3-5-0.
    - In the AI-vs-AI merge the Su-27's four R-73s still decide many fights.
  - **Regression:** fmtest, takeoff, landing (C) and survival are fine. Intercept with the AI flying the player failed in 2 of 2 runs: it got shot down by escorts. Radar missiles are harder to defeat at co-altitude now. Not tuned; human playtest needed.
- **Known gaps after v1.0:**
  - The sims are AI-vs-AI with small samples. The difficulty of the top two levels needs a human playtest.
  - No mid-air collisions. No campaign. The audio mix has not been heard by a human.
  - The H-6K performance figures are estimates.
