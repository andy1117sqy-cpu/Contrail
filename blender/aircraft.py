"""Build Contrail fighters -> models/<id>.glb + models/<id>.json (+ optional renders).

blender -b --factory-startup --python-exit-code 1 --python blender/aircraft.py -- [--only f16,f22] [--views DIR] [--hero DIR] [--blend]
"""
import bpy, sys, os, math, json
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.expanduser(r"~\.claude\skills\blender-to-web-assets"))
sys.path.insert(0, os.path.expanduser(r"~\.claude\skills\blender-5x-scripting"))
import ac_lib as A
from ac_lib import MB, Surface, srgb, to_three
from specs import SPECS

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default


BASE_MATS = {
    # name: (hex, metallic, roughness, alpha, emission, coat)
    "paint": ("#9aa1a8", 0.0, 0.55, 1, 0, 0.1),
    "paint_dark": ("#6f777f", 0.0, 0.55, 1, 0, 0.1),
    "paint_accent": ("#7d848b", 0.0, 0.5, 1, 0, 0.1),
    "canopy": ("#2c3a44", 0.25, 0.04, 0.30, 0, 0),
    "gear": ("#c8cacb", 0.2, 0.45, 1, 0, 0),
    "gear_chrome": ("#dfe2e4", 1.0, 0.15, 1, 0, 0),
    "hub": ("#a3a6a8", 0.6, 0.4, 1, 0, 0),
    "seat_warn": ("#d4ac18", 0.0, 0.5, 1, 0, 0),
    "mfd": ("#1d3a2c", 0.0, 0.3, 1, 0.4, 0),
    "hud": ("#7fe0a8", 0.0, 0.05, 0.22, 0.15, 0),
    "cockpit": ("#24272b", 0.0, 0.8, 1, 0, 0),
    "helmet": ("#c9c8c0", 0.0, 0.4, 1, 0, 0.3),
    "visor": ("#10161c", 0.6, 0.1, 1, 0, 0),
    "flightsuit": ("#4b5136", 0.0, 0.85, 1, 0, 0),
    "seat": ("#2a2c2e", 0.0, 0.7, 1, 0, 0),
    "metal": ("#4a4d50", 0.8, 0.45, 1, 0, 0),
    "nozzle": ("#5b5652", 0.85, 0.42, 1, 0, 0),
    "nozzle_hot": ("#6e5f55", 0.9, 0.35, 1, 0, 0),
    "nozzle_in": ("#2b2522", 0.6, 0.6, 1, 0, 0),
    "glow_ab": ("#ff8a3a", 0.0, 0.5, 1, 1.5, 0),
    "intake": ("#3a3d40", 0.0, 0.7, 1, 0, 0),
    "intake_deep": ("#0c0d0e", 0.0, 0.9, 1, 0, 0),
    "missile_w": ("#d9d9d2", 0.0, 0.45, 1, 0, 0.2),
    "missile_fin": ("#b8b8b0", 0.0, 0.5, 1, 0, 0),
    "seeker": ("#22262a", 0.5, 0.15, 1, 0, 0),
    "tire": ("#151515", 0.0, 0.9, 1, 0, 0),
    "light_red": ("#ff2a2a", 0.0, 0.3, 1, 3, 0),
    "light_green": ("#2aff5a", 0.0, 0.3, 1, 3, 0),
    "light_white": ("#ffffff", 0.0, 0.3, 1, 3, 0),
    "marking": ("#3b4046", 0.0, 0.6, 1, 0, 0),
}


def setup_materials(spec):
    mats = dict(BASE_MATS)
    for k, v in spec.get("colors", {}).items():
        base = list(mats.get(k, ("#888888", 0, 0.5, 1, 0, 0)))
        if isinstance(v, str):
            base[0] = v
        else:
            base = list(v)
        mats[k] = tuple(base)
    for name, (hx, met, rough, alpha, emit, coat) in mats.items():
        A.make_material(name, srgb(hx), met, rough, alpha, emit, coat)


