"""Airframe specs for Contrail. Stations s = metres aft of the nose tip; x = right; z = up (fuselage datum).
Dimensions follow published figures (length / span / height); internal shapes are eyeballed from 3-views.
perf: mass_kg (combat), thrust_mil_kn / thrust_ab_kn (total), wing_m2, g_max, aoa_max (deg), roll_dps, mach_max,
      tvc ('none'|'pitch'|'3d'), est (True where public numbers are estimates)."""

# ============================================================================ F-16C
F16 = dict(
    id="f16", name="F-16C Fighting Falcon", nick="Viper", origin="USA", cg=8.4,
    colors={"paint": "#a1a7ad", "paint_dark": "#7c838a", "paint_accent": "#868c92"},
    body_paint=[(0.0, 1.9, "paint_accent")],
    bodies=[dict(stations=[
        dict(s=0.0, w=0.0, top=0.12, bot=0.12, ch=0.12),
        dict(s=0.45, w=0.17, top=0.30, bot=-0.04, ch=0.12),
        dict(s=1.1, w=0.31, top=0.45, bot=-0.18, ch=0.11),
        dict(s=1.9, w=0.42, top=0.57, bot=-0.30, ch=0.09),
        dict(s=2.8, w=0.50, top=0.65, bot=-0.40, ch=0.05),
        dict(s=4.0, w=0.58, top=0.70, bot=-0.45, ch=0.0),
        dict(s=5.2, w=0.66, top=0.76, bot=-0.48, ch=-0.03),
        dict(s=6.5, w=0.75, top=0.80, bot=-0.50, ch=-0.05),
        dict(s=8.0, w=0.80, top=0.81, bot=-0.52, ch=-0.05),
        dict(s=9.5, w=0.78, top=0.78, bot=-0.52, ch=-0.05),
        dict(s=11.0, w=0.68, top=0.70, bot=-0.50, ch=-0.04),
        dict(s=12.4, w=0.57, top=0.58, bot=-0.47, ch=-0.02),
        dict(s=13.7, w=0.52, top=0.50, bot=-0.48, ch=0.0),
    ])],
    ducts=[dict(lip=0.05, depth=1.0, shear=(0.0, 0.12), stations=[
        dict(s=3.95, cx=0.0, cz=-0.70, w=0.52, top=0.42, bot=-0.40, pt=3, qt=3, pb=2.6, qb=2.6),
        dict(s=5.0, cx=0.0, cz=-0.68, w=0.56, top=0.43, bot=-0.42, pt=3, qt=3, pb=2.6, qb=2.6),
        dict(s=7.0, cx=0.0, cz=-0.60, w=0.61, top=0.40, bot=-0.40, pt=3, qt=3, pb=3, qb=3),
        dict(s=9.0, cx=0.0, cz=-0.50, w=0.60, top=0.32, bot=-0.32, pt=3, qt=3, pb=3, qb=3),
        dict(s=11.2, cx=0.0, cz=-0.36, w=0.50, top=0.2, bot=-0.2, pt=3, qt=3, pb=3, qb=3),
    ])],
    canopy_frames=[5.0],
    pods=[(13.0, 14.55, 0.0, 0.64, 0.19, "paint", 0.35, 0.12),          # drag-chute housing at the fin root
          (12.5, 13.95, 0.0, 3.25, 0.065, "paint_dark", 0.3, 0.1)],     # fin-cap RWR fairing
    blades=[(6.9, 0.0, 0.79, 0.22, 0.32, 0.6), (10.2, 0.0, -0.47, -0.2, 0.3, 0.6),
            (2.1, 0.0, 0.60, 0.1, 0.12, 0.3)],
    probes=[(1.45, 1.75, 0.30, 0.30, 0.012, 0.012)],
    bumps=[(5.2, -0.63, 0.38, 0.05, 0.14, 0.05, "intake_deep")],
    gear=[dict(name="gear_nose", s=5.3, x=0.0, zh=-0.85, zb=-1.10, zg=-1.60, r=0.23, w=0.15, rake=0.12, axis="x",
               retract=-95),
          dict(name="gear_main", s=9.2, x=0.68, wx=0.5, zh=-0.30, zb=-0.33, zg=-1.60, r=0.35, w=0.22, axis="y",
               retract=92)],
    canopy=[
        dict(s=2.45, w=0.26, sill=0.58, top=0.64),
        dict(s=3.2, w=0.42, sill=0.62, top=1.16),
        dict(s=4.2, w=0.46, sill=0.66, top=1.36),
        dict(s=5.2, w=0.42, sill=0.72, top=1.26),
        dict(s=6.1, w=0.24, sill=0.77, top=0.96),
        dict(s=6.5, w=0.03, sill=0.79, top=0.81),
    ],
    eye=(4.0, 1.02),
    gun=(5.2, -0.62, 0.38),
    surfaces=[
        dict(name="strake", root=(0.58, -0.03), sections=[
            dict(v=0.0, le=4.3, c=7.4, t=0.022), dict(v=0.45, le=6.0, c=5.6, t=0.03), dict(v=0.95, le=7.95, c=3.8, t=0.035)]),
        dict(name="wing", root=(0.78, -0.05), tip_anchor=True, sections=[
            dict(v=0.0, le=7.3, c=4.45, t=0.04), dict(v=3.94, le=10.6, c=1.07, t=0.04)],
            controls=[dict(name="flaperon", role="flaperon", v0=0.25, v1=2.45, c0=0.76, c1=1.0, lim=(-21, 20)),
                      dict(name="lef", role="lef", v0=0.2, v1=3.94, c0=0.0, c1=0.15, hinge="fwd", lim=(-2, 25))]),
        dict(name="stab", root=(0.62, -0.02), dih=-10, sections=[
            dict(v=0.0, le=12.05, c=2.45, t=0.035), dict(v=2.2, le=13.9, c=0.78, t=0.035)],
            all_moving=dict(name="stab", role="stab", pivot_s=13.1, lim=(-25, 25))),
        dict(name="fin", root=(0.0, 0.70), kind="v", cant=0, mirror=False, sections=[
            dict(v=0.0, le=9.85, c=3.95, t=0.045), dict(v=2.58, le=12.62, c=1.15, t=0.045)],
            controls=[dict(name="rudder", role="rudder", v0=0.12, v1=1.9, c0=0.70, c1=1.0, lim=(-30, 30))]),
        dict(name="ventral", root=(0.36, -0.44), kind="v", cant=148, sections=[
            dict(v=0.0, le=11.2, c=1.25, t=0.04), dict(v=0.62, le=11.75, c=0.7, t=0.04)]),
    ],
    boxes=[
        dict(s0=9.3, s1=11.75, x=4.80, z=-0.05, hw0=0.035, hh0=0.05, hw1=0.035, hh1=0.05, mat="paint"),        # tip rail
        dict(s0=8.6, s1=10.4, x=3.15, z=-0.2, hw0=0.05, hh0=0.13, hw1=0.05, hh1=0.13, mat="paint"),          # pylon
        dict(s0=-0.25, s1=0.1, x=0.0, z=0.12, hw0=0.012, hh0=0.012, hw1=0.025, hh1=0.025, mat="metal"),      # pitot
    ],
    plates=[dict(name="speedbrake_up", role="speedbrake", x=0.62, z=0.06, s0=12.6, s1=13.55, hw=0.16, t=0.02,
                 lim=(-60, 0)),
            dict(name="speedbrake_dn", role="speedbrake", x=0.62, z=-0.12, s0=12.6, s1=13.55, hw=0.16, t=0.02,
                 lim=(0, 60))],
    nozzles=[dict(type="round", s0=13.55, s1=14.85, x=0.0, z=0.0, r0=0.53, r1=0.46, n=15, shroud=0.04, tvc=(0, 0))],
    weapons=[dict(kind="aim9", s=10.4, x=4.84, z=-0.05, roll=0),
             dict(kind="aim120", s=9.5, x=3.15, z=-0.45, roll=0)],
    lights={"nav_L": (6.6, -1.0, -0.06, "light_red"), "nav_R": (6.6, 1.0, -0.06, "light_green"),
            "tail": (12.9, 0.0, 3.25, "light_white")},
    perf=dict(mass_kg=12000, thrust_mil_kn=76, thrust_ab_kn=129, wing_m2=27.9, g_max=9.0, aoa_max=25, roll_dps=300,
              mach_max=2.05, tvc="none", est=False),
)

