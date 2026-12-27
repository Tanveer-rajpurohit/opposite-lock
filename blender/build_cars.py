"""Builds the four rally cars of Opposite Lock and one wheel for each, one packed file per car.

Run:  blender -b --factory-startup -P blender/build_cars.py -- <repo_root> [--preview] [--only=hatch]

Written in the game's axes: x left, y up, z forward, metres, ground at y = 0, halfway between
the axles roughly at z = 0. V() turns that into Blender axes, and pack() turns it back.
Vertex colour: red is the material number / 16, green is baked shade, blue is a free random value.
Every design is original; none copies a real maker's car.
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
ROOT = Path(args[0]).resolve()
PREVIEW = "--preview" in args
ONLY = next((a.split("=")[1] for a in args if a.startswith("--only=")), None)
OUT = ROOT / "src" / "car" / "models"

PAINT, TRIM, GLASS, RED, WHITE, AMBER, METAL, TYRE, RIM, DECAL, DARK, FLAP, DISC, SEAL, SECOND = range(15)
FRONT, REAR, TRACK, WHEEL_R = 1.27, -1.23, .78, .33


def V(x, y, z):
    return Vector((x, -z, y))


def lerp(a, b, t):
    return a + (b - a) * t


def mix(p, q, t):
    return tuple(lerp(a, b, t) for a, b in zip(p, q))


def curve(points):
    """Smooth curve through (z, value) points that never overshoots them."""
    pts = sorted(points)
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    n = len(xs)
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]) for i in range(1, n - 1)] + [d[-1]]

    def f(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        i = next(k for k in range(n - 1) if x <= xs[k + 1])
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h * m[i]
                + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h * m[i + 1])
    return f


PARTS = []


def mesh(verts, faces, mat, uvs=None, angle=35, flip=False):
    """verts in game axes; mat is a number or one per face."""
    me = bpy.data.meshes.new("part")
    me.from_pydata([V(*v) for v in verts], [], [f[::-1] for f in faces] if flip else faces)
    uv = me.uv_layers.new(name="UVMap")
    col = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for k, poly in enumerate(me.polygons):
        poly.use_smooth = True
        m = mat[k] if isinstance(mat, list) else mat
        for li in poly.loop_indices:
            col.data[li].color = (m / 16, 1, 0, 1)
            if uvs:
                uv.data[li].uv = uvs[me.loops[li].vertex_index]
    me.set_sharp_from_angle(angle=math.radians(angle))
    o = bpy.data.objects.new("part", me)
    bpy.context.scene.collection.objects.link(o)
    PARTS.append(o)
    return o


def grid(f, us, vs, mat, uvs=None, keep=None, angle=35, flip=False, both=False):
    """Sheet from f(u, v). keep(u, v) drops faces."""
    verts = [f(u, v) for v in vs for u in us]
    uv = [uvs(u, v) for v in vs for u in us] if uvs else None
    n = len(us)
    faces = []
    for j in range(len(vs) - 1):
        for i in range(n - 1):
            if keep and not keep((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2):
                continue
            faces.append((j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i))
    o = mesh(verts, faces, mat, uv, angle, flip)
    if both:
        mesh([(-x, y, z) for x, y, z in verts], faces, mat, uv, angle, not flip)
    return o


def span(a, b, n):
    return [lerp(a, b, i / n) for i in range(n + 1)]


def rbox(c, h, r, mat, turn=(0, 0, 0), both=False, seg=2):
    """Rounded box: centre, half sizes, edge radius, optional tilt in degrees about x, y, z."""
    for sx in ((1, -1) if both else (1,)):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=2)
        for v in bm.verts:
            v.co = Vector((v.co.x * h[0], v.co.y * h[1], v.co.z * h[2]))
        if r > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, profile=.5, affect="EDGES")
        from mathutils import Euler
        e = Euler([math.radians(a) for a in turn]).to_matrix()
        vs = [e @ v.co for v in bm.verts]
        bm.verts.index_update()
        fs = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        # Game axes are right-handed, as is Blender's cube, so faces keep their direction.
        mesh([(sx * (c[0] + v.x), c[1] + v.y, c[2] + v.z) for v in vs], fs, mat, angle=30, flip=sx < 0)


def sweep(path, prof, mat, both=False, caps=True, angle=35, scale=None):
    """Pulls a closed profile (out, up) along a path; out is to the right-hand side of travel, level."""
    n, m = len(path), len(prof)
    verts = []
    for i, p in enumerate(path):
        a, b = path[max(0, i - 1)], path[min(n - 1, i + 1)]
        d = Vector((b[0] - a[0], b[1] - a[1], b[2] - a[2])).normalized()
        out = Vector((-d.z, 0, d.x))
        out = out.normalized() if out.length > 1e-4 else Vector((1, 0, 0))
        up = d.cross(out) * -1
        if up.y < 0:
            up = -up
        k = scale[i] if scale else 1
        # Keep the width true round corners.
        if 0 < i < n - 1:
            d0 = Vector([p[q] - a[q] for q in range(3)]).normalized()
            c = max(.5, d0.dot(d))
        else:
            c = 1
        for o, u in prof:
            q = Vector(p) + out * (o * k / c) + up * (u * k)
            verts.append(tuple(q))
    faces = []
    for i in range(n - 1):
        for j in range(m):
            k = (j + 1) % m
            faces.append((i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j))
    if caps:
        faces.append(tuple(range(m))[::-1])
        faces.append(tuple((n - 1) * m + j for j in range(m)))
    o = mesh(verts, faces, mat, angle=angle)
    fix(o)
    if both:
        o = mesh([(-x, y, z) for x, y, z in verts], faces, mat, angle=angle)
        fix(o)


def fix(o):
    """Make every face look outwards."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()


def tube(path, r, mat, sides=8, both=False):
    prof = [(math.cos(a / sides * math.tau) * r, math.sin(a / sides * math.tau) * r) for a in range(sides)]
    sweep(path, prof, mat, both)


def revolve(prof, mat, n=40, axis=(0, 0, 0), angle=30):
    """prof: (radius, x) pairs spun round the x axis."""
    m = len(prof)
    verts = [(axis[0] + x, axis[1] + r * math.cos(a), axis[2] + r * math.sin(a))
             for a in (k / n * math.tau for k in range(n)) for r, x in prof]
    faces = [(k * m + j, k * m + j + 1, ((k + 1) % n) * m + j + 1, ((k + 1) % n) * m + j) for k in range(n) for j in range(m - 1)]
    return mesh(verts, faces, mat, angle=angle)


