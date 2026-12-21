"""Contrail atlas: eroded heightmap terrains + albedo + minimap + Cycles preview card.

blender -b --factory-startup --python-exit-code 1 --python blender/maps.py -- [--only strait,mesa] [--card] [--n 1024]

Outputs maps/<id>/height.bin (uint16 LE, row 0 = north), albedo.jpg (2N), minimap.jpg, card.jpg, meta.json.
World frame (three.js): x east, y up, z south; the map spans [-size/2, size/2] in x and z.
"""
import bpy, os, sys, json, math, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default


# ============================================================================ noise
class Perlin:
    def __init__(self, seed):
        r = np.random.default_rng(seed)
        self.p = np.concatenate([r.permutation(256)] * 2)
        a = r.random(256) * 2 * np.pi
        self.g = np.stack([np.cos(a), np.sin(a)], 1)

    def __call__(self, x, y):
        xi = np.floor(x).astype(np.int64); yi = np.floor(y).astype(np.int64)
        xf = x - xi; yf = y - yi
        xi &= 255; yi &= 255
        p, g = self.p, self.g

        def grad(ix, iy, dx, dy):
            h = p[p[ix] + iy]
            return g[h, 0] * dx + g[h, 1] * dy
        u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
        v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
        n00 = grad(xi, yi, xf, yf); n10 = grad(xi + 1, yi, xf - 1, yf)
        n01 = grad(xi, yi + 1, xf, yf - 1); n11 = grad(xi + 1, yi + 1, xf - 1, yf - 1)
        a = n00 + u * (n10 - n00); b = n01 + u * (n11 - n01)
        return (a + v * (b - a)) * 1.41


def fbm(P, x, y, oct=6, lac=2.0, gain=0.5):
    s, amp, norm = 0.0, 1.0, 0.0
    for i in range(oct):
        s = s + amp * P(x * lac ** i + 17.3 * i, y * lac ** i - 9.1 * i)
        norm += amp; amp *= gain
    return s / norm


def ridged(P, x, y, oct=7, lac=2.0, gain=0.5, offset=1.0):
    """Musgrave ridged multifractal, roughly 0..1."""
    s, w, amp, norm = 0.0, 1.0, 1.0, 0.0
    for i in range(oct):
        n = offset - np.abs(P(x * lac ** i + 3.7 * i, y * lac ** i + 11.9 * i))
        n = n * n
        n = n * w
        w = np.clip(n * 2.0, 0, 1)
        s = s + n * amp
        norm += amp; amp *= gain
    return s / norm


# ============================================================================ erosion
def shift(a, dx, dy):
    """b[y, x] = a[y + dy, x + dx] with edge clamping."""
    p = np.pad(a, 1, mode="edge")
    return p[1 + dy:1 + dy + a.shape[0], 1 + dx:1 + dx + a.shape[1]]


def hydraulic(H, iters=240, rain=0.012, Kc=1.4, Ks=0.35, Kd=0.25, Ke=0.04, sea=None, seed=1, dt=0.35):
    """Virtual-pipe hydraulic erosion (Mei et al. 2007), vectorized. H in cell units (height / cell size)."""
    r = np.random.default_rng(seed)
    W = np.zeros_like(H); S = np.zeros_like(H)
    fL = np.zeros_like(H); fR = np.zeros_like(H); fT = np.zeros_like(H); fB = np.zeros_like(H)
    ny, nx = H.shape
    yy, xx = np.mgrid[0:ny, 0:nx].astype(np.float64)
    for it in range(iters):
        W += rain * dt * (0.5 + r.random(H.shape))
        T = H + W
        fL = np.maximum(0, fL + dt * (T - shift(T, -1, 0)))
        fR = np.maximum(0, fR + dt * (T - shift(T, 1, 0)))
        fT = np.maximum(0, fT + dt * (T - shift(T, 0, -1)))
        fB = np.maximum(0, fB + dt * (T - shift(T, 0, 1)))
        fL[:, 0] = 0; fR[:, -1] = 0; fT[0, :] = 0; fB[-1, :] = 0
        out = fL + fR + fT + fB
        K = np.minimum(1.0, W / (out * dt + 1e-9))
        fL *= K; fR *= K; fT *= K; fB *= K
        inflow = shift(fR, -1, 0) + shift(fL, 1, 0) + shift(fB, 0, -1) + shift(fT, 0, 1)
        Wn = np.maximum(0, W + dt * (inflow - (fL + fR + fT + fB)))
        Wm = 0.5 * (W + Wn) + 1e-4
        u = (shift(fR, -1, 0) - fL + fR - shift(fL, 1, 0)) * 0.5 / Wm
        v = (shift(fB, 0, -1) - fT + fB - shift(fT, 0, 1)) * 0.5 / Wm
        W = Wn
        gx = (shift(H, 1, 0) - shift(H, -1, 0)) * 0.5; gy = (shift(H, 0, 1) - shift(H, 0, -1)) * 0.5
        sin_t = np.sqrt(gx * gx + gy * gy) / np.sqrt(1 + gx * gx + gy * gy)
        sp = np.sqrt(u * u + v * v)
        C = Kc * np.maximum(sin_t, 0.03) * np.minimum(sp, 4.0) * np.minimum(W * 6.0, 1.0)
        ero = Ks * np.maximum(C - S, 0); dep = Kd * np.maximum(S - C, 0)
        ero = np.minimum(ero, 0.25)
        H += dep - ero; S += ero - dep
        # semi-Lagrangian sediment advection
        X = np.clip(xx - u * dt, 0, nx - 1.001); Y = np.clip(yy - v * dt, 0, ny - 1.001)
        x0 = X.astype(np.int64); y0 = Y.astype(np.int64); tx = X - x0; ty = Y - y0
        S = ((S[y0, x0] * (1 - tx) + S[y0, x0 + 1] * tx) * (1 - ty) + (S[y0 + 1, x0] * (1 - tx) + S[y0 + 1, x0 + 1] * tx) * ty)
        W *= (1 - Ke * dt)
        if sea is not None:
            m = H < sea
            W[m] = 0; H[m] += S[m] * 0.5; S[m] = 0
    H += S
    return H


