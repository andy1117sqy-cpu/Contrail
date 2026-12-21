"""Procedural paint schemes + panel lines as a Blender shader (object space), for hero renders.

The same scheme dicts are written to models/<id>.json ("paint"), and the three.js material reproduces the
formula in GLSL: object-space position p (Blender frame: x right, y forward, z up) and object-space normal n.

scheme keys:
  base, under, top            hex colours (top = countershade colour on the upper spine / wing roots)
  top_xw                      half-width (m) of the darker top band (noise-wobbled); 0 = no top band
  patches: [(hex, scale, lo, hi, seed)]  noise blobs (lo..hi smoothstep on 3D noise of p*scale)
  splinter: (hex, scale, frac)            angular voronoi cells (Have Glass style), share `frac` of cells
  panel: (du, dv, dw, width, depth)       panel grid along y / x / z (m), line width (m), darkening
"""
import bpy
from ac_lib import srgb


class NB:
    def __init__(self, nt):
        self.nt, self.n = nt, nt.nodes

    def node(self, kind, **inputs):
        nd = self.n.new(kind)
        for k, v in inputs.items():
            if k.startswith("_"):
                setattr(nd, k[1:], v); continue
            self.put(nd.inputs[k], v)
        return nd

    def put(self, sock, v):
        if hasattr(v, "is_linked") or hasattr(v, "links"):          # a socket
            self.nt.links.new(v, sock)
        elif isinstance(v, tuple) and len(v) == 3:
            sock.default_value = (*v, 1.0)
        else:
            sock.default_value = v

    def math(self, op, a, b=0.0):
        nd = self.n.new("ShaderNodeMath"); nd.operation = op
        self.put(nd.inputs[0], a); self.put(nd.inputs[1], b)
        return nd.outputs[0]

    def smooth(self, v, lo, hi):
        nd = self.n.new("ShaderNodeMapRange"); nd.interpolation_type = "SMOOTHSTEP"; nd.clamp = True
        self.put(nd.inputs["Value"], v)
        nd.inputs["From Min"].default_value = lo; nd.inputs["From Max"].default_value = hi
        nd.inputs["To Min"].default_value = 0.0; nd.inputs["To Max"].default_value = 1.0
        return nd.outputs[0]

    def mix(self, f, a, b):
        nd = self.n.new("ShaderNodeMix"); nd.data_type = "RGBA"
        self.put(nd.inputs[0], f); self.put(nd.inputs[6], a); self.put(nd.inputs[7], b)
        return nd.outputs[2]


def line(nb, coord, period, width):
    """1 on panel seams: distance to the nearest multiple of `period` below width/2."""
    u = nb.math("DIVIDE", coord, period)
    fr = nb.math("FRACT", u)
    d = nb.math("MINIMUM", fr, nb.math("SUBTRACT", 1.0, fr))
    d = nb.math("MULTIPLY", d, period)                     # metres from the seam
    return nb.math("SUBTRACT", 1.0, nb.smooth(d, width * 0.25, width))


