// Keeps characters out of a room's solid areas, sliding along their edges. A character's feet are a small ellipse.
let FOOT = { x: 7, y: 4 }, HEIGHT = 56; // px, for a frame that high
let STEP = 0.5; // px at a time, so that nothing gets skipped
let STRAIGHT = 4; // px of going straight on before it may slide to the other side, so that it can't bounce in a corner
let TURNS = Array.from({ length: 16 }, (_, i) => ((i + 1) * 5 * Math.PI) / 180); // up to 80 degrees off its way

let POINTS = [[0, 0]];
for (let i = 0; i < 24; i++) {
  let a = (i * Math.PI) / 12;
  POINTS.push([Math.cos(a), Math.sin(a)]);
  if (i % 3 === 0) POINTS.push([Math.cos(a) / 2, Math.sin(a) / 2]);
}

// Where a room is solid. draw(ctx) paints it opaque on a canvas. Edges are smooth, so slopes are too.
export function solidMap(width, height, draw) {
  let canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let ctx = canvas.getContext('2d', { willReadFrequently: true });
  draw(ctx);
  let pixels = ctx.getImageData(0, 0, width, height).data, solid = new Uint8Array(width * height);
  for (let i = 0; i < solid.length; i++) solid[i] = pixels[i * 4 + 3];
  return { width, height, solid };
}

// Paints what's solid in a room's layers, bottom to top, for solidMap. The topmost color counts. A rectangle's state can
// say how many px of it are solid, from its bottom: above that, what's under it counts. shapesOf(layer) gives an
// autotile layer's shapes (helpers/autotile.js).
export function paintSolids(ctx, { layers, solid, shapesOf }) {
  let TILE = 32, over = color => (ctx.globalCompositeOperation = solid.includes(color) ? 'source-over' : 'destination-out');
  for (let layer of layers) {
    if (layer.autotile) for (let { color, d } of shapesOf(layer)) over(color), ctx.fill(new Path2D(d));
    for (let { x, y, w, h, color, states, state } of layer.rects) {
      let high = states?.[state].solid ?? null;
      if (high === null && layer.autotile) continue;
      if (high === null) over(color), ctx.fillRect(x * TILE, y * TILE, w * TILE, h * TILE);
      else {
        if (layer.autotile) (ctx.globalCompositeOperation = 'destination-out'), ctx.fillRect(x * TILE, y * TILE, w * TILE, h * TILE);
        let tall = Math.min(high, h * TILE);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillRect(x * TILE, (y + h) * TILE - tall, w * TILE, tall);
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

// How much the feet are in something solid. 0 is free.
export function overlap(map, x, y, height) {
  let by = height / HEIGHT, sum = 0;
  for (let [px, py] of POINTS) sum += Math.max(0, at(map, x + px * FOOT.x * by, y + py * FOOT.y * by) - 0.5);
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