class Body:
    """Lower shell: a section (sill, side, shoulder, deck) carried from tail to nose."""

    def __init__(s, c):
        s.c = c
        s.top, s.wide, s.sill = curve(c["top"]), curve(c["wide"]), curve(c["sill"])
        s.z0, s.z1 = c["z0"], c["z1"]
        s.belt = c.get("crease", .62)
        # Section stations 0..1: 0 under the sill, .55 at the shoulder, 1 at the middle of the deck
        s.vs = [0, .03, .06, .1] + span(.14, .5, 14)[0:] + span(.52, .62, 6) + span(.66, 1, 7)

    def half(s, z):
        w = s.wide(z)
        r = s.c.get("round", .16)
        for end, sign in ((s.z1, 1), (s.z0, -1)):
            d = r - (end - z) * sign
            if d > 0:
                w -= r * .8 * (1 - math.sqrt(max(0, 1 - (d / r) ** 2)))
        return w

    def at(s, z, v):
        w, y1, y0 = s.half(z), s.top(z), s.sill(z)
        crown = s.c.get("crown", .025)
        rad = s.c.get("shoulder", .06)
        if v < .1:
            t = v / .1
            return (w - .07 * (1 - t) ** 1.6, y0 + .055 * t, z)
        if v <= .5:
            t = (v - .1) / .4
            y = lerp(y0 + .055, y1 - rad, t)
            # Fullest at the crease, leaning in above it and tucked under below
            k = (y - s.belt)
            x = w - (k * k * .22 if k > 0 else k * k * .13) - .008 * max(0, min(1, k / .012))
            return (x, y, z)
        top = s.at(z, .5)
        if v <= .62:
            a = (v - .5) / .12 * math.pi / 2
            return (top[0] - rad * (1 - math.cos(a)), y1 - rad + rad * math.sin(a), z)
        t = (v - .62) / .38
        x = (top[0] - rad) * (1 - t)
        return (x, y1 + crown * (1 - (1 - t) ** 2), z)

    def cap(s, z, u, v):
        """Point on the flat nose or tail; u runs -1 to 1 across."""
        x, y, _ = s.at(z, v)
        t = max(0, min(1, (v - .44) / .18))
        out = .03 * (1 if z > 0 else -1) * (1 - t * t)
        crown = s.c.get("crown", .025) * (1 - abs(u)) * (2 - (1 - abs(u))) * (1 if v > .61 else 0)
        return (x * u, y + crown, z + out * (1 - u * u))

    def cap_z(s, z, x, y):
        """How far out the nose or tail stands at x, y"""
        v = s.side_v(z, y)
        return s.cap(z, x / s.at(z, v)[0], v)[2]

    def cap_line(s, z, path, r=.0035, mat=DARK):
        """A gap drawn across the nose or tail through (x, y) points."""
        pts = []
        for (x0, y0), (x1, y1) in zip(path, path[1:]):
            pts += [(lerp(x0, x1, k / 8), lerp(y0, y1, k / 8)) for k in range(8)]
        pts.append(path[-1])
        tube([(x, y, s.cap_z(z, x, y)) for x, y in pts], r, mat, 6)

    def normal(s, z, v):
        e = .004
        a, b = Vector(s.at(z + e, v)), Vector(s.at(z - e, v))
        c, d = Vector(s.at(z, min(1, v + e))), Vector(s.at(z, max(0, v - e)))
        n = (a - b).cross(c - d)
        if n.length < 1e-9:
            return Vector((0, 1, 0))
        n.normalize()
        return n if n.x + n.y > 0 else -n

    def side_v(s, z, y):
        """Station on the side at height y"""
        y1, y0 = s.top(z) - s.c.get("shoulder", .06), s.sill(z) + .055
        return .1 + .4 * max(0, min(1, (y - y0) / (y1 - y0)))

    def build(s):
        n = 96
        zs = sorted({round(z, 4) for z in span(s.z0, s.z1, n)}
                    | {s.z0 + d for d in (.004, .012, .025, .045, .07, .1)}
                    | {s.z1 - d for d in (.004, .012, .025, .045, .07, .1)})

        def keep(z, v):
            x, y, _ = s.at(z, v)
            if v > .52:
                return True
            return all(math.hypot(z - a, y - WHEEL_R) > .392 for a in (FRONT, REAR))
        grid(s.at, zs, s.vs, PAINT, keep=keep, both=True, angle=28)
        for z in (s.z0, s.z1):
            # Flat ends, a shallow dome so light rolls across them
            grid(lambda u, v, z=z: s.cap(z, u, v), span(-1, 1, 20), [v for v in s.vs if v <= .62], PAINT, flip=z > 0, angle=28)
        # Floor and wheel wells
        grid(lambda x, z: (x * (s.half(z) - .06), s.sill(z) + .01, z), [-1, 1], span(s.z0 + .02, s.z1 - .02, 24), DARK,
             keep=lambda x, z: all(abs(z - a) > .4 for a in (FRONT, REAR)))
        for a in (FRONT, REAR):
            f = lambda t, x, a=a: (x, WHEEL_R + .4 * math.sin(t), a + .4 * math.cos(t))
            for sx in (1, -1):
                grid(lambda t, x: f(t, sx * x), span(-.3, math.pi + .3, 18), [.36, .84], DARK, flip=sx > 0)
                grid(lambda t, k: (sx * .36, WHEEL_R + .4 * k * math.sin(t), a + .4 * k * math.cos(t)), span(-.3, math.pi + .3, 18), [0, 1], DARK, flip=sx < 0)

    def line(s, path, width=.007, off=.0022, mat=DARK):
        """A panel gap along (z, station) points."""
        pts = []
        for (z0, v0), (z1, v1) in zip(path, path[1:]):
            n = max(2, int(math.hypot(z1 - z0, (v1 - v0) * 1.5) / .03))
            pts += [(lerp(z0, z1, k / n), lerp(v0, v1, k / n)) for k in range(n)]
        pts.append(path[-1])
        for sx in (1, -1):
            verts = []
            for k, (z, v) in enumerate(pts):
                p = Vector(s.at(z, v))
                nn = s.normal(z, v)
                a, b = pts[max(0, k - 1)], pts[min(len(pts) - 1, k + 1)]
                d = Vector(s.at(*b)) - Vector(s.at(*a))
                r = d.cross(nn).normalized() * width / 2
                for q in (p - r + nn * off, p + r + nn * off):
                    verts.append((sx * q.x, q.y, q.z))
            o = mesh(verts, [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(len(pts) - 1)], mat)
            face_out(o)

    def decal(s, z0, z1, y0, y1, box, off=.004):
        """Flat picture laid on both flanks."""
        u0, v0, u1, v1 = box
        for sx in (1, -1):
            def f(a, b):
                z = lerp(z0, z1, a)
                p = Vector(s.at(z, s.side_v(z, lerp(y0, y1, b)))) + s.normal(z, .3) * off
                return (sx * p.x, p.y, p.z)
            o = grid(f, span(0, 1, 8), span(0, 1, 8), DECAL,
                     uvs=lambda a, b: (lerp(u0, u1, 1 - a if sx > 0 else a), lerp(v0, v1, b)))
            face_out(o)


def face_out(o):
    """Turn loose sheets so they look away from the middle of the car."""
    me = o.data
    c = Vector((0, 0, .55))
    s = sum((p.center - Vector((0, p.center.y * .6, .55))).dot(p.normal) * p.area for p in me.polygons)
    if s < 0:
        me.flip_normals()


