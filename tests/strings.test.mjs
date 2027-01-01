import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from '../helpers/yaml.js';
import { dress, handsOf } from '../helpers/mannequin.js';
import { cleanModel } from '../helpers/model.js';
import { Leash, cleanString, flatStrings, handAt, hang, stringsIn, untied } from '../helpers/strings.js';
import { viewOf } from '../helpers/view.js';

let { offBy } = await import('../helpers/ways.js');
let long = (list, rise = 1) => list.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - list[i][0], p[1] - list[i][1], (p[2] - list[i][2]) / rise), 0), near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} and ${b}`);

test('a string hangs by what it has left over, and is straight from its length on', () => {
  for (let [b, length] of [[[60, 0, 50], 80], [[30, 20, 90], 100], [[0, 0, 50], 80], [[1, 0, 110], 70], [[79.9, 0, 50], 80], [[10, 0, 50], 1000]]) {
    let a = [0, 0, 50], all = hang(a, b, length);
    assert.deepEqual([all[0], all.at(-1)], [a, b]);
    assert.ok(all.every(p => p.every(Number.isFinite)));
    near(long(hang(a, b, length, { rise: 1 }), 1), length, length * 0.03);
  }
  let low = d => Math.min(...hang([0, 0, 50], [d, 0, 50], 80).map(p => p[2])), lows = [5, 30, 60, 75, 79, 80, 200].map(low);
  lows.slice(1).forEach((z, i) => assert.ok(z >= lows[i], lows.join()));
  assert.deepEqual(hang([0, 0, 50], [80, 0, 50], 80), [[0, 0, 50], [80, 0, 50]]);
  assert.deepEqual(hang([0, 0, 50], [300, 0, 50], 80).length, 2);
  for (let d of [0, 20, 200]) near(Math.min(...hang([0, 0, 50], [d, 0, 60], 400, { floor: () => 0 }).map(p => p[2])), 1, 0.3); // it only touches the floor
  assert.deepEqual(hang([0, 0, 50], [300, 0, 50], 80, { floor: () => 0 }).length, 2);
});

let raw = name => cleanModel(load(readFileSync(new URL(`../library/models/${name}.yaml`, import.meta.url), 'utf8')));
let person = dress(raw('mannequins/mannequin_female'));

test('hands are where the pose has them', () => {
  let still = handsOf(person, 'Standing'), walk = handsOf(person, 'Walk 1');
  assert.ok(still.left[0] > 5 && still.right[0] < -5 && still.left[2] > 30);
  assert.ok(still.neck && still.neck[2] > still.left[2]);
  assert.ok(Math.abs(walk.left[1] - walk.right[1]) > 10);
  let f = { height: 92, model: person, walks: false }, [x, y, up] = handAt({ ...f, angle: 0 }, 'left'), turned = handAt({ ...f, angle: Math.PI / 2 }, 'left');
  near(turned[0], -y), near(turned[1], x), near(turned[2], up);
  assert.ok(up > 20 && up < 60);
  assert.notDeepEqual(handAt({ ...f, angle: 0, walks: true, beat: 0 }, 'left'), handAt({ ...f, angle: 0, walks: true, beat: 4 }, 'left'));
  let box = { size: [20, 10, 100], parts: [] };
  assert.ok(handAt({ height: 92, model: box, angle: 0 }, 'left')[0] > 0 && handAt({ height: 92, model: box, angle: 0 }, 'right')[0] < 0);
  assert.ok(handAt({ height: 92, model: box, angle: 0 }, 'neck')[2] > handAt({ height: 92, model: box, angle: 0 }, 'left')[2]);
});

test('between sprites: in 3D, and the same on flat pictures', () => {
  let string = { to: 2, hand: 'right', toHand: 'left', length: 80 }, one = { id: 1, model: 'a', x: 100, y: 100, dir: 'down', height: 92, string }, two = { ...one, id: 2, x: 160, string: undefined };
  let view = viewOf({ view: 'isometric', cols: 10, rows: 10, tile: 32, headroom: 96 }), figure = s => ({ x: s.x, y: s.y, up: 0, height: 92, model: person, angle: 0 }); // down is y+ there
  let [list] = stringsIn([one, two], new Map([[1, figure(one)], [2, figure(two)]])), sheet = { model: person }, [flat] = flatStrings([one, two], () => ({ sheet, beat: 0 }), view, () => 0);
  list.forEach(([x, y, z], i) => { let [left, top] = view.to(x, y); near(flat.points[i][0], left), near(flat.points[i][1], top - z); });
  assert.equal(flatStrings([one, two], () => ({ sheet, beat: 0 }), viewOf({ cols: 10, rows: 10, tile: 32 })).length, 1);
  assert.deepEqual(stringsIn([one], new Map([[1, figure(one)]])), []);
  assert.deepEqual(flatStrings([one, two], s => ({ sheet: s === one ? sheet : {} }), view), []); // drawn ones have no hands
  assert.deepEqual(untied([one, two], 2)[0].string, undefined);
  assert.equal(untied([one, two], 1)[0], one);
});

test('only what is right is kept', () => {
  let ok = { to: 2, hand: 'left', toHand: 'right', length: 80 };
  assert.deepEqual(cleanString({ ...ok, evil: 1 }), ok);
  assert.deepEqual(cleanString({ to: 2, hand: 'right', toHand: 'collar', length: 80 }), { to: 2, hand: 'right', toHand: 'neck', length: 80 });
  assert.deepEqual(cleanString({ to: 2, hand: 'neck', toHand: 'left', length: 60 }), { to: 2, hand: 'neck', toHand: 'left', length: 60 });
  for (let bad of [null, 'x', { ...ok, hand: 'foot' }, { ...ok, length: 5 }, { ...ok, length: 1e9 }, { ...ok, to: 'x' }]) assert.equal(cleanString(bad), undefined);
});

test('a taut string pulls the other along, and holds whoever walks back if the other is stuck', () => {
  for (let kind of ['isometric', 'top-down']) {
    let view = viewOf({ view: kind, cols: 20, rows: 20, tile: 32, headroom: 96 }), walkEast = (sprites, wall, steps = 200) => {
      let taut = new Set(), who = sprites[0], [ux, uy] = [1, 0], on = { view, sprites, taut, body: s => s, modelOf: s => s.model && person, go: (s, at, x, y, far) => { at.x = Math.min(wall, at.x + x * far); at.y += y * far; } };
      for (let i = 0; i < steps; i++) { let leash = new Leash(on, who); who.x += ux, who.y += uy; leash.pull(1); }
      return taut;
    };
    let make = length => [{ id: 1, model: 'a', x: 100, y: 200, dir: 'right', height: 92, string: { to: 2, hand: 'right', toHand: 'left', length } }, { id: 2, model: 'a', x: 90, y: 200, dir: 'down', height: 92 }];
    let [a, b] = make(80), taut = walkEast([a, b], 1e9);
    near(a.x, 300), assert.ok(b.x > 180 && b.x < 260, `${kind} ${b.x}`), assert.ok(offBy(b.dir, 'right') < 15, `${kind} ${b.dir}`), assert.ok(taut.has(a));
    [a, b] = make(80), walkEast([a, b], 1e9, 20);
    assert.deepEqual([a.x, b.x, b.y, b.dir], [120, 90, 200, 'down']); // not taut yet
    [a, b] = make(80), walkEast([a, b], 110);
    near(b.x, 110), assert.ok(a.x > 150 && a.x < 230, `${kind} ${a.x}`); // stuck at a wall
    let was = a.x;
    walkEast([a, b], 110), near(a.x, was, 0.6);
    // Who holds the end of another's string pulls too, and so does the next one in a row
    [a, b] = make(80), b.string = { ...a.string, to: 3 }, delete a.string;
    let c = { ...b, id: 3, string: undefined, x: 100 }, first = [c, b, { ...b, id: 4, x: 80, string: { ...b.string, to: 2 } }];
    walkEast(first, 1e9), near(c.x, 300), assert.ok(b.x > 180 && first[2].x > 90 && first[2].x < b.x, `${kind} ${b.x} ${first[2].x}`);
  }
});
