"""Builds the race track, the car and both motion paths, then exports assets/track.glb.

Run:  blender --background --factory-startup --python blender/build_track.py
One timeline frame = one metre of track, so the site can scrub to any fraction of a frame.
"""
import bpy, math, random, json, os, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
random.seed(7)
T0 = time.time()

# ---------------------------------------------------------------- layout (metres)
START, END, LAST = -70, 1660, 1420          # geometry range, last camera frame
STOPS = {"start": 0, "about": 190, "p1": 390, "p2": 505, "p3": 620, "p4": 735,
         "p5": 850, "p6": 965, "exp1": 1125, "exp2": 1240, "contact": LAST}
CORRIDOR = (START, 135)
TUNNEL = (330, 1050)
FINAL = (1345, END)
FINISH = 1452
# Pit bays: an opening in the tunnel wall on the side away from each project's board.
PIT_SIDE = {"p1": -1, "p2": 1, "p3": -1, "p4": 1, "p5": -1, "p6": 1}
PIT_IN, PIT_OUT, PIT_PARK, PIT_REJOIN = 14, 76, 44, 92      # metres past the stop
PIT_X, PIT_WALL, PIT_CAM = 15.5, 19.0, 7.5                  # parked car, back wall, camera
BAYS = [(STOPS[k]+PIT_IN, STOPS[k]+PIT_OUT, sd) for k, sd in PIT_SIDE.items()]
# (from, to, curvature): + turns right. Blended so steering never jumps.
BENDS = [(130, 255, 1/150), (285, 370, -1/170), (440, 560, -1/330), (600, 720, 1/300),
         (770, 890, -1/320), (920, 1020, 1/360), (1050, 1160, 1/125), (1180, 1300, -1/120)]

PINK, BLUE, EMBER = (1, .10, .72), (.07, .30, 1), (1, .16, .03)
VIOLET, WHITE = (.42, .10, .95), (1, .75, 1)

# ---------------------------------------------------------------- centre line
STEP = .5
S = np.arange(START - 40, END + 41, STEP)

def smooth(a, metres):
    n = int(metres / STEP)
    k = np.exp(-.5 * (np.arange(-3 * n, 3 * n + 1) / n) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(a, 3 * n, mode="edge"), k, "valid")

K = np.zeros_like(S)
for a, b, k in BENDS:
    K[(S >= a) & (S < b)] = k
K = smooth(K, 13)
i0 = int(np.argmin(abs(S)))
HEAD = np.cumsum(K) * STEP; HEAD -= HEAD[i0]
PX = np.cumsum(np.sin(HEAD)) * STEP; PX -= PX[i0]
PY = np.cumsum(np.cos(HEAD)) * STEP; PY -= PY[i0]

def at(s, arr): return float(np.interp(s, S, arr))
def P(s, x=0., z=0.):
    """Track coordinates (along, across, up) to world."""
    h = at(s, HEAD)
    return (at(s, PX) + x * math.cos(h), at(s, PY) - x * math.sin(h), z)

# the track must never cross itself
pts = np.stack([PX, PY], 1)[::20]
for i in range(len(pts)):
    far = pts[i + 12:]
    if len(far):
        assert np.hypot(*(far - pts[i]).T).min() > 60, "track overlaps itself"

# ---------------------------------------------------------------- mesh collector
CHUNK = 90
CUTTING = True
def open_side(xs):
    """Side of the tunnel wall these points sit on, or 0 if they are over the road."""
    if not CUTTING or min(abs(x) for x in xs) < 4.5 or min(xs)*max(xs) < 0: return 0
    return 1 if xs[0] > 0 else -1
def in_bay(s, xs):
    sd = open_side(xs)
    return any(a < s < b and sd == side for a, b, side in BAYS)
def cut(s0, s1, xs):
    """Pieces of s0..s1 left after taking out the bay openings."""
    parts, sd = [(s0, s1)], open_side(xs)
    for a, b, side in BAYS:
        if sd == side:
            parts = [q for p0, p1 in parts for q in ((p0, min(p1, a)), (max(p0, b), p1)) if q[1]-q[0] > .01]
    return parts