class Cabin:
    """Greenhouse: windscreen, sides and rear carried up from the belt line to the roof."""

    def __init__(s, c):
        s.c = c

    def frame(s, t):
        a, b = s.c["base"], s.c["roof"]
        e = t ** 1.18
        zf, zr = lerp(a[0], b[0], t), lerp(a[1], b[1], t)
        w = lerp(a[2], b[2], e)
        y = lerp(a[3], b[3], t)
        return zf, zr, w, y, lerp(.12, .1, t)

    def ring(s, k, t):
        """k: 0 middle of the windscreen, 1 its edge, 2 start of the side, 3 its end, 4 edge of the rear glass, 5 its middle"""
        zf, zr, w, y, r = s.frame(t)
        bow, rbow = s.c.get("bow", .1), s.c.get("rbow", .05)
        if k <= 1:
            return ((w - r) * k, y, zf - bow * k * k)
        if k < 2:
            q = k - 1
            p0, p1, p2 = (w - r, zf - bow), (w, zf - bow - r * .35), (w, zf - bow - r * 1.4)
        elif k <= 3:
            q = k - 2
            z0, z1 = zf - bow - r * 1.4, zr + rbow + r * 1.2
            bulge = 1 + .012 * math.sin(q * math.pi)
            return (w * bulge, y, lerp(z0, z1, q))
        elif k < 4:
            q = k - 3
            p0, p1, p2 = (w, zr + rbow + r * 1.2), (w, zr + rbow + r * .3), (w - r, zr + rbow)
        else:
            q = k - 4
            return ((w - r) * (1 - q), y, zr + rbow * (1 - q) ** 2)
        x = (1 - q) ** 2 * p0[0] + 2 * q * (1 - q) * p1[0] + q * q * p2[0]
        z = (1 - q) ** 2 * p0[1] + 2 * q * (1 - q) * p1[1] + q * q * p2[1]
        return (x, y, z)

    def normal(s, k, t):
        e = .01
        a, b = Vector(s.ring(max(0, k - e), t)), Vector(s.ring(min(5, k + e), t))
        c, d = Vector(s.ring(k, t + e)), Vector(s.ring(k, t - e))
        n = (a - b).cross(c - d)
        n.normalize()
        zf, zr, *_ = s.frame(t)
        mid = Vector((0, s.ring(k, t)[1], (zf + zr) / 2))
        return n if n.dot(Vector(s.ring(k, t)) - mid) > 0 else -n

    def build(s):
        ks = span(0, 1, 8) + span(1, 2, 6)[1:] + span(2, 3, 14)[1:] + span(3, 4, 6)[1:] + span(4, 5, 8)[1:]
        grid(s.ring, ks, span(0, 1, 12), PAINT, both=True, angle=40, flip=True)
        # Roof: the last ring drawn in towards the middle with a soft edge
        zf, zr, w, y, _ = s.frame(1)
        zc = (zf + zr) / 2
        dome = s.c.get("dome", .05)

        def roof(k, q):
            x, yy, z = s.ring(k, 1)
            f = 1 - q
            lift = dome * (1 - f ** 3.2)
            return (x * f, yy + lift, zc + (z - zc) * f)
        grid(roof, ks, [0, .012, .03, .055, .09, .14, .22, .34, .5, .7, .9, .995], PAINT, both=True, angle=40, flip=True)
        s.roof_y = y + dome

    def pane(s, k0, k1, t0, t1, slant=(0, 0), r=.16, both=True, mat=GLASS):
        lo_open, hi_open = k0 == 0, k1 == 5
        """Glass with rounded corners and a raised rubber seal. slant moves the lower and upper ends of k."""
        def spot(a, b):
            # a, b in -1..1; corners cut round
            t = lerp(t0, t1, b * .5 + .5)
            lo, hi = k0 + slant[0] * (1 - (b * .5 + .5)), k1 + slant[1] * (1 - (b * .5 + .5))
            return lerp(lo, hi, a * .5 + .5), t

        def lim(b):
            d = max(0, (abs(b) - (1 - r)) / r)
            return 1 - r * .8 * (1 - math.sqrt(max(0, 1 - d * d)))

        def cut(a, b):
            # The middle of the car is not an edge: the two halves meet there
            return a if (lo_open and a < 0) or (hi_open and a > 0) else a * lim(b)

        def f(a, b, off=.003):
            k, t = spot(cut(a, b), b)
            p = Vector(s.ring(k, t)) + s.normal(k, t) * off
            return tuple(p)
        bs = sorted(set(span(-1, 1, 10) + [-.99, -.97, -.93, .93, .97, .99]))
        o = grid(f, span(-1, 1, 14), bs, mat, uvs=lambda a, b: (a * .5 + .5, b * .5 + .5))
        face_out(o)
        if both:
            verts = [tuple(v.co) for v in o.data.vertices]
            m = mesh([(-x, z, -y) for x, y, z in verts], [tuple(p.vertices) for p in o.data.polygons], mat,
                     [(a * .5 + .5, b * .5 + .5) for b in bs for a in span(-1, 1, 14)])
            face_out(m)
        # Seal: a thin bead round the edge
        left = [(cut(-1, b), b) for b in bs]
        top = [(cut(a, 1), 1) for a in span(-1, 1, 14)[1:-1]]
        right = [(cut(1, b), b) for b in bs[::-1]]
        low = [(cut(a, -1), -1) for a in span(1, -1, 14)[1:-1]]
        if lo_open:
            loop = [(-1, 1)] + top + right + low + [(-1, -1)]
        elif hi_open:
            loop = [(1, -1)] + low + left + top + [(1, 1)]
        else:
            loop = left + top + right + low
        n = len(loop)
        closed = not (lo_open or hi_open)
        for sx in ((1, -1) if both else (1,)):
            verts = []
            for i, (a, b) in enumerate(loop):
                k, t = spot(a, b)
                p, nn = Vector(s.ring(k, t)), s.normal(k, t)
                k1_, t1_ = spot(*loop[(i + 1) % n if closed else min(n - 1, i + 1)])
                k2_, t2_ = spot(*loop[i - 1 if closed else max(0, i - 1)])
                d = Vector(s.ring(k1_, t1_)) - Vector(s.ring(k2_, t2_))
                r_ = d.cross(nn).normalized()
                for o_, h in ((-.013, .001), (-.009, .008), (.009, .008), (.013, .001)):
                    q = p + r_ * o_ + nn * h
                    verts.append((sx * q.x, q.y, q.z))
            m = mesh(verts, [(i * 4 + j, i * 4 + j + 1, ((i + 1) % n) * 4 + j + 1, ((i + 1) % n) * 4 + j)
                             for i in range(n if closed else n - 1) for j in range(3)], SEAL)
            face_out(m)


def arch(body, zc, wide, soft=.13, square=0.0, mat=PAINT):
    """Wide arch over a wheel: a lip, a flat outer face and a blend back into the side."""
    R = .372
    ends = (-.16, math.pi + .16)

    def f(t, q):
        a = lerp(ends[0], ends[1], t)
        prof = [(-.004, wide - .15), (-.004, wide - .012), (.006, wide), (.05, wide + .002), (.075, wide - .004), (.09, wide - .02), (soft, None)]
        i = min(int(q), len(prof) - 2)
        k = q - i
        r0, x0 = prof[i]
        r1, x1 = prof[i + 1]
        c, s_ = math.cos(a), math.sin(a)
        # square > 0 pushes the shape towards a box
        m = max(abs(c), abs(s_))
        g = 1 + square * (1 / m - 1)

        def place(r):
            rr = (R + r) * (1 + (g - 1) * min(1, max(0, r) / .05))
            z, y = zc + rr * c, WHEEL_R + rr * s_
            return y, z
        ya, za = place(r0)
        yb, zb = place(r1)
        y, z = lerp(ya, yb, k), lerp(za, zb, k)
        if x1 is None:
            zz = max(body.z0 + .03, min(body.z1 - .03, zb))
            shoulder = body.top(zz) - body.c.get("shoulder", .06)
            yy = max(body.sill(zz) + .06, min(yb, shoulder))
            xe = body.at(zz, body.side_v(zz, yy))[0] - .004
            if yb > shoulder:
                # The arch is taller than the wing: finish on top of it instead
                over = min(1, (yb - shoulder) / .12)
                xe, yy = xe - .1 * over, body.top(zz) + .006 * over - (1 - over) * .05
            x, y, z = lerp(x0, xe, k ** .7), lerp(ya, yy, k), lerp(za, zz, k)
        else:
            x = lerp(x0, x1, k)
        return (x, max(.235, y), z)
    qs = [0, 1, 1.5, 2, 2.5, 3, 4, 4.5, 5, 5.3, 5.6, 5.8, 6]
    grid(f, span(0, 1, 40), qs, mat, both=True, angle=32)
    for o in PARTS[-2:]:
        face_out(o)


