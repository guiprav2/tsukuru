// Strings between two sprites' hands or necks, in rooms: black, hanging when there's some left over, and straight when they're as far
// apart as it's long, or further. Only sprites that are 3D models have ends. A sprite has at most one of its own, and can hold the ends
// of others': string: { to: the other sprite's id, hand, toHand: 'left' | 'right' | 'neck' (collar), length: px of the floor }
import { DIRS, FEET, stepOf } from './characters.js';
import { eighthOf, offBy, wayOf } from './ways.js';
import { handsOf } from './mannequin.js';
import { RISE, gaitOf, headingOf, statesOf } from './model.js';
import { viewOf } from './view.js';

export let HANDS = ['left', 'right', 'neck'], LENGTHS = [10, 1000], USUAL = { hand: 'right', toHand: 'left', length: 80 }, THICK = 1.5;
let PARTS = 24; // how many straight pieces a hanging one is made of
let endOf = x => (x === 'collar' ? 'neck' : x); // collar is the same ring as neck

// Only what's right, or undefined. Files can come from anyone.
export function cleanString(x) {
  if (!x || typeof x !== 'object' || !Number.isInteger(x.to)) return undefined;
  let hand = endOf(x.hand), toHand = endOf(x.toHand);
  if (!HANDS.includes(hand) || !HANDS.includes(toHand)) return undefined;
  if (!Number.isInteger(x.length) || x.length < LENGTHS[0] || x.length > LENGTHS[1]) return undefined;
  return { to: x.to, hand, toHand, length: x.length };
}
// Takes away the strings that lead to a sprite, such as one that left, whose id another one may get
export let untied = (sprites, id) => sprites.map(s => { if (s.string?.to !== id) return s; let { string, ...rest } = s; return rest; });

// Where a model's hand or neck is, in its own px, while it plays something: an animation or none, and which frame of it
function handIn(model, hand, plays, beat) {
  let there = statesOf(model), list = (plays?.states || []).filter(s => there.includes(s)), known = handsOf(model, list.length ? list[beat % list.length] : there[0]);
  if (known?.[hand]) return known[hand];
  // One without a body: about where hands or a collar ring would be
  if (hand === 'neck') return [0, 0.15 * model.size[1], 0.72 * model.size[2]];
  return [(hand === 'left' ? 0.42 : -0.42) * model.size[0], 0, 0.45 * model.size[2]];
}
// Where a sprite's hand or neck is, from its feet: across the floor, and up as rooms count it.
// walks, beat, angle, walk, stand: as for Space's figures (walk/stand override which animation gaitOf picks)
export function handAt({ height, model, walks, beat = 0, angle, walk, stand }, hand) {
  let by = height * FEET / model.size[2], [x, y, z] = handIn(model, hand, gaitOf(model, walks, walks ? walk : stand), beat), [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [(cos * x - sin * y) * by / RISE, (sin * x + cos * y) * by / RISE, z * by];
}

// The places along a string from a to b, each [x, y, up]. rise: how many px of `up` are as long as one across the floor.
// floor(x, y): how high up it lies on something, which it doesn't go through:
// what's too long for that only touches it, in a curve, since the rest would lie there in a heap
export function hang(a, b, length, { rise = RISE, floor } = {}) {
  let all = curve(a, b, length, rise), lowest = Math.min(a[2], b[2]), on = p => Math.min(floor(p[0], p[1]) + 1, lowest), fits = list => list.every(p => p[2] >= on(p) - 0.01);
  if (!floor || fits(all)) return all;
  let least = 0, most = length;
  for (let i = 0; i < 14; i++) { let half = (least + most) / 2; if (fits(curve(a, b, half, rise))) least = half; else most = half; }
  return curve(a, b, least, rise);
}
// A catenary, a * cosh((s - s0) / a)
function curve(a, b, length, rise) {
  let across = Math.hypot(b[0] - a[0], b[1] - a[1]), high = (b[2] - a[2]) / rise, far = Math.hypot(across, high);
  let wide = Math.max(across, length / 50), ratio = Math.sqrt(Math.max(0, length ** 2 - high ** 2)) / wide; // straight down and up again would have no width at all
  if (length <= far || ratio < 1.00001) return [a, b];
  let low = 0, top = 12; // sinh(x) / x = ratio, where x = wide / 2a
  for (let i = 0; i < 40; i++) { let x = (low + top) / 2; if (Math.sinh(x) / x < ratio) low = x; else top = x; }
  let k = wide / (low + top), s0 = wide / 2 - k * Math.atanh(high / length), start = Math.sinh(s0 / k), base = k * Math.cosh(s0 / k);
  return Array.from({ length: PARTS + 1 }, (_, i) => {
    if (!i || i === PARTS) return i ? b : a;
    let s = s0 + k * Math.asinh((i / PARTS * length) / k - start), part = s / wide;
    return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part, a[2] + (k * Math.cosh((s - s0) / k) - base) * rise];
  });
}

