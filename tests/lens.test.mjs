import test from 'node:test';
import assert from 'node:assert/strict';
import { USUAL, cleanCamera, hitOf, isUsual, lensOf, viewThrough } from '../helpers/lens.js';
import { groundAt, groundOf, outline, bounds, sides, viewOf, within } from '../helpers/view.js';
import { showsFront } from '../helpers/space.js';

let room = { cols: 10, rows: 6, tile: 32, view: 'isometric', headroom: 96 }, usual = viewOf(room);
let close = (a, b, why, by = 1e-6) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < by, `${why}: ${a} and ${b}`));
let CAMERAS = [{}, { yaw: 37 }, { pitch: 62 }, { yaw: 200, pitch: 12, scale: 1.7 }, { yaw: 45, pitch: 40, fov: 50 }, { yaw: 300, pitch: 88, fov: 90, scale: 0.6, at: [40, 90, 30] }, { pitch: 90 }, { yaw: 120, pitch: -25 }].map(c => cleanCamera(c, room));

test('the usual camera is the flat picture', () => {
  for (let turn of [0, 1, 2, 3]) {
    let lens = lensOf(usual, { yaw: turn * 90 }), view = viewOf(room, turn);
    for (let [x, y, up] of [[0, 0, 0], [37, 101, 55], [320, 192, 12]]) {
      close(lens.project(x, y, up).slice(0, 2), view.to(x, y, up), turn);
      close(lens.place(...view.to(x, y, up), up), [x, y], turn);
      close(view.from(...view.to(x, y, up), up), [x, y], turn);
    }
    close([lens.window.x, lens.window.y, lens.window.w, lens.window.h], [0, 0, 512, 352]);
    let [, , near] = lens.project(10, 10, 10), step = [[1, 1], [1, -1], [-1, -1], [-1, 1]][turn];
    close([lens.project(10 + step[0], 10 + step[1], 11)[2] - near], [3], `toward the viewer ${turn}`);
    for (let facing of [0, 1, 2, 3]) assert.equal(lens.sees({ x: 0, y: 0, w: 9, h: 9 }, facing), showsFront(facing, [[1, 0], [0, 1], [-1, 0], [0, -1]][turn]));
  }
});

test('places go there and back through any camera', () => {
  for (let c of CAMERAS) {
    let view = viewThrough(room, c), lens = lensOf(usual, c);
    for (let [x, y, up] of [[160, 96, 0], [100, 60, 40], [250, 150, 10]]) {
      assert.ok(lens.project(x, y, up)[3] > 0.02, JSON.stringify(c));
      close(view.from(...view.to(x, y, up), up), [x, y], JSON.stringify(c), 1e-4);
    }
    close(lens.project(...lens.at).slice(0, 2), usual.to(160, 96), 'what it looks at stays in place');
    for (let near of [lens.far * -0.9, 0, 200]) { let w = 1 - near * lens.shrink; if (w > 0.03) assert.ok(Math.abs((lens.a * near + lens.b) / w) <= 1, `depth ${near}`); }
  }
});

test('CSS lays the floor down where the camera sees it', () => {
  for (let c of CAMERAS.filter(c => !isUsual(c))) {
    let view = viewThrough(room, c), m = view.css.slice(9, -1).split(',').map(Number), [x, y] = [200, 70], at = [0, 1, 3].map(i => m[i] * x + m[4 + i] * y + m[12 + i]);
    close([at[0] / at[2], at[1] / at[2]], view.to(x, y), JSON.stringify(c), 1e-3);
  }
});

test('boxes and clicks on them, from anywhere', () => {
  let box = { x: 128, y: 64, w: 64, h: 64, tall: 40 }, ground = groundOf([{ visible: true, rects: [box] }]);
  for (let c of CAMERAS.filter(c => !isUsual(c))) {
    let view = viewThrough(room, c), why = JSON.stringify(c), [px, py] = view.to(160, 96, 40);
    close(Object.values(bounds(sides(view, box).flatMap(s => s.points))), Object.values(bounds(outline(view, box))), why, c.pitch > 0 ? 1e-6 : 1e9);
    if (c.pitch <= 0) continue;
    assert.ok(within(outline(view, box), px, py), why);
    close(groundAt(view, ground, px, py), [160, 96, 40], why, 0.01);
    close([hitOf(view, box, px, py)], [40], why, 0.01);
    assert.equal(hitOf(view, box, ...view.to(20, 20)), undefined, why);
  }
});

test('cameras from outside', () => {
  assert.deepEqual(cleanCamera(null, room), USUAL);
  assert.deepEqual(cleanCamera({ yaw: -90, pitch: 200, fov: 'x', scale: 0, at: [1, 2] }, room), { yaw: 270, pitch: 90, fov: 0, scale: 0.25 });
  assert.equal(cleanCamera({ at: [160, 96, 0] }, room).at, undefined);
});