def build(spec):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_materials(spec)
    coll = bpy.context.scene.collection
    cg = spec["cg"]
    root = bpy.data.objects.new(spec["id"], None)
    coll.objects.link(root)
    parts, anchors, weapons = [], {}, []
    air = MB()

    # canopy footprint -> cockpit paint on the fuselage faces under the glass
    cp = spec["canopy"]
    S = [c["s"] for c in cp]
    fw = A.pchip(S, [c["w"] for c in cp]); fs = A.pchip(S, [c["sill"] for c in cp])

    def body_paint(s, x, z):
        if S[0] < s < S[-1] and abs(x) < fw(s) * 0.98 and z > fs(s) - 0.03:
            return "cockpit"
        for (a, b, m) in spec.get("body_paint", []):
            if a <= s <= b:
                return m
        return None

    for bd in spec["bodies"]:
        A.body_loft(air, bd["stations"], cg, rings=bd.get("rings", 56), k=bd.get("k", 8), mat=bd.get("mat", "paint"),
                    cap_mat=bd.get("cap", "metal"), paint=body_paint, xoff=bd.get("xoff", 0.0))
        if bd.get("mirror_x"):
            tmp = MB()
            A.body_loft(tmp, bd["stations"], cg, rings=bd.get("rings", 56), k=bd.get("k", 8), mat=bd.get("mat", "paint"),
                        cap_mat=bd.get("cap", "metal"), xoff=-bd.get("xoff", 0.0))
            air.merge(tmp)
    for dk in spec.get("ducts", []):
        tmp = MB()
        A.poly_duct(tmp, dk["stations"], cg, mat=dk.get("mat", "paint"), depth=dk.get("depth", 0.9), lip=dk.get("lip", 0.06),
                    shear=dk.get("shear", (0, 0)))
        air.merge(tmp)
        if dk.get("mirror", True) and abs(dk["stations"][0].get("cx", 0)) > 1e-3:
            air.merge(tmp.mirrored())
    A.canopy(air, cp, cg, mat="canopy")
    ftop = A.pchip(S, [c["top"] for c in cp])
    for fr in spec.get("canopy_frames", []):          # hollow canopy bows (hoops following the glass)
        tmp = MB()
        k = 9
        arcs = {}
        for key, (ds, grow) in {"o0": (-0.045, 0.028), "o1": (0.045, 0.028), "i1": (0.045, -0.012), "i0": (-0.045, -0.012)}.items():
            s = fr + ds
            w, sill, top = fw(s) + grow, fs(s) - 0.01, ftop(s) + grow
            hc = A.half_curve(w, sill, top - sill, 2.0, 2.0, k)
            pts = [(-x, z) for x, z in reversed(hc[1:])] + hc
            arcs[key] = [Vector((x, cg - s, z)) for x, z in pts]
        rings = [[arcs["o0"][j], arcs["o1"][j], arcs["i1"][j], arcs["i0"][j]] for j in range(len(arcs["o0"]))]
        tmp.loft(rings, "paint_dark", cap0="paint_dark", cap1="paint_dark")
        air.merge(tmp)
    A.pilot(air, spec["eye"][0], spec["eye"][1], cg)
    for (s, x, z, r, m) in spec.get("spheres", []):
        A.sphere(air, Vector((x, cg - s, z)), r, m, 10, 6)

    def mirrored_add(fn, x):
        tmp = MB(); fn(tmp)
        air.merge(tmp)
        if abs(x) > 1e-3:
            air.merge(tmp.mirrored())
    for p in spec.get("pods", []):          # (s0, s1, x, z, r, mat[, nose, tail])
        s0, s1, x, z, r, m = p[:6]
        nose, tail = (p[6], p[7]) if len(p) > 6 else (0.3, 0.2)
        mirrored_add(lambda mb: A.pod(mb, s0, s1, x, z, r, cg, m, nose, tail), x)
    for b in spec.get("blades", []):        # (s, x, z, h, c[, sweep, cant, mat])
        s, x, z, h, c = b[:5]
        sw = b[5] if len(b) > 5 else 0.5; ca = b[6] if len(b) > 6 else 0.0; m = b[7] if len(b) > 7 else "paint_dark"
        mirrored_add(lambda mb: A.blade(mb, s, x, z, h, c, cg, sw, ca, mat=m), x)
    for b in spec.get("bumps", []):         # (s, x, z, rx, ry, rz, mat)
        s, x, z, rx, ry, rz, m = b
        mirrored_add(lambda mb: A.ellipsoid(mb, Vector((x, cg - s, z)), rx, ry, rz, m), x)
    for p in spec.get("probes", []):        # (s0, s1, x, z, r0, r1)
        s0, s1, x, z, r0, r1 = p
        mirrored_add(lambda mb: A.cyl(mb, Vector((x, cg - s0, z)), Vector((x, cg - s1, z)), r0, r1, "metal", 6), x)

    # surfaces
    for sf in spec["surfaces"]:
        S_ = Surface(sf["name"], sf["root"], sf["sections"], kind=sf.get("kind", "h"), dih=sf.get("dih", 0.0),
                     cant=sf.get("cant", 0.0), controls=sf.get("controls", ()), mirror=sf.get("mirror", True),
                     mat=sf.get("mat", "paint"), all_moving=sf.get("all_moving"), embed=sf.get("embed"))
        stat, movers = S_.build(coll, cg, root)
        air.merge(stat)
        parts.extend(movers)
        if sf.get("tip_anchor"):
            anchors.setdefault("wingtips", []).extend([to_three(S_.tip(cg, 0.6, 1)), to_three(S_.tip(cg, 0.6, -1))])

    # pylons / rails / misc boxes (mirrored)
    for bx in spec.get("boxes", []):
        tmp = MB()
        A.tapered_box(tmp, bx["s0"], bx["s1"], bx["x"], bx["z"], bx["hw0"], bx["hh0"], bx["hw1"], bx["hh1"], cg,
                      bx.get("mat", "paint"), bx.get("dz1", 0.0))
        air.merge(tmp)
        if bx.get("mirror", True) and abs(bx["x"]) > 1e-3:
            air.merge(tmp.mirrored())

    # nozzles: separate parts (TVC / area animation), origin at the mount, local X = lateral pitch axis
    for nz in spec["nozzles"]:
        for side in ((1, -1) if abs(nz["x"]) > 1e-3 else (0,)):
            tmp = MB()
            x = nz["x"] * (side if side else 1)
            if nz["type"] == "round":
                ex = A.nozzle_round(tmp, nz["s0"], nz["s1"], x, nz["z"], nz["r0"], nz["r1"], cg, n=nz.get("n", 16),
                                    saw=nz.get("saw", 0.0), shroud=nz.get("shroud", 0.0), depth=nz.get("depth", 0.9))
                rad = nz["r1"]
            else:
                ex = A.nozzle_2d(tmp, nz["s0"], nz["s1"], x, nz["z"], nz["w0"], nz["h0"], nz["w1"], nz["h1"], cg,
                                 saw=nz.get("saw", 0.14))
                rad = 0.5 * (nz["w1"] + nz["h1"])
            org = Vector((x, cg - nz["s0"] - 0.05, nz["z"]))
            frame = A.hinge_frame(org, Vector((1, 0, 0)))
            nm = "nozzle" + ({1: "_R", -1: "_L", 0: ""}[side])
            ob = tmp.to_object(nm, coll, frame=frame, sharp_deg=28)
            ob.parent = root; ob.matrix_world = frame
            parts.append(dict(node=nm, role="nozzle", side={1: "R", -1: "L", 0: "C"}[side], kind="h",
                              lim=list(nz.get("tvc", (0, 0))), shape=nz["type"]))
            anchors.setdefault("exhaust", []).append(dict(node=nm, pos=to_three(ex), r=round(rad, 3),
                                                          local=to_three(frame.inverted() @ ex)))

    # speedbrakes and other hinged plates
    for pl in spec.get("plates", []):
        sides = (1, -1) if pl.get("mirror", True) and abs(pl["x"]) > 1e-3 else (0,)
        for side in sides:
            tmp = MB()
            x = pl["x"] * (side if side else 1)
            A.tapered_box(tmp, pl["s0"], pl["s1"], x, pl["z"], pl["hw"], pl["t"], pl["hw"] * pl.get("taper", 1), pl["t"], cg,
                          pl.get("mat", "paint"))
            org = Vector((x, cg - (pl["s1"] if pl.get("hinge") == "aft" else pl["s0"]), pl["z"]))
            frame = A.hinge_frame(org, Vector((1, 0, 0)))
            nm = pl["name"] + ({1: "_R", -1: "_L", 0: ""}[side])
            ob = tmp.to_object(nm, coll, frame=frame)
            ob.parent = root; ob.matrix_world = frame
            parts.append(dict(node=nm, role=pl["role"], side={1: "R", -1: "L", 0: "C"}[side], kind="h",
                              lim=list(pl["lim"])))

    # landing gear: legs built deployed (angle 0 = down), local X = retract hinge; doors built closed (0 = shut)
    for g in spec.get("gear", []):
        sides = (1, -1) if abs(g["x"]) > 1e-3 else (0,)
        for side in sides:
            sg = side if side else 1
            gs = dict(g, x=g["x"] * sg, wx=g.get("wx", 0.0) * sg)
            mbg, H, Ax = A.gear(gs, cg)
            if g["axis"] == "x":
                ax = Vector((1, 0, 0))
            else:
                ax = Vector((0, sg, 0))
            frame = A.hinge_frame(H, ax)
            sfx = {1: "_R", -1: "_L", 0: ""}[side]
            nm = g["name"] + sfx
            ob = mbg.to_object(nm, coll, frame=frame, sharp_deg=40)
            ob.parent = root; ob.matrix_world = frame
            parts.append(dict(node=nm, role="gear", side={1: "R", -1: "L", 0: "C"}[side], kind="g", lim=[0, g["retract"]]))
            anchors.setdefault("wheels", []).append(dict(node=nm, nose=abs(g["x"]) < 1e-3,
                                                         pos=to_three(Vector((Ax.x, Ax.y, g["zg"])))))
            # bay doors (closed pose, flush under the belly)
            L = (Ax - H).length
            zb = g["zb"] - 0.012
            doors = []
            if g["axis"] == "x":
                bw = max(g["w"] * (3.0 if g.get("twin") else 1.6), 0.34) + 0.1
                dirn = 1 if g["retract"] > 0 else -1
                y0, y1 = H.y - 0.15 * dirn, H.y + dirn * (L + g["r"] * 0.6)
                xc = H.x
                for k, (xh, e) in enumerate(((xc - bw / 2, 1), (xc + bw / 2, -1))):
                    doors.append((f"door_{g['name']}{sfx}_{k}", xh, e, min(y0, y1), max(y0, y1), bw / 2))
            else:
                bw = g["r"] * 2 + 0.2
                x_in = H.x - sg * (L + 0.1)
                doors.append((f"door_{g['name']}{sfx}", x_in, sg, H.y - bw / 2, H.y + bw / 2, abs(H.x - x_in) * 0.55))
            for (dn, xh, e, ya, yb, wd) in doors:
                dm = MB()
                pts = [Vector((xh, ya, zb)), Vector((xh, yb, zb)), Vector((xh + e * wd, yb, zb)), Vector((xh + e * wd, ya, zb))]
                dm.loft([pts, [p + Vector((0, 0, 0.02)) for p in pts]], "paint", cap0="paint", cap1="gear")
                axis = Vector((e, 0, 0)).cross(Vector((0, 0, -1))).normalized()
                fr = A.hinge_frame(Vector((xh, 0.5 * (ya + yb), zb)), axis)
                dob = dm.to_object(dn, coll, frame=fr)
                dob.parent = root; dob.matrix_world = fr
                parts.append(dict(node=dn, role="door", side={1: "R", -1: "L", 0: "C"}[side], kind="d", lim=[0, 88]))
    if spec.get("gear"):
        anchors["ground_y"] = round(spec["gear"][0]["zg"], 3)

    # weapons
    for i, wp in enumerate(spec.get("weapons", [])):
        for side in ((1, -1) if abs(wp["x"]) > 1e-3 else (0,)):
            x = wp["x"] * (side if side else 1)
            pos = Vector((x, cg - wp["s"], wp["z"]))
            nm = f"wpn_{wp['kind']}_{i}" + ({1: "_R", -1: "_L", 0: ""}[side])
            ob = A.place_missile(coll, root, wp["kind"], pos, nm, roll=math.radians(wp.get("roll", 0)) * (side or 1))
            weapons.append(dict(node=nm, kind=wp["kind"], side={1: "R", -1: "L", 0: "C"}[side]))

    # nav lights as tiny emissive spheres (anchors too)
    for nm, (s, x, z, mat) in spec.get("lights", {}).items():
        tmp = MB()
        A.sphere(tmp, Vector((x, cg - s, z)), 0.05, mat, 6, 4)
        air.merge(tmp)
        anchors.setdefault("lights", []).append(dict(name=nm, pos=to_three(Vector((x, cg - s, z))), color=mat))

    ob = air.to_object("airframe", coll)
    ob.parent = root
    s_g, x_g, z_g = spec["gun"]
    anchors["gun"] = to_three(Vector((x_g, cg - s_g, z_g)))
    anchors["eye"] = to_three(Vector((0, cg - spec["eye"][0] + 0.05, spec["eye"][1] + 0.05)))
    return root, parts, anchors, weapons