// What to hold on to: pairs of sprites with a string between them. look(sprite): its figure, or nothing if it has no ends
function* tiesOf(sprites, look) {
  for (let s of sprites) {
    let string = cleanString(s.string), other = string && string.to !== s.id && sprites.find(x => x.id === string.to), from = other && look(s), to = from && look(other);
    if (from?.model && to?.model) yield { sprite: s, other, string, from: { ...from, walk: s.walk, stand: s.stand }, to: { ...to, walk: other.walk, stand: other.stand } };
  }
}
// What's under a string: the ground, unless that's a wall between the two. ground(x, y, up)
let under = (from, to, ground) => { let top = Math.max(from.up, to.up), low = Math.min(from.up, to.up); return (x, y) => { let up = ground ? ground(x, y, top) : low; return up > top + 12 ? low : up; }; };

// Where a string's two hands are in the room. In top-down ones, up is as on the picture, since models are drawn from a corner there too
let endsOf = ({ string, from, to }, corner = true) => [[from, string.hand], [to, string.toHand]].map(([f, hand]) => { let [x, y, z] = handAt(f, hand); return corner ? [f.x + x, f.y + y, f.up + z] : [f.x + x - y, f.y + (x + y) / 2, z]; });
let CORNER = viewOf({ view: 'isometric', cols: 10, rows: 10, tile: 32, headroom: 0, footroom: 0 }); // models are always drawn as seen from there
let facing = (view, dir) => headingOf(stepOf(CORNER, view.iso ? '_iso' : 'flat', dir));

// For 3D views: the places along each string, in the room. figures: by sprite id, as Space draws them. taut: a Set of the sprites
// whose strings are pulling someone just now, as from Leash, which are straight however the arms swing
export function stringsIn(sprites, figures, ground, taut) {
  return [...tiesOf(sprites, s => figures.get(s.id))].map(tie => {
    let { sprite, string, from, to } = tie, [a, b] = endsOf(tie);
    return hang(a, b, taut?.has(sprite) ? 0 : string.length, { floor: under(from, to, ground) });
  });
}

// For flat pictures, where models are on sheets (helpers/figures.js): { sprite, other, points: [x, y] on the room's picture }.
// look(sprite): { sheet, walks, beat }. ground(x, y, up): in isometric rooms, how high it is there
export function flatStrings(sprites, look, view, ground, taut) {
  let figure = s => { let { sheet, walks, beat } = look(s) || {}; return sheet?.model && { ...s, up: ground ? ground(s.x, s.y, s.up) : 0, model: sheet.model, walks, beat, angle: facing(view, eighthOf(s.dir)) }; };
  return [...tiesOf(sprites, figure)].map(tie => {
    let { sprite, other, string, from, to } = tie, [a, b] = endsOf(tie, view.iso), points = hang(a, b, taut?.has(sprite) ? 0 : string.length, { rise: view.iso ? RISE : 1, floor: view.iso ? under(from, to, ground) : () => 0 });
    return { sprite, other, points: points.map(([x, y, z]) => { let [left, top] = view.to(x, y); return [left, top - z]; }) };
  });
}

// Someone who walks, and those on strings with them, who are pulled along once the strings are taut. Make one after turning whoever
// walks and before moving them, then call pull. Arms count as when standing, or strings would jerk with every step.
// on: { view, sprites, modelOf(sprite), body(sprite): its { x, y, up }, which change, go(sprite, body, ux, uy, far): moves one as far as it
// can, taut: a Set that gets the sprites whose strings pull }
export class Leash {
  constructor(on, who, before) {
    Object.assign(this, { on, who, before: before || new Set([who]), start: { ...on.body(who) }, ties: [] });
    let figure = s => { let model = on.modelOf(s), { x, y, up = 0 } = on.body(s); return model && { x, y, up, height: s.height, model, angle: facing(on.view, s.dir), walk: s.walk, stand: s.stand }; };
    if (!on.sprites.some(s => s.string)) return;
    for (let { sprite, other, string } of tiesOf(on.sprites, figure)) {
      let end = sprite === who ? other : other === who ? sprite : null;
      if (!end || this.before.has(end)) continue;
      // Who pulls comes second: across the floor, how far up, and the whole way
      let span = () => { let ends = endsOf({ string, from: figure(sprite), to: figure(other) }, on.view.iso), [a, b] = end === sprite ? ends : ends.reverse(), x = b[0] - a[0], y = b[1] - a[1], z = (b[2] - a[2]) / (on.view.iso ? RISE : 1); return { x, y, z, across: Math.hypot(x, y), far: Math.hypot(x, y, z) }; };
      this.ties.push({ sprite, end, string, span, was: span().far });
    }
  }

