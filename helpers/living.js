// Effects that belong to one of a room's pictures: { kind, image, x, y, w, h, color, strength, slope }. Those in LIVING
// change the painting itself: they read its pixels and only touch those that they're for, such as the cyan of a pool. So they
// show wherever that part of the picture does, behind what's in front of it, and come and go with its floor. The others of
// helpers/ambience.js can have an image too: then they're drawn right over the box that they come from.
// Everything follows from the time alone, as there.
import { BEAT, SCALE, again, drawAmbience, isLooping, rounds, wave } from './ambience.js';
import { bounds, outline, placeOf } from './view.js';

// How often each is drawn, a second, always on a beat (BEAT), and how many pixels it has per room pixel. Screens have to be sharp.
let HOW = { ripple: [12, 0.5], glint: [6, 0.5], pulse: [6, 1], blink: [4, 1], text: [6, 1], bars: [6, 1], radar: [12, 1], graph: [12, 1], shake: [12, 0] };
export let isScreen = kind => ['text', 'bars', 'radar', 'graph'].includes(kind);

let hash = (a, b = 0, c = 0) => { let x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return x - Math.floor(x); };
// Quicker than Math.sin, and close enough for light
let SINES = Float32Array.from({ length: 4096 }, (_, i) => Math.sin((i / 4096) * 2 * Math.PI));
let sin = n => SINES[Math.floor(n * 651.8986) & 4095];
let clamp = n => Math.min(1, Math.max(0, n));
let step = (n, lo, hi) => { let t = clamp((n - lo) / (hi - lo)); return t * t * (3 - 2 * t); };
export let rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

let hueOf = (r, g, b) => {
  let max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  return 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
};

// How much a pixel has a color's hue, and is bright and strong enough to be lit by something, from 0 to 1
export function weightOf([r, g, b], color) {
  let max = Math.max(r, g, b), rich = max ? (max - Math.min(r, g, b)) / max : 0, off = Math.abs(hueOf(r, g, b) - hueOf(...color));
  return (1 - step(Math.min(off, 360 - off), 18, 38)) * step(rich, 0.3, 0.6) * step(max / 255, 0.22, 0.5);
}

// What each does to a pixel, at x and y in room px in its area: from -1, darkest, to 1, brightest
let ways = {
  // Light on water: bright lines where slow waves meet. An isometric floor is twice as deep as it looks.
  ripple(x, y, t) {
    y *= 2;
    let a = sin(x * 0.085 + t * wave(1.1) + 1.8 * sin(y * 0.045 + t * wave(0.6))), b = sin(y * 0.1 - t * wave(0.9) + 1.8 * sin(x * 0.05 - t * wave(0.45))), c = sin((x + y) * 0.055 + t * wave(0.7));
    let v = 1 - Math.abs(a + b + c) / 3;
    let w = v * v * v;
    return w * w * v - 0.45 * (1 - v);
  },
  // Reflections that shift along a wet floor, with sparks here and there
  glint(x, y, t, seed) {
    let v = 0.5 + 0.5 * sin(x * 0.06 + y * 0.11 + t * wave(1.2) + seed + sin(y * 0.07 - t * wave(0.7)));
    let spark = Math.max(0, sin(t * wave(0.8 + hash(x >> 2, y >> 2)) + hash(x >> 2, y >> 2, 5) * 6.28)) ** 14;
    return Math.min(1, v * 1.1 - 0.5 + spark);
  },
  // A machine's light, that breathes, with something passing up through it
  pulse: (x, y, t, seed) => 0.65 * sin(t * wave(1.9) + seed) + 0.25 * sin(y * 0.16 + t * wave(3.4)) + 0.1 * sin(t * wave(13) + seed),
  // Small lamps that go off and on, each on its own
  blink(x, y, t, seed, slope) {
    let i = x >> 2, j = Math.floor((y - slope * x) / 5), r = hash(i, j, seed);
    return hash(i, j, again(Math.floor(t * rounds(0.7 + 2 * r) + r * 9), 0.7 + 2 * r)) < 0.3 ? -1 : 0.25;
  },
};