# ============================================================================ F-22A
_F22_IN = [(-0.40, 0.55), (0.0, 0.50), (0.32, 0.42), (0.42, 0.0), (0.50, -0.52), (0.0, -0.58), (-0.42, -0.60), (-0.44, 0.0)]
F22 = dict(
    id="f22", name="F-22A Raptor", nick="Raptor", origin="USA", cg=10.2,
    colors={"paint": "#8c939a", "paint_dark": "#6b7279", "paint_accent": "#7d848b",
            "canopy": ("#5a4a22", 0.7, 0.05, 0.5, 0, 0)},
    bodies=[dict(k=8, stations=[
        dict(s=0.0, w=0.0, top=-0.08, bot=-0.08, ch=-0.08),
        dict(s=0.6, w=0.24, top=0.12, bot=-0.24, ch=-0.08, qt=1.35, qb=1.2),
        dict(s=1.5, w=0.42, top=0.33, bot=-0.40, ch=-0.10, qt=1.4, qb=1.25),
        dict(s=2.6, w=0.60, top=0.54, bot=-0.52, ch=-0.12, qt=1.45, qb=1.3),
        dict(s=3.8, w=0.76, top=0.72, bot=-0.60, ch=-0.12, qt=1.5, qb=1.3),
        dict(s=5.0, w=0.88, top=0.83, bot=-0.64, ch=-0.12, qt=1.55, qb=1.35),
        dict(s=6.4, w=0.98, top=0.88, bot=-0.63, ch=-0.12, qt=1.6, qb=1.4),
        dict(s=8.0, w=1.10, top=0.88, bot=-0.60, ch=-0.12, pt=2.4, qt=1.7, qb=1.5),
        dict(s=10.0, w=1.30, top=0.84, bot=-0.56, ch=-0.10, pt=2.8, qt=1.7, qb=1.5),
        dict(s=12.0, w=1.50, top=0.74, bot=-0.50, ch=-0.08, pt=3.0, qt=1.7, qb=1.5),
        dict(s=14.0, w=1.62, top=0.62, bot=-0.45, ch=-0.06, pt=3.2, qt=1.6, qb=1.5),
        dict(s=15.6, w=1.56, top=0.52, bot=-0.40, ch=-0.05, pt=3.2, qt=1.6, qb=1.5),
        dict(s=16.9, w=1.30, top=0.42, bot=-0.34, ch=-0.04, pt=3.4, qt=1.5, qb=1.5),
        dict(s=17.2, w=1.22, top=0.38, bot=-0.32, ch=-0.04, pt=3.4, qt=1.5, qb=1.5),
    ])],
    ducts=[dict(lip=0.05, depth=1.2, shear=(0.55, -0.45), stations=[
        dict(s=5.7, cx=1.32, cz=-0.12, poly=_F22_IN),
        dict(s=8.0, cx=1.32, cz=-0.12, poly=_F22_IN),
        dict(s=10.5, cx=1.30, cz=-0.14, sx=0.95, sz=0.78, poly=_F22_IN),
        dict(s=13.0, cx=1.26, cz=-0.13, sx=0.82, sz=0.55, poly=_F22_IN),
        dict(s=15.4, cx=1.15, cz=-0.10, sx=0.6, sz=0.36, poly=_F22_IN),
    ])],
    blades=[(9.5, 0.0, 0.87, 0.12, 0.35, 0.8), (12.0, 0.0, -0.53, -0.14, 0.4, 0.8)],
    gear=[dict(name="gear_nose", s=4.3, x=0.0, zh=-0.40, zb=-0.62, zg=-1.81, r=0.30, w=0.19, rake=0.15, axis="x",
               retract=95),
          dict(name="gear_main", s=11.3, x=1.22, wx=0.42, zh=-0.35, zb=-0.56, zg=-1.81, r=0.40, w=0.26, axis="y",
               retract=92)],
    canopy=[
        dict(s=2.4, w=0.24, sill=0.50, top=0.55),
        dict(s=3.3, w=0.46, sill=0.58, top=1.10),
        dict(s=4.5, w=0.51, sill=0.67, top=1.36),
        dict(s=5.7, w=0.46, sill=0.75, top=1.29),
        dict(s=6.8, w=0.30, sill=0.82, top=1.02),
        dict(s=7.5, w=0.04, sill=0.86, top=0.88),
    ],
    eye=(4.35, 1.10),
    gun=(7.0, 1.5, 0.25),
    surfaces=[
        dict(name="wing", root=(1.70, -0.10), dih=-3.25, tip_anchor=True, sections=[
            dict(v=0.0, le=8.4, c=7.7, t=0.045), dict(v=5.1, le=12.99, c=1.6, t=0.04)],
            controls=[dict(name="flaperon", role="flaperon", v0=0.15, v1=2.6, c0=0.83, c1=1.0, lim=(-35, 20)),
                      dict(name="aileron", role="aileron", v0=2.7, v1=4.75, c0=0.74, c1=1.0, lim=(-25, 25)),
                      dict(name="lef", role="lef", v0=0.25, v1=5.0, c0=0.0, c1=0.12, hinge="fwd", lim=(-3, 35))]),
        dict(name="stab", root=(1.45, -0.05), sections=[
            dict(v=0.0, le=15.3, c=3.2, t=0.035), dict(v=3.0, le=17.99, c=0.95, t=0.035)],
            all_moving=dict(name="stab", role="stab", pivot_s=16.7, lim=(-25, 25))),
        dict(name="fin", root=(1.18, 0.36), kind="v", cant=28, sections=[
            dict(v=0.0, le=12.6, c=3.7, t=0.04), dict(v=3.3, le=14.0, c=1.75, t=0.04)],
            controls=[dict(name="rudder", role="rudder", v0=0.15, v1=2.4, c0=0.68, c1=1.0, lim=(-30, 30))]),
    ],
    boxes=[],
    nozzles=[dict(type="2d", s0=16.9, s1=18.25, x=0.62, z=-0.02, w0=0.56, h0=0.40, w1=0.52, h1=0.30, saw=0.16,
                  tvc=(-20, 20))],
    weapons=[],
    lights={"nav_L": (13.7, -6.72, -0.39, "light_red"), "nav_R": (13.7, 6.72, -0.39, "light_green")},
    perf=dict(mass_kg=29000, thrust_mil_kn=232, thrust_ab_kn=312, wing_m2=78.0, g_max=9.0, aoa_max=60, roll_dps=240,
              mach_max=2.25, tvc="pitch", est=False),
)

