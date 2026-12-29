// Light, moving effects over a room: { kind, x, y, w, h, color, strength }, in whole pixels, with strength from 0 to 1.
// With `when`, a state's name, they only show while a rectangle is in a state called that.
// With `image`, an image's id, they belong to that picture and come and go with its floor: see helpers/living.js, which also
// draws the kinds in LIVING. Those can't do without one, and change the painting itself.
// Everything follows from the time alone, so the same moment always looks the same. They're drawn to be blended with
// "screen": they only ever add light.
export let KINDS = ['glow', 'mist', 'fireflies', 'embers', 'smoke', 'leaves', 'eyes', 'glimmer'];
export let LIVING = ['ripple', 'glint', 'pulse', 'blink', 'text', 'bars', 'radar', 'graph', 'shake'];
// How many times a second things move. All of them do at once: each time, the browser draws the whole room again, which takes
// long on slow computers, however small the change is.
export let BEAT = 12;
// Says when it's time for the next beat. Where drawing the room takes long, beats get rarer, down to about 2 a second, so that at
// least half of the time is left for walking. Effects go by the time, so they're as fast as ever, only less smooth.
export class Pace {
  at = -Infinity;
  cost = 16; // ms that a frame takes in which something moved
  // Ask in every frame, with its time in ms.
  due(now) {
    if (this.drew && now - this.at < 1500) this.cost += (now - this.at - this.cost) * 0.25; // longer ones are from pauses
    this.drew = false;
    if (now - this.at < Math.min(500, Math.max(1000 / BEAT, this.cost * 2)) - 4) return false;
    this.at = now;
    return (this.drew = true);
  }
}
export let SCALE = 0.5; // canvas pixels per room pixel, so that they look as chunky as pixel art

// For recordings that repeat without a seam: while a loop is set, in seconds, everything that moves makes whole rounds within it.
// wave(f): that many radians a second. rounds(f): that many times a second, at least once. slow(f): the same, but it may stand still. again(i, f): the
// number of a round, or anything counted at f a second, from 0 again after each loop.
let long = 0;
export let setLoop = seconds => { long = seconds || 0; };
export let isLooping = () => long > 0;
export let loopOf = () => long;
let TURN = Math.PI * 2;
export let wave = f => (long ? (Math.sign(f) * Math.max(1, Math.round((Math.abs(f) * long) / TURN)) * TURN) / long : f);
export let rounds = f => (long ? Math.max(1, Math.round(f * long)) / long : f);
export let slow = f => (long ? Math.round(f * long) / long : f);
export let again = (i, f) => { let n = long && Math.round(rounds(f) * long); return n ? ((i % n) + n) % n : i; };

