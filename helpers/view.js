// How a room's floor shows on its picture. The floor is always a flat plane of width × height px, seen from above:
// rectangles, characters, what's solid and what's touched are all on it. Seen top-down, the picture is the same thing.
// In an isometric room the floor is turned by 45° and pressed to half its height, so a tile is a diamond twice as wide
// as it's high, with x going down to the right and y down to the left. Images, effects and the camera go by the picture.
import { sizeOf, isIso } from './room_format.js';

let HALF = Math.SQRT1_2;
let FLAT = { down: [0, 1], right: [1, 0], up: [0, -1], left: [-1, 0] };
let TURNED = { down: [HALF, HALF], right: [HALF, -HALF], up: [-HALF, -HALF], left: [-HALF, HALF] };

// Gives { iso, radius (of an isometric floor's corners), width, height (the picture's), floor: { width, height }, to(x, y, up) from the floor, or that high over it, to the picture and from(x, y, up)
// back, matrix (the same, for CSS and canvas), step: where each direction on screen goes on the floor,
// tiles: the same along the tiles' edges, for characters drawn facing the corners: see stepOf in helpers/characters.js }
// turn is how many quarters the camera went around the room, from 0 to 3, for its 3D view (helpers/space.js). Then the view also
// has turned(rect), which gives a rectangle as if the room had been turned instead. Paintings are always from 0.
// The corners of a maze's floor, clockwise from the left one of its north wall: [[x, y], ...]
export let floorCorners = room => { let { width: w, height: h } = sizeOf(room), n = room.walls, far = h / 2 / Math.cos(Math.PI / n); return Array.from({ length: n }, (_, i) => { let a = ((i - 0.5) * 2 * Math.PI) / n; return [w / 2 + Math.sin(a) * far, h / 2 - Math.cos(a) * far]; }); };
// Its outline on a canvas, whatever its shape
export function traceFloor(ctx, { floor, radius = 0, corners }) { if (!corners) return ctx.roundRect(0, 0, floor.width, floor.height, radius); corners.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.closePath(); }

export function viewOf(room, turn = 0) {
  let floor = sizeOf(room), { width: w, height: h } = floor;
  if (!isIso(room.view)) return { iso: false, ...floor, floor, to: (x, y) => [x, y], from: (x, y) => [x, y], matrix: [1, 0, 0, 1, 0, 0], step: FLAT, tiles: FLAT };
  if (turn) {
    let { cols, rows } = room, odd = turn % 2, plain = viewOf({ ...room, cols: odd ? rows : cols, rows: odd ? cols : rows });
    let there = (x, y) => [[x, y], [h - y, x], [w - x, h - y], [y, w - x]][turn], back = (u, v) => [[u, v], [v, h - u], [w - u, h - v], [w - v, u]][turn];
    let to = (x, y, up) => plain.to(...there(x, y), up), [ox, oy] = to(0, 0), [ax, ay] = to(1, 0), [bx, by] = to(0, 1), ways = ['x+', 'y+', 'x-', 'y-'];
    let turned = r => {
      let [[x1, y1], [x2, y2]] = [there(r.x, r.y), there(r.x + (r.w || 0), r.y + (r.h || 0))];
      return { ...r, x: Math.min(x1, x2), y: Math.min(y1, y2), ...(r.w !== undefined && { w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }), ...(r.rises && { rises: ways[(ways.indexOf(r.rises) + turn) % 4] }) };
    };
    return { ...viewOf(room), turn, plain, turned, to, from: (px, py, up) => back(...plain.from(px, py, up)), matrix: [ax - ox, ay - oy, bx - ox, by - oy, ox, oy] };
  }
  let top = room.headroom || 0; // px over the floor's far corner, for walls and tall things. footroom is the same under its near one, for the sides of a slab
  return {
    iso: true, radius: room.walls ? 0 : Math.min(room.radius || 0, w / 2, h / 2), ...(room.view === 'maze' && { corners: floorCorners(room) }), width: w + h, height: Math.ceil((w + h) / 2) + top + (room.footroom || 0), floor, step: TURNED, tiles: FLAT,
    to: (x, y, up = 0) => [x - y + h, (x + y) / 2 + top - up],
    from: (x, y, up = 0) => [(x - h) / 2 + y + up - top, y + up - top - (x - h) / 2],
    matrix: [1, 0.5, -1, 0.5, h, top],
  };
}