def wing(y, z, half, chord, tilt, stands, ends=.11, mat=PAINT, thick=.022):
    """Blade with end plates on slim stands. stands: list of (x, foot y, foot z)."""
    prof = []
    for k in range(18):
        a = k / 18 * math.tau
        u = math.cos(a) * .5
        h = math.sin(a) * thick * (1 if math.sin(a) > 0 else .55) * (1.25 - (u + .5) * .9)
        c, s = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
        # Front edge forward, back edge raised
        p, q = -u * chord, h
        prof.append((p * c - q * s, -p * s + q * c))
    verts, n = [], len(prof)
    xs = span(-half, half, 10)
    for x in xs:
        for dz, dy in prof:
            verts.append((x, y + dy, z + dz))
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(xs) - 1) for j in range(n)]
    fix(mesh(verts, faces, mat))
    if ends:
        rbox((half + .008, y - .01, z), (.009, ends, chord * .62), .008, mat, both=True)
    for x, fy, fz in stands:
        o = [(x, fy, fz), (x, lerp(fy, y, .5), lerp(fz, z, .4)), (x, y - .004, z + chord * .05)]
        sweep([(p[0], p[1], p[2]) for p in o], [(-.007, -.045), (.007, -.045), (.007, .045), (-.007, .045)], TRIM, both=x > 0)


def lamp(c, h, glass, turn=(0, 0, 0), rim=TRIM):
    rbox(c, (h[0] + .012, h[1] + .012, h[2]), .01, rim, turn, both=True)
    rbox((c[0], c[1], c[2] + math.copysign(h[2] * .45, c[2])), h, .012, glass, turn, both=True)


def round_lamp(x, y, z, r, both=True, deep=.05, glass=WHITE):
    for sx in ((1, -1) if both else (1,)):
        def spin(prof, mat):
            m = len(prof)
            n = 24
            v = [(sx * x + q * math.cos(a), y + q * math.sin(a), z + d) for a in (k / n * math.tau for k in range(n)) for q, d in prof]
            o = mesh(v, [(k * m + j, k * m + j + 1, ((k + 1) % n) * m + j + 1, ((k + 1) % n) * m + j) for k in range(n) for j in range(m - 1)], mat, angle=30)
            fix(o)
        spin([(.001, -deep), (r * .6, -deep), (r, -deep * .2), (r + .006, .012), (r - .004, .016), (r - .01, .002)], TRIM)
        o = [(r - .009, .004), (r * .8, .014), (r * .5, .022), (.001, .026)]
        spin(o, glass)
        for q in PARTS[-1:]:
            if sum(p.normal.y * p.area for p in q.data.polygons) > 0:
                q.data.flip_normals()


def plate(c, hw, hh, box, face, tilt=0, mat=DECAL):
    """Small flat picture facing forwards (1), back (-1) or up (0)."""
    u0, v0, u1, v1 = box

    def f(a, b):
        x, y = lerp(-hw, hw, a), lerp(-hh, hh, b)
        t = math.radians(tilt)
        if face == 0:
            return (c[0] + x, c[1], c[2] + y)
        return (c[0] + x, c[1] + y * math.cos(t), c[2] + y * math.sin(t))
    o = grid(f, [0, 1], [0, 1], mat, uvs=lambda a, b: (lerp(u0, u1, a if face > 0 else 1 - a), lerp(v0, v1, b)))
    n = o.data.polygons[0].normal
    want = {1: V(0, 0, 1), -1: V(0, 0, -1), 0: V(0, 1, 0)}[face]
    if n.dot(want) < 0:
        o.data.flip_normals()


NUMBER, PLATE, BANNER = (0, 0, .5, .5), (.5, 0, 1, .25), (0, .75, 1, 1)


def bumper(body, front, y, h, out=.05, back=.42, mat=TRIM, w_add=.012):
    """Wraps round the end of the car."""
    z = body.z1 if front else body.z0
    s = 1 if front else -1
    path = []
    w = body.wide(z - s * .2) + w_add
    for k in range(5):
        path.append((w, y, z - s * lerp(back, .16, k / 4)))
    for k in range(1, 7):
        a = k / 7 * math.pi / 2
        path.append((w - .15 * (1 - math.cos(a)), y, z - s * .16 + s * (.16 + out - .03) * math.sin(a)))
    for k in range(5):
        x = lerp(w - .15, 0, k / 4)
        path.append((x, y, z + s * (out - .03 + .03 * (1 - (x / (w - .15)) ** 2))))
    full = path + [(-x, q, r) for x, q, r in path[-2::-1]]
    d = .045
    prof = [(-d, -h), (d * .7, -h), (d, -h * .72), (d, -.006), (d * .72, 0), (d, .006), (d, h * .72), (d * .7, h), (-d, h)]
    if front:
        prof = [(-a, b) for a, b in prof]
    sweep(full, prof, mat, angle=28)


def mirrors(cab, k=2.03, t=.12, mat=PAINT):
    p = Vector(cab.ring(k, t))
    rbox((p.x + .1, p.y + .045, p.z - .03), (.075, .05, .038), .02, mat, (0, -10, 0), both=True, seg=3)
    rbox((p.x + .1, p.y + .045, p.z - .069), (.062, .038, .003), .002, METAL, (0, -10, 0), both=True)
    rbox((p.x + .02, p.y + .018, p.z - .02), (.04, .012, .02), .006, TRIM, both=True)


def flaps(body, wide=.79):
    for z in (FRONT, REAR):
        rbox((wide - .035, .215, z - .43), (.115, .155, .006), .004, FLAP, (4, 0, 0), both=True)


def exhaust(x, y, z, r=.036, twin=True):
    for dx in ((-.048, .048) if twin else (0,)):
        n = 18
        prof = [(r - .006, .12), (r - .005, 0), (r, -.004), (r + .001, .02), (r, .25)]
        m = len(prof)
        v = [(x + dx + q * math.cos(a), y + q * math.sin(a), z + d) for a in (k / n * math.tau for k in range(n)) for q, d in prof]
        mesh(v, [(k * m + j, k * m + j + 1, ((k + 1) % n) * m + j + 1, ((k + 1) % n) * m + j) for k in range(n) for j in range(m - 1)], METAL)
        v = [(x + dx + (r - .006) * math.cos(k / n * math.tau), y + (r - .006) * math.sin(k / n * math.tau), z + .06) for k in range(n)]
        o = mesh(v, [tuple(range(n))], DARK)
        if o.data.polygons[0].normal.y < 0:
            o.data.flip_normals()


def wiper(cab, k, t0, t1, side=1):
    a, b = Vector(cab.ring(4.95, t0)), Vector(cab.ring(k, t1))
    na, nb = cab.normal(4.95, t0), cab.normal(k, t1)
    tube([tuple(a + na * .02), tuple(a.lerp(b, .5) + na * .024), tuple(b + nb * .014)], .006, TRIM, 6)


def antenna(x, y, z, h=.62):
    tube([(x, y - .01, z), (x, y + h * .5, z - .05), (x, y + h, z - .16)], .0035, TRIM, 5)
    rbox((x, y + .008, z), (.02, .012, .02), .008, TRIM)


def bolts(points, r=.011):
    for x, y, z in points:
        rbox((x, y, z), (r, .005, r), .003, METAL, both=True)