def droplets(H, n=240000, batch=40000, steps=56, inertia=0.08, kcap=6.0, kdep=0.25, kero=0.35, evap=0.02,
             grav=6.0, min_slope=0.005, seed=7, sea=None, maxcut=5.0):
    """Vectorized particle (droplet) hydraulic erosion, after H. Beyer (2015). H in cell units.
    Erosion is accumulated per batch and spread with a small blur (a radius brush) so channels don't pit.
    maxcut (cells, ~47 m each) caps how deep any cell may be cut below its start height: without it, channels that
    many droplets share run away into kilometre-deep pits."""
    r = np.random.default_rng(seed)
    H0 = H.copy()
    ny, nx = H.shape

    def sample(x, y):
        x0 = np.clip(x.astype(np.int64), 0, nx - 2); y0 = np.clip(y.astype(np.int64), 0, ny - 2)
        fx = x - x0; fy = y - y0
        a = H[y0, x0]; b = H[y0, x0 + 1]; c = H[y0 + 1, x0]; d = H[y0 + 1, x0 + 1]
        h = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy
        gx = (b - a) * (1 - fy) + (d - c) * fy
        gy = (c - a) * (1 - fx) + (d - b) * fx
        return h, gx, gy, x0, y0, fx, fy

    done = 0
    while done < n:
        m = min(batch, n - done); done += m
        x = r.random(m) * (nx - 2); y = r.random(m) * (ny - 2)
        dx = np.zeros(m); dy = np.zeros(m); vel = np.ones(m); wat = np.ones(m); sed = np.zeros(m)
        alive = np.ones(m, bool)
        ero_acc = np.zeros_like(H)
        for _ in range(steps):
            idx = np.nonzero(alive)[0]
            if len(idx) == 0:
                break
            xa, ya = x[idx], y[idx]
            h0, gx, gy, x0, y0, fx, fy = sample(xa, ya)
            ddx = dx[idx] * inertia - gx * (1 - inertia); ddy = dy[idx] * inertia - gy * (1 - inertia)
            ln = np.sqrt(ddx * ddx + ddy * ddy)
            still = ln < 1e-9
            ang = r.random(len(idx)) * 2 * np.pi
            ddx = np.where(still, np.cos(ang), ddx / np.maximum(ln, 1e-9)); ddy = np.where(still, np.sin(ang), ddy / np.maximum(ln, 1e-9))
            nxp = xa + ddx; nyp = ya + ddy
            out = (nxp < 0) | (nxp >= nx - 1.001) | (nyp < 0) | (nyp >= ny - 1.001)
            h1 = sample(np.clip(nxp, 0, nx - 1.002), np.clip(nyp, 0, ny - 1.002))[0]
            dh = h1 - h0
            cap = np.maximum(-dh, min_slope) * vel[idx] * wat[idx] * kcap
            s = sed[idx]
            dep_mask = (s > cap) | (dh > 0)
            dep = np.where(dh > 0, np.minimum(dh, s), (s - cap) * kdep)
            dep = np.where(dep_mask, dep, 0.0)
            ero = np.where(dep_mask, 0.0, np.minimum((cap - s) * kero, -dh))
            w00 = (1 - fx) * (1 - fy); w10 = fx * (1 - fy); w01 = (1 - fx) * fy; w11 = fx * fy
            amt = dep
            for (oy, ox, w) in ((0, 0, w00), (0, 1, w10), (1, 0, w01), (1, 1, w11)):
                np.add.at(H, (y0 + oy, x0 + ox), amt * w)
                np.add.at(ero_acc, (y0 + oy, x0 + ox), ero * w)
            sed[idx] = s + ero - dep
            vel[idx] = np.sqrt(np.maximum(vel[idx] ** 2 - dh * grav, 0.0))
            wat[idx] *= (1 - evap)
            x[idx] = nxp; y[idx] = nyp; dx[idx] = ddx; dy[idx] = ddy
            dead = out.copy()
            if sea is not None:
                dead |= h1 < sea
            alive[idx[dead]] = False
        H -= blur(ero_acc, 1)
        np.maximum(H, H0 - maxcut, out=H)
    return H