  // After who walks moved by up to `far` px: brings the others along, or takes the step back as far as they can't follow.
  // Gives whether it did that
  pull(far) {
    let { on, start } = this, body = on.body(this.who), held = false;
    for (let { sprite, end, string, span, was } of this.ties) {
      let now = span();
      if (now.far > string.length) {
        let its = on.body(end), reach = Math.sqrt(Math.max(0, string.length ** 2 - now.z ** 2)), more = Math.min(now.across - reach, far * 3); // quicker when it has to catch up
        let ux = now.x / (now.across || 1), uy = now.y / (now.across || 1);
        // Mazes only have four ways
        if (!on.view.corners) { let { down, right } = on.view.tiles, to = wayOf((Math.atan2(ux * right[0] + uy * right[1], ux * down[0] + uy * down[1]) * 180) / Math.PI); if (offBy(to, end.dir) > 8) end.dir = to; }
        else { let dot = dir => { let [x, y] = stepOf(on.view, undefined, dir); return (x * ux + y * uy) / (Math.hypot(x, y) || 1); }, best = DIRS.reduce((a, b) => (dot(b) > dot(a) ? b : a));
        if (dot(best) > dot(end.dir) + 0.15) end.dir = best; } // not back and forth between two
        let next = new Leash(on, end, new Set([...this.before, end]));
        let { x, y } = its, follows = false;
        if (more > 0) on.go(end, its, ux, uy, more), (follows = !next.pull(far) && Math.hypot(its.x - x, its.y - y) > more * 0.9);
        // Stuck, and still too far: back to where it's no worse than it was
        let most = Math.max(string.length + 0.5, was), fits = () => span().far <= most + 0.001;
        if (!follows && !fits()) {
          let to = { ...body }, least = 0, top = 1, at = part => { body.x = start.x + (to.x - start.x) * part, body.y = start.y + (to.y - start.y) * part; };
          for (let i = 0; i < 8; i++) { let half = (least + top) / 2; at(half); if (fits()) least = half; else top = half; }
          at(least), (body.up = start.up), (held = true);
        }
      }
      if (span().far > string.length - 1) on.taut?.add(sprite); else on.taut?.delete(sprite);
    }
    return held;
  }
}

// Which frame of its sheet an element of showCharacter shows now
export function frameShown(el, sheet, walks) {
  let plays = (walks ? sheet.walk : sheet.stand) || {};
  return plays.count > 1 ? Math.floor((((el.getAnimations()[0]?.currentTime || 0) % plays.ms) / plays.ms) * plays.count) : 0;
}
// Shows strings on a page, each in the figure of whoever is in front, so that what hides them hides it too. list: as from flatStrings.
// elements(sprite): [the one where the sprite stands, its figure]. had: a Map that the caller keeps, of those that show
export function showStrings(list, elements, had) {
  let SVG = 'http://www.w3.org/2000/svg', gone = new Set(had.keys());
  for (let { sprite, other, points } of list) {
    let [mine, its] = [elements(sprite), elements(other)];
    if (!mine?.[0]?.isConnected || !its?.[0]?.isConnected) continue;
    let layer = el => Number(el.style.zIndex) || 0, same = mine[0].parentElement === its[0].parentElement, after = mine[0].compareDocumentPosition(its[0]) & 4;
    let [place, figure] = (same && layer(mine[0]) !== layer(its[0]) ? layer(its[0]) > layer(mine[0]) : after) ? its : mine, svg = had.get(sprite.id);
    gone.delete(sprite.id);
    if (!svg) {
      had.set(sprite.id, (svg = document.createElementNS(SVG, 'svg')));
      svg.setAttribute('class', 'Sprite-string pointer-events-none absolute left-0 top-0 size-px max-w-none overflow-visible');
      let line = svg.appendChild(document.createElementNS(SVG, 'polyline'));
      for (let [k, v] of Object.entries({ fill: 'none', stroke: '#000', 'stroke-width': THICK, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })) line.setAttribute(k, v);
    }
    if (svg.parentElement !== figure) figure.append(svg);
    let px = name => (parseFloat(place.style[name]) || 0) + (parseFloat(figure.style[name]) || 0), [left, top] = [px('left'), px('top')], to = points.map(p => `${(p[0] - left).toFixed(1)},${(p[1] - top).toFixed(1)}`).join(' ');
    if (svg.firstChild.getAttribute('points') !== to) svg.firstChild.setAttribute('points', to);
  }
  for (let id of gone) had.get(id).remove(), had.delete(id);
}