def hatch():
    """No. 56: upright five-window box with squared-off arches and a tall wing. The car in the reel."""
    b = Body(dict(z0=-1.84, z1=1.93, crease=.64, shoulder=.05, round=.15, crown=.022,
                  top=[(-1.84, .9), (-1.3, .915), (.5, .93), (1.1, .885), (1.7, .81), (1.93, .765)],
                  wide=[(-1.84, .775), (-1.4, .8), (0, .815), (1.4, .8), (1.93, .765)],
                  sill=[(-1.84, .36), (-1.62, .3), (-.8, .25), (.8, .25), (1.7, .28), (1.93, .3)]))
    b.build()
    c = Cabin(dict(base=(.84, -1.79, .772, .895), roof=(.2, -1.44, .635, 1.345), dome=.045, bow=.09, rbow=.035))
    c.build()
    for z in (FRONT, REAR):
        arch(b, z, .875, .15, square=.42)
    c.pane(0, .94, .1, .92, r=.12)
    c.pane(4.09, 5, .13, .87, r=.12)
    c.pane(2.05, 2.5, .1, .9, r=.14)
    c.pane(2.56, 2.96, .1, .9, r=.18)
    tail(b, c, lamps_y=.78, plate_y=.735)
    b.line([(.7, .12), (.72, .5), (.71, .56)])
    b.line([(-.42, .12), (-.42, .5), (-.42, .56)])
    b.line([(.71, .125), (-.42, .125)], .006)
    b.line([(.86, .64), (1.86, .62)], .007)
    b.line([(1.86, .62), (1.88, 1)], .007)
    rbox((b.at(-.28, .4)[0] + .008, .79, -.28), (.012, .016, .065), .008, TRIM, both=True)
    bumper(b, False, .5, .085, .05)
    bumper(b, True, .47, .1, .05)
    # Nose: grille, lamps, and four extra lamps for night stages
    rbox((0, .665, 1.945), (.66, .078, .03), .012, DARK)
    for y in span(.61, .72, 5):
        rbox((0, y, 1.972), (.3, .0045, .006), .002, TRIM)
    round_lamp(.55, .665, 1.965, .078)
    round_lamp(.37, .665, 1.965, .066)
    rbox((.75, .665, 1.9), (.035, .05, .04), .012, AMBER, (0, 30, 0), both=True)
    rbox((0, .3, 1.92), (.7, .065, .1), .03, TRIM)
    rbox((0, .235, 1.86), (.5, .012, .22), .008, METAL, (-6, 0, 0))
    # Bonnet: scoop, vents and pins
    rbox((0, .905, 1.12), (.2, .032, .16), .02, PAINT, (4, 0, 0))
    rbox((0, .912, 1.272), (.17, .018, .012), .006, DARK, (4, 0, 0))
    for z in span(1.38, 1.56, 4):
        rbox((.42, b.top(z) + .016, z), (.12, .004, .012), .002, DARK, (24, 0, 0), both=True)
    bolts([(.5, b.top(1.8) + .02, 1.8)])
    # Side skirts, roof vent, wing
    rbox((.8, .275, .02), (.03, .035, .82), .014, TRIM, both=True)
    rbox((0, c.roof_y + .012, -.02), (.17, .028, .12), .016, PAINT, (-3, 0, 0))
    rbox((0, c.roof_y + .02, .1), (.14, .014, .01), .005, DARK)
    wing(1.535, -1.62, .78, .25, 10, [(.36, 1.32, -1.5), (.6, 1.27, -1.54)], ends=.1)
    mirrors(c)
    flaps(b, .875)
    exhaust(-.3, .27, -1.93)
    antenna(.3, c.roof_y - .01, -1.0)
    b.decal(-.38, .1, .4, .84, NUMBER)
    plate((0, c.roof_y + .006, -.62), .25, .25, NUMBER, 0)
    banner(c)
    return 0xd9480f


def banner(c):
    def f(a, q):
        k = lerp(-.93, .93, a)
        p = Vector(c.ring(abs(k), lerp(.8, .915, q))) + c.normal(max(.001, abs(k)), .86) * .006
        return (math.copysign(p.x, k), p.y, p.z)
    o = grid(f, span(0, 1, 16), [0, 1], DECAL, uvs=lambda a, q: (a, lerp(.78, .97, q)))
    if sum(p.normal.y * p.area for p in o.data.polygons) > 0:
        o.data.flip_normals()


def tail(b, c, lamps_y, plate_y, lamp_w=.13, lamp_h=.058, plate_w=.155, plate_h=.115):
    """Back end that the player looks at all race."""
    z = b.z0 - .022
    edge = b.half(b.z0 + .02)
    x = edge - lamp_w - .015
    rbox((x, lamps_y, z + .012), (lamp_w + .016, lamp_h + .014, .02), .012, SEAL, both=True)
    # Lens in three parts: red, amber and clear, each with a bevelled edge
    rbox((x + lamp_w * .3, lamps_y, z - .008), (lamp_w * .68, lamp_h, .018), .01, RED, both=True)
    rbox((x - lamp_w * .72, lamps_y + lamp_h * .5, z - .008), (lamp_w * .28, lamp_h * .47, .018), .008, AMBER, both=True)
    rbox((x - lamp_w * .72, lamps_y - lamp_h * .5, z - .008), (lamp_w * .28, lamp_h * .47, .018), .008, WHITE, both=True)
    for y in span(lamps_y - lamp_h * .72, lamps_y + lamp_h * .72, 5):
        rbox((x + lamp_w * .3, y, z - .026), (lamp_w * .64, .0025, .003), .001, SEAL, both=True)
    rbox((0, plate_y, b.z0 - .03), (plate_w + .01, plate_h + .01, .01), .006, SEAL)
    plate((0, plate_y, b.z0 - .0415), plate_w, plate_h, NUMBER, -1)
    # Tailgate edge, handle, and a crease across
    hi, lo, xe = b.top(b.z0) - .03, plate_y - plate_h - .035, edge - .06
    b.cap_line(b.z0, [(xe, hi), (-xe, hi)])
    b.cap_line(b.z0, [(xe, hi), (xe, lo), (-xe, lo), (-xe, hi)])
    rbox((0, plate_y + plate_h + .03, b.z0 - .03), (.09, .009, .014), .006, TRIM)
    # Under the bumper: valance, tow hook, crossmember
    rbox((0, .375, b.z0 + .02), (.62, .075, .05), .025, TRIM)
    rbox((0, .29, b.z0 + .12), (.5, .035, .12), .02, DARK)
    tube([(.36, .4, b.z0 - .02), (.36, .4, b.z0 - .09), (.4, .4, b.z0 - .11), (.44, .4, b.z0 - .09), (.44, .4, b.z0 - .02)], .009, RED, 6)


