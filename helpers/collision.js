// Keeps characters out of a room's solid areas, sliding along their edges. A character's feet are a small ellipse.
import { baseOf } from './view.js';

let FOOT = { x: 7, y: 4 }, HEIGHT = 56; // px, for a frame that high
let CLIMB = 12; // px up or down that feet can go at once, as on stairs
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

// Where a room is solid. draw(ctx) paints it opaque on a canvas. Edges are smooth, so slopes are too.
// ground is how high it is anywhere (groundOf in helpers/view.js), and radius what's rounded off the floor's corners.
export function solidMap({ width, height }, { iso, radius = 0, ground = null }, draw) {
  let canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let ctx = canvas.getContext('2d', { willReadFrequently: true });
  draw(ctx);
  if (radius) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.roundRect(0, 0, width, height, radius);
    ctx.fill('evenodd');
  }
  let pixels = ctx.getImageData(0, 0, width, height).data, solid = new Uint8Array(width * height);
  for (let i = 0; i < solid.length; i++) solid[i] = pixels[i * 4 + 3];
  return { width, height, solid, iso, ground };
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
function at({ width, height, solid }, x, y) {
  x -= 0.5;
  y -= 0.5;
  let i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  let get = (i, j) => (i < 0 || j < 0 || i >= width || j >= height ? 0 : solid[j * width + i]);
  return ((get(i, j) * (1 - fx) + get(i + 1, j) * fx) * (1 - fy) + (get(i, j + 1) * (1 - fx) + get(i + 1, j + 1) * fx) * fy) / 255;
}

// How much the feet are in something solid, or over a ledge that's too high to step up or down. 0 is free.
export function overlap(map, x, y, height) {
  let foot = footOf(map.iso, height), sum = 0;
  for (let [px, py] of POINTS) sum += Math.max(0, at(map, x + px * foot.x, y + py * foot.y) - 0.5);
  if (!map.ground) return sum;
  let here = map.ground(x, y), inside = (n, size) => Math.min(size - 0.01, Math.max(0, n)); // the room's edge isn't a ledge
  for (let [px, py] of POINTS) sum += Math.max(0, Math.abs(map.ground(inside(x + px * foot.x, map.width), inside(y + py * foot.y, map.height)) - here) / CLIMB - 1);
  return sum;
}

// Moves a walk { x, y } up to `far` px in the direction ux, uy, or along what's in the way. The walk also keeps
// which side it's sliding to. If it starts out inside something, it can move in any way that isn't further in.
export function slide(map, walk, height, ux, uy, far) {
  while (far > 0.001) {
    let step = Math.min(STEP, far), now = overlap(map, walk.x, walk.y, height) + 0.001;
    far -= step;
    let go = turn => {
      // Slower the more it turns, as when pushed against a wall
      let cos = Math.cos(turn), sin = Math.sin(turn), x = walk.x + (ux * cos - uy * sin) * cos * step, y = walk.y + (ux * sin + uy * cos) * cos * step;
      if (overlap(map, x, y, height) > now) return false;
      walk.x = x;
      walk.y = y;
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