def thermal(H, iters=40, talus=0.9, c=0.4):
    """Move material down slopes steeper than `talus` (cell units: rise per cell)."""
    for _ in range(iters):
        tot = np.zeros_like(H); moves = []
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            d = H - shift(H, dx, dy)
            e = np.maximum(d - talus, 0)
            moves.append((dx, dy, e)); tot += e
        k = np.where(tot > 0, c * 0.5 / (tot + 1e-9), 0)
        for dx, dy, e in moves:
            m = e * k * np.maximum(tot, 0) / 4
            H -= m
            H += shift(m, -dx, -dy)
    return H


def blur(a, n=1):
    for _ in range(n):
        a = (a * 4 + shift(a, 1, 0) + shift(a, -1, 0) + shift(a, 0, 1) + shift(a, 0, -1)) / 8
    return a


def upsample2(a):
    """Bilinear 2x upsample (N -> 2N)."""
    ny, nx = a.shape
    ys = np.linspace(0, ny - 1, ny * 2); xs = np.linspace(0, nx - 1, nx * 2)
    y0 = np.floor(ys).astype(int).clip(0, ny - 2); x0 = np.floor(xs).astype(int).clip(0, nx - 2)
    ty = (ys - y0)[:, None]; tx = (xs - x0)[None, :]
    A = a[y0][:, x0]; B = a[y0][:, x0 + 1]; C = a[y0 + 1][:, x0]; D = a[y0 + 1][:, x0 + 1]
    return (A * (1 - tx) + B * tx) * (1 - ty) + (C * (1 - tx) + D * tx) * ty


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ============================================================================ map recipes
MAPS = {
    "strait": dict(name="Jade Strait", size=48000, sea=0.0, seed=11,
                   blurb="Green archipelago split by a deep-water strait. Islands for masking, open sea for long shots.",
                   sun=(42, 135), biome="temperate", fog=dict(color="#a9c4d8", density=0.000045), sky="#7fa8d1"),
    "mesa": dict(name="Red Mesa", size=48000, sea=None, seed=23,
                 blurb="High desert plateau cut by twisting river canyons. Fly the canyon floor below radar.",
                 sun=(34, 220), biome="desert", fog=dict(color="#d9c3a5", density=0.00003), sky="#8fb0cc"),
    "alps": dict(name="Iron Alps", size=48000, sea=None, lake=640.0, seed=37,
                 blurb="Snow peaks past 4,000 m, glacial valleys and lakes. Terrain masking at its best.",
                 sun=(30, 160), biome="alpine", fog=dict(color="#b9c9db", density=0.00003), sky="#6f9bd0"),
    "fjord": dict(name="Frost Fjords", size=48000, sea=0.0, seed=53,
                  blurb="Sheer-walled fjords open onto a cold northern sea under low polar sun.",
                  sun=(14, 200), biome="arctic", fog=dict(color="#c2ccd6", density=0.00004), sky="#9fb6cf"),
}