def coupe():
    """No. 12: long-nosed coupe with a sloping tail, blistered arches and a lip on the boot."""
    b = Body(dict(z0=-2.0, z1=2.12, crease=.66, shoulder=.055, round=.2, crown=.03,
                  top=[(-2.0, .93), (-1.75, .95), (-1.2, .945), (.5, .925), (1.2, .875), (1.85, .79), (2.12, .72)],
                  wide=[(-2.0, .765), (-1.5, .81), (0, .825), (1.4, .81), (2.12, .75)],
                  sill=[(-2.0, .38), (-1.7, .31), (-.8, .24), (.8, .24), (1.8, .27), (2.12, .31)]))
    b.build()
    c = Cabin(dict(base=(.72, -1.62, .775, .9), roof=(.02, -.88, .6, 1.3), dome=.045, bow=.12, rbow=.07))
    c.build()
    for z in (FRONT, REAR):
        arch(b, z, .885, .2, square=.12)
    c.pane(0, .94, .1, .92, r=.14)
    c.pane(4.08, 5, .1, .9, r=.16)
    c.pane(2.05, 2.55, .1, .9, r=.14)
    c.pane(2.62, 2.95, .1, .88, r=.3, slant=(0, -.02))
    tail(b, c, lamps_y=.795, plate_y=.76, lamp_w=.17, lamp_h=.05, plate_h=.1, plate_w=.13)
    b.line([(.62, .12), (.62, .5), (.61, .56)])
    b.line([(-.5, .12), (-.5, .5), (-.5, .56)])
    b.line([(.62, .125), (-.5, .125)], .006)
    b.line([(.76, .64), (2.03, .62)], .007)
    b.line([(2.03, .62), (2.05, 1)], .007)
    b.line([(-1.7, .64), (-1.96, .62)], .007)
    rbox((b.at(-.36, .4)[0] + .008, .8, -.36), (.012, .014, .065), .007, TRIM, both=True)
    bumper(b, False, .53, .09, .045, mat=PAINT)
    bumper(b, True, .46, .11, .05, mat=PAINT)
    rbox((0, .515, 2.17), (.6, .012, .006), .004, TRIM)
    rbox((0, .635, 2.13), (.7, .06, .035), .014, DARK)
    for y in span(.592, .678, 4):
        rbox((0, y, 2.166), (.26, .005, .006), .002, TRIM)
    for x in (.36, .52):
        rbox((x, .635, 2.15), (.074, .05, .03), .01, WHITE, both=True)
    rbox((.665, .635, 2.115), (.05, .05, .03), .01, AMBER, (0, 25, 0), both=True)
    rbox((0, .43, 2.19), (.3, .045, .012), .01, DARK)
    for x in (.42, .58):
        round_lamp(x, .43, 2.175, .05, glass=AMBER)
    rbox((0, .285, 2.12), (.7, .03, .12), .02, TRIM)
    for x in (.18, .42):
        for z in span(1.25, 1.5, 4):
            rbox((x, b.top(z) + .02, z), (.085, .004, .014), .002, DARK, (24, 0, 0), both=True)
    bolts([(.5, b.top(1.95) + .022, 1.95)])
    rbox((.81, .27, .02), (.032, .035, .8), .016, PAINT, both=True)
    rbox((0, c.roof_y + .01, -.12), (.15, .024, .1), .014, PAINT, (-3, 0, 0))
    wing(1.12, -1.93, .74, .23, 9, [(.45, .93, -1.86)], ends=.07)
    mirrors(c)
    flaps(b, .885)
    exhaust(.36, .28, -2.08)
    antenna(-.25, c.roof_y - .01, -.6)
    b.decal(-.42, .06, .39, .83, NUMBER)
    plate((0, c.roof_y + .006, -.44), .2, .2, NUMBER, 0)
    banner(c)
    return 0xe9edf0


def mid():
    """No. 31: short wedge with the engine behind the seats, visor glass and a roof intake."""
    b = Body(dict(z0=-1.8, z1=1.84, crease=.6, shoulder=.075, round=.26, crown=.045,
                  top=[(-1.8, .9), (-1.4, .93), (-.6, .9), (.4, .86), (1.0, .8), (1.5, .69), (1.84, .56)],
                  wide=[(-1.8, .78), (-1.3, .825), (0, .8), (1.3, .81), (1.84, .74)],
                  sill=[(-1.8, .36), (-1.6, .3), (-.8, .22), (.8, .22), (1.6, .25), (1.84, .29)]))
    b.build()
    c = Cabin(dict(base=(.98, -.95, .765, .845), roof=(.1, -.58, .585, 1.19), dome=.045, bow=.2, rbow=.05))
    c.build()
    for z, w in ((FRONT, .88), (REAR, .905)):
        arch(b, z, w, .24, square=.05)
    c.pane(0, 1.35, .1, .9, r=.14)
    c.pane(2.04, 2.7, .1, .88, r=.22, slant=(-.02, .06))
    # Engine cover: louvres stepping down from the roof
    for k in range(7):
        t = k / 6
        rbox((0, lerp(1.17, .985, t), lerp(-.72, -1.5, t)), (lerp(.5, .6, t), .008, .058), .005, TRIM, (-14, 0, 0))
    for sx in (.55, .6):
        sweep([(sx, 1.15, -.62), (sx + .04, 1.06, -1.05), (sx + .06, .95, -1.6)], [(-.02, -.1), (.02, -.1), (.012, .03), (-.012, .03)], PAINT, both=True)
    grid(lambda x, z: (x, lerp(1.1, .93, (-.66 - z) / .94), z), [-.6, .6], [-.66, -1.6], DARK, flip=True)
    tail(b, c, lamps_y=.79, plate_y=.765, lamp_w=.12, lamp_h=.05, plate_h=.1, plate_w=.13)
    b.line([(.72, .12), (.66, .5), (.64, .56)])
    b.line([(-.4, .12), (-.46, .5), (-.46, .56)])
    b.line([(.72, .125), (-.4, .125)], .006)
    b.line([(1.0, .66), (1.72, .64)], .007)
    b.line([(1.72, .64), (1.74, 1)], .007)
    # Scoops behind the doors
    rbox((.825, .72, -.62), (.03, .085, .14), .024, PAINT, (0, 8, 0), both=True)
    rbox((.845, .72, -.49), (.014, .065, .015), .006, DARK, both=True)
    bumper(b, False, .5, .08, .04)
    rbox((0, .4, 1.86), (.68, .07, .05), .03, TRIM)
    rbox((0, .255, 1.82), (.74, .014, .16), .01, TRIM)
    rbox((0, .41, 1.905), (.34, .045, .012), .012, DARK)
    rbox((.52, .585, 1.72), (.12, .042, .075), .025, WHITE, (22, 10, 0), both=True, seg=3)
    # Lamp pod across the nose
    rbox((0, .665, 1.665), (.42, .02, .05), .012, TRIM, (18, 0, 0))
    for x in (.12, .34):
        round_lamp(x, .735, 1.73, .078, deep=.07)
    for x in (.2, .42):
        for z in span(1.02, 1.2, 3):
            rbox((x, b.top(z) + .034, z), (.08, .004, .016), .002, DARK, (26, 0, 0), both=True)
    rbox((.795, .25, .02), (.035, .035, .8), .016, TRIM, both=True)
    # Roof intake
    rbox((0, c.roof_y + .05, -.36), (.2, .055, .26), .03, PAINT, (4, 0, 0), seg=3)
    rbox((0, c.roof_y + .058, -.095), (.165, .036, .01), .008, DARK, (4, 0, 0))
    wing(1.31, -1.62, .8, .3, 8, [(.52, .92, -1.55)], ends=.12)
    mirrors(c, 2.06, .1)
    flaps(b, .895)
    exhaust(0, .3, -1.88, .044)
    antenna(.35, c.roof_y - .012, -.5, .5)
    b.decal(-.34, .12, .36, .79, NUMBER)
    plate((0, b.top(1.36) + .05, 1.36), .17, .17, NUMBER, 0)
    banner(c)
    return 0x1f7a3d


