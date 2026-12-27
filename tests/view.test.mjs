import test from 'node:test';
import assert from 'node:assert/strict';
import { areaOfPerson, areaOfThing, arrange, baseOf, bounds, compare, groundAt, groundOf, heightAt, heightsOf, outline, pieceOf, settle, sides, viewOf, within } from '../helpers/view.js';
import { packRoom, unpackRoom } from '../helpers/room-file.js';
import { wrongFrame } from '../helpers/room-format.js';
import { overlap, slide } from '../helpers/collision.js';

let room = { cols: 10, rows: 6, tile: 32, view: 'isometric', headroom: 96 }, iso = viewOf(room), flat = viewOf({ cols: 10, rows: 6 });

test('the floor and the picture', () => {
  assert.deepEqual([iso.width, iso.height, flat.width, flat.height], [512, 352, 320, 192]);
  assert.deepEqual([iso.to(0, 0), iso.to(320, 0), iso.to(320, 192), iso.to(0, 192)], [[192, 96], [512, 256], [320, 352], [0, 192]]);
  for (let [x, y] of [[0, 0], [37, 101], [320, 192]]) {
    assert.deepEqual(iso.from(...iso.to(x, y)), [x, y]);
    let [a, b, c, e, f, g] = iso.matrix;
    assert.deepEqual([a * x + c * y + f, b * x + e * y + g], iso.to(x, y));
  }
  assert.deepEqual(flat.to(5, 7), [5, 7]);
});

test('directions go where they say on the screen, equally far on the floor', () => {
  let [ox, oy] = iso.to(100, 100);
  for (let [dir, sx, sy] of [['down', 0, 1], ['up', 0, -1], ['right', 1, 0], ['left', -1, 0]]) {
    let [ux, uy] = iso.step[dir], [x, y] = iso.to(100 + ux * 10, 100 + uy * 10);
    assert.deepEqual([Math.sign(Math.round(x - ox)), Math.sign(Math.round(y - oy))], [sx, sy], dir);
    assert.ok(Math.abs(Math.hypot(ux, uy) - 1) < 1e-9);
  }
});

test('boxes', () => {
  let box = { x: 32, y: 32, w: 64, h: 32, tall: 40 }, shape = outline(iso, box);
  assert.equal(shape.length, 6);
  assert.equal(outline(iso, { ...box, tall: 0 }).length, 4);
  assert.deepEqual(bounds(shape), { x: 160, y: 88, w: 96, h: 88 });
  let [x, y] = iso.to(64, 48);
  assert.ok(within(shape, x, y) && within(shape, x, y - 40) && !within(shape, x, y - 90) && !within(shape, 160, 90));
  assert.deepEqual(baseOf(true, box, 20), { x: 54, y: 38, w: 20, h: 20 });
  assert.deepEqual(baseOf(false, box, 20), { x: 32, y: 44, w: 64, h: 20 });
});

test('who is in front', () => {
  let wall = { x: 0, y: 100, w: 300, h: 10 }, at = (x, y) => ({ x, y, w: 0, h: 0 });
  // Behind and in front of a long wall, at both of its ends, where no single number for the wall would do
  for (let x of [5, 295]) assert.deepEqual([compare(at(x, 95), wall), compare(at(x, 115), wall)], [-1, 1]);
  let a = at(295, 95), b = at(5, 115), order = arrange([b, wall, a], x => x);
  assert.deepEqual(order, [a, wall, b]);
  assert.equal(compare({ x: 0, y: 50, w: 10, h: 10 }, { x: 50, y: 0, w: 10, h: 10 }), 0);
});

test('walking up on screen stops at a wall, and slides along it sideways', () => {
  let width = 320, height = 192, solid = new Uint8Array(width * height);
  for (let y = 0; y < 40; y++) solid.fill(255, y * width, (y + 1) * width);
  let walk = { x: 100, y: 100 };
  slide({ width, height, solid, iso: true }, walk, 56, ...iso.step.up, 120);
  assert.ok(walk.y > 44 && walk.y < 47 && walk.x < 60, JSON.stringify(walk));
});

test('files keep the view and heights', async () => {
  let layers = [{ id: 1, name: 'A', visible: true, autotile: false, rects: [{ x: 1, y: 2, w: 3, h: 4, color: 'red-500', tall: 50 }] }];
  let effects = [{ kind: 'glow', x: 480, y: 300, w: 32, h: 32, color: '#ffa040', strength: 1 }]; // only inside of the picture
  let back = await unpackRoom(await packRoom({ name: 'R', ...room, layers, layer: 1, images: [], effects }), ['red-500']);
  assert.deepEqual([back.view, back.headroom, back.layers, back.effects.length], ['isometric', 96, layers, 1]);
  assert.match(wrongFrame({ ...room, cols: 60, rows: 41 }), /together/);
  assert.equal(wrongFrame({ cols: 100, rows: 100, tile: 32 }), '');
});

let ramp = { x: 64, y: 64, w: 64, h: 32, tall: 32, rises: 'x+', color: 'red-500' }, deck = { x: 128, y: 32, w: 96, h: 96, tall: 32, color: 'red-500' };
let shown = rects => [{ visible: true, rects }];