def gen_height(mid, spec, N):
    """Returns height in metres (N x N), row 0 = north."""
    size = spec["size"]; cell = size / (N - 1)
    P = Perlin(spec["seed"]); Q = Perlin(spec["seed"] + 1); R = Perlin(spec["seed"] + 2)
    t = np.linspace(-0.5, 0.5, N)
    X, Y = np.meshgrid(t, t)          # X east, Y south (row index increases southward)
    t0 = time.time()
    det = fbm(R, X * 40 + 3, Y * 40, 3)                     # ~400 m detail, added after erosion
    EXTRA.clear()
    if mid == "strait":
        wx = X + 0.10 * fbm(Q, X * 2, Y * 2, 4); wy = Y + 0.10 * fbm(R, X * 2 + 5, Y * 2, 4)
        land = fbm(P, wx * 2.6, wy * 2.6, 5, gain=0.5)
        strait = np.exp(-((wx * 0.9 + wy * 0.35 + 0.02) / 0.12) ** 2)       # NE-SW deep-water channel
        land = land * 1.3 + 0.06 - 0.6 * strait - 0.25 * (np.sqrt(X * X + Y * Y) / 0.7) ** 3
        core = smoothstep(0.0, 0.32, land)
        mtn = ridged(Q, wx * 4.5, wy * 4.5, 5, gain=0.45)
        h = np.where(land > 0, land * 500 + core * (mtn ** 1.3 * 950 + 120), land * 1500)
        H = droplets(h / cell, n=260000, sea=0.0, seed=1)
        H = thermal(H, 10, talus=0.9)
        h = H * cell + det * 12 * smoothstep(0, 60, H * cell)
    elif mid == "mesa":
        wx = X + 0.05 * fbm(Q, X * 4, Y * 4, 4); wy = Y + 0.05 * fbm(R, X * 4 - 3, Y * 4, 4)
        plateau = 1250 + 260 * fbm(P, wx * 2.0, wy * 2.0, 4)
        # canyon network: valleys where a warped noise crosses zero
        c1 = np.abs(fbm(Q, wx * 2.6 + 2, wy * 2.6, 4)); c2 = np.abs(fbm(R, wx * 4.8, wy * 4.8 - 7, 4))
        canyon = np.maximum(1 - c1 / 0.09, 0) ** 0.8 * 1.0 + np.maximum(1 - c2 / 0.06, 0) ** 0.9 * 0.5
        canyon = np.clip(canyon, 0, 1.2)
        h = plateau - 780 * smoothstep(0.0, 0.5, canyon) - 150 * smoothstep(0.5, 1.1, canyon)
        step = 90.0                                          # stepped strata (terraces)
        tq = h / step; fr = tq - np.floor(tq)
        h = (np.floor(tq) + smoothstep(0.6, 0.95, fr)) * step * 0.7 + h * 0.3
        butte = smoothstep(0.55, 0.62, fbm(P, wx * 9, wy * 9, 3) + 0.5) * smoothstep(900, 1000, h)
        h = h + butte * 110
        H = droplets(h / cell, n=140000, kero=0.25, seed=2)
        h = H * cell + det * 6
        # rivers along the main canyon floors (centre of the c1 canyon network), cut a shallow channel
        river = smoothstep(0.0055, 0.0012, c1) * smoothstep(0.4, 0.7, canyon)
        river = np.clip(blur(river, 1) * 1.4, 0, 1)
        h = h - river * 7
        EXTRA["river"] = river
    elif mid == "alps":
        wx = X + 0.07 * fbm(Q, X * 2.5, Y * 2.5, 4); wy = Y + 0.07 * fbm(R, X * 2.5 + 9, Y * 2.5, 4)
        mass = smoothstep(-0.3, 0.35, fbm(P, wx * 1.5 + 3, wy * 1.5, 3) + 0.12)
        peaks = ridged(P, wx * 3.0, wy * 3.0, 6, gain=0.47)
        h = 650 + mass * (peaks ** 1.7 * 4400 + 250) + 120 * fbm(R, wx * 4, wy * 4, 3)
        H = droplets(h / cell, n=340000, kcap=8.0, kero=0.4, seed=3)
        H = thermal(H, 15, talus=1.3)
        h = H * cell + det * 15
        lake = spec["lake"]
        h = np.where(h < lake + 20, lake - 25 + (h - lake + 20) * 0.35, h)      # basins become lake beds
    elif mid == "fjord":
        wx = X + 0.05 * fbm(Q, X * 3, Y * 3, 4); wy = Y + 0.05 * fbm(R, X * 3 - 2, Y * 3, 4)
        coast = smoothstep(-0.40, 0.05, X + 0.12 * fbm(P, Y * 2.5, X * 2.5, 4))   # sea to the west
        mtn = ridged(P, wx * 3.2, wy * 3.2, 6, gain=0.46) ** 1.3
        h = 100 + coast * (mtn * 1800 + 280)
        v = np.abs(fbm(Q, wx * 1.8 + 4, wy * 5.0, 3))                            # long E-W valleys
        valley = np.maximum(1 - v / 0.12, 0)
        trough = valley ** 0.5 * (1 - smoothstep(0.2, 0.5, X))
        h = h - trough * (h + 300) * 0.95
        h = h - (1 - coast) * 420
        H = droplets(h / cell, n=260000, sea=0.0, seed=4)
        H = thermal(H, 15, talus=1.5)
        h = H * cell + det * 10 * smoothstep(0, 60, H * cell)
    print(f"V| {mid}: height gen {time.time() - t0:.1f}s, range {h.min():.0f}..{h.max():.0f} m", flush=True)
    return h


EXTRA = {}      # per-map side products of gen_height (e.g. the mesa river mask), N x N


def masks(h, spec, N):
    """Scatter masks for the game (N x N, 0..1): R vegetation density, G rock / hoodoo density, B river water."""
    size = spec["size"]; cell = size / (N - 1)
    P = Perlin(spec["seed"] + 7); Q = Perlin(spec["seed"] + 9)
    t = np.linspace(-0.5, 0.5, N); X, Y = np.meshgrid(t, t)
    n1 = fbm(P, X * 40, Y * 40, 4)                       # same field the albedo uses for forest patches
    n3 = fbm(Q, X * 12, Y * 12, 3)
    gx = (shift(h, 1, 0) - shift(h, -1, 0)) / (2 * cell); gy = (shift(h, 0, 1) - shift(h, 0, -1)) / (2 * cell)
    slope = np.sqrt(gx * gx + gy * gy)
    wl = spec.get("sea") if spec.get("sea") is not None else spec.get("lake")
    dry = smoothstep(wl + 4, wl + 15, h) if wl is not None else np.ones_like(h)
    river = EXTRA.get("river", np.zeros_like(h))
    b = spec["biome"]
    if b == "temperate":
        veg = np.clip(0.5 + n1 * 1.5, 0, 1) * smoothstep(0.75, 0.35, slope) * smoothstep(1000, 650, h) * dry
        rock = smoothstep(0.5, 0.9, slope) * 0.6
    elif b == "desert":
        flat = smoothstep(0.35, 0.12, slope)
        veg = (0.25 + 0.35 * smoothstep(-0.1, 0.3, n1)) * flat * smoothstep(1050, 1250, h)          # juniper on mesa tops
        veg = np.maximum(veg, smoothstep(0.0, 0.6, blur(river, 6) * 3) * 0.9 * (1 - river))          # riparian strip
        veg = np.maximum(veg, 0.12 * flat * smoothstep(0.1, 0.4, n3))                                # scattered sage
        cliffbase = smoothstep(0.2, 0.6, blur(slope, 3)) * smoothstep(0.6, 0.25, slope)              # talus below cliffs
        rock = np.clip(cliffbase * 0.9 + smoothstep(0.25, 0.45, n3) * flat * 0.5, 0, 1)
    elif b == "alpine":
        veg = smoothstep(-0.15, 0.25, n1) * smoothstep(2050, 1600, h) * smoothstep(0.85, 0.4, slope) * dry
        rock = smoothstep(0.55, 1.0, slope) * smoothstep(1800, 2400, h) * 0.7
    else:   # arctic
        veg = smoothstep(0.0, 0.35, n1) * smoothstep(380, 120, h) * smoothstep(0.7, 0.3, slope) * dry * 0.8
        rock = smoothstep(0.5, 1.1, slope) * 0.6 * dry
    return np.stack([np.clip(veg, 0, 1), np.clip(rock, 0, 1), np.clip(river, 0, 1)], -1)


