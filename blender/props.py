"""Contrail world props -> models/props.glb (one node per prop, origin at ground centre, metres, vertex colours).

blender -b --factory-startup --python-exit-code 1 --python blender/props.py -- [--preview out.png]

Every prop is one mesh with a COLOR_0 (baked base colours) so the game can instance it with a single draw call and
tint instances per biome. Low poly on purpose: they are seen from fighter-jet altitudes and scattered by the thousand.
"""
import bpy, bmesh, math, os, sys, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.expanduser(r"~\.claude\skills\blender-to-web-assets"))
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def srgb(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)


class P:
    """bmesh accumulator with a per-face colour."""
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")

    def _paint(self, faces, hx, jitter=0.0, rng=None):
        c = srgb(hx)
        for f in faces:
            k = 1 + (rng.uniform(-jitter, jitter) if rng and jitter else 0)
            for l in f.loops:
                l[self.col] = (min(c[0] * k, 1), min(c[1] * k, 1), min(c[2] * k, 1), 1)

    def add(self, fn, hx, M=Matrix(), jitter=0.0, rng=None, **kw):
        tmp = bmesh.new()
        fn(tmp, **kw)
        bmesh.ops.transform(tmp, matrix=M, verts=tmp.verts)
        me = bpy.data.meshes.new("t"); tmp.to_mesh(me); tmp.free()
        n0 = len(self.bm.faces)
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        self.bm.faces.ensure_lookup_table()
        self._paint(self.bm.faces[n0:], hx, jitter, rng)
        return self.bm.faces[n0:]

    def object(self, name):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me); self.bm.free()
        names = [a.name for a in me.color_attributes]
        idx = names.index("Col")
        me.color_attributes.active_color_index = idx
        me.color_attributes.render_color_index = idx
        me.color_attributes.active_color_name = "Col"
        me.shade_flat()
        mat = bpy.data.materials.get("prop") or bpy.data.materials.new("prop")
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def cone(bm, r1, r2, h, seg=8):
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h,
                          matrix=Matrix.Translation((0, 0, h / 2)))


def box(bm, sx, sy, sz):
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sy, sz, 1)) @ Matrix.Translation((0, 0, 0.5)))  # base on z=0


def ico(bm, r, sub=1, squash=(1, 1, 1), noise=0.0, seed=0):
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r, matrix=Matrix.Diagonal((*squash, 1)))
    if noise:
        rng = random.Random(seed)
        for v in bm.verts:
            v.co *= 1 + rng.uniform(-noise, noise)


