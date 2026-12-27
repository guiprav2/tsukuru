// How a room's floor shows on its picture. The floor is always a flat plane of width × height px, seen from above:
// rectangles, characters, what's solid and what's touched are all on it. Seen top-down, the picture is the same thing.
// In an isometric room the floor is turned by 45° and pressed to half its height, so a tile is a diamond twice as wide
// as it's high, with x going down to the right and y down to the left. Images, effects and the camera go by the picture.
import { sizeOf } from './room-format.js';

let HALF = Math.SQRT1_2;
let FLAT = { down: [0, 1], right: [1, 0], up: [0, -1], left: [-1, 0] };
let TURNED = { down: [HALF, HALF], right: [HALF, -HALF], up: [-HALF, -HALF], left: [-HALF, HALF] };

// Gives { iso, radius (of an isometric floor's corners), width, height (the picture's), floor: { width, height }, to(x, y) from the floor to the picture and from(x, y)
// back, matrix (the same, for CSS and canvas), step: where each direction on screen goes on the floor,
// tiles: the same along the tiles' edges, for characters drawn facing the corners: see stepOf in helpers/characters.js }
export function viewOf(room) {
  let floor = sizeOf(room), { width: w, height: h } = floor;
  if (room.view !== 'isometric') return { iso: false, ...floor, floor, to: (x, y) => [x, y], from: (x, y) => [x, y], matrix: [1, 0, 0, 1, 0, 0], step: FLAT, tiles: FLAT };
  let top = room.headroom || 0; // px over the floor's far corner, for walls and tall things. footroom is the same under its near one, for the sides of a slab
  return {
    iso: true, radius: Math.min(room.radius || 0, w / 2, h / 2), width: w + h, height: Math.ceil((w + h) / 2) + top + (room.footroom || 0), floor, step: TURNED, tiles: FLAT,
    to: (x, y) => [x - y + h, (x + y) / 2 + top],
    from: (x, y) => [(x - h) / 2 + y - top, y - top - (x - h) / 2],
    matrix: [1, 0.5, -1, 0.5, h, top],
  };
}

// A rectangle can stand up from the floor, `tall` px high. As a ramp, it goes from `low` px (0 if not there) up to that,
// toward the side that `rises` says: x+ (down to the right on the picture), x- (up to the left), y+ (down to the left) or
// y- (up to the right).
export let RISES = ['x+', 'x-', 'y+', 'y-'];

// Those three as they should be kept: only what's needed
export function heightsOf({ tall = 0, low = 0, rises }) {
  if (!tall) return {};
  return rises && low < tall ? { tall, rises, ...(low && { low }) } : { tall };
}

// How high a rectangle is at a place on the floor
export function heightAt({ x, y, w, h, tall = 0, low = 0, rises }, px, py) {
  if (!rises) return tall;
  let far = rises[0] === 'x' ? (px - x) / w : (py - y) / h;
  return low + (tall - low) * Math.min(1, Math.max(0, rises[1] === '+' ? far : 1 - far));
}

// A piece of a rectangle, with the heights that it had there
export function pieceOf(rect, area) {
  let { tall, low, rises, ...rest } = rect;
  if (!rises) return { ...rect, ...area };
  let ends = [heightAt(rect, area.x, area.y), heightAt(rect, area.x + area.w, area.y + area.h)].map(Math.round);
  return { ...rest, ...area, ...heightsOf({ rises, low: Math.min(...ends), tall: Math.max(...ends) }) };
}

let has = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

// How high the ground is anywhere on the floor, as a function, or null if it's all flat. That's the highest rectangle
// there on the layers that show. Those with states are things, not ground.
export function groundOf(layers) {
  let list = layers.filter(l => l.visible).flatMap(l => l.rects).filter(r => r.tall && !r.states);
  if (!list.length) return null;
  let ground = (x, y) => list.reduce((most, r) => (r.tall > most && has(r, x, y) ? Math.max(most, heightAt(r, x, y)) : most), 0);
  ground.top = Math.max(...list.map(r => r.tall));
  return ground;
}

// The place on the floor whose ground shows at a point of the picture: on a platform, not on the floor behind it
export function groundAt(view, ground, px, py) {
  for (let up = ground?.top || 0; up > 0; up--) {
    let [x, y] = view.from(px, py + up);
    if (ground(x, y) >= up) return [x, y];
  }
  return view.from(px, py);
}

// How high the ground is that a box stands on, if it's on another one, so that it doesn't go on down in front of that.
// list has it too, from the bottom layer to the top.
export function bottomOf(rect, list) {
  let { x, y, w, h } = rect, low = rect.rises ? rect.low || 0 : rect.tall, after = false, under = [];
  if (!low) return 0;
  for (let r of list) {
    if (r === rect) after = true;
    else if (r.tall && r.x < x + w && x < r.x + r.w && r.y < y + h && y < r.y + r.h) under.push([r, after]);
  }
  if (!under.length) return 0;
  let spots = [[x + 0.5, y + 0.5], [x + w - 0.5, y + 0.5], [x + 0.5, y + h - 0.5], [x + w - 0.5, y + h - 0.5], [x + w / 2, y + h / 2]];
  return Math.min(...spots.map(([px, py]) => under.reduce((most, [r, after]) => {
    let high = has(r, px, py) ? heightAt(r, px, py) : 0;
    return high < low || (high === low && !after) ? Math.max(most, high) : most;
  }, 0)));
}