def save_png(path, rgb):
    hgt, wid = rgb.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), wid, hgt, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    px = np.ones((hgt, wid, 4), np.float32); px[..., :3] = rgb[::-1]
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path; img.file_format = "PNG"; img.save()
    bpy.data.images.remove(img)


# ============================================================================ airbase siting
def place_airbase(h, spec, N, length=3200.0, width=420.0):
    """Find the flattest dry strip (E-W or N-S) away from the edges; flatten it. Returns base info."""
    size = spec["size"]; cell = size / (N - 1)
    water = spec.get("sea") if spec.get("sea") is not None else spec.get("lake", -1e9)
    L = int(length / cell); Wd = max(3, int(width / cell))
    best = None
    gx = np.abs(shift(h, 1, 0) - h); gy = np.abs(shift(h, 0, 1) - h)
    rough = blur(gx + gy, 3)
    for ori in ("EW", "NS"):
        for j in range(int(N * 0.18), int(N * 0.82), 6):
            for i in range(int(N * 0.18), int(N * 0.82) - L, 6):
                if ori == "EW":
                    blk = h[j:j + Wd, i:i + L]; rb = rough[j:j + Wd, i:i + L]
                else:
                    blk = h[i:i + L, j:j + Wd]; rb = rough[i:i + L, j:j + Wd]
                if blk.min() < water + 40:
                    continue
                score = blk.max() - blk.min() + rb.mean() * 4 + abs(blk.mean() - (water + 200)) * 0.02
                if best is None or score < best[0]:
                    best = (score, ori, i, j)
    if best is None:
        return None
    _, ori, i, j = best
    if ori == "EW":
        sl = (slice(j, j + Wd), slice(i, i + L))
    else:
        sl = (slice(i, i + L), slice(j, j + Wd))
    elev = float(np.median(h[sl]))
    mask = np.zeros_like(h); mask[sl] = 1
    soft = blur(mask, 12)
    soft = np.clip(soft * 2.2, 0, 1)
    h[:] = h * (1 - soft) + elev * soft
    rows, cols = sl
    cy = (rows.start + rows.stop - 1) / 2; cx = (cols.start + cols.stop - 1) / 2
    to_w = lambda c: (c / (N - 1) - 0.5) * size
    # approach corridors: lower (never raise) terrain along both extended centrelines so it stays under a 2.5-degree
    # slope from each runway end for 5 km, +-350 m laterally with a soft shoulder
    jj, ii = np.mgrid[0:N, 0:N].astype(np.float64)
    along = (ii - cx) if ori == "EW" else (jj - cy)
    across = (jj - cy) if ori == "EW" else (ii - cx)
    along_m = np.abs(along) * cell - length / 2; across_m = np.abs(across) * cell
    in_zone = (along_m > 0) & (along_m < 5000)
    limit = elev - 12 + along_m * math.tan(math.radians(2.5))
    w_lat = np.clip(1 - (across_m - 350) / 400, 0, 1)
    target = np.where(in_zone, np.minimum(h, limit), h)
    h[:] = h - (h - target) * w_lat
    h[:] = np.where(in_zone & (w_lat > 0), np.minimum(h, h), h)
    base = dict(x=round(to_w(cx), 1), z=round(to_w(cy), 1), y=round(elev, 1), heading=90.0 if ori == "EW" else 0.0,
                length=length, width=60.0, ori=ori)
    return base, sl