def saloon():
    """No. 88: honest four-door box, a rack of lamps on the roof and spare wheel grit."""
    b = Body(dict(z0=-2.06, z1=1.98, crease=.63, shoulder=.045, round=.12, crown=.018,
                  top=[(-2.06, .9), (-1.9, .915), (-1.2, .92), (.5, .92), (1.2, .895), (1.8, .85), (1.98, .82)],
                  wide=[(-2.06, .775), (-1.5, .8), (0, .81), (1.4, .8), (1.98, .775)],
                  sill=[(-2.06, .38), (-1.7, .31), (-.8, .26), (.8, .26), (1.7, .29), (1.98, .31)]))
    b.build()
    c = Cabin(dict(base=(.8, -1.42, .765, .89), roof=(.22, -1.0, .63, 1.36), dome=.04, bow=.07, rbow=.05))
    c.build()
    for z in (FRONT, REAR):
        arch(b, z, .86, .13, square=.2, mat=TRIM)
    c.pane(0, .94, .1, .92, r=.1)
    c.pane(4.08, 5, .12, .9, r=.12)
    c.pane(2.05, 2.47, .1, .9, r=.12)
    c.pane(2.53, 2.94, .1, .9, r=.14)
    tail(b, c, lamps_y=.765, plate_y=.735, lamp_w=.15, lamp_h=.065)
    for a, d in ((.7, -.17), (-.19, -.82)):
        b.line([(a, .12), (a, .56)])
        b.line([(d, .12), (d, .56)])
        b.line([(a, .125), (d, .125)], .006)
        rbox((b.at(d + .12, .4)[0] + .008, .785, d + .12), (.012, .014, .055), .007, METAL, both=True)
    b.line([(.86, .64), (1.9, .62)], .007)
    b.line([(1.9, .62), (1.92, 1)], .007)
    b.line([(-1.5, .64), (-2.0, .62)], .007)
    b.line([(-2.0, .62), (-2.02, 1)], .007)
    # Bright strip along the side
    b.line([(1.86, .335), (-1.96, .335)], .022, .006, TRIM)
    bumper(b, False, .52, .06, .06, mat=METAL)
    bumper(b, True, .5, .06, .06, mat=METAL)
    rbox((0, .7, 1.99), (.68, .085, .03), .012, DARK)
    for x in span(-.34, .34, 14):
        rbox((x, .7, 2.018), (.004, .07, .006), .002, METAL)
    round_lamp(.52, .7, 2.012, .088)
    rbox((.7, .7, 1.985), (.045, .06, .03), .012, AMBER, both=True)
    rbox((0, .36, 1.98), (.66, .05, .06), .025, TRIM)
    rbox((0, .25, 1.86), (.5, .012, .24), .008, METAL, (-8, 0, 0))
    for x in (.17, .38):
        round_lamp(x, .6, 2.1, .075, deep=.06)
    # Roof bar with four lamps
    tube([(.56, 1.36, .08), (.54, 1.45, .09), (0, 1.462, .1), (-.54, 1.45, .09), (-.56, 1.36, .08)], .013, TRIM)
    for x in (.14, .41):
        round_lamp(x, 1.53, .12, .082, deep=.075)
    bolts([(.5, b.top(1.84) + .018, 1.84)])
    rbox((.795, .285, .02), (.028, .03, .82), .012, TRIM, both=True)
    # Luggage frame with a spare wheel's strap boxes
    for z in (-.42, -.86):
        tube([(.52, 1.375, z), (.52, 1.425, z), (-.52, 1.425, z), (-.52, 1.375, z)], .01, TRIM)
    tube([(.5, 1.427, -.4), (.5, 1.427, -.88)], .01, TRIM, both=True)
    rbox((.24, 1.47, -.64), (.2, .042, .17), .02, TRIM)
    rbox((-.24, 1.462, -.64), (.17, .034, .15), .016, SECOND)
    wing(1.0, -2.02, .7, .13, 14, [], ends=0, thick=.03)
    mirrors(c, mat=TRIM)
    flaps(b, .85)
    exhaust(-.42, .3, -2.14, twin=False)
    antenna(-.3, b.top(1.0) + .015, .98, .8)
    b.decal(-.1, .36, .4, .84, NUMBER)
    plate((0, b.top(1.3) + .026, 1.3), .22, .22, NUMBER, 0)
    banner(c)
    return 0xe3a008


def wheel(kind):
    """Tyre with cut tread, rim, brake disc. Outer face looks along +x."""
    R, W = WHEEL_R, .105
    prof = [(.215, -W * .82), (.235, -W), (.285, -W * 1.05), (.312, -W * .94), (.322, -W * .8), (.322, W * .8), (.312, W * .94), (.285, W * 1.05), (.235, W), (.215, W * .82)]
    revolve(prof, TYRE, 48)
    fix(PARTS[-1])
    # Tread blocks, staggered
    n = 30
    for k in range(n):
        for row, x in enumerate((-.077, -.028, .028, .077)):
            a = (k + (.5 if row % 2 else 0)) / n * math.tau
            w = .02 if row in (0, 3) else .021
            r = R - .006
            q = [(x + sx * w, (r + dr) * math.cos(a + sa * .068), (r + dr) * math.sin(a + sa * .068))
                 for dr in (-.008, .006) for sx in (-1, 1) for sa in (-1, 1)]
            mesh(q, [(4, 5, 7, 6), (0, 4, 6, 2), (1, 3, 7, 5), (0, 1, 5, 4), (2, 6, 7, 3)], TYRE)
            fix(PARTS[-1])
    # Rim
    revolve([(.222, -W * .8), (.205, -W * .7), (.196, -.02), (.2, W * .55), (.212, W * .74), (.224, W * .86), (.224, W * .8)], RIM, 48)
    face_wheel(PARTS[-1])
    revolve([(.15, -.045), (.15, -.03), (.06, -.03)], DISC, 32)
    rbox((-.035, .1, -.06), (.03, .05, .035), .012, RED)
    revolve([(.2, -.05), (.001, -.052)], DARK, 24)
    face_wheel(PARTS[-1])
    count, wide, deep = {"hatch": (8, .021, .0), "coupe": (5, .036, .01), "mid": (6, .03, -.012), "saloon": (12, .013, .012)}[kind]
    for k in range(count):
        a = k / count * math.tau
        pts = [(.05, .046 + deep), (.1, .052 + deep), (.16, .05), (.205, .04)]
        verts = []
        for r, x in pts:
            w = wide * (1.25 if r < .08 else 1 if r < .18 else 1.3)
            for sx, sw in ((-.03, -1), (0, -.8), (0, .8), (-.03, 1)):
                y, z = r, sw * w
                verts.append((x + sx, y * math.cos(a) - z * math.sin(a), y * math.sin(a) + z * math.cos(a)))
        f = [(i * 4 + j, i * 4 + j + 1, i * 4 + j + 5, i * 4 + j + 4) for i in range(3) for j in range(3)]
        mesh(verts, f, RIM, angle=25)
        face_wheel(PARTS[-1])
    revolve([(.062, .0), (.06, .05 + deep), (.05, .058 + deep), (.034, .058 + deep), (.03, .066 + deep), (.001, .068 + deep)], RIM, 24)
    face_wheel(PARTS[-1])
    for k in range(4):
        a = (k + .5) / 4 * math.tau
        rbox((.058 + deep, .044 * math.cos(a), .044 * math.sin(a)), (.007, .007, .007), .002, METAL)


def face_wheel(o):
    if sum(p.normal.x * p.area for p in o.data.polygons) < 0:
        o.data.flip_normals()