test('ramps', () => {
  assert.deepEqual([64, 96, 128, 200].map(x => heightAt(ramp, x, 70)), [0, 16, 32, 32]);
  assert.equal(heightAt({ ...ramp, rises: 'y-', low: 8 }, 70, 96), 8);
  assert.deepEqual([heightsOf({ tall: 0, low: 4, rises: 'x+' }), heightsOf({ tall: 9, low: 9, rises: 'x+' }), heightsOf({ tall: 9, low: 0, rises: 'x+' })], [{}, { tall: 9 }, { tall: 9, rises: 'x+' }]);
  // What's left of one after erasing its middle keeps its slope
  assert.deepEqual(pieceOf(ramp, { x: 64, y: 64, w: 16, h: 32 }), { x: 64, y: 64, w: 16, h: 32, color: 'red-500', tall: 8, rises: 'x+' });
  assert.deepEqual(pieceOf(ramp, { x: 96, y: 64, w: 32, h: 32 }), { x: 96, y: 64, w: 32, h: 32, color: 'red-500', tall: 32, low: 16, rises: 'x+' });
  assert.deepEqual(pieceOf({ ...ramp, rises: 'x-' }, { x: 96, y: 64, w: 32, h: 32 }).tall, 16);
  assert.equal(sides(iso, { ...ramp, w: 16, tall: 64 }).length, 2); // the top of a steep one that rises toward the viewer doesn't show
  for (let rises of ['x+', 'x-', 'y+', 'y-']) for (let s of sides(iso, { ...ramp, rises })) for (let p of s.points) assert.ok(within(outline(iso, { ...ramp, rises }), ...p), rises);
});

test('walking up a ramp, and not up or down a ledge', () => {
  let width = 320, height = 192, map = { width, height, solid: new Uint8Array(width * height), iso: true, ground: groundOf(shown([ramp, deck])) };
  let go = (x, y, ux, uy, far) => { let walk = { x, y }; slide(map, walk, 56, ux, uy, far); return [walk.x, walk.y, map.ground(walk.x, walk.y)].map(Math.round); };
  assert.deepEqual(go(40, 80, 1, 0, 120), [160, 80, 32]); // up the ramp, onto the deck
  assert.deepEqual(go(160, 80, -1, 0, 120), [40, 80, 0]); // and down again
  assert.ok(go(160, 170, 0, -1, 100)[1] > 128 && go(160, 170, 0, -1, 100)[2] === 0); // against the deck
  assert.ok(go(200, 80, 1, 0, 100)[0] < 224); // not off it
  let stairs = { ...map, ground: groundOf(shown([0, 1, 2].map(i => ({ x: 100 + i * 24, y: 0, w: 24, h: 192, tall: 12 * (i + 1) })))) }, walk = { x: 80, y: 100 };
  slide(stairs, walk, 56, 1, 0, 80);
  assert.equal(Math.round(walk.x), 160);
  assert.ok(overlap({ ...map, ground: () => 300 }, 1, 1, 56) === 0); // the room's edge is no ledge
});

test('what stands on what', () => {
  let crate = { x: 150, y: 60, w: 20, h: 20, tall: 60 }, list = settle([ramp, deck, crate]);
  assert.deepEqual(list.map(r => r.bottom), [0, 0, 32]);
  assert.equal(settle([ramp, deck, crate])[2], list[2]); // the same, while nothing changes
  assert.equal(settle([ramp, crate])[1].bottom, 0);
  assert.ok(groundOf(shown([{ ...deck, states: [] }])) === null);
  let ground = groundOf(shown([deck])), [x, y] = iso.to(140, 40);
  assert.deepEqual(groundAt(iso, ground, x, y - 32), [140, 40]); // pointing at the deck's top
  // On the deck in front of it, behind it behind, and a crate on it hides who's behind the crate
  let on = areaOfPerson(140, 40, 32), behind = areaOfPerson(140, 20, 0), before = areaOfPerson(140, 140, 0);
  assert.deepEqual([compare(on, deck), compare(behind, deck), compare(before, deck), compare(on, crate), compare(crate, deck)], [1, -1, 1, -1, 1]);
  assert.equal(compare(areaOfThing({ ...deck, x: 140, w: 10 }, 0), deck), 1); // a button on it
  assert.equal(compare(areaOfPerson(145, 40, 32), areaOfThing({ ...deck, x: 140, w: 10 }, 0)), 1); // and someone on that
});

test('files keep ramps and the radius', async () => {
  let layers = [{ id: 1, name: 'A', visible: true, autotile: false, rects: [{ x: 64, y: 64, w: 64, h: 32, color: 'red-500', tall: 32, rises: 'x+', low: 4 }] }];
  let back = await unpackRoom(await packRoom({ name: 'R', ...room, radius: 40, layers, layer: 1, images: [], effects: [] }), ['red-500']);
  assert.deepEqual([back.radius, back.layers], [40, layers]);
});

test('space under the floor', async () => {
  let deep = { ...room, footroom: 40 }, back = await unpackRoom(await packRoom({ name: 'R', ...deep, layers: [{ id: 1, name: 'A', visible: true, autotile: false, rects: [] }], layer: 1, images: [], effects: [] }), []);
  assert.deepEqual([back.footroom, viewOf(back).height, viewOf(back).to(0, 0)], [40, 392, iso.to(0, 0)]);
});

test('sheets that face the corners walk along the tiles', async () => {
  let { stepOf } = await import('../helpers/characters.js'), [ox, oy] = iso.to(100, 100);
  let way = (sheet, dir) => { let [ux, uy] = stepOf(iso, sheet, dir), [x, y] = iso.to(100 + ux * 10, 100 + uy * 10); return [Math.sign(Math.round(x - ox)), Math.sign(Math.round(y - oy))]; };
  assert.deepEqual(['down', 'right', 'up', 'left'].map(dir => way('siona_iso', dir)), [[-1, 1], [1, 1], [1, -1], [-1, -1]]);
  assert.deepEqual(way('hero', 'down'), [0, 1]);
  assert.deepEqual(stepOf(flat, 'siona_iso', 'right'), [1, 0]);
});