def rect8(hw, top, bot, b=0.15, lean=0.0):
    """Bevelled quadrilateral intake face (8 points). lean shifts the top edge outboard (+x)."""
    return [(-hw + lean, top * (1 - b)), (-hw * (1 - b) + lean, top), (hw * (1 - b) + lean, top), (hw + lean, top * (1 - b)),
            (hw, bot * (1 - b)), (hw * (1 - b), bot), (-hw * (1 - b), bot), (-hw, bot * (1 - b))]


# ============================================================================ F-15C
_F15_IN = dict(w=0.48, top=0.60, bot=-0.55, pt=5, qt=5, pb=5, qb=5, k=6)
F15 = dict(
    id="f15", name="F-15C Eagle", nick="Eagle", origin="USA", cg=10.6,
    colors={"paint": "#909ba5", "paint_dark": "#76828d", "paint_accent": "#7f8891"},
    body_paint=[(0.0, 2.0, "paint_accent")],
    bodies=[dict(stations=[
        dict(s=0.0, w=0.0, top=0.05, bot=0.05, ch=0.05),
        dict(s=0.6, w=0.25, top=0.26, bot=-0.17, ch=0.04),
        dict(s=1.6, w=0.44, top=0.48, bot=-0.35, ch=0.03),
        dict(s=2.8, w=0.57, top=0.64, bot=-0.46, ch=0.02),
        dict(s=4.0, w=0.64, top=0.72, bot=-0.50, ch=0.0),
        dict(s=5.5, w=0.72, top=0.80, bot=-0.52, ch=0.0),
        dict(s=7.0, w=0.95, top=0.84, bot=-0.55, ch=0.0, pt=2.6),
        dict(s=9.0, w=1.30, top=0.78, bot=-0.60, ch=0.0, pt=3.6, qt=2.4),
        dict(s=12.0, w=1.45, top=0.66, bot=-0.60, ch=0.0, pt=4.0, qt=2.8),
        dict(s=15.0, w=1.36, top=0.56, bot=-0.56, ch=0.0, pt=4.0, qt=2.8),
        dict(s=17.0, w=1.16, top=0.50, bot=-0.52, ch=0.0, pt=3.5),
        dict(s=17.8, w=1.12, top=0.48, bot=-0.50, ch=0.0, pt=3.5),
    ]), dict(xoff=1.52, mirror_x=True, rings=20, k=5, stations=[       # tail booms
        dict(s=13.0, w=0.0, top=0.05, bot=0.05, ch=0.05),
        dict(s=14.0, w=0.20, top=0.30, bot=-0.22, ch=0.05),
        dict(s=18.5, w=0.17, top=0.24, bot=-0.18, ch=0.04),
        dict(s=19.5, w=0.10, top=0.14, bot=-0.08, ch=0.04),
    ])],
    ducts=[dict(lip=0.06, depth=1.1, shear=(0.0, -0.55), stations=[
        dict(s=5.5, cx=1.22, cz=-0.18, **_F15_IN),
        dict(s=8.0, cx=1.28, cz=-0.14, **_F15_IN),
        dict(s=10.0, cx=1.24, cz=-0.12, **dict(_F15_IN, w=0.44, top=0.52, bot=-0.5)),
        dict(s=12.5, cx=1.10, cz=-0.10, **dict(_F15_IN, w=0.36, top=0.40, bot=-0.45)),
    ])],
    canopy=[
        dict(s=3.0, w=0.30, sill=0.60, top=0.66),
        dict(s=3.7, w=0.50, sill=0.64, top=1.14),
        dict(s=4.8, w=0.54, sill=0.70, top=1.34),
        dict(s=5.9, w=0.49, sill=0.78, top=1.24),
        dict(s=6.6, w=0.32, sill=0.82, top=1.00),
        dict(s=7.1, w=0.04, sill=0.84, top=0.86),
    ],
    canopy_frames=[3.68],
    eye=(4.7, 1.09),
    gun=(8.6, 1.55, 0.45),
    surfaces=[
        dict(name="wing", root=(1.62, 0.12), dih=-1, tip_anchor=True, sections=[
            dict(v=0.0, le=8.3, c=6.1, t=0.05), dict(v=4.95, le=13.25, c=1.9, t=0.045)],
            controls=[dict(name="flap", role="flap", v0=0.2, v1=2.85, c0=0.77, c1=1.0, lim=(0, 30)),
                      dict(name="aileron", role="aileron", v0=2.95, v1=4.7, c0=0.74, c1=1.0, lim=(-20, 20))]),
        dict(name="stab", root=(1.62, 0.02), sections=[                      # with the F-15 dogtooth
            dict(v=0.0, le=15.6, c=3.0, t=0.035), dict(v=1.05, le=16.65, c=2.25, t=0.035),
            dict(v=1.05, le=16.38, c=2.52, t=0.035), dict(v=2.75, le=18.45, c=1.0, t=0.035)],
            all_moving=dict(name="stab", role="stab", pivot_s=16.9, lim=(-29, 15))),
        dict(name="fin", root=(1.52, 0.26), kind="v", cant=2, sections=[
            dict(v=0.0, le=13.8, c=3.6, t=0.04), dict(v=3.05, le=16.0, c=1.6, t=0.04)],
            controls=[dict(name="rudder", role="rudder", v0=0.3, v1=1.85, c0=0.72, c1=1.0, lim=(-30, 30))]),
    ],
    boxes=[dict(s0=9.4, s1=11.6, x=3.4, z=-0.05, hw0=0.06, hh0=0.22, hw1=0.06, hh1=0.22, mat="paint"),
           dict(s0=10.0, s1=11.2, x=3.4, z=-0.34, hw0=0.18, hh0=0.03, hw1=0.18, hh1=0.03, mat="paint"),
           dict(s0=5.35, s1=7.4, x=0.76, z=-0.16, hw0=0.018, hh0=0.56, hw1=0.018, hh1=0.5, mat="paint")],  # splitter
    pods=[(16.0, 18.2, 1.52, 3.30, 0.085, "paint_dark", 0.3, 0.15)],                  # fin-tip pods
    blades=[(9.9, 0.0, 0.78, 0.2, 0.35, 0.6), (8.0, 0.0, -0.56, -0.2, 0.3, 0.6), (2.6, 0.0, 0.62, 0.12, 0.15, 0.3)],
    probes=[(1.5, 1.85, 0.36, 0.25, 0.012, 0.012)],
    gear=[dict(name="gear_nose", s=4.6, x=0.0, zh=-0.40, zb=-0.50, zg=-2.32, r=0.30, w=0.20, rake=0.18, axis="x",
               retract=95),
          dict(name="gear_main", s=11.25, x=1.24, wx=0.13, zh=-0.45, zb=-0.70, zg=-2.32, r=0.43, w=0.27, axis="x",
               retract=95)],
    plates=[dict(name="speedbrake", role="speedbrake", x=0.0, z=0.83, s0=7.2, s1=9.6, hw=0.55, t=0.025,
                 lim=(-45, 0))],
    nozzles=[dict(type="round", s0=17.7, s1=18.95, x=0.62, z=0.0, r0=0.56, r1=0.50, n=15, shroud=0.03, tvc=(0, 0))],
    weapons=[dict(kind="aim9", s=10.2, x=3.62, z=-0.40, roll=0),
             dict(kind="aim120", s=8.8, x=0.92, z=-0.80, roll=0),
             dict(kind="aim120", s=12.6, x=0.92, z=-0.74, roll=0)],
    lights={"nav_L": (13.0, -6.45, 0.04, "light_red"), "nav_R": (13.0, 6.45, 0.04, "light_green"),
            "tail": (16.4, 1.55, 3.3, "light_white")},
    perf=dict(mass_kg=20200, thrust_mil_kn=130, thrust_ab_kn=212, wing_m2=56.5, g_max=9.0, aoa_max=30, roll_dps=260,
              mach_max=2.5, tvc="none", est=False),
)

