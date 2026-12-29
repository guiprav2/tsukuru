#!/usr/bin/env python3
"""Measures and checks maps. All positions are room pixels, whatever size a picture has.
Nothing here changes a room. It uses the one open in the builder, or with --room x.zip an exported one, or with
--size 28x21 (in tiles, of 32 px or --tile) none at all, which is enough for pictures. These go before the command.

  mapkit.py ruler ART OUT --box x1,y1,x2,y2 [--zoom 6]   part of a picture, enlarged, with a labeled grid, to measure edges
  mapkit.py outline ART OUT                              a picture with the room's rectangles outlined on it, at 2x
  mapkit.py samples ART OUT --box x1,y1,x2,y2 ...        loose parts of a finished map on a plain sheet, as a style reference
  mapkit.py boxes PICTURE                                where each separate thing in a transparent picture is
  mapkit.py pieces PICTURE OUT --keep x1,y1,x2,y2[,dx,dy] ...   only those parts of a transparent picture, moved by dx, dy
  mapkit.py cut ART OUT --shape "x,y x,y x,y ..." ... [--trim x,y ...]   exact pixels of a picture inside polygons, the rest
                                                         transparent. --trim eats leftovers of the background from the
                                                         edges in: pixels like those around these spots
  mapkit.py patch ORIGINAL OUT REPAINTED --box x1,y1,x2,y2 ...   the original with only these parts of a repainted copy
  mapkit.py over BASE OUT PICTURE ...                    transparent pictures laid over a base, to look at
  mapkit.py reach --from x,y --to x,y [--to ...] [--height 88] [--state Open ...] [--out where.png]
                                                         whether a character can walk there, by the builder's own rules.
                                                         --state tries a state wherever a rectangle has one of that name

                                                         x,y means the top of a bridge there, and x,y,0 the ground under it

  mapkit.py floor ART OUT [--shade]                      a square floor painted from straight above, laid down as the floor of an
                                                         isometric room. Its top edge goes to the back wall on the right (y = 0).
                                                         --shade darkens it a little along the edges

  mapkit.py spot x,y ... [--from-picture]                in an isometric room, where the ground at places on the floor is on the picture,
                                                         or the other way around

In isometric rooms, everything goes by the picture's pixels, except reach and spot, which go by the floor.
ART can be image:<name> for an image in the room."""
import argparse, io, json, math, os, re, subprocess, sys, tempfile, zipfile
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))

def bridge(op, args=None, out=None):
    cmd = ['node', os.path.join(HERE, 'tsukuru.mjs'), op, json.dumps(args or {})] + (['--out', out] if out else [])
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: sys.exit(r.stderr.strip() or r.stdout.strip())
    try: return json.loads(r.stdout)
    except ValueError: return r.stdout

room_file = None

def zipped():
    global room_file
    if not room_file:
        if a.room: room_file = zipfile.ZipFile(a.room)
        else:
            with tempfile.TemporaryDirectory() as d:
                bridge('room.export', out=d + '/room.zip')
                room_file = zipfile.ZipFile(io.BytesIO(open(d + '/room.zip', 'rb').read()))
    return room_file

def room():
    import yaml; z = zipped(); r = yaml.load(z.read('room.yaml' if 'room.yaml' in z.namelist() else 'room.json'), getattr(yaml, 'CSafeLoader', yaml.SafeLoader)); by = 32 if r.get('version', 1) < 2 else 1  # they were in tiles before
    for l in r['layers']:
        for t in l['rects']: t.update({n: t[n] * by for n in 'xywh'})
    return r

def room_size():
    if a.size: (cols, rows), tile = map(int, a.size.split('x')), a.tile
    else: r = room(); cols, rows, tile = r['cols'], r['rows'], r.get('tile', 32)
    return cols * tile, rows * tile

def view():
    'headroom of an isometric room, or None. As in helpers/view.js'
    return None if a.size else room().get('headroom', 0) if room().get('view') == 'isometric' else None

def to_picture(x, y, size): return x - y + size[1], (x + y) / 2 + view()