# ============================================================================ colour
def hexc(hx):
    hx = hx.lstrip("#"); return np.array([int(hx[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def albedo(h, spec, mid, N2, river=None):
    """sRGB albedo (N2 x N2 x 3) from height, slope and noise."""
    size = spec["size"]; cell = size / (N2 - 1)
    P = Perlin(spec["seed"] + 7)
    t = np.linspace(-0.5, 0.5, N2); X, Y = np.meshgrid(t, t)
    n1 = fbm(P, X * 40, Y * 40, 4); n2 = fbm(P, X * 160 + 3, Y * 160, 3)
    gx = (shift(h, 1, 0) - shift(h, -1, 0)) / (2 * cell); gy = (shift(h, 0, 1) - shift(h, 0, -1)) / (2 * cell)
    slope = np.sqrt(gx * gx + gy * gy)                # rise/run
    cur = blur(shift(h, 1, 0) + shift(h, -1, 0) + shift(h, 0, 1) + shift(h, 0, -1) - 4 * h, 2)   # >0 concave
    C = np.zeros(h.shape + (3,))

    def mix(base, col, w):
        w = np.clip(w, 0, 1)[..., None]
        return base * (1 - w) + col * w
    sea = spec.get("sea"); lake = spec.get("lake")
    wl = sea if sea is not None else (lake if lake is not None else -1e9)
    if spec["biome"] == "temperate":
        C[:] = hexc("#5e7a3c")
        C = mix(C, hexc("#3f5a2a"), 0.5 + n1 * 1.5)                      # forest patches
        C = mix(C, hexc("#8a9a55"), smoothstep(0.1, 0.4, -n1) * smoothstep(400, 60, h))   # fields
        C = mix(C, hexc("#7a7466"), smoothstep(0.6, 1.0, slope))          # rock
        C = mix(C, hexc("#d8cfae"), smoothstep(wl + 14, wl + 2, h))       # beach
        C = mix(C, hexc("#9aa38a"), smoothstep(700, 1100, h) * 0.6)
    elif spec["biome"] == "desert":
        # sedimentary strata: a palette stepped by (noise-warped) height, crisp band edges
        pal = np.array([hexc(c) for c in ("#c8794c", "#b0533a", "#dba571", "#97473a", "#c56b43", "#e3bd8c",
                                          "#a4523d", "#bd7d52", "#8c4636", "#d49461")])
        hb = (h + n1 * 30 + n2 * 6) / 24.0
        k0 = np.floor(hb).astype(np.int64) % len(pal); fr = hb - np.floor(hb)
        f = smoothstep(0.78, 0.98, fr)[..., None]
        strata = pal[k0] * (1 - f) + pal[(k0 + 1) % len(pal)] * f
        steep = smoothstep(0.22, 0.65, slope)
        n4 = fbm(P, X * 520 + 7, Y * 520, 2)
        flat = hexc("#cf9c6c") * (1 + n2[..., None] * 0.15)
        C = flat * (1 - steep[..., None]) + strata * (0.82 + 0.18 * (n4[..., None] + 0.5)) * steep[..., None]
        C = mix(C, hexc("#e0bb8d"), smoothstep(0.1, 0.02, slope) * smoothstep(1150, 1320, h) * 0.75)   # caprock tops
        C = mix(C, hexc("#7a3b2c"), smoothstep(0.75, 1.3, slope) * 0.45)                               # varnished walls
        C = mix(C, hexc("#d8b083"), smoothstep(650, 480, h) * smoothstep(0.18, 0.05, slope))           # canyon floor sand
        # dunes in broad low flats: wind ripples
        ang = 0.6
        rip = 0.5 + 0.5 * np.sin((X * math.cos(ang) + Y * math.sin(ang)) * N2 * 0.55 + n1 * 9)
        dune = smoothstep(800, 560, h) * smoothstep(0.08, 0.02, slope)
        C = mix(C, hexc("#e2bf90") * (0.88 + 0.16 * rip[..., None]), dune * 0.8)
        # juniper speckle on mesa tops
        dots = smoothstep(0.18, 0.3, n4) * smoothstep(0.15, 0.05, slope) * smoothstep(1050, 1250, h) * smoothstep(-0.05, 0.3, n1)
        C = mix(C, hexc("#55603d"), dots * 0.75)
        if river is not None:
            rip_band = np.clip(blur(river, 8) * 3.0, 0, 1)
            C = mix(C, hexc("#5f7038"), rip_band * 0.85)                                              # riparian green
            C = mix(C, hexc("#2b4446"), smoothstep(0.25, 0.7, river))                                  # river water
    elif spec["biome"] == "alpine":
        C[:] = hexc("#4d6b35")
        C = mix(C, hexc("#2f4a2a"), smoothstep(-0.1, 0.3, n1) * smoothstep(2000, 1500, h))  # conifers
        C = mix(C, hexc("#7d8a5a"), smoothstep(1500, 2100, h))           # alpine meadow
        C = mix(C, hexc("#6e6a64"), smoothstep(0.5, 0.9, slope) + smoothstep(2300, 2700, h))
        snow = smoothstep(2500 + n1 * 300, 2900 + n1 * 300, h) * smoothstep(1.3, 0.6, slope)
        snow = np.maximum(snow, smoothstep(3300, 3500, h) * smoothstep(1.8, 1.0, slope))
        C = mix(C, hexc("#eef2f6"), snow)
    elif spec["biome"] == "arctic":
        C[:] = hexc("#6f7464")
        C = mix(C, hexc("#4a5240"), smoothstep(-0.05, 0.3, n1) * smoothstep(500, 200, h))
        C = mix(C, hexc("#5b5d5e"), smoothstep(0.6, 1.1, slope))
        snow = smoothstep(250 + n1 * 200, 500 + n1 * 200, h) * smoothstep(1.2, 0.5, slope)
        C = mix(C, hexc("#e9eef3"), snow)
        C = mix(C, hexc("#8c8a7e"), smoothstep(wl + 12, wl + 2, h))
    C *= (1 + n2[..., None] * 0.12)
    # under water: darken (seen through the water shader)
    if wl > -1e8:
        C = mix(C, hexc("#3c4a46"), smoothstep(wl, wl - 30, h))
    return np.clip(C, 0, 1)


def hillshade(h, cell, az=315, el=45):
    gx = (shift(h, 1, 0) - shift(h, -1, 0)) / (2 * cell); gy = (shift(h, 0, 1) - shift(h, 0, -1)) / (2 * cell)
    a, e = math.radians(az), math.radians(el)
    lx, ly, lz = math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)   # y down = south
    n = np.sqrt(gx * gx + gy * gy + 1)
    return np.clip((-gx * lx - gy * ly + lz) / n, 0, 1)


def save_rgb(path, rgb, quality=90):
    """rgb: (H, W, 3) sRGB 0..1, row 0 = top."""
    hgt, wid = rgb.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), wid, hgt, alpha=False)
    img.colorspace_settings.name = "sRGB"
    px = np.ones((hgt, wid, 4), np.float32)
    px[..., :3] = rgb[::-1]
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "JPEG"
    bpy.context.scene.render.image_settings.quality = quality
    img.save(filepath=path, quality=quality)
    bpy.data.images.remove(img)


# ============================================================================ preview card (Cycles)
def card(mid, spec, h, alb_path, out_path, base):
    sys.path.insert(0, os.path.expanduser(r"~\.claude\skills\blender-5x-scripting"))
    from bl5_helpers import use_gpu, auto_exposure
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; use_gpu(sc)
    sc.cycles.samples = 48; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
    size = spec["size"]
    M = 400
    step = max(1, (h.shape[0] - 1) // (M - 1))
    hs = h[::step, ::step]; M = hs.shape[0]
    t = np.linspace(-0.5, 0.5, M) * size
    X, Yr = np.meshgrid(t, t)
    verts = np.stack([X.ravel(), -Yr.ravel(), hs.ravel()], 1)
    idx = np.arange(M * M).reshape(M, M)
    faces = np.stack([idx[:-1, :-1].ravel(), idx[1:, :-1].ravel(), idx[1:, 1:].ravel(), idx[:-1, 1:].ravel()], 1)
    me = bpy.data.meshes.new("terrain")
    me.vertices.add(len(verts)); me.vertices.foreach_set("co", verts.astype(np.float32).ravel())
    me.loops.add(faces.size); me.loops.foreach_set("vertex_index", faces.astype(np.int32).ravel())
    me.polygons.add(len(faces))
    me.polygons.foreach_set("loop_start", (np.arange(len(faces)) * 4).astype(np.int32))
    uv = me.uv_layers.new(name="UV")
    u = (verts[:, 0] / size + 0.5); v = (verts[:, 1] / size + 0.5)
    loop_uv = np.stack([u[faces.ravel()], v[faces.ravel()]], 1)
    uv.data.foreach_set("uv", loop_uv.astype(np.float32).ravel())
    me.update(calc_edges=True); me.shade_smooth()
    ob = bpy.data.objects.new("terrain", me); sc.collection.objects.link(ob)
    mat = bpy.data.materials.new("terrain"); nt = mat.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = bpy.data.images.load(alb_path)
    tex.extension = "EXTEND"
    bs = nt.nodes["Principled BSDF"]; bs.inputs["Roughness"].default_value = 0.9
    nt.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
    me.materials.append(mat)
    wl = spec.get("sea") if spec.get("sea") is not None else spec.get("lake")
    far = 260000.0                       # far-field plane to the horizon, so the map edge never shows sky below it
    if spec.get("sea") is not None:
        planes = [("water", wl, far, (0.01, 0.035, 0.045), 0.08)]
    else:
        alb_mean = tuple(float(c) for c in np.array(tex.image.pixels[:]).reshape(-1, 4)[:, :3].mean(0))
        planes = [("farland", float(np.percentile(h, 15)) - 30, far, alb_mean, 0.9)]
        if wl is not None:
            planes.append(("water", wl, size / 2, (0.01, 0.035, 0.045), 0.08))
    for nm, z, s2, colr, rough in planes:
        wm = bpy.data.meshes.new(nm)
        wm.from_pydata([(-s2, -s2, z), (s2, -s2, z), (s2, s2, z), (-s2, s2, z)], [], [(0, 1, 2, 3)])
        wo = bpy.data.objects.new(nm, wm); sc.collection.objects.link(wo)
        wmat = bpy.data.materials.new(nm); b = wmat.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*colr, 1); b.inputs["Roughness"].default_value = rough
        wm.materials.append(wmat)
    w = bpy.data.worlds.new("W"); sc.world = w
    sky = w.node_tree.nodes.new("ShaderNodeTexSky"); sky.sky_type = "MULTIPLE_SCATTERING"
    el, az = spec["sun"]
    sky.sun_elevation = math.radians(el); sky.sun_rotation = math.radians(az)
    w.node_tree.links.new(sky.outputs[0], w.node_tree.nodes["Background"].inputs[0])
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0; sun.data.angle = math.radians(0.6)
    from mathutils import Vector, Euler
    sv = Vector((math.sin(math.radians(az)) * math.cos(math.radians(el)), math.cos(math.radians(az)) * math.cos(math.radians(el)),
                 math.sin(math.radians(el))))
    sun.rotation_euler = (-sv).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(sun)
    # haze volume
    vm = bpy.data.meshes.new("haze")
    s2 = far * 0.9; ztop = float(h.max()) + 6000
    vm.from_pydata([(-s2, -s2, -500), (s2, -s2, -500), (s2, s2, -500), (-s2, s2, -500),
                    (-s2, -s2, ztop), (s2, -s2, ztop), (s2, s2, ztop), (-s2, s2, ztop)], [],
                   [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    vo = bpy.data.objects.new("haze", vm); sc.collection.objects.link(vo)
    vmat = bpy.data.materials.new("haze"); vnt = vmat.node_tree
    vnt.nodes.remove(vnt.nodes["Principled BSDF"])
    pv = vnt.nodes.new("ShaderNodeVolumePrincipled")
    pv.inputs["Density"].default_value = spec["fog"]["density"] * 0.38
    pv.inputs["Color"].default_value = (0.68, 0.79, 0.95, 1)
    vnt.links.new(pv.outputs[0], vnt.nodes["Material Output"].inputs["Volume"])
    vm.materials.append(vmat)
    # camera: oblique from the south-west, looking at the centre (or the airbase)
    tgt = Vector((size * 0.06, size * 0.08, float(np.percentile(h, 50))))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 30; cam.data.clip_end = 400000
    cam.location = Vector((-size * 0.30, -size * 0.36, float(np.percentile(h, 97)) + 2600))
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(cam); sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = 1280, 720
    ev = auto_exposure(sc, key=0.17, pct=15, samples=8)
    sc.render.filepath = out_path
    sc.render.image_settings.file_format = "JPEG"
    bpy.ops.render.render(write_still=True)


# ============================================================================ main
def main():
    N = int(arg("--n", "1024"))
    only = arg("--only")
    ids = only.split(",") if only else list(MAPS.keys())
    atlas = []
    for mid in ids:
        spec = MAPS[mid]
        out = os.path.join(ROOT, "maps", mid); os.makedirs(out, exist_ok=True)
        h = gen_height(mid, spec, N)
        res = place_airbase(h, spec, N)
        base = res[0] if res else None
        size = spec["size"]
        hmin, hmax = float(h.min()) - 1, float(h.max()) + 1
        q = np.round((h - hmin) / (hmax - hmin) * 65535).astype("<u2")
        q.tofile(os.path.join(out, "height.bin"))
        mk = masks(h, spec, N)
        save_png(os.path.join(out, "masks.png"), mk)
        h2 = upsample2(h)
        alb = albedo(h2, spec, mid, h2.shape[0], upsample2(EXTRA["river"]) if "river" in EXTRA else None)
        if base:     # runway paint
            N2 = h2.shape[0]
            to_px = lambda w: (w / size + 0.5) * (N2 - 1)
            cx, cz = to_px(base["x"]), to_px(base["z"])
            hl = base["length"] / size * (N2 - 1) / 2; hw = 30 / size * (N2 - 1)
            ap = 160 / size * (N2 - 1)
            jj, ii = np.mgrid[0:N2, 0:N2]
            if base["ori"] == "EW":
                along, across = ii - cx, jj - cz
            else:
                along, across = jj - cz, ii - cx
            apron = (np.abs(along) < hl * 0.5) & (across > hw * 1.5) & (across < hw * 1.5 + ap)
            rw = (np.abs(along) < hl) & (np.abs(across) < hw)
            alb[apron] = hexc("#6b6a66"); alb[rw] = hexc("#3a3b3d")
            cl = rw & (np.abs(across) < max(0.6, hw * 0.08)) & ((np.floor(along / max(2, hw)) % 2) == 0)
            alb[cl] = hexc("#d8d8d0")
        save_rgb(os.path.join(out, "albedo.jpg"), alb, 88)
        hs = hillshade(h2, size / (h2.shape[0] - 1))
        mini = alb * (0.35 + 0.85 * hs[..., None])
        wl = spec.get("sea") if spec.get("sea") is not None else spec.get("lake")
        if wl is not None:
            mini = np.where((h2 < wl)[..., None], hexc("#1d3c52") * (0.75 + 0.25 * smoothstep(wl - 300, wl, h2))[..., None], mini)
        mini = mini[::2, ::2] if mini.shape[0] > 1024 else mini
        save_rgb(os.path.join(out, "minimap.jpg"), np.clip(mini, 0, 1), 88)
        meta = dict(id=mid, name=spec["name"], blurb=spec["blurb"], size=size, n=N, hmin=round(hmin, 2), hmax=round(hmax, 2),
                    water=wl, sun=dict(elev=spec["sun"][0], az=spec["sun"][1]), fog=spec["fog"], sky=spec["sky"],
                    biome=spec["biome"], airbase=base, frame="three: x east, z south, row 0 north; height uint16 LE")
        with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=1)
        print(f"V| {mid}: wrote height/albedo/minimap, base {base}", flush=True)
        if "--card" in ARGS:
            card(mid, spec, h, os.path.join(out, "albedo.jpg"), os.path.join(out, "card.jpg"), base)
            print(f"V| {mid}: card rendered", flush=True)
        atlas.append(dict(id=mid, name=spec["name"], blurb=spec["blurb"], biome=spec["biome"]))
    if not only:
        with open(os.path.join(ROOT, "maps", "atlas.json"), "w", encoding="utf-8") as f:
            json.dump(atlas, f, indent=1)
    print("V| MAPS OK", ids, flush=True)


main()