def T(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    out = []
    rng = random.Random(7)
    # ---- conifers (spruce / fir): stacked cones
    for name, H, R, tiers, col in (("conifer_a", 13, 2.4, 4, "#2f4a2c"), ("conifer_b", 18, 2.0, 5, "#2a4128")):
        p = P()
        p.add(cone, "#5a4330", r1=0.3, r2=0.22, h=H * 0.25)
        for i in range(tiers):
            t = i / tiers
            r = R * (1 - t * 0.78); z = H * (0.18 + t * 0.66)
            p.add(cone, col, T(0, 0, z), jitter=0.08, rng=rng, r1=r, r2=r * 0.12, h=H * 0.34, seg=7)
        out.append(p.object(name))
    # ---- broadleaf: trunk + clustered canopies
    p = P()
    p.add(cone, "#5b4632", r1=0.38, r2=0.26, h=4.2)
    for (x, y, z, r) in ((0, 0, 6.2, 3.1), (1.6, 0.6, 5.2, 2.2), (-1.4, -0.8, 5.4, 2.3), (0.3, -1.4, 7.4, 2.0)):
        p.add(ico, "#4d6b2f", T(x, y, z), jitter=0.12, rng=rng, r=r, sub=1, squash=(1, 1, 0.82), noise=0.12, seed=int(r * 10))
    out.append(p.object("broadleaf"))
    # ---- shrubs: juniper (desert) and low bush
    p = P()
    p.add(cone, "#5a4a36", r1=0.12, r2=0.08, h=0.6)
    p.add(ico, "#5f6b45", T(0, 0, 1.1), jitter=0.15, rng=rng, r=1.3, sub=1, squash=(1.1, 1.0, 0.75), noise=0.2, seed=3)
    out.append(p.object("juniper"))
    p = P()
    p.add(ico, "#7a7a55", T(0, 0, 0.35), jitter=0.2, rng=rng, r=0.8, sub=1, squash=(1.3, 1.1, 0.55), noise=0.25, seed=5)
    out.append(p.object("sage"))
    # ---- boulders
    for name, r, seed in (("boulder_a", 2.4, 11), ("boulder_b", 4.0, 12)):
        p = P()
        p.add(ico, "#8a7d6c", T(0, 0, r * 0.45), jitter=0.1, rng=rng, r=r, sub=2, squash=(1.2, 0.9, 0.7), noise=0.18, seed=seed)
        out.append(p.object(name))
    # ---- hoodoo: banded sandstone spire with a capstone
    p = P()
    z = 0.0
    bands = ["#b5603a", "#c7794a", "#a9533a", "#d29a6a", "#b86a43", "#9e4c33"]
    for i, hx in enumerate(bands):
        h = 3.0
        r0 = 3.6 - i * 0.42 + (0.4 if i % 2 else 0); r1 = r0 * 0.82
        p.add(cone, hx, T(0, 0, z), jitter=0.06, rng=rng, r1=r0, r2=r1, h=h, seg=9)
        z += h
    p.add(cone, "#7d4a33", T(0, 0, z), r1=1.9, r2=2.4, h=1.4, seg=9)
    out.append(p.object("hoodoo"))
    # ---- mesa pillar (large spire seen from altitude)
    p = P()
    z = 0.0
    for i in range(8):
        h = 7.0; r0 = 14 - i * 0.7
        p.add(cone, bands[i % len(bands)], T(0, 0, z), jitter=0.05, rng=rng, r1=r0, r2=r0 * 0.95, h=h, seg=10)
        z += h
    out.append(p.object("pillar"))
    # ---- airbase: hangar (arched), hardened shelter, control tower, fuel tank, radar
    p = P()
    seg = 10
    for k in range(2):         # arched roof: half cylinder along y, 40 m deep, 36 m wide, 12 m high
        pass
    bm_fn = lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=18, radius2=18, depth=40,
                                             matrix=Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Diagonal((1, 0.66, 1, 1)))
    p.add(bm_fn, "#8e949a")
    p.add(box, "#5e6469", T(0, -20.1, 0), sx=30, sy=0.3, sz=10)        # doors
    p.add(box, "#54585c", T(0, 0, -12), sx=40, sy=42, sz=12)           # cut-off base (buried)
    out.append(p.object("hangar"))
    p = P()
    p.add(lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=12, radius2=12, depth=30,
                                           matrix=Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Diagonal((1, 0.62, 1, 1))), "#a29a8a")
    p.add(box, "#4a4c4e", T(0, -15.1, 0), sx=18, sy=0.3, sz=6)
    p.add(box, "#5a5752", T(0, 0, -12), sx=26, sy=32, sz=12)
    out.append(p.object("shelter"))
    p = P()
    p.add(box, "#c9c6bd", sx=7, sy=7, sz=22)
    p.add(box, "#26323a", T(0, 0, 22), sx=10, sy=10, sz=4)
    p.add(box, "#d6d3cb", T(0, 0, 26), sx=11, sy=11, sz=0.8)
    p.add(cone, "#c03a2e", T(0, 0, 26.8), r1=0.3, r2=0.1, h=5)
    out.append(p.object("tower"))
    p = P()
    p.add(cone, "#d8d8d2", r1=9, r2=9, h=9, seg=16)
    p.add(cone, "#c4c4be", T(0, 0, 9), r1=9, r2=1, h=2, seg=16)
    out.append(p.object("tank"))
    p = P()
    p.add(box, "#bfc3c5", sx=6, sy=6, sz=8)
    p.add(ico, "#e7e9ea", T(0, 0, 11), r=5, sub=2)
    out.append(p.object("radar"))
    # ---- houses (villages): stucco walls, terracotta / slate roofs
    for name, wall, roof, sx, sy in (("house_a", "#e3dccb", "#a3472f", 9, 7), ("house_b", "#d6d0c2", "#4b5056", 12, 8)):
        p = P()
        p.add(box, wall, sx=sx, sy=sy, sz=5)
        p.add(lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=4, radius1=1, radius2=0.02, depth=1,
                                               matrix=Matrix.Translation((0, 0, 0.5))), roof,
              T(0, 0, 5) @ Matrix.Rotation(math.pi / 4, 4, "Z") @ Matrix.Diagonal((sx * 0.75, sy * 0.75, 3.2, 1)))
        out.append(p.object(name))
    return out


def preview(objs, path):
    sc = bpy.context.scene
    x = 0
    for o in objs:
        dims = o.dimensions
        o.location.x = x + dims.x / 2; x += dims.x + 6
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.color_type = "VERTEX"; sc.display.shading.light = "STUDIO"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"; cam.data.ortho_scale = x * 1.02
    cam.location = (x / 2, -200, 30); cam.rotation_euler = (math.radians(88), 0, 0)
    sc.collection.objects.link(cam); sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = 2400, 500
    sc.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)
    for o in objs:
        o.location.x = 0


objs = build()
from web_export import export_glb
export_glb(objs, os.path.join(ROOT, "models", "props.glb"), colors=True)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
print("V| props:", [o.name for o in objs], "tris", tris, flush=True)
if "--preview" in ARGS:
    preview(objs, ARGS[ARGS.index("--preview") + 1])