// What screens show, at u and v from the top left of a screen w by h px big: how bright, from 0 to 1
let shows = {
  text(u, v, w, h, t) {
    let line = again(Math.floor(v / 4) + Math.floor(t * rounds(1.6)), 1.6), i = Math.floor(u / 2);
    if (v % 4 >= 2 || u < 2 || u > 3 + (w - 6) * (0.3 + 0.7 * hash(line, 1))) return 0;
    let last = Math.floor(v / 4) === Math.floor(h / 4) - 1; // the newest line is still being written
    return hash(line, i, 2) < 0.28 || (last && u / w > (t * rounds(1.6)) % 1) ? 0 : hash(line, 3) < 0.2 ? 1 : 0.65;
  },
  bars(u, v, w, h, t) {
    let i = Math.floor(u / 4), now = t * rounds(3), k = Math.floor(now), f = step(now - k, 0, 1);
    let high = (0.15 + 0.75 * (hash(i, again(k, 3)) * (1 - f) + hash(i, again(k + 1, 3)) * f)) * (h - 3);
    return u % 4 < 3 && h - v < high + 1 ? (h - v > high - 1 ? 1 : 0.7) : Math.floor(v) % 6 === 0 ? 0.12 : 0;
  },
  radar(u, v, w, h, t) {
    let x = (u - w / 2) / (w / 2), y = (v - h / 2) / (h / 2), far = Math.hypot(x, y);
    if (far > 0.96) return 0;
    let lag = (((t * wave(1.7) - Math.atan2(y, x)) / 6.28318531) % 1 + 1) % 1, line = Math.abs(far - 0.9) < 0.06 || Math.abs(far - 0.5) < 0.05 || Math.abs(x) < 0.04 || Math.abs(y) < 0.04;
    let turn = isLooping() ? 0 : Math.floor(t * 1.7 / 6.28318531), blip = [0, 1].some(i => { let a = hash(i, 4) * 6.28318531 + (turn >> 2) * 0.4, d = 0.3 + 0.45 * hash(i, 5); return Math.hypot(x - d * Math.cos(a), y - d * sin(a)) < 0.11; });
    return Math.max(line ? 0.45 : 0, 0.75 * (1 - lag) ** 5, blip ? (1 - lag) ** 1.5 : 0);
  },
  graph(u, v, w, h, t) {
    let at = x => { let p = x * 0.09 + t * 5 * rounds(0.44), beat = ((p % 5) + 5) % 5; return h * (0.55 - 0.1 * sin(p * (isLooping() ? 1.2566 : 1.3)) - (beat < 0.5 ? 0.38 * sin(beat * 12.57) : 0)); };
    let a = at(u), b = at(u + 1);
    return v >= Math.min(a, b) - 0.8 && v <= Math.max(a, b) + 0.8 ? 1 : Math.floor(u + t * 9 * rounds(6 / 9)) % 9 === 0 || Math.floor(v) % 9 === 0 ? 0.2 : 0;
  },
};

// All of them, as (x, y, t), for checking
export let looks = { ...Object.fromEntries(Object.entries(ways).map(([k, fn]) => [k, (x, y, t) => fn(x, y, t, 1.3, 0)])), ...Object.fromEntries(Object.entries(shows).map(([k, fn]) => [k, (x, y, t) => fn(x, y, 60, 40, t)])) };

// How far a shaking thing is off its place, in px
export let shakeAt = ({ strength }, t) => { let i = again(Math.floor(t * HOW.shake[0]), HOW.shake[0]); return strength && hash(again(Math.floor(t * rounds(0.6)), 0.6), 8) < 0.75 ? [hash(i, 1) < 0.5 ? 0 : strength > 0.5 ? 2 * (i % 2) - 1 : i % 2, hash(i, 2) < 0.3 ? 1 : 0] : [0, 0]; };

// One of them, on a picture that's loaded, which goes `at` a place on a picture as big as `size`
export class Living {
  constructor(effect, img, at, size) {
    let [fps, by] = HOW[effect.kind], { x, y, w, h, color, slope = 0, kind } = effect;
    Object.assign(this, { effect, fps, by, tick: null, color: rgbOf(color), seed: hash(x, y) * 6.28 });
    this.canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * by)), height: Math.max(1, Math.round(h * by)) });
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    let { width, height } = this.canvas, place = placeOf(img, size, at);
    this.ctx.scale(width / w, height / h);
    this.ctx.drawImage(img, place.x - x, place.y - y, place.w, place.h);
    let { data } = this.ctx.getImageData(0, 0, width, height), list = [], deep = h - Math.abs(slope) * w;
    // Only the pixels that it changes, as [place in the data, x, y, weight]
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      let k = (j * width + i) * 4, px = (i + 0.5) / by, py = (j + 0.5) / by;
      if (data[k + 3] < 250) continue;
      if (isScreen(kind)) {
        let v = py - slope * px - (slope < 0 ? -slope * w : 0);
        // Also its dark parts, but not its frame
        let [r, g, b] = data.subarray(k, k + 3), off = Math.abs(hueOf(r, g, b) - hueOf(...this.color)), max = Math.max(r, g, b);
        let weight = (1 - step(Math.min(off, 360 - off), 30, 50)) * step(max && (max - Math.min(r, g, b)) / max, 0.25, 0.5) * step(max, 12, 40);
        if (v >= 0 && v < deep && weight > 0.05) list.push([k, px, v, weight]);
      } else {
        let weight = weightOf(data.subarray(k, k + 3), this.color);
        if (weight > 0.05) list.push([k, Math.floor(px), Math.floor(py), weight]);
      }
    }
    Object.assign(this, { at: Int32Array.from(list, p => p[0]), xs: Float32Array.from(list, p => p[1]), ys: Float32Array.from(list, p => p[2]), weights: Float32Array.from(list, p => p[3]) });
    Object.assign(this, { deep, out: this.ctx.createImageData(width, height) });
  }

  // Brings its canvas to a time in seconds. Says whether that changed anything.
  draw(t) {
    let tick = Math.floor(t * this.fps);
    if (tick === this.tick) return false;
    this.tick = tick;
    let { kind, w, strength, slope = 0 } = this.effect, { data } = this.out, [r, g, b] = this.color, { deep, seed } = this;
    t = tick / this.fps;
    let screen = isScreen(kind), way = ways[kind], show = shows[kind], { at, xs, ys, weights } = this, r2 = r + (255 - r) * 0.5, g2 = g + (255 - g) * 0.5, b2 = b + (255 - b) * 0.5;
    for (let i = 0; i < at.length; i++) {
      let k = at[i], x = xs[i], y = ys[i], weight = weights[i];
      if (screen) {
        let v = show(x, y, w, deep, t) * (Math.floor(y) % 2 ? 0.86 : 1), glow = 0.1 + 0.9 * v, white = v > 0.9 ? 0.35 : 0;
        data[k] = r * glow + (255 - r * glow) * white * 0.6;
        data[k + 1] = g * glow + (255 - g * glow) * white * 0.6;
        data[k + 2] = b * glow + (255 - b * glow) * white * 0.6;
        data[k + 3] = 255 * strength * weight;
      } else {
        let v = way(x, y, t, seed, slope) * strength * weight, up = v > 0;
        data[k] = up ? r2 : 0;
        data[k + 1] = up ? g2 : 0;
        data[k + 2] = up ? b2 : 0;
        data[k + 3] = 255 * Math.min(1, Math.abs(v) * (up ? 0.8 : 0.75));
      }
    }
    this.ctx.putImageData(this.out, 0, 0);
    return true;
  }
}