class Bag:
    """Collects quads per material and per stretch of track, so off-screen stretches are culled."""
    def __init__(self): self.d = {}
    def quad(self, mat, s, v, uv, col):
        b = self.d.setdefault((mat, int((s - START) // CHUNK)), ([], [], [], []))
        n = len(b[0]); b[0].extend(v); b[1].append((n, n+1, n+2, n+3)); b[2].extend(uv); b[3].extend([col]*4)
B = Bag()

def strip(mat, s0, s1, a, b, col, gain=1., step=3., world_uv=False):
    """Ribbon along the track between cross-section points a and b."""
    for p0, p1 in cut(s0, s1, (a[0], b[0])): ribbon(mat, p0, p1, a, b, col, gain, step, world_uv)
def ribbon(mat, s0, s1, a, b, col, gain, step, world_uv):
    n = max(1, math.ceil((s1 - s0) / step))
    w = math.dist(a, b)
    for i in range(n):
        p, q = s0 + (s1-s0)*i/n, s0 + (s1-s0)*(i+1)/n
        uv = [(p, 0), (q, 0), (q, w), (p, w)] if world_uv else [(p, gain), (q, gain), (q, gain), (p, gain)]
        B.quad(mat, p, [P(p, *a), P(q, *a), P(q, *b), P(p, *b)], uv, col)

def tube(s0, s1, x, z, r, col, gain=1., step=3.):
    for a, b in (((x-r, z), (x, z+r)), ((x, z+r), (x+r, z)), ((x+r, z), (x, z-r)), ((x, z-r), (x-r, z))):
        strip("glow", s0, s1, a, b, col, gain, step)

def bar(mat, s, p, q, ds, w, col, gain=1.):
    """Thin box between cross-section points p and q at distance s."""
    if in_bay(s, (p[0], q[0])): return
    dx, dz = q[0]-p[0], q[1]-p[1]; L = math.hypot(dx, dz) or 1
    nx, nz = -dz/L*w/2, dx/L*w/2
    c = [(p[0]-nx, p[1]-nz), (q[0]-nx, q[1]-nz), (q[0]+nx, q[1]+nz), (p[0]+nx, p[1]+nz)]
    f, k = [P(s-ds/2, *a) for a in c], [P(s+ds/2, *a) for a in c]
    uv = [(s, gain)]*4
    B.quad(mat, s, f, uv, col); B.quad(mat, s, k, uv, col)
    for i in range(4):
        j = (i+1) % 4
        B.quad(mat, s, [f[i], f[j], k[j], k[i]], uv, col)

def arch(s, prof, ds, w, col, gain=1., mat="glow"):
    for a, b in zip(prof, prof[1:]): bar(mat, s, a, b, ds, w, col, gain)

def dim(c, k): return tuple(v * k for v in c)

HEX = [(-6.9, 0), (-8.8, 3.3), (-4.8, 7.7), (4.8, 7.7), (8.8, 3.3), (6.9, 0)]
def grow(prof, k): return [(x * k, z * k) for x, z in prof]

# ---------------------------------------------------------------- road and lines everywhere
strip("road", START, END, (-7, 0), (7, 0), (1, 1, 1), step=3, world_uv=True)
for x in (-6.2, 6.2): tube(START, END, x, .06, .055, PINK, 1.)
for x in (-6.75, 6.75): tube(START, END, x, .32, .035, BLUE, .8)
for x in (-3.4, 3.4): strip("flow", START, END, (x-.045, .02), (x+.045, .02), dim(PINK, .8), .5)
for s in np.arange(START, END, 14): strip("glow", s, s+5, (-.05, .02), (.05, .02), dim(VIOLET, .7), .45)

# ---------------------------------------------------------------- 1. start corridor (dark, mirrored light bars)
a, b = CORRIDOR
strip("tiles", a, b, (-7.6, 7.2), (7.6, 7.2), (.75, .16, .8), world_uv=True)
for sgn in (-1, 1):
    strip("tiles", a, b, (sgn*9.6, 0), (sgn*9.6, 7.2), (.16, .12, .5), world_uv=True)
    strip("tiles", a, b, (sgn*7.6, 7.2), (sgn*9.6, 6.2), (.5, .12, .7), world_uv=True)
    tube(a, b, sgn*7.6, 7.1, .03, dim(VIOLET, .8), .5)
slats = []
for s in np.arange(a, b, .8):
    zone = math.sin(s * .16) * .5 + .5
    slats.append((s, random.uniform(7.7, 9.3), random.uniform(3.2, 6.8), dim(BLUE if zone > .5 else PINK, random.choice((.05, .09, .16, .32))), .5))
for i, s in enumerate(np.arange(a+4, b, 13)):
    slats.append((s, 7.7, 5.6, BLUE if i % 2 else PINK, 1.35))
    slats.append((s+1.1, 8.0, 4.4, dim(BLUE if i % 2 else PINK, .55), .8))
for s, x, h, col, g in slats:
    for sgn in (-1, 1): bar("glow", s, (sgn*x, .5), (sgn*x, h), .09, .09, col, g)
for s in np.arange(a+9, b, 26):
    for sgn in (-1, 1):
        strip("glow", s, s+1.6, (sgn*7.15, .1), (sgn*7.5, .3), EMBER, 1.1)
        strip("glow", s+8, s+9.4, (sgn*6.6, 6.95), (sgn*7.2, 7.05), EMBER, .7)

# start gantry with five lamps that go out when the visitor sets off
G = 19
bar("solid", G, (-7.4, 5.55), (7.4, 5.55), .5, .9, (.03, .02, .06))
for sgn in (-1, 1): bar("solid", G, (sgn*7.2, 0), (sgn*7.2, 5.6), .4, .4, (.03, .02, .06))
bar("glow", G-.3, (-7.4, 6.02), (7.4, 6.02), .05, .05, BLUE, .8)
for i in range(5):
    x = (i-2)*1.25
    n = 14
    for k in range(n):
        t, u = 2*math.pi*k/n, 2*math.pi*(k+1)/n
        c = P(G-.3, x, 5.55)
        B.quad(f"lamp{i}", G, [c, P(G-.3, x+.34*math.cos(t), 5.55+.34*math.sin(t)), P(G-.3, x+.34*math.cos(u), 5.55+.34*math.sin(u)), c], [(0, 1)]*4, EMBER)

# ---------------------------------------------------------------- 2 and 4. open circuit
centre = np.stack([PX, PY], 1)[::4]
def clear(s, x, gap):
    p = P(s, x); return np.hypot(centre[:, 0]-p[0], centre[:, 1]-p[1]).min() > gap
def open_circuit(a, b):
    for sgn in (-1, 1):
        lo, hi = sorted((sgn*7, sgn*70))
        strip("road", a, b, (lo, -.03), (hi, -.03), (.45, .45, .7), step=4, world_uv=True)
        strip("solid", a, b, (sgn*7.6, 0), (sgn*7.9, 1.0), (.02, .015, .05))
        tube(a, b, sgn*7.9, 1.05, .04, PINK if sgn < 0 else BLUE, .9)
    for s in np.arange(a+3, b, 9):
        for sgn in (-1, 1):
            i = round(s/9)
            col = (PINK, BLUE, VIOLET)[i % 3]
            h = 4.5 + 3.5*abs(math.sin(s*.05))
            bar("glow", s, (sgn*10.5, .2), (sgn*10.5, h), .1, .1, col, 1.05)
            bar("glow", s+.7, (sgn*10.9, .2), (sgn*10.9, h*.7), .06, .06, dim(col, .4), .6)
    for _ in range(int((b-a)*2.2)):
        s, x = random.uniform(a, b), random.choice((-1, 1))*(13 + 52*random.random()**1.4)
        if clear(s, x, 12):
            z = random.uniform(0, 3)
            bar("glow", s, (x, z), (x, z + random.uniform(2, 17)), .12, .12, dim(random.choice((BLUE, BLUE, VIOLET, PINK)), random.uniform(.06, .4)), .5)
    # corner boards on the outside of each bend, pointing into the turn
    s = a
    while s < b:
        k = at(s, K)
        if abs(k) > 1/260:
            out, d = (-1 if k > 0 else 1), (1 if k > 0 else -1)
            for j in range(3):
                x0 = out*8.9 + d*(j-1)*.55
                bar("glow", s, (x0-d*.28, 1.3), (x0+d*.12, 1.85), .06, .11, EMBER, 1.15)
                bar("glow", s, (x0+d*.12, 1.85), (x0-d*.28, 2.4), .06, .11, EMBER, 1.15)
            s += 7
        else: s += 2
    # kerbs on the inside
    for s in np.arange(a, b, 2):
        k = at(s, K)
        if abs(k) > 1/260:
            x = 5.4 if k > 0 else -5.4
            strip("glow", s, s+1, (x-.35, .025), (x+.35, .025), dim(EMBER, .8), .5)
open_circuit(135, 330)
open_circuit(1050, 1345)

# ---------------------------------------------------------------- 3. project tunnel (hexagonal, circuit traces)
def tunnel(a, b, tint):
    for i in range(1, 5): strip("tiles", a, b, HEX[i-1] if i < 3 else HEX[i], HEX[i] if i < 3 else HEX[i+1], tint, world_uv=True)
    strip("tiles", a, b, HEX[2], HEX[3], (tint[0]*1.7, tint[1], tint[2]*1.2), world_uv=True)
a, b = TUNNEL
tunnel(a, b, (.17, .10, .42))
for i, s in enumerate(np.arange(a, b, 11.5)):
    arch(s, grow(HEX, .985), .16, .07, (BLUE, VIOLET, PINK)[i % 3], .75)
for k in STOPS:
    if k[0] == "p":
        for j, off in enumerate((80, 82, 84)):
            arch(STOPS[k]+off, grow(HEX, .97-.015*j), .3, .16, WHITE if j == 1 else PINK, 1.2)
arch(a, grow(HEX, 1.0), .5, .3, PINK, 1.3); arch(b, grow(HEX, 1.0), .5, .3, BLUE, 1.3)
# long broken light lines on the edges of the hexagon
for x, z, col in ((8.65, 3.3, BLUE), (4.72, 7.55, PINK), (7.6, 1.5, VIOLET)):
    s = a
    while s < b:
        L = random.uniform(8, 34)
        for sgn in (-1, 1): tube(s, min(s+L, b), sgn*x, z, .05, col, 1.)
        s += L + random.uniform(3, 12)
# circuit traces: runs with 45 degree jogs on the two wall faces
def face(v, side, lift=.06):
    """v: 0..1 lower wall, 1..2 upper wall."""
    lo = min(int(v), 1); t = v - lo
    (x0, z0), (x1, z1) = HEX[5-lo], HEX[4-lo]
    x, z = x0+(x1-x0)*t, z0+(z1-z0)*t
    return side*(x-lift), z
for _ in range(330):
    s, lo = random.uniform(a+2, b-20), random.choice((0, 1))
    v = lo + random.uniform(.12, .88)
    col, g = random.choice(((PINK, .8), (BLUE, .9), (BLUE, .7), (VIOLET, .7))), random.uniform(.35, 1)
    col = col[0]
    w = .011 if lo else .016
    for _ in range(random.randint(3, 7)):
        L = random.uniform(1.5, 7)
        for side in (-1, 1): strip("flow", s, s+L, face(v-w/2, side), face(v+w/2, side), col, g, step=2.5)
        s += L
        nv = min(lo+.92, max(lo+.08, v + random.choice((-1, 1))*random.uniform(.08, .3)))
        ds = abs(nv-v)*4.4
        for side in (-1, 1):
            if in_bay(s, (side*8,)) or in_bay(s+ds, (side*8,)): continue
            p = [P(s-.05, *face(v, side)), P(s+.05, *face(v, side)), P(s+ds+.05, *face(nv, side)), P(s+ds-.05, *face(nv, side))]
            B.quad("flow", s, p, [(s, g), (s, g), (s+ds, g), (s+ds, g)], col)
        s += ds; v = nv
        if s > b-8: break

# ---------------------------------------------------------------- pit bays
def smoother(t):
    t = min(1, max(0, t)); return t*t*t*(t*(6*t-15)+10)
def pit_x(k, s, leaving):
    """How far across the track the car is on its way in or out of the bay."""
    d = s - STOPS[k]
    w = 1-smoother((d-PIT_PARK-2)/(PIT_REJOIN-PIT_PARK-2)) if leaving else smoother((d-6)/(PIT_PARK-8))
    return w
CUTTING = False
for k, sd in PIT_SIDE.items():
    a, b, sc = STOPS[k]+PIT_IN, STOPS[k]+PIT_OUT, STOPS[k]+PIT_PARK
    pt = lambda x, z: (sd*x, z)
    strip("road", a, b, pt(7, 0), pt(PIT_WALL, 0), (1, 1, 1), world_uv=True)
    strip("tiles", a, b, pt(PIT_WALL, 0), pt(PIT_WALL, 9), (.16, .10, .42), world_uv=True)
    strip("tiles", a, b, pt(4.8, 7.7), pt(PIT_WALL, 9), (.26, .10, .46), world_uv=True)
    for s in (a, b):
        for q in ([(6.9, 0), (PIT_WALL, 0), (PIT_WALL, 9), (8.8, 3.3)], [(8.8, 3.3), (PIT_WALL, 9), (4.8, 7.7), (4.8, 7.7)]):
            B.quad("solid", s, [P(s, *pt(*c)) for c in q], [(s, 1)]*4, (.03, .02, .07))
        for c, d in zip(HEX[3:], HEX[4:]): bar("glow", s, pt(*c), pt(*d), .3, .16, EMBER, .9)
    strip("glow", a, b, pt(4.8, 7.6), pt(4.95, 7.75), EMBER, .8)
    tube(a, b, sd*(PIT_WALL-.2), .12, .05, BLUE, .8)
    for i, s in enumerate(np.arange(a+1.5, b, 2.6)):
        if abs(s-sc) > 5.6: bar("glow", s, pt(PIT_WALL-.15, .5), pt(PIT_WALL-.15, 4.2+3.6*abs(math.sin(i*1.3))), .1, .1, (BLUE, PINK, VIOLET)[i % 3], .8)
    for z in (2.08, 7.72): tube(sc-4.5, sc+4.5, sd*(PIT_WALL-.2), z, .05, PINK, 1.)
    for e in (-4.5, 4.5): bar("glow", sc+e, pt(PIT_WALL-.2, 2.08), pt(PIT_WALL-.2, 7.72), .1, .1, PINK, 1.)
    x = sd*(PIT_WALL-.22)
    B.quad(f"screen_{k}", sc, [P(sc-4.35, x, 2.2), P(sc+4.35, x, 2.2), P(sc+4.35, x, 7.6), P(sc-4.35, x, 7.6)], [(0, 1), (1, 1), (1, 0), (0, 0)], VIOLET)
    # painted box where the car stops, and a lit line leading in
    for e in (-1.55, 1.55): strip("glow", sc-3.1, sc+3.1, pt(PIT_X+e-.05, .03), pt(PIT_X+e+.05, .03), EMBER, .7)
    for e in (-3.1, 3.1): strip("glow", sc+e-.05, sc+e+.05, pt(PIT_X-1.6, .03), pt(PIT_X+1.6, .03), EMBER, .7)
    for leaving, s0, s1 in ((False, STOPS[k]+8, sc-4), (True, sc+4, STOPS[k]+PIT_REJOIN-6)):
        for s in np.arange(s0, s1, 1.):
            q = [(s+j, sd*PIT_X*pit_x(k, s+j, leaving)) for j in (0, 1)]
            B.quad("flow", s, [P(q[0][0], q[0][1]-.05, .035), P(q[0][0], q[0][1]+.05, .035), P(q[1][0], q[1][1]+.05, .035), P(q[1][0], q[1][1]-.05, .035)],
                   [(s, .6), (s, .6), (s+1, .6), (s+1, .6)], EMBER)
CUTTING = True

# ---------------------------------------------------------------- 5. final straight and finish gate
a, b = FINAL
tunnel(a, b, (.12, .10, .36))
s, i = a, 0
while s < b:
    arch(s, grow(HEX, .985), .2, .09, BLUE if i % 2 else PINK, 1.); i += 1
    s += max(5, 15 - (s-a)*.07)
arch(FINISH, grow(HEX, .95), .5, .34, WHITE, 1.5)
for i in range(24):
    for j in range(4):
        if (i+j) % 2 == 0:
            strip("glow", FINISH-6+j*.6, FINISH-6+(j+1)*.6, (-6+i*.5, .03), (-5.5+i*.5, .03), WHITE, .55)

# ---------------------------------------------------------------- write meshes
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
mats = {}
def material(name):
    if name not in mats:
        m = mats[name] = bpy.data.materials.new(name)
        m.use_nodes = True
        n, l = m.node_tree.nodes, m.node_tree.links
        n.clear()
        out, em, vc = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeEmission"), n.new("ShaderNodeVertexColor")
        vc.layer_name = "Color"
        em.inputs["Strength"].default_value = {"glow": 5, "flow": 4, "tiles": .02, "road": .01, "solid": .3, "carbody": .3}.get(name, 6)
        l.new(vc.outputs["Color"], em.inputs["Color"]); l.new(em.outputs[0], out.inputs["Surface"])
        m.use_backface_culling = False
    return mats[name]
def make(name, mat, verts, faces, uvs, cols, parent=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    order = [i for f in faces for i in f]
    uv = me.uv_layers.new(name="UVMap"); uv.data.foreach_set("uv", [float(c) for i in order for c in uvs[i]])
    ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    ca.data.foreach_set("color", [float(c) for i in order for c in (*cols[i], 1)])
    me.color_attributes.active_color = ca
    me.materials.append(material(mat))
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    if parent: o.parent = parent
    return o
for (mat, c), (v, f, uv, col) in sorted(B.d.items()): make(f"{mat}_{c:02d}", mat, v, f, uv, col)

# ---------------------------------------------------------------- car (+Y forward)
car = bpy.data.objects.new("car", None); scene.collection.objects.link(car)
#         y     bottom  sill        shoulder      deck         centre height
RIBS = [(-2.32, .72, (.92, .34), (.96, .80), (.70, .88), .86),
        (-1.55, .84, (1.02, .30), (1.03, .84), (.66, .93), .95),
        (-.70, .84, (.97, .28), (.95, .72), (.56, 1.07), 1.11),
        (.20, .84, (.95, .28), (.92, .65), (.52, 1.05), 1.09),
        (1.05, .84, (1.0, .28), (.99, .70), (.55, .74), .74),
        (1.75, .80, (.98, .26), (.94, .56), (.5, .53), .52),
        (2.42, .55, (.80, .20), (.74, .34), (.4, .33), .32)]
def ring(r):
    y, b, sl, sh, d, c = r
    half = [(b, .15), sl, sh, d]
    return [(x, y, z) for x, z in half] + [(0, y, c)] + [(-x, y, z) for x, z in reversed(half)]
V, F, UV, C = [], [], [], []
def add(q, col, gain=1.):
    n = len(V); V.extend(q); F.append(tuple(range(n, n+len(q)))); UV.extend([(0, gain)]*len(q)); C.extend([col]*len(q))
rings = [ring(r) for r in RIBS]
for r0, r1 in zip(rings, rings[1:]):
    for i in range(9):
        j = (i+1) % 9
        cabin = r0[0][1] in (-.70, .20) and i in (2, 3, 4, 5)
        add([r0[i], r0[j], r1[j], r1[i]], (.0, .0, .0) if cabin else (.05, .04, .09))
add(rings[0][::-1], (.02, .015, .04)); add(rings[-1], (.05, .04, .09))
def box(c, d, col, gain=1.):
    x, y, z = c; a, b, e = (v/2 for v in d)
    p = [(x+i*a, y+j*b, z+k*e) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)]
    for f in ((0,1,3,2), (4,6,7,5), (0,4,5,1), (2,3,7,6), (0,2,6,4), (1,5,7,3)): add([p[i] for i in f], col, gain)
box((0, -2.15, 1.20), (1.92, .42, .035), (.05, .04, .09))
for sgn in (-1, 1):
    box((sgn*.95, -2.15, 1.13), (.03, .46, .24), (.05, .04, .09)); box((sgn*.5, -2.0, 1.03), (.04, .16, .32), (.05, .04, .09))
for x in (-.5, -.25, 0, .25, .5): box((x, -2.3, .22), (.03, .3, .2), (.05, .04, .09))
for sgn in (-1, 1):
    for y in (-1.45, 1.42):
        n = 20; x0, x1 = sgn*.80, sgn*1.045
        for k in range(n):
            t, u = 2*math.pi*k/n, 2*math.pi*(k+1)/n
            f = lambda x, r, w: (x, y+r*math.cos(w), .36+r*math.sin(w))
            add([f(x0, .36, t), f(x1, .36, t), f(x1, .36, u), f(x0, .36, u)], (.015, .015, .02))
            add([(x1, y, .36), f(x1, .36, t), f(x1, .36, u)], (.01, .01, .015))
make("car_body", "carbody", V, F, UV, C, car)
V, F, UV, C = [], [], [], []
for sgn in (-1, 1):                                                   # shoulder light lines
    e = [(sgn*(r[3][0]+.012), r[0], r[3][1]) for r in RIBS]
    for p, q in zip(e, e[1:]):
        add([p, q, (q[0], q[1], q[2]+.028), (p[0], p[1], p[2]+.028)], BLUE, .9)
        add([p, q, (q[0]-sgn*.03, q[1], q[2]+.02), (p[0]-sgn*.03, p[1], p[2]+.02)], BLUE, .9)
    for y in (-1.45, 1.42):                                           # wheel rings
        for k in range(28):
            t, u = 2*math.pi*k/28, 2*math.pi*(k+1)/28
            g = lambda r, w: (sgn*1.052, y+r*math.cos(w), .36+r*math.sin(w))
            add([g(.25, t), g(.28, t), g(.28, u), g(.25, u)], PINK, .9)
    box((sgn*.84, -2.345, .58), (.05, .03, .26), EMBER, 1.5)
box((0, -2.345, .72), (1.72, .03, .045), EMBER, 1.6)
box((0, -2.37, 1.205), (1.9, .015, .02), PINK, .9)
make("car_light", "carglow", V, F, UV, C, car)

# ---------------------------------------------------------------- playable lap: skill token and barrier, placed by the site
V, F, UV, C = [], [], [], []
def hexagon(r, y): return [(r*math.sin(math.pi*k/3), y, 1.25+r*math.cos(math.pi*k/3)) for k in range(6)]
for r0, r1, col in ((.98, .84, BLUE), (.62, .50, PINK)):
    fo, fi, bo, bi = hexagon(r0, -.09), hexagon(r1, -.09), hexagon(r0, .09), hexagon(r1, .09)
    for i in range(6):
        j = (i+1) % 6
        for q in ([fo[i], fo[j], fi[j], fi[i]], [bo[i], bo[j], bi[j], bi[i]], [fo[i], fo[j], bo[j], bo[i]], [fi[i], fi[j], bi[j], bi[i]]): add(q, col, 1.1)
make("token", "item", V, F, UV, C)
V, F, UV, C = [], [], [], []
box((0, 0, .5), (3.0, .3, .75), (.05, .02, .04), .5)
for x in (-1.2, -.4, .4, 1.2):
    for y in (-.17, .17):
        add([(x-.24, y, .2), (x-.04, y, .2), (x+.24, y, .8), (x+.04, y, .8)], EMBER, 1.3)
box((0, 0, .92), (3.0, .1, .05), EMBER, 1.3)
make("barrier", "item", V, F, UV, C)
LAP_FROM, LAP_TO, SKILL_COUNT = -14, 1570, 20
lanes, lane = (-4., 0., 4.), 1
tokens, barriers = [], []
for n in range(SKILL_COUNT):
    lane = random.choice([i for i in range(3) if i != lane]) if random.random() < .8 else lane
    s = 112 + n*66
    tokens.append([s, lanes[lane]])
    if n % 2 and n < SKILL_COUNT-1: barriers.append([s+33, random.choice(lanes)])

# ---------------------------------------------------------------- motion: car takes the racing line, camera follows late
kn = K / max(abs(K))
LINE = smooth(kn, 22) * 2.4                              # drift to the inside of each bend
CAMX = smooth(kn, 34) * 1.1 - smooth(kn, 12) * .9        # camera swings a little wide
LOOK = smooth(HEAD, 16)
ROLL = smooth(kn, 16)
cam_d = bpy.data.cameras.new("cam"); cam_d.lens_unit = "FOV"; cam_d.angle = math.radians(75); cam_d.clip_end = 400
cam = bpy.data.objects.new("cam", cam_d); scene.collection.objects.link(cam); scene.camera = cam
from mathutils import Vector, Quaternion, Matrix
scene.render.fps = 30; scene.frame_start, scene.frame_end = 0, LAST
prev = {}
def pose(s, x, dx, lean, frame, cam_mix=0., pit=None):
    """Key the car at (s, x) and the chase camera behind it, optionally blended to the pit camera."""
    base = at(s, LINE); off = x - base
    h = at(s, HEAD) + math.atan(dx)
    car.location = P(s, x)
    qc = Quaternion((0, 0, 1), -h) @ Quaternion((0, 1, 0), -.055*at(s, ROLL) - lean)
    eye, tgt = Vector(P(s-10.5, at(s, CAMX)+off*.55, 2.9)), Vector(P(s+15, base_ahead(s)+off*.8, 2.05))
    qv = (tgt-eye).to_track_quat("-Z", "Y") @ Quaternion((0, 0, 1), -.07*at(s, ROLL))
    if pit:
        eye2, tgt2 = pit
        eye = eye.lerp(eye2, cam_mix); qv = qv.slerp((tgt2-eye2).to_track_quat("-Z", "Y"), cam_mix)
    cam.location = eye
    for o, q in ((car, qc), (cam, qv)):
        if o.name in prev and prev[o.name].dot(q) < 0: q.negate()
        prev[o.name] = q.copy()
        o.rotation_mode = "QUATERNION"; o.rotation_quaternion = q
        o.keyframe_insert("location", frame=frame); o.keyframe_insert("rotation_quaternion", frame=frame)
def base_ahead(s): return at(s, LINE)*.35
for f in range(LAST + 1):
    pose(f, at(f, LINE), (at(f+1, LINE) - at(f-1, LINE))/2, 0, f)

# Pit stops sit after the lap on the same timeline, at 60 frames a second: pull in, then drive out.
PIT0, BLOCK, IN, OUT0, OUT1 = 1500, 480, 200, 210, 430
PITS = {}
for n, (k, sd) in enumerate(PIT_SIDE.items()):
    f0, stop, sc = PIT0 + n*BLOCK, STOPS[k], STOPS[k]+PIT_PARK
    shot = (Vector(P(sc, sd*PIT_CAM, 3.1)), Vector(P(sc, sd*PIT_WALL, 3.1)))
    for leaving, g0, g1 in ((False, 0, IN), (True, OUT0, OUT1)):
        def x_at(s): 
            w = pit_x(k, s, leaving); return at(s, LINE)*(1-w) + sd*PIT_X*w
        for g in range(g0, g1+1):
            t = (g-g0)/(g1-g0)
            s = sc + (PIT_REJOIN-PIT_PARK)*(.55*t*t + .45*smoother(t)) if leaving else stop + PIT_PARK*smoother(t**.82)
            dx = x_at(s+.5) - x_at(s-.5)
            lean = max(-.07, min(.07, (x_at(s+2)-2*x_at(s)+x_at(s-2))*.12)) * (math.sin(math.pi*t))
            mix = 1-smoother(t/.72) if leaving else smoother((t-.28)/.72)
            pose(s, x_at(s), dx, lean, f0+g, mix, shot)
    PITS[k] = {"from": f0, "parked": f0+IN, "out": f0+OUT0, "end": f0+OUT1, "rejoin": stop+PIT_REJOIN, "park": sc}
scene.frame_end = PIT0 + len(PITS)*BLOCK
for name, f in STOPS.items(): scene.timeline_markers.new(name, frame=f)

T1 = time.time()
os.makedirs(os.path.join(ROOT, "assets"), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "track.blend"), compress=True)
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, "assets", "track.glb"), export_format="GLB",
    export_yup=True, export_cameras=True, export_animations=True, export_animation_mode="SCENE",
    export_force_sampling=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False,
    export_normals=False, export_tangents=False, export_materials="EXPORT")
json.dump({"fps": 30, "last": LAST, "stops": STOPS, "pits": PITS}, open(os.path.join(ROOT, "assets", "stops.json"), "w"), indent=1)
json.dump({"from": LAP_FROM, "finish": FINISH, "tokens": tokens, "barriers": barriers,
           "road": [[round(at(s, PX), 3), round(at(s, PY), 3), round(at(s, HEAD), 5)] for s in range(LAP_FROM, LAP_TO+1, 2)]},
          open(os.path.join(ROOT, "assets", "lap.json"), "w"), separators=(",", ":"))
# The browser unpacks this itself, so visitors download about a fifth of the size.
import gzip
raw = open(os.path.join(ROOT, "assets", "track.glb"), "rb").read()
open(os.path.join(ROOT, "assets", "track.glb.gz"), "wb").write(gzip.compress(raw, 9, mtime=0))
print("SECONDS build", round(T1-T0), "save and export", round(time.time()-T1))
print("QUADS", sum(len(v[1]) for v in B.d.values()), "MESHES", len(B.d))