// The tall ones among rectangles, bottom layer to top, each as a copy with the `bottom` it stands on, and itself as `of`.
// They're the same copies while nothing about them changes.
let settled = new WeakMap();
export function settle(rects) {
  let list = rects.filter(r => r.tall);
  return list.map(r => {
    let bottom = bottomOf(r, list), had = settled.get(r);
    if (had?.bottom !== bottom) settled.set(r, (had = { ...r, bottom, of: r }));
    return had;
  });
}

// What a rectangle of the floor covers on the picture, as corners, clockwise. If it's tall, with the box on it, from
// its `bottom` if it has one.
export function outline(view, rect) {
  let low = corners(view, rect);
  return view.iso && rect.tall ? hull([...low.map(p => up(p, rect.bottom || 0)), ...tops(view, rect)]) : low;
}

let corners = ({ to }, { x, y, w, h }) => [to(x, y), to(x + w, y), to(x + w, y + h), to(x, y + h)];
let up = ([x, y], tall) => [x, y - tall];
let tops = ({ to }, r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([x, y]) => up(to(x, y), heightAt(r, x, y)));
let turn = ([ax, ay], [bx, by], [x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);

// The shape around points, without dents
function hull(points) {
  points = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  let half = list => {
    let out = [];
    for (let p of list) {
      while (out.length > 1 && turn(out.at(-2), out.at(-1), p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(points), ...half(points.toReversed())];
}

// The sides of a tall rectangle that show, as corners, and how dark each one is
let SHADES = { 'x+': 0.13, 'y+': 0.1, 'x-': 0.05, 'y-': 0.07 }; // for the top of a ramp, so that it doesn't look flat
export function sides(view, rect) {
  let [, right, front, left] = corners(view, rect).map(p => up(p, rect.bottom || 0)), top = tops(view, rect);
  return [
    { points: top, dark: SHADES[rect.rises] || 0 },
    { points: [top[3], top[2], front, left], dark: 0.18 },
    { points: [top[2], top[1], right, front], dark: 0.36 },
  ].filter(({ points }) => points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % 4][1] - y * points[(i + 1) % 4][0], 0) > 0.01); // the top of a steep ramp can face away
}

export function bounds(points) {
  let xs = points.map(p => p[0]), ys = points.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Whether a point is in a shape without dents
export function within(points, x, y) {
  return points.every(([ax, ay], i) => {
    let [bx, by] = points[(i + 1) % points.length];
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
  });
}

// The part of a rectangle that blocks, when its state says how many px do. Top-down it's that much from its bottom.
// Isometric it's a square that wide in its middle, like a trunk under its crown, or all of it if it's smaller.
export function baseOf(iso, { x, y, w, h }, solid) {
  if (!iso) return { x, y: y + h - Math.min(solid, h), w, h: Math.min(solid, h) };
  let across = Math.min(solid, w), deep = Math.min(solid, h);
  return { x: x + (w - across) / 2, y: y + (h - deep) / 2, w: across, h: deep };
}

// What takes part in arrange: a character, with the height of the ground under them, a thing with states, by how much of it
// is solid (baseOf), or a box, which is a rectangle as it is.
export let areaOfPerson = (x, y, z) => ({ x, y, w: 0, h: 0, z });
export let areaOfThing = (rect, solid) => (solid > 0 ? { ...baseOf(true, rect, solid), tall: rect.tall, thing: true } : { x: rect.x, y: rect.y, w: rect.w, h: rect.h, tall: rect.tall, flat: true });

// Whether a is behind b (-1) or in front (1), for areas of an isometric floor. 0 if it makes no difference.
export function compare(a, b) {
  let behind = a.x + a.w <= b.x || a.y + a.h <= b.y, front = b.x + b.w <= a.x || b.y + b.h <= a.y;
  if (behind !== front) return behind ? -1 : 1;
  if (behind) return 0;
  // One is where the other is, so whatever is higher up is on top of the other.
  let middle = Math.sign(a.x + a.w / 2 + a.y + a.h / 2 - b.x - b.w / 2 - b.y - b.h / 2);
  if (b.z !== undefined) return a.z !== undefined ? middle : -compare(b, a);
  if (a.z !== undefined) return b.flat || a.z >= heightAt(b, a.x, a.y) - 0.5 ? 1 : middle;
  if (a.thing && b.thing) return middle;
  let rank = r => (r.thing ? 2 : r.flat ? 1 : 0);
  return Math.sign((a.tall || 0) - (b.tall || 0) || rank(a) - rank(b));
}

// Sorts things of an isometric room from back to front, by the area of the floor that each stands on. One number for
// each wouldn't do: someone beside a long wall can be in front of it anywhere along it.
export function arrange(list, areaOf) {
  let areas = new Map(list.map(x => [x, areaOf(x)])), done = new Set();
  let visit = x => {
    if (done.has(x)) return;
    done.add(x);
    for (let y of list) if (!done.has(y) && compare(areas.get(y), areas.get(x)) < 0) visit(y);
    out.push(x);
  }, out = [];
  for (let x of list) visit(x);
  return out;
}