# ============================================================================ F/A-18E
F18 = dict(
    id="f18", name="F/A-18E Super Hornet", nick="Rhino", origin="USA", cg=10.4,
    colors={"paint": "#8e969d", "paint_dark": "#6f777e", "paint_accent": "#7d858c"},
    body_paint=[(0.0, 1.9, "paint_accent")],
    bodies=[dict(stations=[
        dict(s=0.0, w=0.0, top=0.0, bot=0.0, ch=0.0),
        dict(s=0.8, w=0.30, top=0.27, bot=-0.25, ch=0.0),
        dict(s=2.0, w=0.47, top=0.49, bot=-0.42, ch=0.0),
        dict(s=3.2, w=0.56, top=0.62, bot=-0.50, ch=0.0),
        dict(s=4.5, w=0.62, top=0.72, bot=-0.55, ch=0.0),
        dict(s=6.0, w=0.70, top=0.80, bot=-0.56, ch=0.0),
        dict(s=8.0, w=0.86, top=0.82, bot=-0.58, ch=0.0, pt=2.6),
        dict(s=10.0, w=1.02, top=0.76, bot=-0.60, ch=0.0, pt=3.0),
        dict(s=12.0, w=1.06, top=0.66, bot=-0.58, ch=0.0, pt=3.0),
        dict(s=14.0, w=1.00, top=0.56, bot=-0.52, ch=0.0, pt=3.0),
        dict(s=16.1, w=0.96, top=0.48, bot=-0.48, ch=0.0, pt=3.0),
    ])],
    ducts=[dict(lip=0.05, depth=1.0, shear=(0.4, -0.3), stations=[
        dict(s=6.4, cx=1.02, cz=-0.42, poly=rect8(0.34, 0.33, -0.36, lean=0.05)),
        dict(s=8.5, cx=1.02, cz=-0.40, poly=rect8(0.34, 0.33, -0.36, lean=0.05)),
        dict(s=11.0, cx=0.92, cz=-0.37, sx=0.85, sz=0.82, poly=rect8(0.34, 0.33, -0.36, lean=0.05)),
        dict(s=13.4, cx=0.80, cz=-0.32, sx=0.6, sz=0.55, poly=rect8(0.34, 0.33, -0.36, lean=0.05)),
    ])],
    pods=[(-0.2, 1.2, 0.0, 0.0, 0.03, "metal", 0.5, 0.1)],
    blades=[(8.6, 0.0, 0.82, 0.2, 0.3, 0.6), (9.4, 0.0, -0.58, -0.2, 0.3, 0.6), (1.8, 0.36, 0.3, 0.1, 0.12, 0.4, 70)],
    gear=[dict(name="gear_nose", s=4.25, x=0.0, zh=-0.42, zb=-0.56, zg=-1.49, r=0.26, w=0.17, rake=0.25, twin=True,
               axis="x", retract=95),
          dict(name="gear_main", s=11.0, x=1.0, wx=0.55, zh=-0.40, zb=-0.66, zg=-1.49, r=0.38, w=0.25, axis="x",
               retract=-95)],
    canopy=[
        dict(s=3.1, w=0.26, sill=0.56, top=0.61),
        dict(s=3.8, w=0.44, sill=0.60, top=1.06),
        dict(s=4.8, w=0.48, sill=0.68, top=1.26),
        dict(s=5.8, w=0.43, sill=0.76, top=1.13),
        dict(s=6.6, w=0.22, sill=0.80, top=0.91),
        dict(s=7.0, w=0.03, sill=0.82, top=0.84),
    ],
    canopy_frames=[3.75],
    eye=(4.6, 1.04),
    gun=(1.2, 0.0, 0.45),
    surfaces=[
        dict(name="lex", root=(0.55, 0.02), sections=[
            dict(v=0.0, le=3.9, c=7.4, t=0.022), dict(v=0.4, le=5.9, c=5.4, t=0.025), dict(v=0.85, le=8.7, c=3.8, t=0.03)]),
        dict(name="wing", root=(1.30, 0.0), tip_anchor=True, sections=[
            dict(v=0.0, le=8.6, c=4.8, t=0.05), dict(v=5.1, le=11.3, c=1.6, t=0.045)],
            controls=[dict(name="tef", role="flap", v0=0.2, v1=2.6, c0=0.74, c1=1.0, lim=(-8, 40)),
                      dict(name="aileron", role="aileron", v0=2.7, v1=4.9, c0=0.75, c1=1.0, lim=(-25, 42)),
                      dict(name="lef", role="lef", v0=0.15, v1=5.0, c0=0.0, c1=0.16, hinge="fwd", lim=(-3, 34))]),
        dict(name="stab", root=(1.25, 0.05), dih=2, sections=[
            dict(v=0.0, le=14.6, c=3.0, t=0.035), dict(v=2.85, le=17.17, c=1.0, t=0.035)],
            all_moving=dict(name="stab", role="stab", pivot_s=15.9, lim=(-24, 10.5))),
        dict(name="fin", root=(0.95, 0.52), kind="v", cant=20, sections=[
            dict(v=0.0, le=11.4, c=3.6, t=0.04), dict(v=3.05, le=14.15, c=1.3, t=0.04)],
            controls=[dict(name="rudder", role="rudder", v0=0.1, v1=1.75, c0=0.70, c1=1.0, lim=(-30, 30))]),
    ],
    boxes=[dict(s0=9.6, s1=12.2, x=6.45, z=0.0, hw0=0.035, hh0=0.05, hw1=0.035, hh1=0.05, mat="paint"),
           dict(s0=9.0, s1=11.0, x=3.3, z=-0.2, hw0=0.05, hh0=0.15, hw1=0.05, hh1=0.15, mat="paint"),
           dict(s0=6.25, s1=7.6, x=0.67, z=-0.42, hw0=0.016, hh0=0.38, hw1=0.016, hh1=0.34, mat="paint")],  # splitter
    nozzles=[dict(type="round", s0=16.0, s1=17.15, x=0.50, z=0.0, r0=0.48, r1=0.44, n=14, shroud=0.03, tvc=(0, 0))],
    weapons=[dict(kind="aim9", s=10.9, x=6.49, z=0.0, roll=0),
             dict(kind="aim120", s=10.0, x=3.3, z=-0.5, roll=0),
             dict(kind="aim120", s=10.3, x=0.98, z=-0.86, roll=0)],
    lights={"nav_L": (8.2, -1.25, 0.05, "light_red"), "nav_R": (8.2, 1.25, 0.05, "light_green")},
    perf=dict(mass_kg=21300, thrust_mil_kn=124, thrust_ab_kn=196, wing_m2=46.5, g_max=7.5, aoa_max=45, roll_dps=200,
              mach_max=1.8, tvc="none", est=False),
)