def apply_paint(mat, sc):
    nt = mat.node_tree
    nb = NB(nt)
    bs = nt.nodes["Principled BSDF"]
    tc = nb.node("ShaderNodeTexCoord")
    p = tc.outputs["Object"]
    geo = nb.node("ShaderNodeNewGeometry")
    vt = nb.node("ShaderNodeVectorTransform", _vector_type="NORMAL", _convert_from="WORLD", _convert_to="OBJECT")
    nb.put(vt.inputs[0], geo.outputs["Normal"])
    sn = nb.node("ShaderNodeSeparateXYZ"); nb.put(sn.inputs[0], vt.outputs[0])
    sp = nb.node("ShaderNodeSeparateXYZ"); nb.put(sp.inputs[0], p)
    nz = sn.outputs["Z"]
    col = nb.node("ShaderNodeRGB"); col.outputs[0].default_value = (*srgb(sc["base"]), 1)
    c = col.outputs[0]
    for (hx, scale, lo, hi, seed) in sc.get("patches", []):
        nn = nb.node("ShaderNodeTexNoise", Scale=scale, Detail=2.0, Roughness=0.45)
        nn.noise_dimensions = "4D"; nn.inputs["W"].default_value = seed
        nb.put(nn.inputs["Vector"], p)
        f = nb.smooth(nn.outputs[0], lo, hi)
        cc = nb.node("ShaderNodeRGB"); cc.outputs[0].default_value = (*srgb(hx), 1)
        c = nb.mix(f, c, cc.outputs[0])
    if sc.get("splinter"):
        hx, scale, frac = sc["splinter"]
        vo = nb.node("ShaderNodeTexVoronoi", Scale=scale); vo.distance = "CHEBYCHEV"
        nb.put(vo.inputs["Vector"], p)
        sr = nb.node("ShaderNodeSeparateColor"); nb.put(sr.inputs[0], vo.outputs["Color"])
        f = nb.smooth(sr.outputs[0], 1 - frac, 1 - frac + 0.01)
        cc = nb.node("ShaderNodeRGB"); cc.outputs[0].default_value = (*srgb(hx), 1)
        c = nb.mix(f, c, cc.outputs[0])
    if sc.get("top_xw", 0) > 0:
        wob = nb.node("ShaderNodeTexNoise", Scale=0.45, Detail=1.0); nb.put(wob.inputs["Vector"], p)
        ax = nb.math("ABSOLUTE", sp.outputs["X"])
        ax = nb.math("ADD", ax, nb.math("MULTIPLY", nb.math("SUBTRACT", wob.outputs[0], 0.5), 1.4))
        band = nb.math("SUBTRACT", 1.0, nb.smooth(ax, sc["top_xw"], sc["top_xw"] + 0.25))
        up = nb.smooth(nz, 0.15, 0.4)
        f = nb.math("MULTIPLY", band, up)
        cc = nb.node("ShaderNodeRGB"); cc.outputs[0].default_value = (*srgb(sc["top"]), 1)
        c = nb.mix(f, c, cc.outputs[0])
    if sc.get("under"):
        f = nb.smooth(nz, -0.2, -0.5)
        cc = nb.node("ShaderNodeRGB"); cc.outputs[0].default_value = (*srgb(sc["under"]), 1)
        c = nb.mix(f, c, cc.outputs[0])
    if sc.get("panel"):
        du, dv, dw, wd, depth = sc["panel"]
        ly = line(nb, nb.math("ADD", sp.outputs["Y"], 0.31), du, wd)
        row = nb.math("FLOOR", nb.math("DIVIDE", sp.outputs["Y"], du))
        xs = nb.math("ADD", nb.math("ABSOLUTE", sp.outputs["X"]), nb.math("MULTIPLY", row, 0.37))
        lx = line(nb, xs, dv, wd)
        lz = line(nb, nb.math("ADD", sp.outputs["Z"], nb.math("MULTIPLY", row, 0.23)), dw, wd)
        anz = nb.math("ABSOLUTE", nz)
        lat = nb.mix(anz, lz, lx)            # side faces get z seams, top/bottom faces get x seams
        sep = nb.node("ShaderNodeSeparateColor"); nb.put(sep.inputs[0], lat)
        lines = nb.math("MAXIMUM", ly, sep.outputs[0])
        k = nb.math("SUBTRACT", 1.0, nb.math("MULTIPLY", lines, depth))
        c = nb.mix(nb.math("SUBTRACT", 1.0, k), c, (0.0, 0.0, 0.0))
    nb.put(bs.inputs["Base Color"], c)
    # slight roughness mottling (weathering)
    rn = nb.node("ShaderNodeTexNoise", Scale=2.2, Detail=3.0); nb.put(rn.inputs["Vector"], p)
    nb.put(bs.inputs["Roughness"], nb.math("ADD", 0.42, nb.math("MULTIPLY", rn.outputs[0], 0.25)))