def stats():
    tris = 0
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return tris


def bounds():
    mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            for v in o.data.vertices:
                p = o.matrix_world @ v.co
                mn = Vector(map(min, mn, p)); mx = Vector(map(max, mx, p))
    return mn, mx


def export(spec, root, parts, anchors, weapons):
    from web_export import export_glb
    out = os.path.join(ROOT, "models")
    objs = [root] + [o for o in bpy.context.scene.objects if o.parent == root]
    export_glb(objs, os.path.join(out, spec["id"] + ".glb"))
    mn, mx = bounds()
    man = dict(id=spec["id"], name=spec["name"], nick=spec.get("nick", ""), origin=spec.get("origin", ""),
               dims=dict(length=round(mx.y - mn.y, 2), span=round(mx.x - mn.x, 2), height=round(mx.z - mn.z, 2)),
               bounds=dict(min=to_three(Vector((mn.x, mx.y, mn.z))), max=to_three(Vector((mx.x, mn.y, mx.z)))),
               parts=parts, anchors=anchors, weapons=weapons, perf=spec["perf"], tris=stats(), paint=spec.get("paint"),
               frame="three: nose -Z, right +X, up +Y; part local X = hinge axis")
    with open(os.path.join(out, spec["id"] + ".json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)
    print(f"V| {spec['id']}: tris {man['tris']}, dims {man['dims']}, parts {len(parts)}, weapons {len(weapons)}", flush=True)
    return man


# --------------------------------------------------------------------------- renders
def studio(engine="CYCLES", samples=96):
    sc = bpy.context.scene
    sc.render.engine = engine
    if engine == "CYCLES":
        sys.path.insert(0, os.path.expanduser(r"~\.claude\skills\blender-5x-scripting"))
        from bl5_helpers import use_gpu
        use_gpu(sc)
        sc.cycles.samples = samples
        sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("W"); sc.world = w
    nt = w.node_tree
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_elevation = math.radians(38); sky.sun_rotation = math.radians(140)
    bg = nt.nodes["Background"]; bg.inputs["Strength"].default_value = 0.35
    nt.links.new(sky.outputs[0], bg.inputs[0])
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3.2; sun.data.angle = math.radians(1.5)
    sun.rotation_euler = (math.radians(50), 0, math.radians(140))
    sc.collection.objects.link(sun)


def cam(name, loc, target, lens=50, ortho=None):
    c = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    c.location = loc
    c.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    c.data.lens = lens
    c.data.clip_end = 2000
    if ortho:
        c.data.type = "ORTHO"; c.data.ortho_scale = ortho
    bpy.context.scene.collection.objects.link(c)
    return c


def render(path, camobj, res=(1600, 1000)):
    sc = bpy.context.scene
    sc.camera = camobj
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = os.path.abspath(path)
    sc.render.image_settings.file_format = "JPEG" if path.endswith(".jpg") else "PNG"
    bpy.ops.render.render(write_still=True)


def views(spec, outdir, man):
    """Orthographic top / side / front sheet (workbench) for proportion checks."""
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_cavity = True
    sc.display.shading.show_object_outline = True
    L = man["dims"]["length"]
    os.makedirs(outdir, exist_ok=True)
    s = L * 1.12
    render(os.path.join(outdir, f"{spec['id']}_top.png"), cam("top", (0, 0, 60), (0, 0, 0), ortho=s), (1100, 1100))
    render(os.path.join(outdir, f"{spec['id']}_side.png"), cam("side", (60, 0, 0.5), (0, 0, 0.5), ortho=s), (1100, 600))
    render(os.path.join(outdir, f"{spec['id']}_front.png"), cam("front", (0, 60, 0.5), (0, 0, 0.5), ortho=s * 0.95), (1100, 600))


def audit(spec, outdir, man):
    """Workbench close-ups for joint checks + a deflection test (surfaces at test angles about their hinge)."""
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_cavity = True; sc.display.shading.show_object_outline = True
    sc.display.shading.show_shadows = False
    os.makedirs(outdir, exist_ok=True)
    L = man["dims"]["length"]; cg = spec["cg"]; i = spec["id"]
    d = L * 0.95
    render(os.path.join(outdir, f"{i}_a_top34.png"), cam("a1", (d * 0.7, d * 0.55, d * 0.55), (0, -1.0, 0), lens=45), (1200, 800))
    render(os.path.join(outdir, f"{i}_b_under.png"), cam("a2", (-d * 0.55, -d * 0.6, -d * 0.35), (0, 0.5, -0.3), lens=45), (1200, 800))
    wr = spec["surfaces"][[s["name"] for s in spec["surfaces"]].index("wing")]
    rx, rz = wr["root"]; rs = wr["sections"][0]["le"] + wr["sections"][0]["c"] * 0.5
    tgt = Vector((rx, cg - rs, rz))
    render(os.path.join(outdir, f"{i}_c_root.png"), cam("a3", tgt + Vector((4.5, -6.5, 3.5)), tgt, lens=40), (1200, 800))
    render(os.path.join(outdir, f"{i}_d_rear.png"), cam("a4", (d * 0.35, -d * 0.75, d * 0.18), (0, -L * 0.3, 0.2), lens=45), (1200, 800))
    pose(man, {"door": 88})
    gl = [p for p in spec.get("gear", [])]
    if gl:
        zg = gl[0]["zg"]
        render(os.path.join(outdir, f"{i}_f_gear.png"), cam("a6", (d * 0.62, d * 0.25, zg + 0.9), (0, -0.5, zg + 1.0), lens=38), (1200, 800))
        pose(man, {"gear": None})     # retracted, still visible: should tuck inside the fuselage
        render(os.path.join(outdir, f"{i}_g_gear_up.png"), cam("a7", (d * 0.55, d * 0.3, -d * 0.45), (0, -0.5, -0.3), lens=40), (1200, 800))
    pose(man, {"door": -88})          # back to closed
    test = {"stab": 15, "aileron": 20, "flaperon": 20, "flap": 25, "lef": 20, "rudder": 20, "canard": -15,
            "speedbrake": None, "nozzle": 15}
    pose(man, test)
    for o in bpy.context.scene.objects:
        if o.name.startswith("gear_"):
            o.hide_render = True
    render(os.path.join(outdir, f"{i}_e_deflect.png"), cam("a5", (d * 0.55, -d * 0.65, d * 0.45), (0, -L * 0.15, 0), lens=42), (1200, 800))


def pose(man, test, hide_gear=False):
    """Rotate parts about their local X (hinge) by test[role] degrees (None = role-specific default)."""
    for o in bpy.context.scene.objects:
        p = next((p for p in man["parts"] if p["node"] == o.name), None)
        if not p or p["role"] not in test:
            continue
        a = test[p["role"]]
        if p["role"] == "speedbrake":
            lo, hi = p["lim"]; a = lo if abs(lo) > abs(hi) else hi
        if p["role"] == "nozzle" and p["lim"] == [0, 0]:
            a = 0
        if p["role"] == "gear":
            a = p["lim"][1]
            if hide_gear:
                o.hide_render = True
        if p["role"] in ("aileron",) and p["side"] == "L":
            a = -a
        o.matrix_world = o.matrix_world @ Matrix.Rotation(math.radians(a), 4, "X")


def hero(spec, outdir, man, samples=96):
    """Cycles beauty shots with the paint scheme: parked (gear down, doors open) front + rear, and in flight."""
    from paint import apply_paint
    from bl5_helpers import auto_exposure
    studio("CYCLES", samples)
    sc = bpy.context.scene
    if spec.get("paint"):
        apply_paint(bpy.data.materials["paint"], spec["paint"])
    zg = spec["gear"][0]["zg"] if spec.get("gear") else -2.0
    # tarmac
    import bmesh
    me = bpy.data.meshes.new("ground")
    bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=64, radius=400); bm.to_mesh(me); bm.free()
    g = bpy.data.objects.new("ground", me); g.location = (0, 0, zg)
    gm = bpy.data.materials.new("tarmac"); nt = gm.node_tree; bs = nt.nodes["Principled BSDF"]
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.35; nz.inputs["Detail"].default_value = 8
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.11, 0.115, 0.12, 1); ramp.color_ramp.elements[1].color = (0.2, 0.2, 0.2, 1)
    nt.links.new(nz.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.8
    me.materials.append(gm)
    sc.collection.objects.link(g)
    pose(man, {"door": 88})
    L = man["dims"]["length"]; d = L * 1.12
    os.makedirs(outdir, exist_ok=True)
    i = spec["id"]
    c = cam("hero", (d * 0.80, d * 0.88, zg + 2.6), (0, -0.8, zg + 1.9), lens=50)
    sc.camera = c
    sc.view_settings.exposure = auto_exposure(sc, key=0.17, pct=12, samples=8)
    render(os.path.join(outdir, f"{i}.jpg"), c, (1600, 1000))
    c2 = cam("hero2", (-d * 0.75, -d * 0.85, zg + 6.5), (0, 0.6, zg + 1.6), lens=50)
    render(os.path.join(outdir, f"{i}_rear.jpg"), c2, (1600, 1000))
    # in flight: gear away, doors shut, banked, no ground
    pose(man, {"door": -88})
    for o in sc.objects:
        if o.name.startswith("gear_"):
            o.hide_render = True
    g.hide_render = True
    root = bpy.data.objects[i]
    root.rotation_euler = (math.radians(4), math.radians(-28), math.radians(0))
    c3 = cam("flight", (-d * 0.85, -d * 1.05, -d * 0.04), (0, 0.6, 0.9), lens=50)
    sc.camera = c3                       # keep the parked exposure: metering a sky-only frame overexposes the jet
    render(os.path.join(outdir, f"{i}_flight.jpg"), c3, (1600, 1000))
    root.rotation_euler = (0, 0, 0)


def main():
    only = arg("--only")
    ids = only.split(",") if only else list(SPECS.keys())
    for i in ids:
        spec = SPECS[i]
        root, parts, anchors, weapons = build(spec)
        man = export(spec, root, parts, anchors, weapons)
        if "--blend" in ARGS:
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender", "out", i + ".blend"))
        if arg("--audit"):
            audit(spec, arg("--audit"), man)
        if arg("--views"):
            views(spec, arg("--views"), man)
        if arg("--hero"):
            hero(spec, arg("--hero"), man, int(arg("--samples", "96")))
    print("V| BUILD OK", ids, flush=True)


main()