# ============================================================================ F-35A
F35 = dict(
    id="f35", name="F-35A Lightning II", nick="Panther", origin="USA", cg=8.3,
    colors={"paint": "#80888f", "paint_dark": "#646c73", "paint_accent": "#737b82",
            "canopy": ("#5a4a22", 0.7, 0.05, 0.5, 0, 0)},
    bodies=[dict(stations=[
        dict(s=0.0, w=0.0, top=-0.05, bot=-0.05, ch=-0.05),
        dict(s=0.7, w=0.30, top=0.18, bot=-0.28, ch=-0.08, qt=1.5, qb=1.3),
        dict(s=1.7, w=0.52, top=0.42, bot=-0.48, ch=-0.10, qt=1.5, qb=1.3),
        dict(s=2.8, w=0.68, top=0.66, bot=-0.60, ch=-0.10, qt=1.6, qb=1.35),
        dict(s=4.0, w=0.82, top=0.84, bot=-0.68, ch=-0.10, qt=1.7, qb=1.4),
        dict(s=5.4, w=1.08, top=0.92, bot=-0.72, ch=-0.10, pt=2.3, qt=1.8, qb=1.5),
        dict(s=7.0, w=1.38, top=0.93, bot=-0.74, ch=-0.10, pt=2.6, qt=1.8, qb=1.5),
        dict(s=9.0, w=1.46, top=0.88, bot=-0.70, ch=-0.08, pt=2.8, qt=1.8, qb=1.5),
        dict(s=11.0, w=1.34, top=0.78, bot=-0.62, ch=-0.06, pt=2.6, qt=1.8, qb=1.5),
        dict(s=12.8, w=1.00, top=0.64, bot=-0.56, ch=-0.04, pt=2.2),
        dict(s=14.2, w=0.74, top=0.54, bot=-0.52, ch=-0.02),
        dict(s=14.6, w=0.69, top=0.51, bot=-0.50, ch=0.0),
    ])],
    ducts=[dict(lip=0.05, depth=1.0, shear=(0.5, -0.45), stations=[
        dict(s=4.5, cx=1.00, cz=-0.04, poly=rect8(0.27, 0.42, -0.46, lean=0.06)),
        dict(s=6.5, cx=1.05, cz=-0.04, poly=rect8(0.27, 0.42, -0.46, lean=0.06)),
        dict(s=8.6, cx=1.04, cz=-0.06, sx=0.9, sz=0.8, poly=rect8(0.27, 0.42, -0.46, lean=0.06)),
        dict(s=10.8, cx=0.98, cz=-0.08, sx=0.65, sz=0.5, poly=rect8(0.27, 0.42, -0.46, lean=0.06)),
    ])],
    bumps=[(5.0, 0.76, -0.04, 0.17, 0.75, 0.34, "paint"),              # DSI bumps
           (2.3, 0.0, -0.56, 0.17, 0.38, 0.13, "seeker"),              # EOTS window under the nose
           (7.0, -1.0, 0.52, 0.12, 1.1, 0.1, "paint")],                # GAU-22 gun bulge (left)
    blades=[(8.8, 0.0, 0.9, 0.12, 0.35, 0.8), (10.0, 0.0, -0.66, -0.12, 0.35, 0.8)],
    gear=[dict(name="gear_nose", s=3.3, x=0.0, zh=-0.45, zb=-0.67, zg=-1.68, r=0.27, w=0.18, rake=0.18, axis="x",
               retract=95),
          dict(name="gear_main", s=9.0, x=0.98, wx=0.36, zh=-0.42, zb=-0.70, zg=-1.68, r=0.38, w=0.26, axis="y",
               retract=92)],
    canopy=[
        dict(s=2.3, w=0.24, sill=0.46, top=0.51),
        dict(s=3.1, w=0.45, sill=0.55, top=1.06),
        dict(s=4.2, w=0.52, sill=0.66, top=1.30),
        dict(s=5.2, w=0.47, sill=0.76, top=1.21),
        dict(s=6.1, w=0.26, sill=0.84, top=0.96),
        dict(s=6.5, w=0.04, sill=0.86, top=0.88),
    ],
    canopy_frames=[5.25],
    eye=(4.0, 1.06),
    gun=(5.6, -1.25, 0.55),
    surfaces=[
        dict(name="wing", root=(1.45, -0.10), dih=-2, tip_anchor=True, sections=[
            dict(v=0.0, le=7.4, c=5.2, t=0.05), dict(v=3.9, le=10.03, c=1.9, t=0.045)],
            controls=[dict(name="flaperon", role="flaperon", v0=0.15, v1=2.9, c0=0.79, c1=1.0, lim=(-30, 20)),
                      dict(name="lef", role="lef", v0=0.2, v1=3.85, c0=0.0, c1=0.14, hinge="fwd", lim=(-3, 30))]),
        dict(name="stab", root=(1.10, -0.05), sections=[
            dict(v=0.0, le=12.2, c=2.6, t=0.035), dict(v=2.45, le=14.26, c=1.0, t=0.035)],
            all_moving=dict(name="stab", role="stab", pivot_s=13.3, lim=(-25, 25))),
        dict(name="fin", root=(0.92, 0.52), kind="v", cant=25, sections=[
            dict(v=0.0, le=10.6, c=3.0, t=0.04), dict(v=2.4, le=12.28, c=1.3, t=0.04)],
            controls=[dict(name="rudder", role="rudder", v0=0.15, v1=1.9, c0=0.68, c1=1.0, lim=(-30, 30))]),
    ],
    boxes=[],
    nozzles=[dict(type="round", s0=14.45, s1=15.6, x=0.0, z=0.0, r0=0.64, r1=0.56, n=15, saw=0.045, tvc=(0, 0))],
    weapons=[],
    lights={"nav_L": (9.6, -5.3, -0.22, "light_red"), "nav_R": (9.6, 5.3, -0.22, "light_green")},
    perf=dict(mass_kg=22500, thrust_mil_kn=125, thrust_ab_kn=191, wing_m2=42.7, g_max=9.0, aoa_max=50, roll_dps=220,
              mach_max=1.6, tvc="none", est=False),
)

