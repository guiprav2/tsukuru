#!/usr/bin/env python3
# python3 fit.py <name> <painting.png>   Makes one of the forest's textures (<name>.webp, beside this) out of a painting of any size.
# What repeats gets its edges joined and its lighting evened out. Cutouts get trimmed, and placed where the shapes in helpers/maze-kit.js want them.
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, uniform_filter, label

OUT = os.path.dirname(os.path.abspath(__file__))
# Repeating ones: size, ways it repeats, how much of the uneven light to take out
TILES = {'grass': ((1024, 1024), 'xy', .75), 'litter': ((1024, 1024), 'xy', .75), 'rock': ((512, 512), 'xy', .5), 'brick': ((1024, 1024), 'xy', .7), 'bark': ((512, 1024), 'xy', .8), 'bank': ((1024, 512), 'x', .6), 'panel': ((2048, 1024), 'x', .5)}
# Cutouts: size, and the box they fill in it: left, top, right, bottom, as shares
CUTS = {'tree': ((1024, 1024), (.02, .02, .98, 1)), 'bush': ((512, 512), (.1, .24, .9, .88)), 'bough': ((1024, 512), (.01, 0, .99, .85)), 'tuft': ((512, 256), (.01, .02, .99, 1)), 'fern': ((512, 512), (.03, .3, .97, .97)), 'flowers': ((512, 512), (.04, .04, .96, .96)), 'lily': ((512, 512), (.05, .05, .95, .95))}

def join(a, share=.14):  # the last columns laid over the first, along the path where both differ least
    w = a.shape[1]; m = int(w * share); left, right = a[:, :m], a[:, w - m:]; cost = gaussian_filter(((left - right) ** 2).sum(2), 1.5); total = cost.copy()
    for y in range(1, len(a)):
        up = total[y - 1]; total[y] += np.minimum(up, np.minimum(np.r_[1e12, up[:-1]], np.r_[up[1:], 1e12]))
    path = [int(total[-1].argmin())]
    for y in range(len(a) - 2, -1, -1):
        x = path[-1]; lo = max(0, x - 1); path.append(lo + int(total[y, lo:x + 2].argmin()))
    mask = np.clip((np.arange(m)[None] - np.array(path[::-1])[:, None]) / 6 + .5, 0, 1)[..., None]
    return np.concatenate([right * (1 - mask) + left * mask, a[:, m:w - m]], 1)

def bleed(im):  # color under what's transparent, so that edges don't get dark
    a = np.asarray(im).astype(float); al = a[..., 3:] / 255; c = a[..., :3] * al; out = a[..., :3].copy(); w = al.copy(); got = al[..., 0] > .8
    for r in (2, 6, 18, 60, 200):
        k = [uniform_filter(x, 2 * r + 1) for x in (c[..., 0], c[..., 1], c[..., 2], w[..., 0])]; ok = (k[3] > .002) & ~got
        for i in range(3): out[..., i][ok] = (k[i] / np.maximum(k[3], 1e-6))[ok]
        got |= ok
    return Image.fromarray(np.dstack([np.clip(out, 0, 255), a[..., 3]]).astype('uint8'))

def tile(name, im):
    size, ways, even = TILES[name]; a = np.asarray(im.convert('RGB')).astype(float); s = a.shape[1] / 7
    side = ['reflect', 'reflect']; light = gaussian_filter(a.mean(2), s if ways == 'xy' else (0, s), mode=side) if ways == 'xy' else gaussian_filter(a.mean(2), (s / 3, s), mode=side)
    goal = light.mean() if ways == 'xy' else light.mean(1, keepdims=True); a *= (1 + even * (goal / light - 1))[..., None]
    a = join(a, .06 if name == 'brick' else .14)
    if 'y' in ways: a = join(a.transpose(1, 0, 2), .125 if name == 'brick' else .14).transpose(1, 0, 2)
    return Image.fromarray(np.clip(a, 0, 255).astype('uint8')).resize(size, Image.LANCZOS)

def cut(name, im):
    size, box = CUTS[name]; a = np.asarray(im.convert('RGBA')).copy(); parts, n = label(a[..., 3] > 90)
    if n > 1: count = np.bincount(parts.ravel()); a[(count[parts] < count[1:].max() * .0006) & (parts > 0)] = 0  # stray specks
    im = Image.fromarray(a); b = im.getchannel('A').point(lambda v: 255 * (v > 90)).getbbox(); im = im.crop(b)
    x, y, x2, y2 = [round(v * size[i % 2]) for i, v in enumerate(box)]; k = min((x2 - x) / im.width, (y2 - y) / im.height); w, h = round(im.width * k), round(im.height * k)
    if name in ('bough', 'tuft'): w, h = x2 - x, y2 - y
    # premultiplied while shrinking, or the edges take on the background's color
    p = np.asarray(im).astype(float); p[..., :3] *= p[..., 3:] / 255; p = np.dstack([np.asarray(Image.fromarray(p[..., i].astype('float32')).resize((w, h), Image.LANCZOS)) for i in range(4)]).clip(0, 255); p[..., :3] = np.where(p[..., 3:] > 1, p[..., :3] * 255 / np.maximum(p[..., 3:], 1), 0).clip(0, 255)
    out = Image.new('RGBA', size); out.paste(Image.fromarray(p.astype('uint8')), ((x + x2 - w) // 2, y if name == 'bough' else (y + y2 - h) // 2 if name in ('flowers', 'lily') else y2 - h)); return bleed(out)

if __name__ == '__main__':
    name, file = sys.argv[1:]; im = Image.open(file); out = tile(name, im) if name in TILES else cut(name, im)
    out.save(os.path.join(OUT, name + '.webp'), quality=92, method=6, **({'exact': True} if out.mode == 'RGBA' else {})); print(name, out.size)
