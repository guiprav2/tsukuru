import assert from 'node:assert/strict';
import test from 'node:test';
import { KINDS, LIVING, Pace, cleanEffect } from '../helpers/ambience.js';
import { rgbOf, shakeAt, shakes, shownOn, sourceOf, weightOf } from '../helpers/living.js';
import { packRoom, unpackRoom } from '../helpers/room_file.js';
import { outline, settle, viewOf } from '../helpers/view.js';

let room = { cols: 10, rows: 10, tile: 48, view: 'isometric', headroom: 96, footroom: 0, radius: 0 };
let effect = { kind: 'pulse', x: 10, y: 10, w: 40, h: 40, color: '#10d8c8', strength: 0.5 };

test('effects on a painting need to know which one', () => {
  for (let kind of LIVING) assert.deepEqual([cleanEffect({ ...effect, kind }, 960, 576), cleanEffect({ ...effect, kind, image: 3 }, 960, 576)?.image], [null, 3]);
  for (let kind of KINDS) assert.ok(cleanEffect({ ...effect, kind }, 960, 576) && cleanEffect({ ...effect, kind, image: 3 }, 960, 576));
  assert.equal(cleanEffect({ ...effect, image: 1, slope: -0.5 }, 960, 576).slope, -0.5);
  assert.equal(cleanEffect({ ...effect, image: 1, slope: 9 }, 960, 576), null);
});

test('only pixels of about its color are lit', () => {
  let cyan = rgbOf('#10d8c8');
  assert.ok(weightOf([20, 190, 170], cyan) > 0.9);
  for (let other of [[110, 110, 105], [220, 180, 20], [2, 14, 12]]) assert.ok(weightOf(other, cyan) < 0.05); // steel, a ramp, and what's nearly black
});

test('what rises comes from the frontmost box under it, and a thing only shakes when all of it is in the area', () => {
  let view = viewOf(room), boxes = settle([{ x: 96, y: 96, w: 48, h: 48, tall: 60 }, { x: 144, y: 144, w: 48, h: 48, tall: 60 }]), [px, py] = view.to(168, 168);
  assert.equal(sourceOf({ kind: 'smoke', x: px - 20, y: py - 160, w: 40, h: 110 }, view, boxes), boxes[1]);
  assert.equal(sourceOf({ kind: 'smoke', x: 0, y: 0, w: 10, h: 10 }, view, boxes), undefined);
  let shape = outline(view, boxes[0]), around = { kind: 'shake', x: 0, y: 0, w: 960, h: 576 };
  assert.deepEqual([shakes(around, shape), shakes({ ...around, x: 470 }, shape), shakes({ ...around, kind: 'pulse' }, shape)], [true, false, false]);
  for (let t = 0; t < 5; t += 0.05) assert.ok(shakeAt({ strength: 1 }, t).every(n => Math.abs(n) <= 1));
  assert.deepEqual(shownOn({ x: 10, y: 10, w: 20, h: 20 }, { x: 25, y: 0, w: 50, h: 15 }), { x: 25, y: 10, w: 5, h: 6 });
  assert.equal(shownOn({ x: 10, y: 10, w: 20, h: 20 }, { x: 60, y: 0, w: 50, h: 15 }), null);
});

test('files keep effects with their image, and refuse one whose image is missing', async () => {
  let pack = async image => unpackRoom(await packRoom({ name: 'R', ...room, layers: [{ id: 1, name: 'A', visible: true, autotile: false, rects: [] }], layer: 1, effects: [{ ...effect, image }], images: [{ id: 7, name: 'F', visible: true, blob: new Blob(['x'], { type: 'image/png' }) }] }), []);
  assert.deepEqual((await pack(7)).effects, [{ ...effect, image: 7 }]);
  await assert.rejects(pack(8));
});

test('a hook goes with its cable', () => {
  let [hook, cable, slab] = settle([{ x: 100, y: 100, w: 28, h: 28, under: 344, tall: 429 }, { x: 110, y: 110, w: 8, h: 8, under: 429, tall: 596 }, { x: 0, y: 0, w: 90, h: 480, under: 342, tall: 360 }]);
  assert.deepEqual([hook.hang, hook.deck, cable.hang, slab.hang], [429, 429, undefined, undefined]);
});

test('what moves leaves time for the rest where drawing is slow', () => {
  let beats = (idle, busy) => { let pace = new Pace(), now = 0, n = 0; while (now < 10000) { let due = pace.due(now); if (due) n++; now += due ? busy : idle; } return n / 10; };
  assert.ok(beats(16, 16) > 9 && beats(16, 16) <= 12.5);
  assert.ok(beats(16, 200) >= 2 && beats(16, 200) < 3);
});