# ============================================================================ Su-27
_SU_IN = dict(w=0.50, top=0.44, bot=-0.44, pt=6, qt=6, pb=6, qb=6, k=6)
SU27 = dict(
    id="su27", name="Su-27 Flanker", nick="Flanker", origin="Russia", cg=12.3,
    colors={"paint": "#aab9c5", "paint_dark": "#7f90a1", "paint_accent": "#d3d5cf"},
    body_paint=[(0.0, 2.1, "paint_accent")],
    bodies=[dict(stations=[
        dict(s=0.0, w=0.0, top=-0.15, bot=-0.15, ch=-0.15),
        dict(s=0.9, w=0.30, top=0.12, bot=-0.38, ch=-0.13),
        dict(s=2.2, w=0.52, top=0.42, bot=-0.60, ch=-0.10),
        dict(s=3.6, w=0.66, top=0.64, bot=-0.66, ch=-0.08),
        dict(s=4.8, w=0.74, top=0.78, bot=-0.66, ch=-0.06),
        dict(s=6.2, w=0.80, top=0.90, bot=-0.60, ch=-0.05),
        dict(s=8.0, w=0.88, top=0.95, bot=-0.48, ch=-0.05, pt=2.4),
        dict(s=10.0, w=1.20, top=0.88, bot=-0.38, ch=-0.08, pt=3.5),
        dict(s=13.0, w=1.62, top=0.72, bot=-0.30, ch=-0.08, pt=4.5, qt=2.2),
        dict(s=16.0, w=1.58, top=0.56, bot=-0.22, ch=-0.06, pt=4.5, qt=2.0),
        dict(s=18.4, w=1.02, top=0.45, bot=-0.10, ch=0.0, pt=3.0),
        dict(s=19.6, w=0.50, top=0.38, bot=-0.05, ch=0.08),
        dict(s=20.9, w=0.22, top=0.30, bot=0.02, ch=0.15),
        dict(s=21.45, w=0.06, top=0.22, bot=0.10, ch=0.15),
    ]), dict(xoff=1.06, mirror_x=True, rings=34, stations=[             # engine nacelles
        dict(s=7.2, w=0.53, top=-0.30, bot=-1.30, ch=-0.80, pt=4, qt=3, pb=4, qb=3),
        dict(s=10.0, w=0.60, top=-0.14, bot=-1.24, ch=-0.72, pt=4, qt=3, pb=4, qb=3),
        dict(s=14.0, w=0.62, top=-0.04, bot=-1.16, ch=-0.62, pt=3, qt=2.5, pb=3, qb=2.5),
        dict(s=17.5, w=0.60, top=0.02, bot=-1.12, ch=-0.56),
        dict(s=19.3, w=0.58, top=0.02, bot=-1.12, ch=-0.55),
    ]), dict(xoff=2.15, mirror_x=True, rings=20, k=5, stations=[        # tail booms
        dict(s=14.6, w=0.0, top=-0.12, bot=-0.12, ch=-0.12),
        dict(s=15.6, w=0.17, top=0.06, bot=-0.30, ch=-0.12),
        dict(s=20.5, w=0.14, top=0.02, bot=-0.26, ch=-0.12),
        dict(s=21.6, w=0.03, top=-0.08, bot=-0.16, ch=-0.12),
    ])],
    ducts=[dict(lip=0.07, depth=1.2, shear=(0.0, 0.55), stations=[
        dict(s=7.0, cx=1.06, cz=-0.82, **_SU_IN),
        dict(s=9.0, cx=1.06, cz=-0.78, **_SU_IN),
        dict(s=11.0, cx=1.06, cz=-0.72, **dict(_SU_IN, w=0.45, top=0.38, bot=-0.4)),
    ])],
    canopy=[
        dict(s=3.9, w=0.28, sill=0.62, top=0.70),
        dict(s=4.6, w=0.48, sill=0.66, top=1.22),
        dict(s=5.6, w=0.52, sill=0.72, top=1.38),
        dict(s=6.6, w=0.46, sill=0.82, top=1.28),
        dict(s=7.4, w=0.28, sill=0.90, top=1.05),
        dict(s=7.9, w=0.04, sill=0.93, top=0.95),
    ],
    canopy_frames=[4.45, 6.75],
    spheres=[(3.75, 0.2, 0.66, 0.1, "seeker")],
    pods=[(-0.5, 0.25, 0.0, -0.15, 0.025, "metal", 0.5, 0.1),                   # nose pitot boom
          (17.7, 19.5, 2.15, 3.58, 0.07, "paint_dark", 0.3, 0.2),              # fin-cap antennas
          (20.0, 21.45, 0.0, 0.18, 0.13, "paint", 0.2, 0.35)],                 # tail stinger (chaff / flares)
    blades=[(9.5, 0.0, 0.92, 0.2, 0.35, 0.6), (11.0, 0.0, -0.34, -0.2, 0.3, 0.6)],
    probes=[(1.6, 1.95, 0.4, 0.2, 0.012, 0.012)],
    gear=[dict(name="gear_nose", s=6.3, x=0.0, zh=-0.35, zb=-0.55, zg=-2.32, r=0.34, w=0.23, rake=0.22, axis="x",
               retract=-95),
          dict(name="gear_main", s=13.7, x=1.78, wx=0.40, zh=-0.40, zb=-0.42, zg=-2.32, r=0.50, w=0.30, axis="x",
               retract=95)],
    eye=(5.4, 1.15),
    gun=(6.5, 0.85, 0.4),
    surfaces=[
        dict(name="lex", root=(0.62, -0.05), sections=[
            dict(v=0.0, le=3.9, c=11.0, t=0.02), dict(v=0.5, le=7.2, c=8.0, t=0.025), dict(v=1.05, le=10.9, c=5.6, t=0.03)]),
        dict(name="wing", root=(1.0, -0.05), dih=-2.5, tip_anchor=True, sections=[
            dict(v=0.0, le=10.0, c=6.8, t=0.05), dict(v=6.3, le=15.67, c=1.6, t=0.045)],
            controls=[dict(name="flaperon", role="flaperon", v0=0.6, v1=3.7, c0=0.78, c1=1.0, lim=(-20, 35)),
                      dict(name="aileron", role="aileron", v0=3.8, v1=5.7, c0=0.76, c1=1.0, lim=(-20, 20)),
                      dict(name="lef", role="lef", v0=0.6, v1=6.1, c0=0.0, c1=0.14, hinge="fwd", lim=(0, 30))]),
        dict(name="stab", root=(2.05, -0.22), sections=[
            dict(v=0.0, le=18.2, c=3.2, t=0.035), dict(v=2.75, le=20.95, c=0.95, t=0.035)],
            all_moving=dict(name="stab", role="stab", pivot_s=19.6, lim=(-20, 15))),
        dict(name="fin", root=(2.15, 0.0), kind="v", cant=0, sections=[
            dict(v=0.0, le=15.0, c=3.8, t=0.04), dict(v=3.6, le=18.02, c=1.3, t=0.04)],
            controls=[dict(name="rudder", role="rudder", v0=0.3, v1=2.6, c0=0.72, c1=1.0, lim=(-25, 25))]),
        dict(name="ventral", root=(2.12, -0.3), kind="v", cant=165, sections=[
            dict(v=0.0, le=16.6, c=1.6, t=0.04), dict(v=0.9, le=17.3, c=0.9, t=0.04)]),
    ],
    boxes=[dict(s0=14.4, s1=17.0, x=7.32, z=-0.32, hw0=0.04, hh0=0.06, hw1=0.04, hh1=0.06, mat="paint"),
           dict(s0=12.2, s1=14.2, x=4.2, z=-0.35, hw0=0.06, hh0=0.17, hw1=0.06, hh1=0.17, mat="paint")],
    plates=[dict(name="speedbrake", role="speedbrake", x=0.0, z=0.95, s0=7.9, s1=9.8, hw=0.45, t=0.025,
                 lim=(-54, 0))],
    nozzles=[dict(type="round", s0=19.2, s1=20.5, x=1.06, z=-0.55, r0=0.58, r1=0.52, n=16, shroud=0.03, tvc=(0, 0))],
    weapons=[dict(kind="r73", s=15.4, x=7.38, z=-0.32, roll=0),
             dict(kind="r27", s=13.0, x=4.2, z=-0.72, roll=0),
             dict(kind="r27", s=12.0, x=0.0, z=-0.62, roll=0)],
    lights={"nav_L": (8.0, -1.0, 0.25, "light_red"), "nav_R": (8.0, 1.0, 0.25, "light_green"),
            "tail": (17.8, 2.15, 3.55, "light_white")},
    perf=dict(mass_kg=23400, thrust_mil_kn=149, thrust_ab_kn=245, wing_m2=62.0, g_max=9.0, aoa_max=30, roll_dps=270,
              mach_max=2.35, tvc="none", est=False),
)