def join(name):
    global PARTS
    bpy.ops.object.select_all(action="DESELECT")
    for o in PARTS:
        o.select_set(True)
    bpy.context.view_layer.objects.active = PARTS[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    PARTS = []
    return o


def bake(o, ground):
    """Soft shade in every corner, worked out by sending rays from each corner of each face."""
    me = o.data
    vs = [v.co.copy() for v in me.vertices]
    fs = [tuple(p.vertices) for p in me.polygons]
    if ground:
        k = len(vs)
        vs += [Vector((-9, -9, 0)), Vector((9, -9, 0)), Vector((9, 9, 0)), Vector((-9, 9, 0))]
        fs.append((k, k + 1, k + 2, k + 3))
    tree = BVHTree.FromPolygons(vs, fs)
    rnd = random.Random(5)
    fan = []
    while len(fan) < 40:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if .1 < v.length < 1:
            fan.append(v.normalized())
    col = me.color_attributes["Color"]
    seen = {}
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            key = (vi, tuple(round(c, 1) for c in poly.normal))
            if key not in seen:
                n = poly.normal
                p = vs[vi].lerp(poly.center, .1) + n * .008
                open_, all_ = 0, 0
                for v in fan:
                    d = v.dot(n)
                    if d < 0:
                        v, d = -v, -d
                    all_ += d
                    hit = tree.ray_cast(p, v, 1.1)
                    if not hit[0]:
                        open_ += d
                    else:
                        open_ += d * min(1, hit[3] / 1.1) * .8
                seen[key] = open_ / all_
            c = col.data[li].color
            col.data[li].color = (c[0], seen[key], 0, 1)
    me.color_attributes.active_color = col
    return sum(len(p.vertices) - 2 for p in me.polygons)


LOOK = {PAINT: None, TRIM: (.02, .02, .022, .5, 0), GLASS: (.008, .01, .012, .04, 0), RED: (.5, .01, .008, .15, 0), WHITE: (.85, .87, .9, .08, 0),
        AMBER: (.9, .3, .02, .15, 0), METAL: (.6, .6, .62, .25, 1), TYRE: (.015, .015, .016, .85, 0), RIM: (.75, .75, .72, .3, .6), DECAL: (.9, .9, .88, .4, 0),
        DARK: (.004, .004, .005, .9, 0), FLAP: (.7, .05, .03, .6, 0), DISC: (.3, .3, .32, .3, 1), SEAL: (.01, .01, .011, .4, 0), SECOND: (.7, .1, .04, .4, 0)}


def pack(objs, path):
    """Zipped binary: per mesh a header, then positions (16 bit), normals (8 bit), material, shade and
    picture spot. Each kind of number is stored on its own as differences, which zips far smaller.
    src/car/unpack.ts reads it back."""
    import gzip
    import struct

    def wide(a):
        """16-bit differences, small ones near zero either way; low bytes first, then high bytes."""
        last, low, high = 0, bytearray(), bytearray()
        for v in a:
            d = ((v - last + 32768) & 65535) - 32768
            last = v
            z = d << 1 if d >= 0 else (-d << 1) - 1
            low.append(z & 255)
            high.append(z >> 8)
        return bytes(low + high)

    def narrow(a):
        last, out = 0, bytearray()
        for v in a:
            out.append((v - last) & 255)
            last = v
        return bytes(out)
    from array import array
    blob = b"OLK2" + struct.pack("<I", len(objs))
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        col, uv, nor = me.color_attributes["Color"].data, me.uv_layers[0].data, me.corner_normals
        co = [v.co for v in me.vertices]
        lo = [min(c[i] for c in co) for i in range(3)]
        hi = [max(c[i] for c in co) for i in range(3)]
        size = max(hi[i] - lo[i] for i in range(3))
        # Blender to game axes: x, z, -y
        base = (lo[0], lo[2], -hi[1])
        seen, idx = {}, array("H")
        pos, rest = array("H"), array("b")
        extra = array("B")
        for t in me.loop_triangles:
            for li in t.loops:
                c = co[me.loops[li].vertex_index]
                g = (c.x, c.z, -c.y)
                p = tuple(round((g[i] - base[i]) / size * 65535) for i in range(3))
                n = nor[li].vector
                q = tuple(max(-127, min(127, round(k * 127))) for k in (n.x, n.z, -n.y))
                k = col[li].color
                m = round(k[0] * 16)
                u = uv[li].uv if m in (DECAL, GLASS) else (0, 0)
                e = (m, round(max(0, min(1, k[1])) * 255), round(max(0, min(1, u[0])) * 255), round(max(0, min(1, u[1])) * 255))
                key = p + q + e
                if key not in seen:
                    seen[key] = len(seen)
                    pos.extend(p + (0,))
                    rest.extend(q + (0,))
                    extra.extend(e)
                idx.append(seen[key])
        if len(seen) > 65535:
            raise SystemExit(f"{o.name}: too many corners ({len(seen)})")
        blob += struct.pack("<II4f", len(seen), len(me.loop_triangles) * 3, *base, size)
        for c in range(3):
            blob += wide(pos[c::4])
        for c in range(3):
            blob += narrow(rest[c::4])
        for c in range(4):
            blob += narrow(extra[c::4])
        blob += wide(idx)
    path.write_bytes(gzip.compress(blob, 9, mtime=0))


def preview(name, body, whl, paint):
    scene = bpy.context.scene
    for o in (body, whl):
        for k in range(15):
            m = bpy.data.materials.new(f"m{k}")
            m.use_nodes = True
            p = m.node_tree.nodes["Principled BSDF"]
            if k == PAINT:
                p.inputs["Base Color"].default_value = (*[((paint >> s & 255) / 255) ** 2.2 for s in (16, 8, 0)], 1)
                p.inputs["Roughness"].default_value = .3
                p.inputs["Coat Weight"].default_value = 1
                p.inputs["Coat Roughness"].default_value = .04
            else:
                r, g, bl, ro, me = LOOK[k]
                p.inputs["Base Color"].default_value = (r, g, bl, 1)
                p.inputs["Roughness"].default_value = ro
                p.inputs["Metallic"].default_value = me
            o.data.materials.append(m)
        col = o.data.color_attributes["Color"]
        for poly in o.data.polygons:
            poly.material_index = round(col.data[poly.loop_indices[0]].color[0] * 16)
    whl.location = V(TRACK, WHEEL_R, FRONT)
    for x, z in ((TRACK, REAR), (-TRACK, FRONT), (-TRACK, REAR)):
        w = whl.copy()
        w.location = V(x, WHEEL_R, z)
        w.scale.x = -1 if x < 0 else 1
        scene.collection.objects.link(w)
    bpy.ops.mesh.primitive_plane_add(size=80)
    g = bpy.context.object
    gm = bpy.data.materials.new("g")
    gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.35, .36, .38, 1)
    g.data.materials.append(gm)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 3.5, .05
    sun.rotation_euler = (math.radians(55), 0, math.radians(35))
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new("w")
    scene.world.use_nodes = True
    nt = scene.world.node_tree
    sky = nt.nodes.new("ShaderNodeTexGradient")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, math.radians(90), 0)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[0].position = (.9, .85, .8, 1), 0
    ramp.color_ramp.elements[1].color, ramp.color_ramp.elements[1].position = (.25, .4, .7, 1), .6
    nt.links.new(tc.outputs["Generated"], mp.inputs[0])
    nt.links.new(mp.outputs[0], sky.inputs[0])
    nt.links.new(sky.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], nt.nodes["Background"].inputs[0])
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 50
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = 760, 480
    (ROOT / "test-results").mkdir(exist_ok=True)
    for tag, at in (("back", (2.6, 2.0, -6.4)), ("front", (4.4, 1.5, 5.6))):
        cam.location = V(*at)
        cam.rotation_euler = (V(0, .68, 0) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(ROOT / "test-results" / f"car_{name}_{tag}.png")
        bpy.ops.render.render(write_still=True)


for build in (hatch, coupe, mid, saloon):
    name = build.__name__
    if ONLY and ONLY != name:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PARTS = []
    paint = build()
    body = join("body")
    wheel(name)
    whl = join("wheel")
    tris = bake(body, True), bake(whl, False)
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.car"
    pack((body, whl), path)
    print(f"BUILT {name}: body {tris[0]}, wheel {tris[1]} triangles, {path.stat().st_size // 1024} KB")
    if PREVIEW:
        preview(name, body, whl, paint)
