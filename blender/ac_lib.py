"""Contrail aircraft builder library (Blender 5.2).

Frame (Blender): nose +Y, right wing +X, up +Z, metres. Origin = aircraft CG.
Spec stations are given as s = distance aft of the nose tip; y = cg - s.
glTF export (Y-up) maps (x, y, z) -> (x, z, -y): nose -Z, right +X, up +Y in three.js.

Movable parts are separate objects whose origin sits on the hinge line and whose LOCAL X AXIS IS THE HINGE.
Sense convention (rotation about local +X, right-hand rule):
  horizontal surfaces: axis has +X component  -> positive angle = trailing edge DOWN (LE flap: leading edge DOWN)
  vertical surfaces:   axis has +Z component  -> positive angle = trailing edge to the RIGHT (+X)
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix

# --------------------------------------------------------------------------- materials
PALETTE = {}          # filled per aircraft: name -> (r, g, b, metallic, roughness, alpha, emission)


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)


def make_material(name, color, metallic=0.0, rough=0.5, alpha=1.0, emit=0.0, coat=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    bs = m.node_tree.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Coat Weight"].default_value = coat
    if alpha < 1:
        bs.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
        bs.inputs["Transmission Weight"].default_value = 0.0
    if emit > 0:
        bs.inputs["Emission Color"].default_value = (*color, 1)
        bs.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*color, alpha)
    return m


# --------------------------------------------------------------------------- mesh builder
class MB:
    """Accumulates verts + faces (+ material name per face) for one object."""

    def __init__(self):
        self.v, self.f, self.m = [], [], []

    def add_v(self, p):
        self.v.append(Vector(p))
        return len(self.v) - 1

    def face(self, idx, mat):
        if len(set(idx)) >= 3:
            self.f.append(tuple(idx)); self.m.append(mat)

    def loft(self, rings, mat, cap0=None, cap1=None, closed=True, mats=None):
        """rings: list of lists of points (equal length, or length 1 for a tip). mats(i, j) -> name per quad."""
        ids = [[self.add_v(p) for p in r] for r in rings]
        for i in range(len(ids) - 1):
            a, b = ids[i], ids[i + 1]
            n = max(len(a), len(b))
            for j in range(n if closed else n - 1):
                j1 = (j + 1) % n
                mm = mats(i, j) if mats else mat
                if len(a) == 1:
                    self.face((a[0], b[j1], b[j]), mm)
                elif len(b) == 1:
                    self.face((a[j], a[j1], b[0]), mm)
                else:
                    self.face((a[j], a[j1], b[j1], b[j]), mm)
        if cap0 and len(ids[0]) > 2:
            self.face(tuple(reversed(ids[0])), cap0)
        if cap1 and len(ids[-1]) > 2:
            self.face(tuple(ids[-1]), cap1)
        return ids

    def merge(self, other, xf=None):
        off = len(self.v)
        for p in other.v:
            self.v.append(xf @ p if xf else p.copy())
        for fc, mm in zip(other.f, other.m):
            self.f.append(tuple(i + off for i in fc)); self.m.append(mm)

    def mirrored(self):
        o = MB()
        o.v = [Vector((-p.x, p.y, p.z)) for p in self.v]
        o.f = [tuple(reversed(fc)) for fc in self.f]
        o.m = list(self.m)
        return o

    def to_object(self, name, coll, frame=None, sharp_deg=32, smooth=True):
        """frame: Matrix (object world matrix); verts are stored in that local frame."""
        inv = frame.inverted() if frame else None
        verts = [tuple(inv @ p) if inv else tuple(p) for p in self.v]
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], self.f)
        me.validate(clean_customdata=False)
        names = []
        for mm in self.m:
            if mm not in names:
                names.append(mm)
        for nm in names:
            me.materials.append(bpy.data.materials[nm])
        lookup = {nm: i for i, nm in enumerate(names)}
        mi = [lookup[mm] for mm in self.m]
        if len(mi) == len(me.polygons):
            me.polygons.foreach_set("material_index", mi)
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
        if smooth:
            me.shade_smooth()
            me.set_sharp_from_angle(angle=math.radians(sharp_deg))
        ob = bpy.data.objects.new(name, me)
        if frame:
            ob.matrix_world = frame
        coll.objects.link(ob)
        return ob


# --------------------------------------------------------------------------- interpolation
def pchip(xs, ys):
    """Monotone cubic interpolant (Fritsch-Carlson). Returns f(x)."""
    n = len(xs)
    if n == 1:
        return lambda x: ys[0]
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0.0
        else:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])

    def f(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        i = max(k for k in range(n - 1) if xs[k] <= x)
        t = (x - xs[i]) / h[i]
        t2, t3 = t * t, t * t * t
        return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
                + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1])
    return f


def lerp_table(tab, key, x):
    """tab: list of dicts sorted by key; linear interpolation of every numeric field."""
    if x <= tab[0][key]:
        return dict(tab[0])
    if x >= tab[-1][key]:
        return dict(tab[-1])
    for a, b in zip(tab, tab[1:]):
        if a[key] <= x <= b[key]:
            t = (x - a[key]) / (b[key] - a[key] + 1e-12)
            return {k: (a[k] + (b[k] - a[k]) * t if isinstance(a[k], (int, float)) else a[k]) for k in a}


# --------------------------------------------------------------------------- body sections
def half_curve(w, z0, h, p, q, k):
    """Points from centre (x=0, z0+h) to edge (x=w, z0): z = z0 + h*(1-|x/w|^p)^(1/q).
    q=2,p=2 ellipse; q=1 sharp chine; large p = flat panel."""
    out = []
    for i in range(k + 1):
        x = w * math.sin(0.5 * math.pi * i / k)
        r = max(0.0, 1 - (x / w) ** p) if w > 1e-6 else 0.0
        out.append((x, z0 + h * r ** (1 / q)))
    return out


def section_ring(sec, y, k=8, xoff=0.0):
    """Closed ring for a body section dict: w, top, bot, ch (chine z), pt,qt,pb,qb. Starts at top centre, runs to
    the right (+X) chine, bottom centre, left chine."""
    w, top, bot, ch = sec["w"], sec["top"], sec["bot"], sec["ch"]
    if w < 1e-4 and abs(top - bot) < 1e-4:
        return [Vector((xoff, y, top))]
    up = half_curve(w, ch, top - ch, sec.get("pt", 2), sec.get("qt", 2), k)        # centre -> chine
    lo = half_curve(w, ch, bot - ch, sec.get("pb", 2), sec.get("qb", 2), k)        # centre -> chine (below)
    right = up + list(reversed(lo))[1:]                                              # top centre -> bottom centre
    left = [(-x, z) for x, z in reversed(right[1:-1])]
    return [Vector((xoff + x, y, z)) for x, z in right + left]


def body_loft(mb, stations, cg, rings=56, k=8, mat="paint", cap_mat="metal", paint=None, xoff=0.0, cap_start=False):
    """stations: list of dicts with s, w, top, bot, ch (+ optional pt qt pb qb). PCHIP along s for every field.
    paint(s, x, z, nz) -> material name override for a face, or None."""
    S = [st["s"] for st in stations]
    keys = ["w", "top", "bot", "ch", "pt", "qt", "pb", "qb"]
    fns = {}
    for kk in keys:
        default = 2.0 if kk in ("pt", "qt", "pb", "qb") else 0.0
        fns[kk] = pchip(S, [st.get(kk, default) for st in stations])
    s0, s1 = S[0], S[-1]
    ss = []
    for i in range(rings):
        t = i / (rings - 1)
        t = 0.5 - 0.5 * math.cos(math.pi * t) if i < rings else t            # denser at both ends
        ss.append(s0 + (s1 - s0) * (0.65 * t + 0.35 * (i / (rings - 1))))
    for st in S:                                            # make sure every key station is a ring (crisp breaks)
        if all(abs(st - x) > 0.05 for x in ss):
            ss.append(st)
    ss.sort()
    rs = []
    for s in ss:
        sec = {kk: fns[kk](s) for kk in keys}
        sec["w"] = max(sec["w"], 0.0)
        if s == s0 and stations[0]["w"] < 1e-4:
            sec["w"] = 0.0; sec["top"] = sec["bot"] = stations[0]["top"]
        rs.append(section_ring(sec, cg - s, k, xoff))
    mats = None
    if paint:
        def mats(i, j):
            a = rs[i][j % len(rs[i])] if len(rs[i]) > 1 else rs[i][0]
            b = rs[i + 1][j % len(rs[i + 1])]
            s = cg - 0.5 * (a.y + b.y)
            x, z = 0.5 * (a.x + b.x), 0.5 * (a.z + b.z)
            return paint(s, x, z) or mat
    mb.loft(rs, mat, cap0=cap_mat if cap_start else None, cap1=cap_mat, mats=mats)
    return rs


def poly_duct(mb, stations, cg, mat="paint", lip_mat="paint", inner_mat="intake", depth=0.9, lip=0.06, shear=(0, 0),
              mirror_x=False):
    """Intake / nacelle duct. stations: dicts s, cx, cz, and either a 'poly' (list of (x,z) relative points, same
    count for all) or w/top/bot/ch superellipse fields. The first station is the intake face: a lip ring, an inner
    wall going `depth` aft, and a dark compressor-face cap. shear=(ax, az): the face plane is swept, the face points
    move aft by ax*dx + az*dz (dx, dz relative to the duct centre)."""
    rings = []
    for st in stations:
        if "poly" in st:
            pts = [Vector((st["cx"] + px * st.get("sx", 1), 0, st["cz"] + pz * st.get("sz", 1))) for px, pz in st["poly"]]
        else:
            sec = dict(st)
            sec.setdefault("ch", 0.5 * (st["top"] + st["bot"]))
            pts = section_ring(sec, 0, st.get("k", 6), 0)
            pts = [Vector((st["cx"] + p.x, 0, st["cz"] + p.z)) for p in pts]
        rings.append((st["s"], pts))
    out = []
    for i, (s, pts) in enumerate(rings):
        r = []
        cx = sum(p.x for p in pts) / len(pts); cz = sum(p.z for p in pts) / len(pts)
        for p in pts:
            ds = shear[0] * (p.x - cx) + shear[1] * (p.z - cz) if i == 0 else 0
            r.append(Vector((p.x, cg - s - ds, p.z)))
        out.append(r)
    # face: lip + inner wall + cap
    f = out[0]
    cx = sum(p.x for p in f) / len(f); cz = sum(p.z for p in f) / len(f)
    sizex = max(p.x for p in f) - min(p.x for p in f)
    sizez = max(p.z for p in f) - min(p.z for p in f)
    kx = max(0.5, 1 - 2 * lip / max(sizex, 1e-3)); kz = max(0.5, 1 - 2 * lip / max(sizez, 1e-3))
    inner0 = [Vector((cx + (p.x - cx) * kx, p.y - 0.02, cz + (p.z - cz) * kz)) for p in f]
    inner1 = [Vector((cx + (p.x - cx) * kx * 0.92, p.y - depth, cz + (p.z - cz) * kz * 0.92)) for p in f]
    seq = [inner1, inner0] + out
    ids = mb.loft(seq, mat, cap0="intake_deep", cap1="metal",
                  mats=lambda i, j: inner_mat if i == 0 else (lip_mat if i == 1 else mat))
    if mirror_x:
        pass
    return out


def nozzle_round(mb, s0, s1, cx, cz, r0, r1, cg, n=16, petal=True, mat="nozzle", inner="nozzle_in", glow="glow_ab",
                 depth=0.9, saw=0.0, shroud=0.0):
    """Round C-D nozzle along -Y from station s0 (mount, radius r0) to s1 (exit, radius r1).
    n petals: each petal is a slightly proud facet with a recessed seam; saw > 0 gives a serrated (sawtooth) exit
    edge (F-35 / J-20 / F-22 style). Inside: lip, afterburner liner, glowing flameholder wall and a tail cone.
    Returns the exit centre (Vector)."""
    P = 2 * n
    ang = [2 * math.pi * j / P for j in range(P)]

    def ring(s, r, prof=1.0, sawk=0.0, rk=1.0):
        out = []
        for j, a in enumerate(ang):
            rr = r * (1.0 if j % 2 == 0 else (0.982 if petal else 1.0)) * rk
            ds = (saw * sawk) if (j % 2 == 0) else 0.0          # petal tips reach further aft than the seams
            out.append(Vector((cx + rr * math.cos(a), cg - s - ds, cz + rr * math.sin(a))))
        return out
    rings = []
    m = 6
    if shroud > 0:                                           # engine shroud collar ahead of the petals
        rings.append(ring(s0, r0 * (1 + shroud)))
        rings.append(ring(s0 + 0.12, r0 * (1 + shroud)))
        rings.append(ring(s0 + 0.16, r0))
    for i in range(m):
        t = i / (m - 1)
        s = s0 + 0.16 * (shroud > 0) + (s1 - s0 - 0.16 * (shroud > 0)) * t
        r = r0 + (r1 - r0) * (t * t * (3 - 2 * t))
        rings.append(ring(s, r, sawk=t ** 3))
    nout = len(rings)
    rings.append(ring(s1, r1, sawk=1.0, rk=0.955))           # lip (inner edge)
    rings.append(ring(s1 - 0.12, r1, rk=0.90))               # divergent flap inner face
    rings.append(ring(s1 - depth * 0.6, r1, rk=0.86))        # afterburner liner
    rings.append(ring(s1 - depth, r1, rk=0.84))
    rings.append(ring(s1 - depth, r1, rk=0.42))              # flameholder wall (glows)
    rings.append(ring(s1 - depth + 0.30, r1, rk=0.0))        # tail cone tip (pointing aft)
    nr = len(rings)

    def mats(i, j):
        if i < nout - 1:
            return mat if i < nout - 3 else "nozzle_hot"
        if i < nr - 3:
            return inner
        return glow if i == nr - 3 else "nozzle_in"
    mb.loft(rings, mat, cap0="metal", mats=mats)
    return Vector((cx, cg - s1, cz))


def nozzle_2d(mb, s0, s1, cx, cz, w0, h0, w1, h1, cg, mat="nozzle", depth=0.8, saw=0.14):
    """Rectangular 2D vectoring nozzle (F-22): bevelled box with sawtooth upper / lower flap edges."""
    def rect(s, w, h, k=1.0, sawk=0.0):
        b = 0.16
        P = [(w, h * (1 - b)), (w, 0.0), (w, -h * (1 - b)), (w * (1 - b), -h), (w * 0.33, -h), (-w * 0.33, -h),
             (-w * (1 - b), -h), (-w, -h * (1 - b)), (-w, 0.0), (-w, h * (1 - b)), (-w * (1 - b), h), (-w * 0.33, h),
             (w * 0.33, h), (w * (1 - b), h)]
        out = []
        for x, z in P:
            ds = saw * sawk * (1 - abs(x) / w) * (1 if abs(z) >= h * 0.99 else 0)
            out.append(Vector((cx + x * k, cg - s - ds * 2.2, cz + z * k)))
        return out
    rings = [rect(s0, w0, h0), rect(s0 + 0.45 * (s1 - s0), 0.5 * (w0 + w1) + 0.02, 0.5 * (h0 + h1)),
             rect(s1, w1, h1, sawk=1.0)]
    lip = rect(s1, w1, h1, k=0.93, sawk=1.0)
    in1 = rect(s1 - 0.15, w1 * 0.9, h1 * 0.8)
    in2 = rect(s1 - depth, w1 * 0.85, h1 * 0.7)
    wall = rect(s1 - depth, w1 * 0.4, h1 * 0.3)
    cone = [Vector((cx + (p.x - cx) * 0.05, p.y + 0.25, cz + (p.z - cz) * 0.05)) for p in wall]
    seq = rings + [lip, in1, in2, wall, cone]
    mb.loft(seq, mat, cap0="metal",
            mats=lambda i, j: (mat if i == 0 else "nozzle_hot") if i < 2 else ("nozzle_in" if i < 5 else ("glow_ab" if i == 5 else "nozzle_in")))
    return Vector((cx, cg - s1, cz))


# --------------------------------------------------------------------------- detail parts
def cyl(mb, p0, p1, r0, r1=None, mat="metal", n=8, cap=True):
    """Cylinder / cone between two points."""
    r1 = r0 if r1 is None else r1
    ax = (p1 - p0).normalized()
    ref = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
    u = ax.cross(ref).normalized(); v = ax.cross(u)
    rings = []
    for p, r in ((p0, r0), (p1, r1)):
        rings.append([p + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r for k in range(n)])
    mb.loft(rings, mat, cap0=mat if cap else None, cap1=mat if cap else None)


def pod(mb, s0, s1, x, z, r, cg, mat="paint", nose=0.3, tail=0.2, n=10):
    """Body of revolution along the fuselage axis (fin-tip pods, fairings, probes): rounded nose, tapered tail."""
    L = s1 - s0
    prof = [(0.0, 0.0)]
    for k in range(1, 5):
        t = k / 4; prof.append((nose * L * t, r * math.sqrt(1 - (1 - t) ** 2)))
    prof.append((L * (1 - tail), r))
    for k in range(1, 4):
        t = k / 3; prof.append((L * (1 - tail) + tail * L * t, r * (1 - 0.8 * t)))
    rings = []
    for d, rr in prof:
        if rr < 1e-5:
            rings.append([Vector((x, cg - s0 - d, z))]); continue
        rings.append([Vector((x + rr * math.cos(2 * math.pi * k / n), cg - s0 - d, z + rr * math.sin(2 * math.pi * k / n))) for k in range(n)])
    mb.loft(rings, mat, cap1=mat)


def blade(mb, s, x, z, h, c, cg, sweep=0.5, cant=0.0, t=0.012, mat="paint_dark"):
    """Swept blade antenna / small fence. cant in degrees from vertical (+ = leaning to +x); h<0 hangs down."""
    a = math.radians(cant)
    up = Vector((math.sin(a), 0, math.cos(a))) * (1 if h > 0 else -1)
    side = Vector((math.cos(a), 0, -math.sin(a)))
    H = abs(h)
    root = [Vector((x, cg - s, z)), Vector((x, cg - s - c, z))]
    tip = [Vector((x, cg - s - sweep * H, z)) + up * H, Vector((x, cg - s - c, z)) + up * H * 0.92]
    ra = [root[0] + side * t, root[1] + side * t, root[1] - side * t, root[0] - side * t]
    rb = [tip[0] + side * t * 0.6, tip[1] + side * t * 0.6, tip[1] - side * t * 0.6, tip[0] - side * t * 0.6]
    mb.loft([ra, rb], mat, cap0=mat, cap1=mat)


def ellipsoid(mb, c, rx, ry, rz, mat, nu=12, nv=8):
    sphere(mb, c, 1.0, mat, nu, nv, squash=(rx, ry, rz))


def wheel(mb, c, r, w, mat="tire"):
    """Wheel with tyre shoulder + hub, axle along X."""
    n = 14
    prof = [(-w / 2, r * 0.55), (-w / 2, r * 0.9), (-w * 0.42, r), (w * 0.42, r), (w / 2, r * 0.9), (w / 2, r * 0.55)]
    rings = [[c + Vector((dx, rr * math.cos(2 * math.pi * k / n), rr * math.sin(2 * math.pi * k / n))) for k in range(n)]
             for dx, rr in prof]
    mb.loft(rings, mat, cap0="hub", cap1="hub")


def gear(spec_g, cg):
    """Landing gear leg in the DEPLOYED pose: strut, oleo, torque link, wheel(s). Returns (MB, hinge, axle).
    spec_g: s, x, zh (hinge z), zg (ground z), r, w, rake (axle aft of hinge, m), wx (axle lateral offset), twin."""
    g = spec_g
    H = Vector((g["x"], cg - g["s"], g["zh"]))
    A = Vector((g["x"] + g.get("wx", 0.0), cg - g["s"] - g.get("rake", 0.0), g["zg"] + g["r"]))
    mb = MB()
    top = H.copy()
    mid = H.lerp(A, 0.55)
    cyl(mb, top, mid, 0.085, 0.085, "gear", 10)                       # outer cylinder
    cyl(mb, mid, A + Vector((0, 0, 0.05)), 0.06, 0.06, "gear_chrome", 10)   # oleo
    sideoff = 0.0 if g.get("twin") else (-0.12 if g["x"] >= 0 else 0.12) if abs(g["x"]) > 0.01 else 0.0
    box(mb, mid + Vector((0, 0.09, -0.12)), (0.025, 0.02, 0.16), "gear")      # torque link
    if g.get("twin"):
        for dx in (-g["w"] * 0.62, g["w"] * 0.62):
            wheel(mb, A + Vector((dx, 0, 0)), g["r"], g["w"])
        cyl(mb, A + Vector((-g["w"] * 0.6, 0, 0)), A + Vector((g["w"] * 0.6, 0, 0)), 0.04, 0.04, "gear", 8)
    else:
        wheel(mb, A, g["r"], g["w"])
    return mb, H, A


# --------------------------------------------------------------------------- lifting surfaces
def cos_grid(n=16):
    return [0.5 - 0.5 * math.cos(math.pi * i / (n - 1)) for i in range(n)]


def naca_t(c, t):
    """half-thickness / chord of a closed-TE NACA 00xx section."""
    c = min(max(c, 0.0), 1.0)
    return 5 * t * (0.2969 * math.sqrt(c) - 0.1260 * c - 0.3516 * c ** 2 + 0.2843 * c ** 3 - 0.1036 * c ** 4)


class Surface:
    """A lifting surface (wing, tail, canard, LEX) built on the right side (+X) and optionally mirrored.

    root: (x, z) of the planform root point; span direction from dihedral/cant.
    kind: 'h' (horizontal: dih = dihedral deg) or 'v' (vertical: cant = deg outward from vertical).
    sections: list of dicts v (distance along span dir from root), le (station s of LE), c (chord), t (thickness).
    controls: list of dicts name, role, v0, v1, c0, c1, [hinge: 'aft'|'fwd'|'pivot', pivot_s, lim]
    """

    def __init__(self, name, root, sections, kind="h", dih=0.0, cant=0.0, controls=(), mirror=True, mat="paint",
                 tip_mat=None, sharp=30, airfoil_pts=16, tip_cap=True, all_moving=None, embed=None):
        sections = sorted(sections, key=lambda d: d["v"])           # stable: duplicate v = notch / dogtooth step
        if embed is None:
            embed = 0.0 if all_moving else 0.35
        if embed > 0:      # extend the root inboard along the LE/TE lines so it is buried in the fuselage
            a, b = sections[0], sections[1]
            dv = b["v"] - a["v"]
            kle = (b["le"] - a["le"]) / dv; kc = (b["c"] - a["c"]) / dv
            sections = [dict(a, v=a["v"] - embed, le=a["le"] - kle * embed, c=a["c"] - kc * embed)] + sections
        self.name, self.root, self.sec, self.kind = name, root, sections, kind
        self.controls, self.mirror, self.mat, self.tip_mat = list(controls), mirror, mat, tip_mat
        if kind == "h":
            a = math.radians(dih)
            self.d = Vector((math.cos(a), 0, math.sin(a))); self.n = Vector((-math.sin(a), 0, math.cos(a)))
        else:
            a = math.radians(cant)
            self.d = Vector((math.sin(a), 0, math.cos(a))); self.n = Vector((math.cos(a), 0, -math.sin(a)))
        self.grid = cos_grid(airfoil_pts)
        self.all_moving = all_moving          # dict(name, role, pivot_s, lim) -> the whole surface is one part

    def plan(self, v):
        return lerp_table(self.sec, "v", v)

    def point(self, v, c, side, cg, gap=0.0):
        """side +1 upper / -1 lower; returns Blender Vector on the right side."""
        p = self.plan(v)
        u = p["le"] + c * p["c"]
        w = side * naca_t(c, p["t"]) * p["c"] + p.get("w", 0.0)
        x0, z0 = self.root
        P = Vector((x0, 0, z0)) + self.d * v + self.n * w
        P.y = cg - u
        return P

    def cell(self, mb, va, vb, ca, cb, cg, mat):
        cs = [ca] + [g for g in self.grid if ca + 1e-4 < g < cb - 1e-4] + [cb]
        rings = []
        for v in (va + 1e-6, vb - 1e-6):           # one-sided evaluation at duplicate (stepped) sections
            up = [self.point(v, c, +1, cg) for c in cs]
            lo = [self.point(v, c, -1, cg) for c in reversed(cs)]
            ring = up + lo
            if cb >= 1 - 1e-6:          # sharp TE: upper and lower coincide
                ring = up + lo[1:]
            if ca <= 1e-6:
                ring = ring[:-1]
            rings.append(ring)
        mb.loft(rings, mat, cap0=mat, cap1=mat)

    def build(self, coll, cg, parent):
        """Returns (static MB for right side incl. mirror, list of movable part records)."""
        stat = MB()
        parts = {}
        if self.all_moving:
            am = self.all_moving
            mbp = MB()
            vs = [s["v"] for s in self.sec]
            for va, vb in zip(vs, vs[1:]):
                if vb - va > 1e-4:
                    self.cell(mbp, va, vb, 0.0, 1.0, cg, self.mat)
            v0, v1 = vs[0], vs[-1]
            x0, z0 = self.root
            mid = Vector((x0, cg - am["pivot_s"], z0)) + self.d * (0.5 * (v0 + v1))
            axis = self.d.copy()
            parts[am["name"]] = dict(mb=mbp, origin=mid, axis=axis, role=am["role"], lim=am.get("lim", (-25, 25)))
        else:
            vb_set = sorted({s["v"] for s in self.sec} | {c["v0"] for c in self.controls} | {c["v1"] for c in self.controls})
            for va, vb in zip(vb_set, vb_set[1:]):
                if vb - va < 1e-4:
                    continue
                cover = [c for c in self.controls if c["v0"] <= va + 1e-6 and c["v1"] >= vb - 1e-6]
                cb_set = sorted({0.0, 1.0} | {c["c0"] for c in cover} | {c["c1"] for c in cover})
                for ca, cb in zip(cb_set, cb_set[1:]):
                    own = [c for c in cover if c["c0"] <= ca + 1e-6 and c["c1"] >= cb - 1e-6]
                    if own:
                        c = own[0]
                        rec = parts.setdefault(c["name"], dict(mb=MB(), ctrl=c))
                        g = 0.012                               # hinge gap (chord fraction)
                        ca2 = ca + g if c.get("hinge", "aft") == "aft" else ca
                        cb2 = cb - g if c.get("hinge", "aft") == "fwd" else cb
                        sv = 0.015
                        self.cell(rec["mb"], va + sv, vb - sv, ca2, cb2, cg, self.mat)
                    else:
                        self.cell(stat, va, vb, ca, cb, cg, self.mat)
            for nm, rec in parts.items():
                c = rec["ctrl"]
                hc = c["c0"] if c.get("hinge", "aft") == "aft" else c["c1"]
                p0 = self.point(c["v0"], hc, 0, cg); p1 = self.point(c["v1"], hc, 0, cg)
                p0 = (self.point(c["v0"], hc, 1, cg) + self.point(c["v0"], hc, -1, cg)) * 0.5
                p1 = (self.point(c["v1"], hc, 1, cg) + self.point(c["v1"], hc, -1, cg)) * 0.5
                rec.update(origin=(p0 + p1) * 0.5, axis=(p1 - p0).normalized(), role=c["role"], lim=c.get("lim", (-25, 25)))
        out = []
        for side in ((1, -1) if self.mirror else (1,)):
            for nm, rec in parts.items():
                mbp = rec["mb"] if side == 1 else rec["mb"].mirrored()
                o = rec["origin"].copy(); a = rec["axis"].copy()
                if side == -1:
                    o.x = -o.x; a.x = -a.x
                # orient axis by convention
                if self.kind == "h" and a.x < 0:
                    a = -a
                if self.kind == "v" and a.z < 0:
                    a = -a
                frame = hinge_frame(o, a)
                sfx = ("_R" if side == 1 else "_L") if self.mirror else ""
                ob = mbp.to_object(nm + sfx, coll, frame=frame)
                ob.parent = parent
                ob.matrix_world = frame
                out.append(dict(node=ob.name, role=rec["role"], side=("R" if side == 1 else "L") if self.mirror else "C",
                                kind=self.kind, lim=list(rec["lim"])))
        full = MB(); full.merge(stat)
        if self.mirror:
            full.merge(stat.mirrored())
        return full, out

    def tip(self, cg, c=0.5, side=1):
        v = self.sec[-1]["v"]
        p = self.point(v, c, 0, cg)
        if side < 0:
            p.x = -p.x
        return p


def hinge_frame(origin, axis):
    X = axis.normalized()
    fwd = Vector((0, 1, 0))
    if abs(X.dot(fwd)) > 0.95:
        fwd = Vector((0, 0, 1))
    Y = (fwd - X * fwd.dot(X)).normalized()
    Z = X.cross(Y)
    M = Matrix((X, Y, Z)).transposed().to_4x4()
    M.translation = origin
    return M


# --------------------------------------------------------------------------- small parts
def canopy(mb, stations, cg, k=7, mat="canopy", floor="cockpit"):
    """Bubble canopy loft: stations s, w (half width at sill), sill (z), top (z), p, q. The ring is the upper
    curve plus a straight floor segment, so the floor faces read as cockpit through the glass."""
    S = [st["s"] for st in stations]
    fw = pchip(S, [st["w"] for st in stations]); fs = pchip(S, [st["sill"] for st in stations])
    ft = pchip(S, [st["top"] for st in stations])
    fp = pchip(S, [st.get("p", 2.0) for st in stations]); fq = pchip(S, [st.get("q", 2.0) for st in stations])
    n = 18
    rings = []
    for i in range(n):
        t = i / (n - 1)
        s = S[0] + (S[-1] - S[0]) * (0.5 - 0.5 * math.cos(math.pi * t))
        w, sill, top = max(fw(s), 0.0), fs(s), ft(s)
        if w < 1e-3:
            rings.append([Vector((0, cg - s, sill + 0.5 * (top - sill)))] * 1)
            continue
        hc = half_curve(w, sill, top - sill, fp(s), fq(s), k)
        pts = [(-x, z) for x, z in reversed(hc[1:])] + hc
        rings.append([Vector((x, cg - s, z)) for x, z in pts])
    cnt = len(rings[1]) if len(rings[0]) == 1 else len(rings[0])
    mb.loft(rings, mat, cap0=mat, cap1=mat, mats=lambda i, j: floor if j == cnt - 1 else mat)


def pilot(mb, s, z, cg):
    """Helmet + visor + shoulders + seat headrest, eye at station s height z."""
    y = cg - s
    sphere(mb, Vector((0, y - 0.03, z + 0.02)), 0.14, "helmet", 10, 7)
    sphere(mb, Vector((0, y + 0.06, z - 0.01)), 0.105, "visor", 8, 5, squash=(1.0, 0.7, 0.75))
    box(mb, Vector((0, y - 0.08, z - 0.36)), (0.24, 0.16, 0.2), "flightsuit")
    box(mb, Vector((0, y - 0.30, z - 0.32)), (0.19, 0.07, 0.36), "seat")
    box(mb, Vector((0, y - 0.31, z + 0.02)), (0.15, 0.06, 0.09), "seat")                   # headrest
    box(mb, Vector((0, y - 0.24, z - 0.30)), (0.05, 0.02, 0.03), "seat_warn")              # ejection handle
    box(mb, Vector((0.26, y - 0.05, z - 0.42)), (0.06, 0.25, 0.04), "cockpit")             # side consoles
    box(mb, Vector((-0.26, y - 0.05, z - 0.42)), (0.06, 0.25, 0.04), "cockpit")
    # glare-shield coaming + instrument panel + HUD combiner glass
    box(mb, Vector((0, y + 0.78, z - 0.26)), (0.27, 0.16, 0.06), "cockpit")
    box(mb, Vector((0, y + 0.66, z - 0.42)), (0.25, 0.03, 0.14), "mfd")
    hud = [Vector((-0.07, y + 0.72, z - 0.19)), Vector((0.07, y + 0.72, z - 0.19)),
           Vector((0.07, y + 0.66, z - 0.03)), Vector((-0.07, y + 0.66, z - 0.03))]
    hud2 = [p + Vector((0, -0.006, 0)) for p in hud]
    mb.loft([hud, hud2], "hud", cap0="hud", cap1="hud")


def sphere(mb, c, r, mat, nu=10, nv=7, squash=(1, 1, 1)):
    rings = []
    for i in range(nv + 1):
        th = math.pi * i / nv
        if i in (0, nv):
            rings.append([c + Vector((0, 0, r * squash[2] * (1 if i == 0 else -1)))])
            continue
        ring = []
        for j in range(nu):
            ph = 2 * math.pi * j / nu
            ring.append(c + Vector((r * math.sin(th) * math.cos(ph) * squash[0], r * math.sin(th) * math.sin(ph) * squash[1],
                                    r * math.cos(th) * squash[2])))
        rings.append(ring)
    mb.loft(rings, mat)


def box(mb, c, half, mat):
    hx, hy, hz = half
    rings = []
    for y in (-hy, hy):
        rings.append([c + Vector((hx, y, hz)), c + Vector((hx, y, -hz)), c + Vector((-hx, y, -hz)), c + Vector((-hx, y, hz))])
    mb.loft(rings, mat, cap0=mat, cap1=mat)


def tapered_box(mb, s0, s1, cx, cz, hw0, hh0, hw1, hh1, cg, mat, dz1=0.0):
    rings = []
    for s, hw, hh, dz in ((s0, hw0, hh0, 0.0), (s1, hw1, hh1, dz1)):
        y = cg - s
        rings.append([Vector((cx + hw, y, cz + dz + hh)), Vector((cx + hw, y, cz + dz - hh)),
                      Vector((cx - hw, y, cz + dz - hh)), Vector((cx - hw, y, cz + dz + hh))])
    mb.loft(rings, mat, cap0=mat, cap1=mat)


MISSILES = {
    # length, radius, nose length, fins [(pos from nose, root chord, span, tip chord)], body material
    "aim9": dict(L=3.02, r=0.064, nose=0.25, fins=[(0.42, 0.22, 0.13, 0.05), (2.72, 0.30, 0.20, 0.12)], mat="missile_w"),
    "aim120": dict(L=3.66, r=0.089, nose=0.48, fins=[(1.6, 0.36, 0.17, 0.08), (3.3, 0.34, 0.2, 0.12)], mat="missile_w"),
    "r73": dict(L=2.9, r=0.085, nose=0.3, fins=[(0.32, 0.18, 0.14, 0.05), (2.6, 0.3, 0.22, 0.14)], mat="missile_w"),
    "r27": dict(L=4.08, r=0.115, nose=0.5, fins=[(1.3, 0.6, 0.38, 0.15), (3.75, 0.32, 0.22, 0.16)], mat="missile_w"),
    "pl10": dict(L=3.0, r=0.08, nose=0.3, fins=[(0.4, 0.16, 0.1, 0.06), (2.65, 0.32, 0.18, 0.12)], mat="missile_w"),
    "tank": dict(L=4.3, r=0.3, nose=1.3, fins=[(3.8, 0.45, 0.22, 0.25)], mat="paint"),
    "cm": dict(L=6.4, r=0.32, nose=0.9, fins=[(5.6, 0.6, 0.45, 0.35)], mat="paint_dark"),          # cruise missile
}


def missile(kind):
    """Missile mesh in its own frame: nose at +Y, centred at the origin (mid-length)."""
    sp = MISSILES[kind]
    mb = MB()
    L, r, nl = sp["L"], sp["r"], sp["nose"]
    n = 10
    prof = []
    for i in range(7):
        t = i / 6
        prof.append((L / 2 - nl * (1 - t), r * math.sqrt(t) * (0.97 + 0.03 * t)))
    prof.append((-L / 2 + 0.05, r)); prof.append((-L / 2, r * 0.85))
    rings = [[Vector((0, L / 2, 0))]]
    for y, rr in prof[1:]:
        rings.append([Vector((rr * math.cos(2 * math.pi * j / n), y, rr * math.sin(2 * math.pi * j / n))) for j in range(n)])
    mb.loft(rings, sp["mat"], cap1="nozzle",
            mats=lambda i, j: ("seeker" if (i == 0 and kind != "tank") else sp["mat"]))
    for pos, rc, span, tc in sp["fins"]:
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            d = Vector((math.cos(a), 0, math.sin(a))); nrm = Vector((-math.sin(a), 0, math.cos(a)))
            y0 = L / 2 - pos
            th = 0.006
            pts0 = [d * r + Vector((0, y0, 0)), d * r + Vector((0, y0 - rc, 0))]
            pts1 = [d * (r + span) + Vector((0, y0 - rc + tc, 0)), d * (r + span) + Vector((0, y0 - rc, 0))]
            ring_a = [pts0[0] + nrm * th, pts0[1] + nrm * th, pts0[1] - nrm * th, pts0[0] - nrm * th]
            ring_b = [pts1[0] + nrm * th, pts1[1] + nrm * th, pts1[1] - nrm * th, pts1[0] - nrm * th]
            mb.loft([ring_a, ring_b], "missile_fin" if kind != "tank" else sp["mat"], cap0="missile_fin", cap1="missile_fin")
    return mb


def place_missile(coll, parent, kind, pos, name, roll=0.0):
    mb = missile(kind)
    M = Matrix.Translation(pos) @ Matrix.Rotation(roll, 4, "Y")
    ob = mb.to_object(name, coll, frame=None)
    ob.matrix_world = M
    ob.parent = parent
    ob.matrix_world = M
    return ob


def to_three(p):
    """Blender Z-up vector -> three.js Y-up list."""
    return [round(p.x, 4), round(p.z, 4), round(-p.y, 4)]