# ============================================================================ J-20
_J20_IN = rect8(0.30, 0.48, -0.52, lean=0.08)
J20 = dict(
    id="j20", name="J-20 Mighty Dragon", nick="Weilong", origin="China", cg=12.0,
    colors={"paint": "#7e868d", "paint_dark": "#62696f", "paint_accent": "#6e767d",
            "canopy": ("#5a4a22", 0.7, 0.05, 0.5, 0, 0)},
    bodies=[dict(stations=[
        dict(s=0.0, w=0.0, top=-0.08, bot=-0.08, ch=-0.08),
        dict(s=0.8, w=0.30, top=0.15, bot=-0.30, ch=-0.08, qt=1.4, qb=1.3),
        dict(s=2.0, w=0.52, top=0.40, bot=-0.48, ch=-0.10, qt=1.45, qb=1.3),
        dict(s=3.4, w=0.70, top=0.66, bot=-0.58, ch=-0.10, qt=1.5, qb=1.35),
        dict(s=4.8, w=0.80, top=0.84, bot=-0.62, ch=-0.10, qt=1.6, qb=1.4),
        dict(s=6.4, w=0.92, top=0.92, bot=-0.62, ch=-0.10, qt=1.7, qb=1.45),
        dict(s=8.0, w=1.15, top=0.92, bot=-0.60, ch=-0.10, pt=2.6, qt=1.8, qb=1.5),
        dict(s=10.0, w=1.35, top=0.85, bot=-0.58, ch=-0.08, pt=3.0, qt=1.8, qb=1.5),
        dict(s=12.5, w=1.45, top=0.74, bot=-0.52, ch=-0.06, pt=3.0, qt=1.8, qb=1.5),
        dict(s=15.0, w=1.40, top=0.62, bot=-0.48, ch=-0.05, pt=3.0, qt=1.7, qb=1.5),
        dict(s=17.5, w=1.25, top=0.50, bot=-0.42, ch=-0.04, pt=3.0),
        dict(s=18.8, w=1.15, top=0.44, bot=-0.40, ch=-0.04, pt=3.0),
    ])],
    ducts=[dict(lip=0.05, depth=1.1, shear=(0.45, -0.5), stations=[
        dict(s=6.0, cx=1.22, cz=-0.06, poly=_J20_IN),
        dict(s=8.2, cx=1.25, cz=-0.06, poly=_J20_IN),
        dict(s=11.0, cx=1.22, cz=-0.08, sx=0.9, sz=0.75, poly=_J20_IN),
        dict(s=13.6, cx=1.12, cz=-0.08, sx=0.6, sz=0.45, poly=_J20_IN),
    ])],
    bumps=[(6.5, 0.96, -0.06, 0.17, 0.8, 0.38, "paint"),                # DSI bumps
           (2.6, 0.0, -0.48, 0.16, 0.36, 0.12, "seeker")],              # EOTS
    blades=[(10.0, 0.0, 0.86, 0.14, 0.35, 0.8), (11.5, 0.0, -0.55, -0.14, 0.35, 0.8)],
    gear=[dict(name="gear_nose", s=4.9, x=0.0, zh=-0.42, zb=-0.62, zg=-1.76, r=0.30, w=0.19, rake=0.18, axis="x",
               retract=95),
          dict(name="gear_main", s=12.6, x=1.20, wx=0.34, zh=-0.35, zb=-0.53, zg=-1.76, r=0.40, w=0.26, axis="y",
               retract=92)],
    canopy=[
        dict(s=3.3, w=0.26, sill=0.55, top=0.62),
        dict(s=4.2, w=0.48, sill=0.62, top=1.16),
        dict(s=5.4, w=0.52, sill=0.72, top=1.38),
        dict(s=6.5, w=0.46, sill=0.82, top=1.28),
        dict(s=7.4, w=0.28, sill=0.88, top=1.02),
        dict(s=8.0, w=0.04, sill=0.92, top=0.94),
    ],
    eye=(5.2, 1.13),
    gun=(7.0, 1.4, 0.3),
    surfaces=[
        dict(name="canard", root=(1.50, 0.26), dih=10, sections=[
            dict(v=0.0, le=6.6, c=2.4, t=0.035), dict(v=1.9, le=8.71, c=0.7, t=0.035)],
            all_moving=dict(name="canard", role="canard", pivot_s=7.6, lim=(-30, 30))),
        dict(name="lerx", root=(1.50, -0.05), sections=[
            dict(v=0.0, le=8.8, c=3.0, t=0.02), dict(v=0.7, le=10.85, c=1.5, t=0.025)]),
        dict(name="wing", root=(1.55, -0.05), dih=-3, tip_anchor=True, sections=[
            dict(v=0.0, le=10.2, c=7.4, t=0.04), dict(v=5.0, le=14.86, c=1.7, t=0.04)],
            controls=[dict(name="flaperon", role="flaperon", v0=0.2, v1=2.8, c0=0.80, c1=1.0, lim=(-25, 25)),
                      dict(name="aileron", role="aileron", v0=2.9, v1=4.7, c0=0.76, c1=1.0, lim=(-25, 25)),
                      dict(name="lef", role="lef", v0=0.2, v1=4.9, c0=0.0, c1=0.12, hinge="fwd", lim=(-3, 30))]),
        dict(name="fin", root=(1.10, 0.44), kind="v", cant=26, sections=[
            dict(v=0.0, le=14.8, c=3.0, t=0.04), dict(v=2.5, le=17.3, c=1.3, t=0.04)],
            all_moving=dict(name="fin", role="rudder", pivot_s=16.0, lim=(-25, 25))),
        dict(name="ventral", root=(1.15, -0.44), kind="v", cant=150, sections=[
            dict(v=0.0, le=15.8, c=1.9, t=0.04), dict(v=0.9, le=16.6, c=1.1, t=0.04)]),
    ],
    boxes=[],
    nozzles=[dict(type="round", s0=18.6, s1=19.9, x=0.60, z=0.0, r0=0.55, r1=0.50, n=16, saw=0.04, tvc=(0, 0))],
    pods=[(18.2, 20.6, 0.0, 0.12, 0.16, "paint", 0.25, 0.35)],          # tail stinger between the engines
    weapons=[],
    lights={"nav_L": (15.6, -6.5, -0.33, "light_red"), "nav_R": (15.6, 6.5, -0.33, "light_green")},
    perf=dict(mass_kg=25000, thrust_mil_kn=170, thrust_ab_kn=284, wing_m2=73.0, g_max=9.0, aoa_max=45, roll_dps=230,
              mach_max=2.0, tvc="none", est=True),
)

# ============================================================================ paint schemes (see paint.py)
_PANEL = (1.3, 0.95, 0.8, 0.014, 0.22)
F16["paint"] = dict(name="USAF two-tone grey (FS36118 / 36270 / 36375)", base="#868d94", top="#5f666d", top_xw=0.85,
                    under="#a9afb4", panel=_PANEL)
F22["paint"] = dict(name="Have Glass two-tone splinter", base="#8a9096", splinter=("#6b7278", 0.9, 0.42),
                    under="#949a9f", panel=(1.5, 1.2, 0.9, 0.010, 0.14))
F15["paint"] = dict(name="Mod Eagle (FS36176 / 36251)", base="#8a97a3",
                    patches=[("#67737f", 0.42, 0.50, 0.53, 1.7)], under="#98a4ae", panel=_PANEL)