let rand = n => { let x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
let rgba = ([r, g, b], a) => `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
let rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

// Uneven, between 0 and 1: jumps between random values, smoothed a little
let flicker = (t, seed, speed = 7) => {
  let at = i => rand(again(i, speed) + seed * 57), now = t * rounds(speed), i = Math.floor(now), f = now - i;
  return 0.65 * (at(i) * (1 - f) + at(i + 1) * f) + 0.35 * (0.5 + 0.5 * Math.sin(t * wave(speed * 0.3) + seed));
};

let puff = (ctx, rgb, x, y, rx, ry, alpha) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  let g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (let [at, a] of [[0, 1], [0.35, 0.6], [0.7, 0.18], [1, 0]]) g.addColorStop(at, rgba(rgb, alpha * a));
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
};

let draw = {
  glow(ctx, { x, y, w, h, strength }, rgb, t, seed) {
    let by = 0.94 + 0.12 * flicker(t, seed + 9);
    puff(ctx, rgb, x + w / 2, y + h / 2, (w / 2) * by, (h / 2) * by, strength * (0.25 + 0.75 * flicker(t, seed)));
  },
  // Puffs that drift across and fade in and out at the sides
  mist(ctx, { x, y, w, h, strength }, rgb, t, seed) {
    let n = Math.max(3, Math.round(w / 70));
    for (let i = 0; i < n; i++) {
      let at = (i / n + t * slow((0.7 + 0.6 * rand(seed + i)) / 48) + rand(seed + i * 3)) % 1;
      let rx = w * (0.16 + 0.12 * rand(seed + i * 5)), ry = Math.min(h / 2, rx * 0.45);
      let up = y + ry + (h - 2 * ry) * rand(seed + i * 7) + Math.sin(t * wave(1 / 5) + i * 2) * 3;
      puff(ctx, rgb, x + rx + (w - 2 * rx) * at, up, rx, ry, strength * Math.sin(Math.PI * at));
    }
  },
  fireflies(ctx, { x, y, w, h, strength }, rgb, t, seed) {
    let n = Math.max(3, Math.round((w * h) / 6000));
    for (let i = 0; i < n; i++) {
      let r = k => rand(seed + i * 13 + k), way = (speed, k) => 0.5 + 0.35 * Math.sin(t * wave(speed * (0.5 + r(k))) + r(k + 1) * 7) + 0.15 * Math.sin(t * wave(speed * 2.3) + r(k + 2) * 7);
      let lit = Math.max(0, Math.sin(t * wave(0.6 + 0.7 * r(1)) + r(2) * 7)), px = Math.round((x + w * way(0.35, 3)) / 2) * 2, py = Math.round((y + h * way(0.45, 6)) / 2) * 2;
      puff(ctx, rgb, px + 1, py + 1, 11, 11, strength * lit * 0.8);
      ctx.fillStyle = rgba(rgb, strength * lit);
      ctx.fillRect(px, py, 2, 2);
    }
  },
  // Sparks that rise from the bottom of the area
  embers(ctx, { x, y, w, h, strength }, rgb, t, seed) {
    for (let i = 0; i < 9; i++) {
      let life = 1.6 + 1.6 * rand(seed + i), turn = t * rounds(1 / life) + rand(seed + i * 3), at = turn % 1, r = k => rand(seed + again(Math.floor(turn), 1 / life) * 17 + i * 5 + k);
      let px = x + w * (0.5 + (r(1) - 0.5) * (0.35 + 0.65 * at) + 0.06 * Math.sin(t * wave(5) + i));
      ctx.fillStyle = rgba(rgb, strength * (1 - at) * (0.6 + 0.4 * flicker(t, i, 14)));
      ctx.fillRect(Math.round(px / 2) * 2, Math.round((y + h * (1 - at)) / 2) * 2, 2, 2);
    }
  },
};

// Puffs that rise from the middle of the bottom to the top right, growing and fading
draw.smoke = (ctx, { x, y, w, h, strength }, rgb, t, seed) => {
  for (let i = 0; i < 7; i++) {
    let at = (i / 7 + t * rounds(1 / 7)) % 1, size = Math.min(w, h) * (0.07 + 0.2 * at), room = w - size;
    let px = x + size / 2 + room * (0.25 + 0.5 * at * at + 0.08 * Math.sin(t * wave(0.9) + i * 2.4 + seed) * at);
    puff(ctx, rgb, px, y + h - size - (h - 2 * size) * at, size, size * 0.8, strength * Math.min(1, at * 6) * (1 - at));
  }
};

// Leaves that blow across from the top left, tumbling
draw.leaves = (ctx, { x, y, w, h, strength }, rgb, t, seed) => {
  let n = Math.max(3, Math.round((w * h) / 30000));
  for (let i = 0; i < n; i++) {
    let life = 9 + 6 * rand(seed + i), turn = t * rounds(1 / life) + rand(seed + i * 3), at = turn % 1, r = k => rand(seed + again(Math.floor(turn), 1 / life) * 19 + i * 5 + k);
    let px = x + w * ((r(1) * 1.2 - 0.2 + 0.45 * at + 1) % 1), py = y + (h - 6) * Math.min(1, r(2) * 0.6 + 0.5 * at + 0.02 * Math.sin(t * wave(2) + i));
    let wide = Math.abs(Math.sin(t * wave(1.7) + i * 2)) > 0.5, a = strength * Math.min(1, at * 8, (1 - at) * 8);
    px = Math.round(px / 2) * 2;
    py = Math.round(py / 2) * 2;
    ctx.fillStyle = rgba(rgb, a);
    if (wide) ctx.fillRect(px, py, 4, 2), ctx.fillRect(px + 2, py - 2, 4, 2);
    else ctx.fillRect(px, py, 2, 4);
  }
};

// One pair of eyes in the middle of the area, that opens for a while, blinks, and is gone for a while
draw.eyes = (ctx, { x, y, w, h, strength }, rgb, t, seed) => {
  let life = 1 / rounds(1 / (7 + 6 * rand(seed))), at = (t + life * rand(seed + 1)) % life, blinks = [1.6, 3.1 + rand(seed + 2)];
  if (at > life * 0.6 || blinks.some(b => at > b && at < b + 0.15)) return;
  let px = Math.round((x + w / 2) / 2) * 2, py = Math.round((y + h / 2) / 2) * 2;
  ctx.fillStyle = rgba(rgb, strength * Math.min(1, at * 4, (life * 0.6 - at) * 4));
  ctx.fillRect(px - 5, py, 3, 2);
  ctx.fillRect(px + 3, py, 3, 2);
};

// Short level glints that come and go inside an ellipse, as on water
draw.glimmer = (ctx, { x, y, w, h, strength }, rgb, t, seed) => {
  let n = Math.max(4, Math.round((w * h) / 700));
  for (let i = 0; i < n; i++) {
    let life = 1.4 + 1.8 * rand(seed + i), turn = t * rounds(1 / life) + rand(seed + i * 3), at = turn % 1, r = k => rand(seed + again(Math.floor(turn), 1 / life) * 23 + i * 7 + k);
    let far = Math.sqrt(r(1)) * 0.9, way = r(2) * Math.PI * 2, long = 2 * Math.round(1 + 3 * r(3) * Math.sin(Math.PI * at));
    ctx.fillStyle = rgba(rgb, strength * Math.sin(Math.PI * at));
    ctx.fillRect(Math.round((x + (w / 2) * (1 + far * Math.cos(way))) / 2) * 2 - long / 2, Math.round((y + (h / 2) * (1 + far * Math.sin(way))) / 2) * 2, long, 2);
  }
};

// t is in seconds. The canvas has SCALE pixels per room pixel.
export function drawAmbience(canvas, effects, t) {
  let ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.scale(SCALE, SCALE);
  effects.forEach((e, i) => draw[e.kind](ctx, e, rgbOf(e.color), t, i * 31 + 1));
}

// From an outside program or a file, checked. Gives null if it can't be right.
export function cleanEffect({ kind, x, y, w, h, color, strength = 0.5, when, image, slope }, width, height) {
  let whole = [x, y, w, h].every(Number.isInteger), inside = x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height;
  let owned = LIVING.includes(kind) ? Number.isInteger(image) : KINDS.includes(kind) && (image === undefined || Number.isInteger(image));
  let fine = owned && (slope === undefined || (Number.isFinite(slope) && Math.abs(slope) <= 2)) && whole && inside && /^#[\da-f]{6}$/i.test(color) && strength >= 0 && strength <= 1 && typeof strength === 'number' && (when === undefined || (typeof when === 'string' && when.trim() && when.length <= 200));
  return fine ? { kind, x, y, w, h, color, strength, ...(when && { when: when.trim() }), ...(image !== undefined && { image }), ...(slope && { slope }) } : null;
}
