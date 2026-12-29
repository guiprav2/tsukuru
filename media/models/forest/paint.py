"""Paints the forest's textures for helpers/maze_view.js, leaf by leaf: python3 paint.py [name ...]
They go in media/mazes/forest/. Any of them can be replaced by a better painting of the same name and layout."""
import sys, math, numpy as np
from pathlib import Path
from PIL import Image, ImageDraw
from scipy.ndimage import uniform_filter
OUT = Path(__file__).resolve().parent

def noise(rng, w, h, cells, cy=None):  # tiles both ways, 0 to 1
    cy = cy or max(1, round(cells * h / w)); g = rng.random((cy, cells))
    x = np.arange(w) / w * cells; y = np.arange(h) / h * cy
    i, j = x.astype(int), y.astype(int); a, b = x - i, y - j; a = a * a * (3 - 2 * a); b = (b * b * (3 - 2 * b))[:, None]
    q = lambda p, r: g[np.ix_((j + r) % cy, (i + p) % cells)]
    return (q(0, 0) * (1 - a) + q(1, 0) * a) * (1 - b) + (q(0, 1) * (1 - a) + q(1, 1) * a) * b
def fbm(rng, w, h, cells, n=4, cy=None):
    out = sum(noise(rng, w, h, cells * 2 ** k, cy and cy * 2 ** k) * .55 ** k for k in range(n)); out -= out.min(); return out / out.max()

def ramp(stops, t):  # colors by brightness, from dark to light
    t = min(.9999, max(0, t)) * (len(stops) - 1); i = int(t); f = t - i
    return tuple(int(a + (b - a) * f) for a, b in zip(stops[i], stops[i + 1]))
LEAF = [(4, 34, 26), (8, 62, 32), (20, 100, 36), (48, 146, 44), (104, 190, 58), (176, 226, 98)]
COOL = [(4, 34, 36), (8, 58, 50), (18, 92, 62), (42, 134, 80), (92, 180, 104), (158, 216, 138)]
MIST = [(52, 118, 92), (70, 142, 104), (92, 166, 118), (120, 190, 134), (152, 210, 152), (186, 228, 172)]
GRASS = [(6, 48, 12), (12, 78, 16), (26, 112, 22), (58, 146, 30), (112, 180, 42), (176, 208, 74)]
WOOD = [(34, 30, 20), (66, 56, 34), (104, 90, 50), (146, 130, 76), (186, 172, 110), (214, 206, 150)]
PALE = [(74, 108, 84), (102, 134, 98), (132, 156, 112), (160, 178, 128), (184, 198, 148), (204, 214, 168)]

class Sheet:
    S = 2
    def __init__(s, w, h, back=(0, 0, 0, 0), wrap=''):
        s.w, s.h, s.wrap = w, h, wrap; s.im = Image.new('RGBA', (w * s.S, h * s.S), back); s.d = ImageDraw.Draw(s.im)
    def poly(s, pts, c):
        k = s.S; xs = [p[0] for p in pts]; ys = [p[1] for p in pts]; dx = [0]; dy = [0]
        if 'x' in s.wrap: dx += [s.w] if min(xs) < 0 else [-s.w] if max(xs) > s.w else []
        if 'y' in s.wrap: dy += [s.h] if min(ys) < 0 else [-s.h] if max(ys) > s.h else []
        for a in dx:
            for b in dy: s.d.polygon([((x + a) * k, (y + b) * k) for x, y in pts], fill=c)
    def leaf(s, x, y, long, wide, a, c, c2):
        ca, sa = math.cos(a), math.sin(a); at = lambda u, v: (x + u * ca - v * sa, y + u * sa + v * ca)
        s.poly([at(0, 0), at(.3 * long, wide), at(.7 * long, .8 * wide), at(long, 0)], c); s.poly([at(0, 0), at(.3 * long, -wide), at(.7 * long, -.8 * wide), at(long, 0)], c2)
    def image(s): return s.im.resize((s.w, s.h), Image.LANCZOS)