def to_floor(x, y, size): x -= size[1]; y -= view(); return x / 2 + y, y - x / 2

def picture_size(size): return size if view() is None else (sum(size), math.ceil(sum(size) / 2) + view() + room().get('footroom', 0))

def height_at(r, x, y):
    'As in helpers/view.js. x and y can be arrays'
    tall, low = r.get('tall', 0), r.get('low', 0); rises = r.get('rises')
    if not rises: return tall
    far = (x - r['x']) / r['w'] if rises[0] == 'x' else (y - r['y']) / r['h']
    return low + (tall - low) * np.clip(far if rises[1] == '+' else 1 - far, 0, 1)

def ground():
    'The tall rectangles that are ground, as in groundOf in helpers/view.js'
    global boxes_there
    if boxes_there is None:
        rects = [] if view() is None else [r for l in room()['layers'] if l['visible'] for r in l['rects']]
        if any(r.get('under') for r in rects):
            at = json.dumps('file://' + os.path.join(HERE, '../helpers/view.js'))
            run = subprocess.run(['node', '-e', f"import({at}).then(v => console.log(JSON.stringify(v.boxesOf(JSON.parse(require('fs').readFileSync(0))))))"], input=json.dumps(rects), capture_output=True, text=True)
            if run.returncode: sys.exit(run.stderr)
            boxes_there = json.loads(run.stdout)
        else: boxes_there = [r for r in rects if r.get('tall') and 'states' not in r]
    return boxes_there

boxes_there = None

def surfaces(x, y):
    'How high one can stand at a place, from the bottom up, as in groundOf in helpers/view.js'
    here = [(r.get('under', 0), height_at(r, x, y)) for r in ground() if r['x'] <= x < r['x'] + r['w'] and r['y'] <= y < r['y'] + r['h']]
    base = max([0] + [hi for lo, hi in here if not lo])
    return sorted({s for s in [base] + [hi for lo, hi in here if lo] if s >= base and not any(lo and lo <= s < hi for lo, hi in here)})

def ground_at(x, y, up=None): s = surfaces(x, y); return s[-1] if up is None else max([v for v in s if v <= up + climb()] or s[:1])

def climb(): return float(re.search(r'CLIMB = ([\d.]+)', open(os.path.join(HERE, '../helpers/collision.js')).read())[1])

def spot(a, size):
    if view() is None: sys.exit('Only isometric rooms have another floor than their picture')
    for p in a.at:
        x, y, *up = numbers(p)
        if not a.from_picture: u, v = to_picture(x, y, size); v -= ground_at(x, y, *up)
        else:
            inside = lambda q, up: any(r.get('under', 0) < up <= height_at(r, *q) and r['x'] <= q[0] < r['x'] + r['w'] and r['y'] <= q[1] < r['y'] + r['h'] for r in ground())
            u, v = next((q for up in range(max([0] + [r['tall'] for r in ground()]), 0, -1) for q in [to_floor(x, y + up, size)] if inside(q, up)), to_floor(x, y, size))
        print(p, '->', round(u, 1), round(v, 1))

def load(path):
    if not path.startswith('image:'): data = open(path, 'rb').read()
    else:
        images = {i['name']: i['file'] for i in room()['images']}
        data = zipped().read(images.get(path[6:]) or sys.exit(f"The room has no image {path[6:]}, only: {', '.join(images)}"))
    return Image.open(io.BytesIO(data)).convert('RGBA')

numbers = lambda text: [float(v) for v in text.split(',')]
font = lambda size: ImageFont.load_default(size)

def scale(im, size):
    if abs(im.width / im.height - size[0] / size[1]) > 0.01: sys.exit(f"{im.size} doesn't have the room's proportions, {size}")
    return im.width / size[0]

