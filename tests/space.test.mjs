import test from 'node:test';
import assert from 'node:assert/strict';
import { facesOf, linesOf, showsFront } from '../helpers/space.js';
import { groundAt, groundOf, outline, bounds, sides, viewOf } from '../helpers/view.js';

let room = { cols: 10, rows: 6, tile: 32, view: 'isometric', headroom: 96 }, views = [0, 1, 2, 3].map(t => viewOf(room, t));
let close = (a, b, why) => a.flat().forEach((n, i) => assert.ok(Math.abs(n - b.flat()[i]) < 1e-6, `${why}: ${a} and ${b}`));

test('turned views go there and back, and turn around the middle', () => {
  for (let [t, view] of views.entries()) {
    for (let [x, y] of [[0, 0], [37, 101], [320, 192]]) {
      close(view.from(...view.to(x, y)), [x, y], t);
      let [a, b, c, e, f, g] = view.matrix;
      close([a * x + c * y + f, b * x + e * y + g], view.to(x, y), t);
      // As helpers/space.js turns them
      let angle = (t * Math.PI) / 2, [mx, my] = view.to(160, 96), [px, py] = [x - 160, y - 96];
      let u = Math.cos(angle) * px - Math.sin(angle) * py, v = Math.sin(angle) * px + Math.cos(angle) * py;
      close([mx + u - v, my + (u + v) / 2], view.to(x, y), `space ${t}`);
    }
    close(view.to(160, 96), views[0].to(160, 96), t);
    assert.deepEqual([view.width, view.height], [512, 352]);
  }
});

test('boxes from every side', () => {
  let box = { x: 32, y: 64, w: 96, h: 32, tall: 40 };
  for (let view of views) {
    assert.equal(sides(view, box).length, 3);
    close(Object.values(bounds(sides(view, box).flatMap(s => s.points))), Object.values(bounds(outline(view, box))), view.turn);
  }
  let ramp = { ...box, rises: 'x+' };
  for (let view of views.slice(1)) close(bounds(sides(view, ramp).flatMap(s => s.points)).h ? [1] : [0], [1]);
  // A click on the middle of a box's top finds it from every side
  let ground = groundOf([{ visible: true, rects: [box] }]);
  for (let view of views) { let [px, py] = view.to(80, 80); close(groundAt(view, ground, px, py - 40), [80, 80, 40], view.turn); }
});

test('faces', () => {
  let faces = facesOf({ x: 0, y: 0, w: 10, h: 20, tall: 30, bottom: 10 });
  assert.deepEqual([faces.length, faces.filter(f => f.seen & 1).length], [5, 3]);
  // Clockwise from outside, from whichever side they can be seen
  for (let t of [0, 1, 2, 3]) {
    let angle = (t * Math.PI) / 2, on = ([x, y, z]) => { let u = Math.cos(angle) * x - Math.sin(angle) * y, v = Math.sin(angle) * x + Math.cos(angle) * y; return [u - v, (u + v) / 2 - z]; };
    let shown = faces.filter(({ points }) => points.map(on).reduce((n, [x, y], i, all) => { let [a, b] = all[(i + 1) % 4]; return n + x * b - y * a; }, 0) > 0.01);
    assert.equal(shown.length, 3, t);
    assert.deepEqual(shown, faces.filter(f => f.seen & (1 << t)), `seen from ${t}`);
  }
  assert.ok(faces.flatMap(f => f.points).every(p => p[2] === 10 || p[2] === 30));
  assert.equal(facesOf({ x: 0, y: 0, w: 32, h: 32, tall: 200, rises: 'x+' })[0].seen & 1, 0); // too steep to see from its lower side's back
  assert.equal(linesOf({ x: 0, y: 0, w: 64, h: 32 }, 32).length, 10);
});

test('walls with a cutaway: always the two at the back', () => {
  // facing 0 is for the wall along y = 0, whose front looks to y+; 3 for the one along x = 0, to x+
  let shown = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(turn => [0, 1, 2, 3].filter(facing => showsFront(facing, turn)));
  assert.deepEqual(shown[0], [0, 3]);
  for (let list of shown) assert.equal(list.length, 2);
  assert.deepEqual(shown[2], [1, 2]);
});