def clump(s, rng, cx, cy, r, colors, size=9, light=1., thick=1., flat=.85, low=0.):
    """A ball of leaves, lit from above on the left"""
    n = int(r * r / size / size * 5.2 * thick)
    u = np.sqrt(rng.random(n)) * (1 + .13 * rng.normal(size=n)); t = rng.random(n) * 2 * np.pi; x, y = u * np.cos(t), u * np.sin(t); z = np.sqrt(np.maximum(0, 1 - np.minimum(1, u) ** 2))
    lit = (.42 * z - .62 * y - .22 * x) * .55 + .42; lit = lit * light + low + rng.normal(size=n) * .11
    order = np.argsort(z * .8 + rng.random(n) * .7 - y * .25)
    for i in order:
        b = lit[i]; a = math.atan2(y[i] + .5, x[i]) + rng.normal() * .8; L = size * (.7 + rng.random() * .8)
        s.leaf(cx + x[i] * r - math.cos(a) * L / 2, cy + y[i] * r * flat - math.sin(a) * L / 2, L, L * .3, a, ramp(colors, b), ramp(colors, b + .09))

def crown(s, rng, cx, cy, w, h, colors, balls=26, size=9, light=1.):
    p = [(rng.random() ** .6, rng.random() * 2 * math.pi) for _ in range(balls)]; p = [(a * math.cos(t), a * math.sin(t)) for a, t in p]; p.sort(key=lambda q: q[1] * .3 + rng.random() * .8 - (1 - q[0] ** 2) * .3)
    for i, (x, y) in enumerate(p):
        d = i / balls; clump(s, rng, cx + x * w, cy + y * h, min(w, h) * (.36 + rng.random() * .2), colors, size, light * (.62 + .42 * d), low=-.12 + .1 * d - y * .08)

