// Keeps characters out of a room's solid areas, sliding along their edges. A character's feet are a small ellipse.
import { baseOf, storeysOf, traceFloor } from './view.js';

let FOOT = { x: 7, y: 4 }, HEIGHT = 56; // px, for a frame that high
export let CLIMB = 12; // px up or down that feet can go at once, as on stairs
let HEAD = 46 / 56; // of a character's height is over their feet, which has to fit under bridges
let ROUND = { x: 5, y: 5 }; // on an isometric floor, where the view is what flattens them
let STEP = 0.5; // px at a time, so that nothing gets skipped
let STRAIGHT = 4; // px of going straight on before it may slide to the other side, so that it can't bounce in a corner
let TURNS = Array.from({ length: 16 }, (_, i) => ((i + 1) * 5 * Math.PI) / 180); // up to 80 degrees off its way

let POINTS = [[0, 0]];
for (let i = 0; i < 24; i++) {
  let a = (i * Math.PI) / 12;
  POINTS.push([Math.cos(a), Math.sin(a)]);
  if (i % 3 === 0) POINTS.push([Math.cos(a) / 2, Math.sin(a) / 2]);
}

// How far a character's feet reach on the floor, each way from their middle
export let footOf = (iso, height) => { let { x, y } = iso ? ROUND : FOOT; return { x: (x * height) / HEIGHT, y: (y * height) / HEIGHT }; };

// Where a room is solid, from what paintSolids takes. ground is how high it is anywhere (groundOf in helpers/view.js), and
// radius what's rounded off the floor's corners. Where there are bridges, it differs by how high someone is, so there are
// also storeys: [{ from, solid }], see storeysOf there.
export function solidMap(size, { iso, radius = 0, corners, ground = null }, room) {
  let storeys = (ground?.bridges && storeysOf(room.layers)) || [{ from: 0, layers: room.layers }];
  storeys = storeys.map(({ from, layers }) => ({ from, solid: solidPixels(size, { radius, corners }, ctx => paintSolids(ctx, { ...room, layers, iso })) }));
  return { ...size, solid: storeys[0].solid, storeys, iso, ground };
}

// draw(ctx) paints what's solid opaque on a canvas. Edges are smooth, so slopes are too.
function solidPixels({ width, height }, { radius, corners }, draw) {
  let canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let ctx = canvas.getContext('2d', { willReadFrequently: true });
  draw(ctx);
  if (radius || corners) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    traceFloor(ctx, { floor: { width, height }, radius, corners });
    ctx.fill('evenodd');
  }
  let pixels = ctx.getImageData(0, 0, width, height).data, solid = new Uint8Array(width * height);
  for (let i = 0; i < solid.length; i++) solid[i] = pixels[i * 4 + 3];
  return solid;
}

// Paints what's solid in a room's layers, bottom to top, for solidMap. The topmost color counts. A rectangle's state can
// say how many px of it are solid (baseOf in helpers/view.js): elsewhere, what's under it counts. shapesOf(layer) gives an
// autotile layer's shapes (helpers/autotile.js).
export function paintSolids(ctx, { layers, solid, shapesOf, iso }) {
  let over = color => (ctx.globalCompositeOperation = solid.includes(color) ? 'source-over' : 'destination-out');
  for (let layer of layers) {
    if (layer.autotile) for (let { color, d } of shapesOf(layer)) over(color), ctx.fill(new Path2D(d));
    for (let { x, y, w, h, color, states, state } of layer.rects) {
      let high = states?.[state].solid ?? null;
      if (high === null && layer.autotile) continue;
      if (high === null) over(color), ctx.fillRect(x, y, w, h);
      else {
        if (layer.autotile) (ctx.globalCompositeOperation = 'destination-out'), ctx.fillRect(x, y, w, h);
        let base = baseOf(iso, { x, y, w, h }, high);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillRect(base.x, base.y, base.w, base.h);
      }
    }
  }
}

// How solid the map is at a point, from 0 to 1, blending the 4 nearest pixels. The outside isn't.
function at({ width, height }, solid, x, y) {
  x -= 0.5;
  y -= 0.5;
  let i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  let get = (i, j) => (i < 0 || j < 0 || i >= width || j >= height ? 0 : solid[j * width + i]);
  return ((get(i, j) * (1 - fx) + get(i + 1, j) * fx) * (1 - fy) + (get(i, j + 1) * (1 - fx) + get(i + 1, j + 1) * fx) * fy) / 255;
}

// How high someone comes to stand at a place who was `up` px high, or on the highest ground there if that's not given
export function standAt({ ground }, x, y, height, up) {
  return ground ? ground(x, y, up === undefined ? Infinity : up + CLIMB, height * HEAD) : 0;
}

// Whether two are at such different heights that one passes over the other
export let passes = (a, b) => Math.abs((a.up || 0) - (b.up || 0)) >= Math.min(a.height, b.height) * HEAD;

// How much the feet are in something solid, or over a ledge that's too high to step up or down, or the head is in a bridge.
// 0 is free. `up` is how high they were, as in standAt.
export function overlap(map, x, y, height, up) {
  let foot = footOf(map.iso, height), sum = 0, here = standAt(map, x, y, height, up);
  let solid = map.storeys?.findLast(s => s.from <= here + CLIMB)?.solid || map.solid;
  for (let [px, py] of POINTS) sum += Math.max(0, at(map, solid, x + px * foot.x, y + py * foot.y) - 0.5);
  if (!map.ground) return sum;
  if (up !== undefined) sum += Math.max(0, Math.abs(here - up) / CLIMB - 1);
  let inside = (n, size) => Math.min(size - 0.01, Math.max(0, n)); // the room's edge isn't a ledge
  for (let [px, py] of POINTS) sum += Math.max(0, Math.abs(standAt(map, inside(x + px * foot.x, map.width), inside(y + py * foot.y, map.height), height, here) - here) / CLIMB - 1);
  return sum;
}

// Moves a walk { x, y, up } up to `far` px in the direction ux, uy, or along what's in the way. up is how high it is, and
// changes with the ground. The walk also keeps which side it's sliding to. If it starts out inside something, it can move in any way that isn't further in.
export function slide(map, walk, height, ux, uy, far) {
  if (map.ground) walk.up = standAt(map, walk.x, walk.y, height, walk.up);
  while (far > 0.001) {
    let step = Math.min(STEP, far), now = overlap(map, walk.x, walk.y, height, walk.up) + 0.001;
    far -= step;
    let go = turn => {
      // Slower the more it turns, as when pushed against a wall
      let cos = Math.cos(turn), sin = Math.sin(turn), x = walk.x + (ux * cos - uy * sin) * cos * step, y = walk.y + (ux * sin + uy * cos) * cos * step;
      if (overlap(map, x, y, height, walk.up) > now) return false;
      walk.x = x;
      walk.y = y;
      if (map.ground) walk.up = standAt(map, x, y, height, walk.up);
      return true;
    };
    if (go(0)) {
      if ((walk.straight = (walk.straight || 0) + step) > STRAIGHT) walk.side = 0;
      continue;
    }
    walk.straight = 0;
    let turned = false;
    for (let turn of TURNS) {
      for (let side of walk.side ? [walk.side] : [1, -1]) {
        if (!go(turn * side)) continue;
        walk.side = side;
        turned = true;
        break;
      }
      if (turned) break;
    }
    if (!turned) return;
  }
}