F18["paint"] = dict(name="USN tactical grey (FS36320 / 36375)", base="#90979d", top="#6c747b", top_xw=1.5,
                    under="#a7adb2", panel=_PANEL)
F35["paint"] = dict(name="RAM grey with edge treatment", base="#6a7177",
                    patches=[("#5c6368", 0.9, 0.52, 0.57, 3.1)], panel=(1.5, 1.2, 0.9, 0.010, 0.10))
SU27["paint"] = dict(name="Flanker three-tone blue", base="#a8bdd0",
                     patches=[("#7d9cbb", 0.40, 0.49, 0.52, 2.2), ("#5f7f9e", 0.48, 0.56, 0.59, 5.3)],
                     under="#b7c8d6", panel=_PANEL)
J20["paint"] = dict(name="PLAAF dark grey", base="#5e666c",
                    patches=[("#737b81", 0.55, 0.56, 0.6, 4.4)], under="#6c7379", panel=(1.5, 1.2, 0.9, 0.010, 0.14))

# ============================================================================ H-6K (AI bomber for the Intercept mode)
H6K = dict(
    id="h6k", name="H-6K Bomber", nick="Badger", origin="China", cg=15.5,
    colors={"paint": "#9aa1a6", "paint_dark": "#5f666b", "paint_accent": "#7d8489"},
    body_paint=[(0.0, 2.4, "paint_accent")],
    bodies=[dict(rings=60, stations=[
        dict(s=0.0, w=0.0, top=0.05, bot=0.05, ch=0.05),
        dict(s=0.8, w=0.55, top=0.55, bot=-0.45, ch=0.05),
        dict(s=2.0, w=0.95, top=0.98, bot=-0.85, ch=0.05),
        dict(s=3.5, w=1.22, top=1.25, bot=-1.12, ch=0.03),
        dict(s=6.0, w=1.35, top=1.40, bot=-1.25, ch=0.0),
        dict(s=12.0, w=1.38, top=1.42, bot=-1.30, ch=0.0),
        dict(s=20.0, w=1.35, top=1.38, bot=-1.25, ch=0.0),
        dict(s=26.0, w=1.10, top=1.18, bot=-0.95, ch=0.05),
        dict(s=31.0, w=0.70, top=0.95, bot=-0.45, ch=0.15),
        dict(s=34.6, w=0.18, top=0.62, bot=0.12, ch=0.35),
    ]), dict(xoff=2.05, mirror_x=True, rings=26, stations=[                    # engine nacelles in the wing roots
        dict(s=9.4, w=0.80, top=0.45, bot=-1.05, ch=-0.30),
        dict(s=13.0, w=0.92, top=0.55, bot=-1.15, ch=-0.30),
        dict(s=19.0, w=0.88, top=0.50, bot=-1.08, ch=-0.28),
        dict(s=21.8, w=0.72, top=0.38, bot=-0.90, ch=-0.26),
    ])],
    ducts=[dict(lip=0.08, depth=1.4, stations=[
        dict(s=9.2, cx=2.05, cz=-0.30, w=0.74, top=0.70, bot=-0.70, k=8),
        dict(s=11.0, cx=2.05, cz=-0.30, w=0.82, top=0.78, bot=-0.78, k=8),
    ])],
    canopy=[
        dict(s=3.3, w=0.70, sill=1.05, top=1.12),
        dict(s=4.2, w=0.95, sill=1.10, top=1.78),
        dict(s=5.6, w=0.98, sill=1.18, top=1.92),
        dict(s=6.8, w=0.85, sill=1.25, top=1.70),
        dict(s=7.6, w=0.20, sill=1.30, top=1.38),
    ],
    canopy_frames=[4.25, 5.3],
    eye=(5.2, 1.7),
    gun=(32.0, 0.0, 0.4),
    pods=[(18.0, 25.5, 6.6, -0.75, 0.62, "paint", 0.3, 0.35)],                 # main-gear fairings (Tu-16 style)
    blades=[(14.0, 0.0, 1.42, 0.35, 0.6, 0.6), (18.0, 0.0, -1.3, -0.3, 0.6, 0.6)],
    surfaces=[
        dict(name="wing", root=(1.3, -0.4), dih=-3, tip_anchor=True, sections=[
            dict(v=0.0, le=11.5, c=8.0, t=0.12), dict(v=3.5, le=14.14, c=6.0, t=0.11), dict(v=15.2, le=22.33, c=2.3, t=0.09)],
            controls=[dict(name="flap", role="flap", v0=1.0, v1=9.0, c0=0.72, c1=1.0, lim=(0, 35)),
                      dict(name="aileron", role="aileron", v0=10.0, v1=14.8, c0=0.75, c1=1.0, lim=(-20, 20))]),
        dict(name="stab", root=(0.7, 0.55), sections=[
            dict(v=0.0, le=27.5, c=4.2, t=0.09), dict(v=5.5, le=32.1, c=1.8, t=0.08)],
            controls=[dict(name="elevator", role="stab", v0=0.3, v1=5.3, c0=0.68, c1=1.0, lim=(-25, 20))]),
        dict(name="fin", root=(0.0, 1.2), kind="v", mirror=False, sections=[
            dict(v=0.0, le=24.5, c=6.8, t=0.09), dict(v=5.3, le=29.6, c=2.6, t=0.08)],
            controls=[dict(name="rudder", role="rudder", v0=0.4, v1=4.8, c0=0.70, c1=1.0, lim=(-25, 25))]),
    ],
    boxes=[dict(s0=13.8, s1=16.4, x=5.0, z=-0.85, hw0=0.12, hh0=0.35, hw1=0.12, hh1=0.35, mat="paint"),
           dict(s0=15.0, s1=17.6, x=9.0, z=-1.05, hw0=0.12, hh0=0.35, hw1=0.12, hh1=0.35, mat="paint")],
    nozzles=[dict(type="round", s0=21.6, s1=22.8, x=2.05, z=-0.30, r0=0.70, r1=0.62, n=12, petal=False, tvc=(0, 0))],
    gear=[dict(name="gear_nose", s=4.8, x=0.0, zh=-0.9, zb=-1.15, zg=-3.4, r=0.45, w=0.3, rake=0.25, twin=True, axis="x", retract=95),
          dict(name="gear_main", s=20.0, x=6.6, wx=0.0, zh=-1.0, zb=-1.30, zg=-3.4, r=0.6, w=0.4, twin=True, axis="x", retract=-95)],
    weapons=[dict(kind="cm", s=15.0, x=5.0, z=-1.6, roll=0), dict(kind="cm", s=16.3, x=9.0, z=-1.8, roll=0)],
    lights={"nav_L": (24.0, -16.4, -1.2, "light_red"), "nav_R": (24.0, 16.4, -1.2, "light_green"), "tail": (30.5, 0.0, 6.5, "light_white")},
    perf=dict(mass_kg=72000, thrust_mil_kn=190, thrust_ab_kn=190, wing_m2=165.0, g_max=2.5, aoa_max=16, roll_dps=40,
              mach_max=0.86, tvc="none", est=True),
)
H6K["paint"] = dict(name="PLAAF bomber grey", base="#9ba2a7", top="#848b91", top_xw=1.0, under="#b2b8bc", panel=(1.6, 1.3, 1.0, 0.016, 0.18))

SPECS = {"f16": F16, "f22": F22, "f15": F15, "f18": F18, "f35": F35, "su27": SU27, "j20": J20, "h6k": H6K}