def limb(s, rng, pts, widths, colors, light=1.):
    """A trunk or branch along points, in strokes"""
    P = np.array(pts, float); n = max(2, int(sum(np.hypot(*(P[1:] - P[:-1]).T)) / 5)); t = np.linspace(0, len(P) - 1, n); i = np.minimum(t.astype(int), len(P) - 2); f = (t - i)[:, None]
    f = f * f * (3 - 2 * f) * .5 + f * .5; q = P[i] * (1 - f) + P[i + 1] * f; W = np.interp(t, range(len(P)), widths); g = np.gradient(q, axis=0); g /= np.hypot(*g.T)[:, None] + 1e-9; m = np.stack([-g[:, 1], g[:, 0]], 1)
    s.poly([tuple(v) for v in np.concatenate([q + m * W[:, None], (q - m * W[:, None])[::-1]])], ramp(colors, .25 * light))
    for _ in range(int(n * W.mean() * .55)):
        k = rng.integers(0, n - 1); e = min(n - 1, k + rng.integers(3, 16)); v = rng.random() * 2 - 1; side = v * (1 if m[k][0] > 0 else -1)
        b = (.5 - .42 * side - .3 * abs(v) ** 3) * light + rng.normal() * .13; w = max(.6, W[k] * .07)
        s.poly([tuple(q[k] + m[k] * W[k] * v), tuple(q[(k + e) // 2] + m[(k + e) // 2] * (W[(k + e) // 2] * v + w)), tuple(q[e] + m[e] * W[e] * v), tuple(q[(k + e) // 2] + m[(k + e) // 2] * (W[(k + e) // 2] * v - w))], ramp(colors, b))

def bleed(im):  # color under what's transparent, so that edges don't get dark
    a = np.asarray(im).astype(float); al = a[..., 3:] / 255; c = a[..., :3] * al; out = a[..., :3].copy(); w = al.copy(); got = al[..., 0] > .5
    for r in (2, 6, 18, 60, 200):
        k = [uniform_filter(x, 2 * r + 1) for x in (c[..., 0], c[..., 1], c[..., 2], w[..., 0])]; ok = (k[3] > .002) & ~got
        for i in range(3): out[..., i][ok] = (k[i] / np.maximum(k[3], 1e-6))[ok]
        got |= ok
    return Image.fromarray(np.dstack([np.clip(out, 0, 255), a[..., 3]]).astype('uint8'))

def grass(rng):
    w = 1024; s = Sheet(w, w, (10, 62, 14, 255), 'xy'); a, b, c = fbm(rng, w, w, 4), fbm(rng, w, w, 7), fbm(rng, w, w, 16, 3)
    n = 30000; X, Y = rng.random(n) * w, rng.random(n) * w
    for i in range(n):
        x, y = X[i], Y[i]; d = i / n; k = (int(y), int(x)); v = .16 + .34 * d + (a[k] - .5) * .42 + (c[k] - .5) * .4 + rng.normal() * .11 + max(0, b[k] - .66) * 1.5
        L = 6 + rng.random() * 9; t = rng.random() * 6.283; s.leaf(x, y, L, L * .36, t, ramp(GRASS, v), ramp(GRASS, v + .07))
    for _ in range(26):
        x, y = rng.random(2) * w; c = [(222, 120, 104), (128, 96, 190), (232, 214, 96)][rng.integers(3)]
        for _ in range(rng.integers(3, 9)): px, py = x + rng.normal() * 12, y + rng.normal() * 12; s.leaf(px, py, 5, 2.4, rng.random() * 6, c, tuple(min(255, q + 26) for q in c))
    return s.image().convert('RGB')
def litter(rng):  # darker moss with fallen leaves
    w = 1024; s = Sheet(w, w, (14, 48, 22, 255), 'xy'); a, c = fbm(rng, w, w, 5), fbm(rng, w, w, 18, 3); n = 26000; X, Y = rng.random(n) * w, rng.random(n) * w; old = [(38, 34, 14), (72, 62, 20), (112, 98, 34), (150, 132, 50), (184, 164, 72), (212, 196, 104)]
    for i in range(n):
        k = (int(Y[i]), int(X[i])); d = i / n; v = .08 + .34 * d + (a[k] - .5) * .5 + (c[k] - .5) * .35 + rng.normal() * .1; L = 6 + rng.random() * 9; t = rng.random() * 6.283; r = old if rng.random() < .10 + .25 * max(0, c[k] - .5) else COOL
        s.leaf(X[i], Y[i], L, L * .36, t, ramp(r, v), ramp(r, v + .07))
    return s.image().convert('RGB')
def bark(rng):
    w, h = 512, 1024; s = Sheet(w, h, (58, 56, 24, 255), 'xy'); ridge = fbm(rng, w, h, 9, 3, 2); moss = fbm(rng, w, h, 4, 4, 5); n = 15000
    M = [(30, 34, 12), (62, 70, 20), (100, 112, 32), (138, 152, 48), (172, 184, 74), (204, 212, 116)]; B = [(30, 22, 12), (58, 44, 22), (92, 72, 36), (128, 104, 56), (160, 136, 80), (190, 168, 112)]; T = [(30, 60, 48), (52, 96, 76), (84, 134, 106), (116, 168, 136), (150, 196, 166), (184, 216, 192)]
    X, Y = rng.random(n) * w, rng.random(n) * h
    for i in range(n):
        x, y = X[i], Y[i]; k = (int(y), int(x)); v = .12 + .22 * i / n + ridge[k] * .5 + rng.normal() * .1; m = moss[k]; r = T if m > .8 and rng.random() < .5 else M if m + rng.normal() * .16 > .42 else B; L = 12 + rng.random() * 34; q = 1.4 + rng.random() * 3.4; a = math.pi / 2 + rng.normal() * .12
        s.leaf(x, y, L, q, a, ramp(r, v), ramp(r, v - .08))
    return s.image().convert('RGB')
def rock(rng):
    w = 512; s = Sheet(w, w, (60, 78, 70, 255), 'xy'); a, m = fbm(rng, w, w, 4), fbm(rng, w, w, 3); G = [(30, 44, 44), (56, 74, 70), (86, 106, 98), (120, 140, 126), (156, 172, 154), (190, 202, 184)]
    for i in range(6000):
        x, y = rng.random(2) * w; k = (int(y), int(x)); v = .1 + a[k] * .7 + rng.normal() * .1; r = GRASS if m[k] + rng.normal() * .1 > .56 else G; L = 8 + rng.random() * 18; s.leaf(x, y, L, L * .34, rng.normal() * .5 + .5, ramp(r, v), ramp(r, v + .07))
    return s.image().convert('RGB')
def brick(rng):  # old masonry with moss
    w = 512; s = Sheet(w, w, (26, 38, 34, 255), 'xy'); a, m = fbm(rng, w, w, 5), fbm(rng, w, w, 3); G = [(26, 36, 36), (54, 66, 62), (88, 102, 92), (126, 138, 120), (164, 172, 148), (200, 204, 176)]
    for row in range(8):
        x = (row % 2) * 40 + rng.random() * 12; end = x + w
        while x < end - 30:
            L = min(end - x, 60 + rng.random() * 70); L = end - x if end - x - L < 40 else L; y = row * 64; tone = .42 + rng.random() * .16; j = lambda: rng.random() * 4
            s.poly([(x + 3 + j(), y + 3 + j()), (x + L - 3 - j(), y + 3 + j()), (x + L - 3 - j(), y + 61 - j()), (x + 3 + j(), y + 61 - j())], ramp(G, tone - .12))
            for _ in range(int(L * 1.5)):
                u, v = rng.random(), rng.random(); e = min(u, 1 - u) * L / 9; f = min(v, 1 - v) * 7; edge = min(1, e, f); l = 7 + rng.random() * 12; px, py = x + 6 + u * (L - 12), y + 6 + v * 52
                s.leaf(px - l / 2, py, l, l * .3, rng.normal() * .4, ramp(G, tone + (a[int(py) % w, int(px) % w] - .5) * .3 + (.5 - v) * .22 - (1 - edge) * .16 + rng.normal() * .05), ramp(G, tone + (.5 - v) * .2 - (1 - edge) * .16))
            x += L
    for _ in range(5200):
        x, y = rng.random(2) * w; k = m[int(y), int(x)] + (.16 if y % 64 < 12 else 0) + rng.normal() * .08
        if k > .68: l = 6 + rng.random() * 8; v = .2 + rng.random() * .4; s.leaf(x, y, l, l * .36, rng.random() * 6.28, ramp(GRASS, v), ramp(GRASS, v + .08))
    return s.image().convert('RGB')
def bank(rng):  # undergrowth on a slope: dark and bluish, lighter on top
    w, h = 1024, 512; s = Sheet(w, h, (6, 40, 38, 255), 'x'); a = fbm(rng, w, h, 6)
    for i in range(15000):
        x, y = rng.random() * w, rng.random() * h; d = i / 15000; v = .02 + .2 * d + (a[int(y), int(x)] - .5) * .55 + rng.normal() * .1 + max(0, .3 - y / h) * .7 + max(0, y / h - .82) * .9; L = 8 + rng.random() * 13; s.leaf(x, y, L, L * .34, math.pi / 2 + rng.normal() * 1.1, ramp(COOL, v), ramp(COOL, v + .08))
    for _ in range(34):
        x, y = rng.random() * w, h * (.25 + rng.random() * .6); q = rng.random(); clump(s, rng, x, y, 18 + rng.random() * 26, LEAF if q < .6 else COOL, 9, .9, .8, .6, -.1)
        if q > .75:
            c = [(104, 96, 206), (226, 126, 104), (236, 214, 110)][rng.integers(3)]
            for _ in range(10): s.leaf(x + rng.normal() * 24, y + rng.normal() * 10, 7, 3, rng.random() * 6, c, tuple(min(255, k + 30) for k in c))
    return s.image().convert('RGB')
def panel(rng):  # the forest behind the walls, opaque, going on sideways
    w, h = 2048, 1024; s = Sheet(w, h, (118, 188, 142, 255), 'x'); g = np.linspace(0, 1, h * 2)[:, None]; stops = np.array([(58, 128, 74), (98, 172, 112), (150, 208, 160), (128, 184, 150), (40, 96, 74)], float)
    col = np.stack([np.interp(g[:, 0], [0, .3, .55, .68, 1], stops[:, k]) for k in range(3)], 1); s.im.paste(Image.fromarray(np.repeat(col[:, None], w * 2, 1).astype('uint8')).convert('RGBA')); s.d = ImageDraw.Draw(s.im)
    for i in range(15): x = (i + rng.random()) * w / 15; r = 13 + rng.random() * 12; limb(s, rng, [(x, h * .74), (x + rng.normal() * 14, h * .4), (x + rng.normal() * 30, 0)], [r * 1.5, r, r * .8], MIST, .8)
    for i in range(34): clump(s, rng, rng.random() * w, h * (.02 + rng.random() * .46), 70 + rng.random() * 60, MIST, 12, .95, .5)
    for i in range(16): clump(s, rng, (i + rng.random()) * w / 16, h * (.66 + rng.random() * .05), 44 + rng.random() * 30, MIST, 10, .8, .7)
    for i in range(7):
        x = (i + .2 + rng.random() * .6) * w / 7; r = 30 + rng.random() * 22; lean = rng.normal() * 120; y = h * (.8 + rng.random() * .04)
        for k in (-1, 0, 1): limb(s, rng, [(x + k * r * 2.5, y + 16), (x + k * r * .6, y - 90)], [r * .3, r * .55], PALE, .72)
        limb(s, rng, [(x, y), (x + lean * .15, y - 170), (x + lean * .6, y - 400), (x + lean, -20)], [r * 1.5, r * .9, r * .72, r * .7], PALE, .85)
        limb(s, rng, [(x + lean * .5, y - 340), (x + lean * .5 + 100 * rng.choice([-1, 1]), y - 560)], [r * .4, r * .2], PALE, .8)
    mid = [tuple(int(a * .55 + b * .45) for a, b in zip(p, q)) for p, q in zip(LEAF, MIST)]
    for i in range(30): clump(s, rng, (i + rng.random()) * w / 30, h * (.0 + rng.random() * .32), 90 + rng.random() * 55, mid, 13, 1, .8)
    for i in range(22): clump(s, rng, (i + rng.random()) * w / 22, h * (.79 + rng.random() * .06), 54 + rng.random() * 40, mid, 11, .9, .9, .8)
    for i in range(46): clump(s, rng, (i + rng.random()) * w / 46, h * (.93 + rng.random() * .08), 60 + rng.random() * 30, COOL, 11, .7, .9, .7, -.05)
    return s.image().convert('RGB')
def tree(rng):
    w = 1024; s = Sheet(w, w); limb(s, rng, [(512, 1030), (506, 860), (520, 700), (512, 560)], [92, 54, 48, 40], WOOD, .85)
    for k in (-1, 1): limb(s, rng, [(512 + k * 120, 1034), (512 + k * 58, 960), (512 + k * 20, 860)], [16, 26, 34], WOOD, .8)
    for x, y, r in ((290, 480, 26), (740, 470, 28), (410, 420, 22), (620, 400, 20)): limb(s, rng, [(512 + (x - 512) * .12, 700), (512 + (x - 512) * .6, 590), (x, y)], [r * 1.3, r, r * .5], WOOD, .85)
    crown(s, rng, 512, 330, 360, 215, LEAF, 46, 12); return bleed(s.image())
def bush(rng): s = Sheet(512, 512); crown(s, rng, 256, 300, 150, 120, LEAF, 26, 9, 1.08); return bleed(s.image())
def bough(rng):  # leaves that hang in from above
    w, h = 1024, 512; s = Sheet(w, h)
    for i in range(7): x = (i + .5) * w / 7; limb(s, rng, [(512, -30), (x * .6 + 205, 70), (x, 90 + rng.random() * 50)], [16, 9, 3], WOOD, .5)
    for i in range(44): x = 70 + rng.random() * (w - 140); e = 1 - abs(x / w - .5) * 1.5; clump(s, rng, x, rng.random() ** 1.3 * 300 * max(.2, e) + 20, 44 + rng.random() * 34, LEAF, 15, .8 + .3 * rng.random(), .75, .85, -.05)
    return bleed(s.image())
def tuft(rng):
    w, h = 512, 256; s = Sheet(w, h)
    for i in range(520):
        x = 256 + rng.normal() * 95; L = (60 + rng.random() * 130) * math.exp(-((x - 256) / 190) ** 2); a = -math.pi / 2 + (x - 256) / 420 + rng.normal() * .28; v = .2 + .5 * i / 520 + rng.normal() * .08; q = 2.2 + rng.random() * 2.4; tip = (x + math.cos(a) * L + (x - 256) * .1, h - 4 + math.sin(a) * L)
        s.poly([(x - q, h), (x + (tip[0] - x) * .5 - q * .7, h + (tip[1] - h) * .62), tip, (x + (tip[0] - x) * .5 + q * .7, h + (tip[1] - h) * .62), (x + q, h)], ramp(GRASS, v))
    return bleed(s.image())
def fern(rng):
    s = Sheet(512, 512)
    for i in range(17):
        a = -math.pi / 2 + (i / 16 - .5) * 2.5 * (1 if i % 2 else -1) + rng.normal() * .08; L = 200 + rng.random() * 50; v = .28 + .5 * i / 17; n = 24
        for k in range(n):
            t = k / n; b = a + (1 if math.cos(a) > 0 else -1) * t * t * .9; x = 256 + math.cos(a) * L * t; y = 490 + math.sin(a) * L * t + t * t * 70
            for e in (-1, 1): z = (1 - t) * 44 * min(1, t * 5 + .3) + 6; s.leaf(x, y, z, z * .17 + 1, b + e * 1.05, ramp(COOL if i % 3 else LEAF, v), ramp(LEAF, v + .1))
    return bleed(s.image())
def flowers(rng):  # a patch on the ground, from above
    s = Sheet(512, 512); C = [[(150, 50, 40), (214, 92, 72), (244, 140, 112), (255, 196, 170)], [(160, 70, 60), (228, 116, 84), (250, 170, 120), (255, 220, 180)]]
    for i in range(2600):
        u = rng.random() ** .6 * 235 * (.8 + .2 * math.sin(i)); t = rng.random() * 6.283; x, y = 256 + u * math.cos(t), 256 + u * math.sin(t)
        if rng.random() < .35: v = .3 + rng.random() * .4; s.leaf(x, y, 12, 4, rng.random() * 6, ramp(GRASS, v), ramp(GRASS, v + .1)); continue
        c = C[rng.integers(2)]; v = i / 2600 * .6 + rng.random() * .4
        for k in range(5): a = k * 1.2566 + t; s.leaf(x, y, 6.5, 2.6, a, ramp(c, v), ramp(c, v + .15))
        s.leaf(x - 1.5, y, 3, 1.5, 0, (255, 236, 150), (255, 244, 180))
    return bleed(s.image())
def lily(rng):
    s = Sheet(512, 512)
    for i in range(15):
        x, y = 90 + rng.random(2) * 332; r = 26 + rng.random() * 34; a0 = rng.random() * 6.283; pts = [(x, y)] + [(x + r * math.cos(a0 + .25 + t * 5.8), y + r * math.sin(a0 + .25 + t * 5.8)) for t in np.linspace(0, 1, 26)]; v = .45 + rng.random() * .25; s.poly(pts, ramp(GRASS, v))
        for t in np.linspace(.04, .96, 13): b = a0 + .25 + t * 5.8; s.leaf(x, y, r * .94, r * .1, b, ramp(GRASS, v + .1), ramp(GRASS, v - .05))
        if i % 4 == 0:
            for ring, L in ((9, 20), (7, 13)):
                for k in range(ring): s.leaf(x, y, L, L * .28, k / ring * 6.283 + L, (246, 186, 206), (255, 226, 232))
    return bleed(s.image())
ALL = dict(grass=grass, litter=litter, bark=bark, rock=rock, brick=brick, bank=bank, panel=panel, tree=tree, bush=bush, bough=bough, tuft=tuft, fern=fern, flowers=flowers, lily=lily)
if __name__ == '__main__':
    for n in sys.argv[1:] or ALL: ALL[n](np.random.default_rng(sum(map(ord, n)))).save(OUT / f'{n}.webp', quality=88, method=4, exact=True); print(n, flush=True)