let meet = (a, b) => { let x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y; return w > 0 && h > 0 ? { x, y, w, h } : null; };

// Where an effect shows on something with this outline (or everywhere, without one), or null
export let shownOn = (effect, box) => (box ? meet(effect, { x: Math.floor(box.x), y: Math.floor(box.y), w: Math.ceil(box.w) + 1, h: Math.ceil(box.h) + 1 }) : effect);

// Puts a canvas over that part, in an element whose top left is at `box`, cut out along `shape` if there's one. Gives what
// brings it to a time in seconds.
export function mountLiving(canvas, living, box, shape) {
  let { effect, by } = living, part = shownOn(effect, box), ctx = canvas.getContext('2d'), drawn = null;
  Object.assign(canvas, { width: Math.max(1, Math.ceil(part.w * by)), height: Math.max(1, Math.ceil(part.h * by)) });
  Object.assign(canvas.style, { left: part.x - (box?.x || 0) + 'px', top: part.y - (box?.y || 0) + 'px', width: canvas.width / by + 'px', height: canvas.height / by + 'px', imageRendering: 'pixelated' });
  if (shape) trace(ctx, shape.map(([x, y]) => [(x - part.x) * by, (y - part.y) * by])), ctx.clip(); // stays for all that's drawn on it
  return t => {
    living.draw(t);
    if (drawn === living.tick) return;
    drawn = living.tick;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(living.canvas, Math.round((effect.x - part.x) * by), Math.round((effect.y - part.y) * by));
  };
}

export function trace(ctx, shape) {
  ctx.beginPath();
  for (let [x, y] of shape) ctx.lineTo(x, y);
  ctx.closePath();
}

// Another kind of effect, such as steam, in a canvas of its own
export function mountRising(canvas, effect) {
  let { x, y, w, h } = effect, own = [{ ...effect, x: 0, y: 0 }], drawn = null;
  Object.assign(canvas, { width: Math.ceil(w * SCALE), height: Math.ceil(h * SCALE) });
  Object.assign(canvas.style, { left: x + 'px', top: y + 'px', width: canvas.width / SCALE + 'px', height: canvas.height / SCALE + 'px', imageRendering: 'pixelated' }); // not blended, which would make the browser draw all that's under it apart
  return t => {
    let tick = Math.floor(t * BEAT);
    if (tick !== drawn) drawAmbience(canvas, own, (drawn = tick) / BEAT);
  };
}

// Which of the boxes with that picture an effect comes from: the frontmost one under the middle of its area, or of the bottom
// of it for what rises. boxes: back to front
export function sourceOf({ kind, x, y, w, h }, view, boxes) {
  let px = x + w / 2, py = ['smoke', 'embers'].includes(kind) ? y + h - 3 : y + h / 2;
  return boxes.findLast(r => inside(outline(view, r), px, py));
}

// Whether something shakes: when all of it is in the area
export let shakes = ({ kind, x, y, w, h }, shape) => { let b = kind === 'shake' && bounds(shape); return !!b && b.x >= x && b.y >= y && b.x + b.w <= x + w && b.y + b.h <= y + h; };

function inside(shape, x, y) {
  let is = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    let [ax, ay] = shape[i], [bx, by] = shape[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) is = !is;
  }
  return is;
}