// A rectangle can stand up from the floor, `tall` px high. As a ramp, it goes from `low` px (0 if not there) up to that,
// toward the side that `rises` says: x+ (down to the right on the picture), x- (up to the left), y+ (down to the left) or
// y- (up to the right).
export let RISES = ['x+', 'x-', 'y+', 'y-'];

// With `under`, it's a bridge: open from the ground up to that many px, so that characters can also walk below it.

// Those as they should be kept: only what's needed
export function heightsOf({ tall = 0, low = 0, rises, under = 0 }) {
  if (!tall) return {};
  let ramp = rises && low < tall, open = under > 0 && under < (ramp ? low : tall) && { under };
  return ramp ? { tall, rises, ...(low && { low }), ...open } : { tall, ...open };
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

// How high the ground is anywhere on the floor, as a function(x, y, most, head), or null if it's all flat. That's the
// highest rectangle there on the layers that show. Those with states are things, not ground.
// Where there are bridges, there can be several, one over the other. `most` is how high it can be, for someone who can't
// get any higher, and `head` how many px have to be free over it. If none is that low, it's the lowest one there.
//   ground.bridges      whether there are any. Without them, most and head make no difference
//   ground.surfaces     (x, y) all of them, from the bottom up, as { up, free: px over it }
//   ground.filled       (x, y, up) whether that height is inside of a box
//   ground.over         (x, y, up) where the lowest bridge over that height begins, or undefined
//   ground.apart        (x, y, a, b) whether a bridge is between those two heights
export function groundOf(layers) {
  let list = boxesOf(layers.filter(l => l.visible).flatMap(l => l.rects));
  if (!list.length) return null;
  let bridges = list.filter(r => r.under), solid = list.filter(r => !r.under);
  let highest = (list, x, y) => list.reduce((most, r) => (r.tall > most && has(r, x, y) ? Math.max(most, heightAt(r, x, y)) : most), 0);
  let surfaces = (x, y) => {
    let base = highest(solid, x, y), here = bridges.filter(r => has(r, x, y)).map(r => [r.under, heightAt(r, x, y)]);
    return [...new Set([base, ...here.map(b => b[1])])].sort((a, b) => a - b)
      .filter(up => up >= base && !here.some(([from, to]) => from <= up && up < to))
      .map(up => ({ up, free: Math.min(Infinity, ...here.filter(b => b[0] > up).map(b => b[0] - up)) }));
  };
  let ground = (x, y, most = Infinity, head = 0) => {
    if (most === Infinity || !bridges.some(r => has(r, x, y))) return highest(list, x, y);
    let fit = surfaces(x, y).filter(s => s.free >= head); // never empty, as nothing is over the highest one
    return (fit.findLast(s => s.up <= most) || fit[0]).up;
  };
  let over = (x, y, up) => { let list = bridges.filter(r => r.under >= up && has(r, x, y)).map(r => r.under); return list.length ? Math.min(...list) : undefined; };
  return Object.assign(ground, {
    top: Math.max(...list.map(r => r.tall)), bridges: !!bridges.length, surfaces, over,
    filled: (x, y, up) => list.some(r => (r.under || 0) < up && has(r, x, y) && heightAt(r, x, y) >= up),
    apart: (x, y, a, b) => bridges.some(r => Math.min(a, b) < r.under && Math.max(a, b) >= r.under && has(r, x, y)),
  });
}

// The rectangles that are ground. What stands on a bridge, like its rails, is open below too: its `under` is its bottom.
export function boxesOf(rects) {
  let bridges = rects.filter(r => r.tall && r.under), list = bridges.length ? settle(rects) : rects.filter(r => r.tall);
  return list.filter(r => !r.states).map(r => (r.bottom && !r.under && bridges.some(b => b.under <= r.bottom && meet(b, r)) ? { ...r, under: r.bottom } : r));
}

// The place on the floor whose ground shows at a point of the picture, and how high that is: on a platform, not on the
// floor behind it, and through the opening under a bridge
export function groundAt(view, ground, px, py) {
  for (let up = ground?.top || 0; up > 0; up--) {
    let [x, y] = view.from(px, py, up);
    if (ground.filled(x, y, up)) return [x, y, ground.surfaces(x, y).find(s => s.up >= up).up];
  }
  let [x, y] = view.from(px, py);
  return [x, y, ground ? ground.surfaces(x, y)[0].up : 0];
}

let meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// How high the ground is that a box stands on, if it's on another one, so that it doesn't go on down in front of that.
// For a bridge, it's where that begins. list has it too, from the bottom layer to the top.
export function bottomOf(rect, list) {
  if (rect.under) return rect.under;
  let { x, y, w, h } = rect, low = rect.rises ? rect.low || 0 : rect.tall, after = false, under = [];
  if (!low) return 0;
  for (let r of list) {
    if (r === rect) after = true;
    else if (r.tall && meet(r, rect)) under.push([r, after]);
  }
  if (!under.length) return 0;
  let spots = [[x + 0.5, y + 0.5], [x + w - 0.5, y + 0.5], [x + 0.5, y + h - 0.5], [x + w - 0.5, y + h - 0.5], [x + w / 2, y + h / 2]];
  return Math.min(...spots.map(([px, py]) => under.reduce((most, [r, after]) => {
    let high = has(r, px, py) ? heightAt(r, px, py) : 0;
    return high < low || (high === low && !after) ? Math.max(most, high) : most;
  }, 0)));
}

// Where the lowest bridge over a rectangle begins, or undefined if it's under none
let ceilingOf = (rect, bridges) => { let over = bridges.filter(b => b !== rect && b.under >= (rect.tall || 0) && meet(b, rect)).map(b => b.under); return over.length ? Math.min(...over) : undefined; };

// How high up the floor begins that a tall rectangle belongs to, by the bridge that it stands on or is. Bridges that begin
// just below that one's underside are the same floor. Whatever belongs to a floor comes and goes with it.
let SLAB = 24;
let deckOf = (rect, bottom, bridges) => {
  let from = rect.under || Math.max(0, ...bridges.filter(b => b.under <= bottom && meet(b, rect)).map(b => b.under));
  return Math.min(from, ...bridges.filter(b => b.under > from - SLAB && b.tall > from).map(b => b.under));
};

// Something small that hangs right under another that hangs, like a hook on its cable, comes and goes with that one. This is
// where the one at the top of them begins, or undefined for what doesn't hang so.
let SMALL = 48;
let hangOf = (rect, bridges) => {
  let over = rect.under && Math.max(rect.w, rect.h) < SMALL && bridges.find(b => b.under === rect.tall && Math.max(b.w, b.h) < SMALL && meet(b, rect));
  return over ? hangOf(over, bridges) ?? over.under : undefined;
};

// How high up something begins, as for being cut off: an area from areaOfPerson, areaOfThing or settle
export let startOf = ({ z, hang, under, bottom }) => z ?? hang ?? (under || bottom || 0);

// The tall ones among rectangles, bottom layer to top, each as a copy with the `bottom` it stands on, the `ceiling` over
// it if it's under a bridge, the `deck` where its floor begins, what it hangs from (`hang`), and itself as `of`. They're the same copies while nothing about them changes.
let settled = new WeakMap();
export function settle(rects) {
  let list = rects.filter(r => r.tall), bridges = list.filter(r => r.under);
  return list.map(r => {
    let bottom = bottomOf(r, list), ceiling = ceilingOf(r, bridges), hang = hangOf(r, bridges), deck = hang ?? deckOf(r, bottom, bridges), had = settled.get(r);
    if (!had || had.bottom !== bottom || had.ceiling !== ceiling || had.deck !== deck || had.hang !== hang) settled.set(r, (had = { ...r, bottom, deck, ...(hang !== undefined && { hang }), ...(ceiling !== undefined && { ceiling }), of: r }));
    return had;
  });
}

// The same two for every rectangle with states, flat ones too: a Map by rectangle, for areaOfThing
export function placesOf(rects) {
  let tall = new Map(settle(rects).map(r => [r.of, r])), bridges = rects.filter(r => r.tall && r.under);
  return new Map(rects.filter(r => r.states).map(r => [r, { bottom: tall.get(r)?.bottom || 0, ceiling: ceilingOf(r, bridges) }]));
}

// What's solid under a bridge isn't on top of it, and the other way around. So where there are bridges, this splits
// rooms' visible layers into storeys, as [{ from, layers }]. Each has the ones under it too, and holds for whoever stands
// `from` px high or more. Bridges and what's on them come last in it, as they're on top. null without bridges.
export function storeysOf(layers) {
  let rects = layers.flatMap(l => l.rects), bridges = rects.filter(r => r.tall && r.under);
  if (!bridges.length) return null;
  let bottoms = new Map(settle(rects).map(r => [r.of, r.bottom]));
  let from = new Map(rects.map(r => [r, r.under && r.tall ? r.under : Math.max(0, ...bridges.filter(b => b.under <= (bottoms.get(r) || 0) && meet(b, r)).map(b => b.under))]));
  let parts = [...new Set([0, ...from.values()])].sort((a, b) => a - b).map(up => ({
    from: up, layers: layers.map(l => (l.rects.every(r => from.get(r) === up) ? l : { ...l, rects: l.rects.filter(r => from.get(r) === up) })).filter(l => l.rects.length),
  }));
  return parts.map(({ from }, i) => ({ from, layers: parts.slice(0, i + 1).flatMap(p => p.layers) }));
}

// What a rectangle of the floor covers on the picture, as corners, clockwise. If it's tall, with the box on it, from
// its `bottom` if it has one.
export function outline(view, rect) {
  return view.iso && rect.tall ? hull([...corners(view, rect, rect.bottom || 0), ...tops(view, rect)]) : corners(view, rect);
}

let corners = ({ to }, { x, y, w, h }, up = 0) => [to(x, y, up), to(x + w, y, up), to(x + w, y + h, up), to(x, y + h, up)];
let tops = ({ to }, r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([x, y]) => to(x, y, heightAt(r, x, y)));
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
  if (view.turn && !view.lens) return sides(view.plain, view.turned(rect));
  let [back, right, front, left] = corners(view, rect, rect.bottom || 0), top = tops(view, rect);
  return [
    { points: top, dark: SHADES[rect.rises] || 0 },
    { points: [top[3], top[2], front, left], dark: 0.18 },
    { points: [top[2], top[1], right, front], dark: 0.36 },
    ...(view.lens ? [{ points: [top[1], top[0], back, right], dark: 0.36 }, { points: [top[0], top[3], left, back], dark: 0.18 }] : []), // from anywhere (helpers/lens.js)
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
// is solid (baseOf), or a box, which is a rectangle from settle. Whoever is under a bridge has the `ceiling` where that
// begins (ground.over), and things have what placesOf gives.
export let areaOfPerson = (x, y, z, ceiling) => ({ x, y, w: 0, h: 0, z, ceiling });
export let areaOfThing = (rect, solid, { bottom, ceiling } = {}) => ({ ...(solid > 0 ? { ...baseOf(true, rect, solid), thing: true } : { x: rect.x, y: rect.y, w: rect.w, h: rect.h, flat: true }), tall: rect.tall, bottom, ceiling });

// Whether a is behind b (-1) or in front (1), for areas of an isometric floor. 0 if it makes no difference.
export function compare(a, b) {
  // The bridge that one is under also covers it for whatever is that high, which may be on that bridge.
  let from = r => r.z ?? (r.bottom || r.under || 0);
  // Unless that's further back: then they can't meet on the picture, and saying so could make a circle.
  let behind = a.x + a.w <= b.x || a.y + a.h <= b.y, front = b.x + b.w <= a.x || b.y + b.h <= a.y;
  if (a.ceiling <= from(b)) return front ? 0 : -1;
  if (b.ceiling <= from(a)) return behind ? 0 : 1;
  if (behind !== front) {
    // What's further back and begins above the other one is further up on the picture, so either can go first.
    let [far, near] = behind ? [a, b] : [b, a];
    if (far.tall && near.tall && !far.thing && !near.thing && from(far) >= near.tall) return 0;
    return behind ? -1 : 1;
  }
  if (behind) return 0;
  // One is where the other is, so whatever is higher up is on top of the other.
  let middle = Math.sign(a.x + a.w / 2 + a.y + a.h / 2 - b.x - b.w / 2 - b.y - b.h / 2);
  if (b.z !== undefined) return a.z !== undefined ? middle : -compare(b, a);
  if (a.z !== undefined && from(b) > a.z + 0.5) return -1; // it's over them
  if (a.z !== undefined) return b.flat || a.z >= heightAt(b, a.x, a.y) - 0.5 ? 1 : middle;
  if (a.tall && b.tall && a.bottom >= b.tall) return 1;
  if (a.tall && b.tall && b.bottom >= a.tall) return -1;
  if (a.thing && b.thing) return middle;
  let rank = r => (r.thing ? 2 : r.flat ? 1 : 0);
  return Math.sign((a.tall || 0) - (b.tall || 0) || rank(a) - rank(b));
}

// How much higher than someone's feet a box of the ground gets on the picture, in px, where they are on it. Being nearer isn't
// enough to be in front of them: ground as high as theirs, or that goes down from there, has nothing to hide, but their feet
// are drawn a bit further down than where they stand, over it. SIDE is how far they reach to each side.
let SIDE = 28, LEDGE = 8;
function rise({ x, y, z }, box) {
  let most = -Infinity;
  for (let side = -SIDE; side <= SIDE; side += 7) {
    // From this point beside them, straight toward whoever looks, until the box begins. Nearer is as much lower on the picture.
    let px = x + side / 2, py = y - side / 2, near = Math.max(0, box.x - px, box.y - py);
    if (px + near <= box.x + box.w && py + near <= box.y + box.h) most = Math.max(most, heightAt(box, px + near, py + near) - z - near);
  }
  return most;
}

// Whether b has to be drawn over someone, a
let hides = (b, a) => compare(a, b) < 0 && (b.z !== undefined || b.thing || b.flat || !b.tall || rise(a, b) > LEDGE);

// How high the building has to be cut off for someone in it to show: where the lowest box begins that's over them and hides
// some of them, or undefined if none does. Upper floors do, but not walls or stairs that stand on the same floor, nor on
// the one that they're about to step onto, whose own bridge isn't over them any more. What's narrower on the picture than
// they are, such as a cable, can't hide them: it would only make things flash as they walk past.
// steep: how much higher the line of sight gets per px, for other cameras than the usual one
export function cutOf({ x, y, z }, height, boxes, steep = 1) {
  let cut;
  if (steep <= 0) return;
  for (let r of boxes) {
    let from = r.deck;
    if (r.w + r.h < height * 0.4 || from <= z || from >= cut) continue;
    // Along the line to whoever looks, which gets as much higher as it gets nearer, from their feet, waist and head
    for (let up of [0, height / 2, height * 0.8]) for (let side of [-height / 5, 0, height / 5]) {
      let px = x + side / 2, py = y - side / 2, near = Math.max(0, r.x - px, r.y - py, (from - z - up) / steep), far = Math.min(r.x + r.w - px, r.y + r.h - py, (r.tall - z - up) / steep);
      if (near < far) cut = from;
    }
  }
  return cut;
}

// Which picture a box shows, in a building with a picture for each floor: the highest one that begins (`from`) no higher
// than the box does. undefined if that's the room's own.
export let pictureOf = (images, box) => images.reduce((best, i) => (i.from && i.from <= (box.under || box.bottom || 0) && !(best?.from >= i.from) ? i : best), undefined);

// Where a floor's picture starts that has to go for all to show that `cut` does: whole pictures come off, not parts of them.
// Except the picture of what someone at z stands among, such as a crane's cable: only what's from `cut` up comes off that one.
export function floorCut(images, cut, z = -1) {
  if (cut === undefined) return;
  let from = images.reduce((most, i) => (i.from && i.from <= cut && !(most >= i.from) ? i.from : most), undefined);
  return from <= z + 0.5 ? cut : from;
}

// Where an image goes on a room's picture, in px: where it says (`at`), or covering all of it, centered, as object-cover does
export function placeOf({ naturalWidth, naturalHeight }, { width, height }, at) {
  if (at) return at;
  let by = Math.max(width / naturalWidth, height / naturalHeight), w = naturalWidth * by, h = naturalHeight * by;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

// Whether that can be right
export let isPlace = at => !!at && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(at[k]) && Math.abs(at[k]) <= 20000) && at.w >= 1 && at.h >= 1;

// The tiles on top of a rectangle, as corners on the picture, for lines around them. None for what's smaller than a tile.
export function tileTops(view, rect, tile) {
  let out = [], { x, y, w, h } = rect;
  if (w < tile || h < tile) return out;
  for (let left = Math.floor(x / tile) * tile; left < x + w; left += tile) for (let top = Math.floor(y / tile) * tile; top < y + h; top += tile) {
    let [x1, y1, x2, y2] = [Math.max(x, left), Math.max(y, top), Math.min(x + w, left + tile), Math.min(y + h, top + tile)];
    out.push([[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([px, py]) => view.to(px, py, rect.tall ? heightAt(rect, px, py) : 0)));
  }
  return out;
}

// How things that come off with a floor, or are back, change
export let FADE = 'opacity 0.35s ease';

// A shape about 1 px larger all around, so that no thin lines show where two that have nothing under them meet
export function swell(points) {
  let { x, y, w, h } = bounds(points), away = v => (Math.abs(v) < 1 ? 0 : Math.sign(v));
  return points.map(([px, py]) => [px + away(px - x - w / 2), py + away(py - y - h / 2)]);
}

// Sorts things of an isometric room from back to front, by the area of the floor that each stands on. One number for
// each wouldn't do: someone beside a long wall can be in front of it anywhere along it.
export function arrange(list, areaOf) {
  let areas = new Map(list.map(x => [x, areaOf(x)])), done = new Set(), out = [];
  let someone = x => areas.get(x).z !== undefined;
  let before = (y, x) => (someone(y) ? hides(areas.get(x), areas.get(y)) : compare(areas.get(y), areas.get(x)) < 0);
  let visit = x => {
    if (done.has(x)) return;
    done.add(x);
    for (let y of list) if (!done.has(y) && before(y, x)) visit(y);
    out.push(x);
  };
  for (let x of list) visit(x);
  // Characters come as late as they can, so that they're over all ground that doesn't hide them.
  for (let x of out.filter(someone).toReversed()) {
    let from = out.indexOf(x), to = out.findIndex((y, i) => i > from && before(x, y));
    out.splice(to < 0 ? out.length : to, 0, x);
    out.splice(from, 1);
  }
  return out;
}