def ruler(a, size):
    im = load(a.art); k = scale(im, size); x1, y1, x2, y2 = numbers(a.box); z = a.zoom
    part = im.crop([round(v * k) for v in (x1, y1, x2, y2)]).resize((round((x2 - x1) * z), round((y2 - y1) * z)), 0)
    out = Image.new('RGBA', part.size, (0, 160, 0, 255)); out.alpha_composite(part); d = ImageDraw.Draw(out)
    for v in range(int(-(-x1 // 10) * 10), int(x2) + 1, 10):
        x = (v - x1) * z; d.line((x, 0, x, out.height), fill=(255, 255, 0) if v % 20 == 0 else (120, 120, 60))
        if v % 20 == 0: d.text((x + 2, 1), str(v), fill=(0, 255, 255), font=font(14), stroke_width=2, stroke_fill=(0, 0, 0))
    for v in range(int(-(-y1 // 10) * 10), int(y2) + 1, 10):
        y = (v - y1) * z; d.line((0, y, out.width, y), fill=(255, 255, 0) if v % 20 == 0 else (120, 120, 60))
        if v % 20 == 0: d.text((2, y + 1), str(v), fill=(0, 255, 255), font=font(14), stroke_width=2, stroke_fill=(0, 0, 0))
    out.save(a.out)

def outline(a, size):
    floor, size = size, picture_size(size); im = load(a.art); scale(im, size); im = im.resize((size[0] * 2, size[1] * 2), 1).convert('RGB'); d = ImageDraw.Draw(im)
    colors = [(255, 0, 255), (0, 255, 255), (255, 255, 0), (0, 255, 0), (255, 80, 80), (120, 160, 255), (255, 160, 0), (255, 255, 255)]
    for i, layer in enumerate(l for l in room()['layers'] if l['visible']):
        for r in layer['rects']:
            x, y, w, h = (r[n] for n in 'xywh'); tall = r.get('tall', 0)
            if view() is None: d.rectangle((2 * x, 2 * y, 2 * (x + w) - 1, 2 * (y + h) - 1), outline=colors[i % 8], width=2); continue
            low = [tuple(2 * v for v in to_picture(*p, floor)) for p in ((x, y), (x + w, y), (x + w, y + h), (x, y + h))]; high = [(u, v - 2 * height_at(r, *p)) for (u, v), p in zip(low, ((x, y), (x + w, y), (x + w, y + h), (x, y + h)))]
            low = [(u, v - 2 * r.get('under', 0)) for u, v in low]
            for line in [low + low[:1]] + ([high + high[:1]] + [[p, q] for p, q in zip(low, high)] if tall else []): d.line(line, fill=colors[i % 8], width=2)
        print(layer['name'], colors[i % 8])
    im.save(a.out)

def boxes(a, size):
    from scipy import ndimage as nd
    im = load(a.art); k = scale(im, size); alpha = np.array(im)[..., 3]; lab, n = nd.label(alpha > 100, np.ones((3, 3)))
    for i, o in enumerate(nd.find_objects(lab)):
        area = int((lab[o] == i + 1).sum())
        if area > 60: print([round(v / k, 1) for v in (o[1].start, o[0].start, o[1].stop, o[0].stop)], area, 'px')
    print('see-through pixels (glow, shadow or soft edges):', int(((alpha > 0) & (alpha <= 100)).sum()))

def pieces(a, size):
    im = load(a.art); k = scale(im, size); px = np.array(im); px[px[..., 3] < 48] = 0; out = Image.new('RGBA', im.size)
    for keep in a.keep:
        x1, y1, x2, y2, dx, dy = (numbers(keep) + [0, 0])[:6]
        part = Image.fromarray(px).crop([round(v * k) for v in (x1, y1, x2, y2)])
        layer = Image.new('RGBA', im.size); layer.paste(part, (round((x1 + dx) * k), round((y1 + dy) * k))); out.alpha_composite(layer)
    out.save(a.out, optimize=True)

def cut(a, size):
    im = load(a.art); k = scale(im, size); mask = Image.new('1', im.size); d = ImageDraw.Draw(mask)
    for shape in a.shape: d.polygon([tuple(v * k for v in numbers(p)) for p in shape.split()], fill=1)
    px = np.array(im); keep = np.array(mask)
    if a.trim:
        from scipy import ndimage as nd
        spots = [px[max(0, round(y * k) - 5):round(y * k) + 6, max(0, round(x * k) - 5):round(x * k) + 6, :3].reshape(-1, 3) for x, y in map(numbers, a.trim)]
        colors = np.unique(np.concatenate(spots), axis=0).astype(int); ys, xs = np.nonzero(keep); like = np.zeros_like(keep)
        like[ys, xs] = [np.abs(colors - c).sum(1).min() < 24 for c in px[ys, xs, :3].astype(int)]
        eaten = nd.binary_propagation(~keep, mask=~keep | like); print('trimmed', int((eaten & keep).sum()), 'px'); keep &= ~eaten
        lab, n = nd.label(keep, np.ones((3, 3))); areas = np.bincount(lab.ravel()); areas[0] = 0; keep = areas[lab] > areas.max() * 0.03  # crumbs
    px[~keep] = 0; Image.fromarray(px).save(a.out, optimize=True)

def patch(a, size):
    im = load(a.art); new = load(a.repainted); k = scale(im, size); scale(new, size); new = new.resize(im.size, 1); mask = np.zeros((im.height, im.width))
    for box in a.box:
        # Fades in over the outer 4 px, so that no seam shows
        x1, y1, x2, y2 = (v * k for v in numbers(box)); x = np.arange(im.width) + 0.5; y = np.arange(im.height) + 0.5
        near = np.minimum(np.minimum(x - x1, x2 - x)[None, :], np.minimum(y - y1, y2 - y)[:, None]); mask = np.maximum(mask, np.clip(near / (4 * k), 0, 1))
    Image.composite(new, im, Image.fromarray((mask * 255).round().astype(np.uint8))).save(a.out, optimize=True)

def samples(a, size):
    im = load(a.art); k = scale(im, size); parts = [im.crop([round(v * k) for v in numbers(b)]) for b in a.box]
    out = Image.new('RGB', (1536, 1152), (60, 60, 60)); x = y = 24; row = wide = 0
    for part in sorted(parts, key=lambda p: -p.height):
        if x > 24 and x + part.width > out.width - 24: x, y, row = 24, y + row + 40, 0
        if x + part.width > out.width or y + part.height > out.height: sys.exit("They don't all fit: give fewer or smaller parts")
        out.paste(part.convert('RGB'), (x, y)); x += part.width + 40; row = max(row, part.height); wide = max(wide, x - 16)
    out.crop((0, 0, wide, y + row + 24)).save(a.out)

def floor(a, size):
    if view() is None: sys.exit('Only isometric rooms need this')
    w, h = size; W, H = picture_size(size); k = 2; fine = 2  # out at 2x, from 4 places per pixel
    im = np.asarray(load(a.art).convert('RGB').resize((w * k, h * k), Image.LANCZOS), dtype=np.float32); out = np.zeros((H * k, W * k, 4), dtype=np.float32)
    for dy in range(fine):
        for dx in range(fine):
            X = (np.arange(W * k, dtype=np.float32)[None] + (dx + 0.5) / fine) / k - h; Y = (np.arange(H * k, dtype=np.float32)[:, None] + (dy + 0.5) / fine) / k - view()
            x, y = X / 2 + Y, Y - X / 2; on = (x >= 0) & (x < w) & (y >= 0) & (y < h); x, y = x[on], y[on]; c = im[(y * k).astype(int), (x * k).astype(int)]
            if a.shade: c = c * (1 - 0.16 * np.exp(-np.minimum(np.minimum(x, w - x), np.minimum(y, h - y)) / 16))[:, None]
            out[on] += np.column_stack([c, np.full(len(c), 1, np.float32)])
    n = out[..., 3]; out[..., :3] /= np.maximum(n, 1)[..., None]; out[..., 3] = np.where(n >= fine * fine / 2, 255, 0)
    Image.fromarray(np.clip(out, 0, 255).round().astype(np.uint8)).save(a.out, optimize=True)

def over(a, size):
    base = load(a.art).resize((size[0] * 2, size[1] * 2), 1)
    for p in a.pictures: base.alpha_composite(load(p).resize(base.size, 1))
    base.convert('RGB').save(a.out)

def solids(size, states):
    """How solid each pixel is, from 0 to 1, made like solidMap in helpers/collision.js, as (from, solid) for each storey"""
    r = room(); shown = [l for l in r['layers'] if l['visible']]; fine = 4
    at = lambda name: json.dumps('file://' + os.path.join(HERE, '../helpers', name)); split = 'null' if view() is None else 'storeysOf(layers)'
    code = f"let {{ autotile }} = await import({at('autotile.js')}); let {{ storeysOf }} = await import({at('view.js')}); let {{ layers, width, height, tile }} = JSON.parse(require('fs').readFileSync(0)); console.log(JSON.stringify(({split} || [{{ from: 0, layers }}]).map(s => ({{ ...s, shapes: s.layers.map(l => l.autotile ? autotile(l.rects, width, height, tile) : []) }}))))"
    run = subprocess.run(['node', '-e', '(async () => {' + code + '})()'], input=json.dumps({'tile': 32, **r, 'layers': shown, 'width': size[0], 'height': size[1]}), capture_output=True, text=True)
    if run.returncode: sys.exit(run.stderr)
    solid = None
    def put(cover, on):
        nonlocal solid
        solid = solid + cover * (1 - solid) if on else solid * (1 - cover)
    iso = view() is not None
    def box(x, y, w, h):
        cols = np.clip(np.minimum(np.arange(size[0]) + 1, x + w) - np.maximum(np.arange(size[0]), x), 0, 1)
        rows = np.clip(np.minimum(np.arange(size[1]) + 1, y + h) - np.maximum(np.arange(size[1]), y), 0, 1)
        return rows[:, None] * cols[None, :]
    def path(d):
        whole = Image.new('1', (size[0] * fine, size[1] * fine))
        for sub in d.split('Z')[:-1]:
            points = []
            for kind, text in re.findall('([MLHVQ])([^MLHVQ]*)', sub):
                v = [float(n) for n in text.split()]
                if kind == 'H': points.append((v[0], points[-1][1]))
                elif kind == 'V': points.append((points[-1][0], v[0]))
                elif kind == 'Q':
                    (x0, y0), (x1, y1, x2, y2) = points[-1], v
                    points += [((1 - t) ** 2 * x0 + 2 * t * (1 - t) * x1 + t * t * x2, (1 - t) ** 2 * y0 + 2 * t * (1 - t) * y1 + t * t * y2) for t in (n / 8 for n in range(1, 9))]
                else: points.append(tuple(v))
            part = Image.new('1', whole.size); ImageDraw.Draw(part).polygon([(x * fine - 0.5, y * fine - 0.5) for x, y in points], fill=1)
            whole = ImageChops.logical_xor(whole, part)  # holes are paths too
        return np.array(whole).reshape(size[1], fine, size[0], fine).mean((1, 3))
    def paint(l, shapes):
        for shape in shapes: put(path(shape['d']), shape['color'] in r['solid'])
        for t in l['rects']:
            area = [t[n] for n in 'xywh']; high = None
            if t.get('states'): high = next((s for s in t['states'] if s['name'] in states), t['states'][t['state']])['solid']
            if high is None:
                if not l['autotile']: put(box(*area), t['color'] in r['solid'])
                continue
            if l['autotile']: put(box(*area), False)
            x, y, w, h = area; across = min(high, w) if iso else w; deep = min(high, h)  # baseOf in helpers/view.js
            put(box(x + (w - across) / 2, y + (h - deep) / (2 if iso else 1), across, deep), True)
    out = []
    for storey in json.loads(run.stdout):
        solid = np.zeros((size[1], size[0]))
        for l, shapes in zip(storey['layers'], storey['shapes']): paint(l, shapes)
        if radius := min(r.get('radius', 24), *(n / 2 for n in size)) if iso else 0:  # the floor's corners
            x, y = (np.maximum(0, radius - np.minimum(np.arange(n) + 0.5, n - np.arange(n) - 0.5)) for n in size)
            put(np.clip(np.hypot(x[None, :], y[:, None]) - radius + 0.5, 0, 1), True)
        out.append((storey['from'], solid))
    return out

def levels(size):
    'Every height that one can stand at, for each pixel, as surfaces does: a list of (up, px free over it), nan where there are fewer'
    W, H = size; base = np.zeros((H, W)); xs, ys = np.arange(W)[None, :] + 0.5, np.arange(H)[:, None] + 0.5; bridges = []
    for t in ground():
        x, y, w, h = (t[n] for n in 'xywh'); part = height_at(t, xs[:, x:x + w], ys[y:y + h]); box = (slice(y, y + h), slice(x, x + w))
        if t.get('under'): whole = np.full((H, W), np.nan); whole[box] = part; bridges.append((t['under'], whole))
        else: np.maximum(base[box], part, out=base[box])
    out = []
    for top in [base] + [b for _, b in bridges]:
        up = np.where(top >= base, top, np.nan); free = np.full((H, W), np.inf)
        for lo, hi in bridges:
            there = ~np.isnan(hi)
            up[there & (lo <= up) & (up < hi)] = np.nan
            np.minimum(free, np.where(there & (lo > up), lo - up, np.inf), out=free)
        for had, _ in out: up[had == up] = np.nan
        out.append((up, free))
    if len(out) == 1: return out
    order = np.argsort(np.stack([u for u, _ in out]), axis=0); ups, frees = (np.take_along_axis(np.stack(s), order, 0) for s in zip(*out))
    return [(u, f) for u, f in zip(ups, frees) if not np.isnan(u).all()]

def reach(a, size):
    from collections import deque
    r = room(); storeys = solids(size, a.state); names = {s['name'] for l in r['layers'] for t in l['rects'] for s in t.get('states', [])}
    if missing := set(a.state) - names: sys.exit(f"No rectangle has a state called {', '.join(missing)}, only: {', '.join(sorted(names))}")
    height = a.height or (r['sprites'][0]['height'] if r['sprites'] else 56); code = open(os.path.join(HERE, '../helpers/collision.js')).read()
    # The feet, as overlap in helpers/collision.js: points in an ellipse, none in anything over half solid
    foot = re.search((r'FOOT' if view() is None else r'ROUND') + r' = { x: ([\d.]+), y: ([\d.]+) }', code)
    fx, fy = (float(foot[n]) * height / 56 for n in (1, 2)); W, H = size; pad = 64; step = climb(); head = height * eval(re.search(r'HEAD = ([\d ./]+);', code)[1])
    points = [(0, 0)] + [(math.cos(t) * n, math.sin(t) * n) for i in range(24) for t in [i * math.pi / 12] for n in ([1, 0.5] if i % 3 == 0 else [1])]
    shift = lambda big, i, j: big[pad + j:pad + j + H, pad + i:pad + i + W]
    inside = []
    for _, solid in storeys:
        full = np.zeros((H, W)); big = np.pad(solid, pad)
        for px, py in points:
            x, y = px * fx - 0.5, py * fy - 0.5; i, j = math.floor(x), math.floor(y); u, v = x - i, y - j
            full += np.maximum(0, (shift(big, i, j) * (1 - u) + shift(big, i + 1, j) * u) * (1 - v) + (shift(big, i, j + 1) * (1 - u) + shift(big, i + 1, j + 1) * u) * v - 0.5)
        inside.append(full)
    # One level for each height at a place, as there are several where there's a bridge
    ups = [np.where(free >= head, up, np.nan) for up, free in levels(size)]; bigs = [np.pad(up, pad, mode='edge') for up in ups]; blocked = []
    def nearest(there, here):
        'Where one gets who comes from here: the highest that isn\'t too high, or else the lowest'
        low = np.fmin.reduce(there); return np.fmax.reduce([low] + [np.where(t <= here + step + 1, t, np.nan) for t in there])
    for up in ups:
        full = np.isnan(up).astype(float)
        for (start, _), part in zip(storeys, inside): full = np.where(up + step >= start, np.where(np.isnan(up), 1, part), full)
        if ground():  # ledges too high to step up or down
            for px, py in points:
                i, j = math.floor(px * fx), math.floor(py * fy); full += np.abs(nearest([shift(big, i, j) for big in bigs], up) - up) > step + 1
        blocked.append(full > 0.001)
    def level(x, y, up):
        there = [(u[y, x], k) for k, u in enumerate(ups) if not np.isnan(u[y, x])]
        return max(there)[1] if up is None else max([t for t in there if t[0] <= up + step] or [min(there)])[1]
    seen = [np.zeros((H, W), bool) for _ in ups]; x, y, *up = map(round, numbers(a.start)); k = level(x, y, *up or [None])
    if blocked[k][y, x]: sys.exit(f'{a.start} is inside something solid, for a character {height} px tall')
    print(f'{height} px tall, from {a.start}'); seen[k][y, x] = True; q = deque([(k, y, x)])
    while q:
        k, y, x = q.popleft()
        for j, i in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if not (0 <= j < H and 0 <= i < W): continue
            for n in range(len(ups)):
                if not seen[n][j, i] and not blocked[n][j, i] and abs(ups[n][j, i] - ups[k][y, x]) <= step + 1: seen[n][j, i] = True; q.append((n, j, i))
    for t in a.to:
        x, y, *up = map(round, numbers(t)); k = level(x, y, *up or [None]); print(t, 'reached' if seen[k][y, x] else 'blocked: too close to something solid' if blocked[k][y, x] else 'CLOSED OFF')
    if a.out:
        def show(k):
            im = np.full((H, W, 3), 225.0); im[seen[k]] = (90, 220, 90); im *= (1 - 0.75 * storeys[-1 if k else 0][1])[..., None]; im = Image.fromarray(im.astype(np.uint8))
            return im if view() is None else im.transform(picture_size(size), Image.AFFINE, (0.5, 1, -H / 2 - view(), -0.5, 1, H / 2 - view()))  # back to the floor, for each pixel
        name, ext = os.path.splitext(a.out)
        for k in range(len(ups)): show(k).save(a.out if not k else f'{name}-{k + 1}{ext}')
        if len(ups) > 1: print(f'{a.out} has the lowest level, and {name}-2{ext} on what is over it')

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); p.add_argument('--room', help='an exported room (.zip), instead of the open one'); p.add_argument('--size', help='in tiles, like 28x21, to work on pictures without a room'); p.add_argument('--tile', type=int, default=32, help='px, for --size'); s = p.add_subparsers(dest='cmd', required=True)
def command(fn, *more, art=True, out=True):
    c = s.add_parser(fn.__name__); c.set_defaults(fn=fn)
    if art: c.add_argument('art')
    if out: c.add_argument('out')
    for name, kw in more: c.add_argument(name, **kw)
command(ruler, ('--box', dict(required=True)), ('--zoom', dict(type=float, default=6)))
command(outline)
command(spot, ('at', dict(nargs='+')), ('--from-picture', dict(action='store_true')), art=False, out=False)
command(boxes, out=False)
command(pieces, ('--keep', dict(action='append', required=True)))
command(cut, ('--shape', dict(action='append', required=True)), ('--trim', dict(action='append', default=[])))
command(patch, ('repainted', {}), ('--box', dict(action='append', required=True)))
command(samples, ('--box', dict(action='append', required=True)))
command(floor, ('--shade', dict(action='store_true')))
command(over, ('pictures', dict(nargs='+')))
command(reach, ('--from', dict(dest='start', required=True)), ('--to', dict(action='append', required=True)), ('--height', dict(type=int, help="the first character's if not given, or else 56")), ('--state', dict(action='append', default=[])), ('--out', dict(help='a picture with where it can walk in green')), art=False, out=False)
a = p.parse_args(); size = room_size(); a.fn(a, size if a.fn in (reach, outline, spot, floor) else picture_size(size))
