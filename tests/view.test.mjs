import test from 'node:test';
import assert from 'node:assert/strict';
import { areaOfPerson, areaOfThing, arrange, baseOf, bounds, compare, cutOf, floorCut, groundAt, groundOf, heightAt, heightsOf, outline, pictureOf, pieceOf, placeOf, placesOf, settle, sides, storeysOf, swell, tileTops, viewOf, within } from '../helpers/view.js';
import { packRoom, unpackRoom } from '../helpers/room_file.js';
import { wrongFrame } from '../helpers/room_format.js';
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
  assert.deepEqual(groundAt(iso, ground, x, y - 32), [140, 40, 32]); // pointing at the deck's top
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

// A deck 64 px up, across a river that runs along y, with a ramp at each end, and a rail along one side
let river = { x: 120, y: 0, w: 80, h: 192, color: 'blue-500' }, bank = { x: 150, y: 0, w: 30, h: 192, color: 'green-500' };
let bridge = { x: 96, y: 72, w: 128, h: 48, tall: 100, under: 90, color: 'red-500' }, rail = { x: 96, y: 72, w: 128, h: 4, tall: 120, color: 'black' };
let up = { x: 0, y: 72, w: 96, h: 48, tall: 100, rises: 'x+', color: 'red-500' }, down = { ...up, x: 224, rises: 'x-' };
let crossing = [river, bank, bridge, up, down, rail].map(r => ({ visible: true, rects: [r] }));

// What's solid, as solidMap has it, without a canvas: whole rectangles, the last one counts
function mapOf(layers, solid) {
  let width = 320, height = 192, ground = groundOf(layers);
  let storeys = (storeysOf(layers) || [{ from: 0, layers }]).map(({ from, layers }) => {
    let map = new Uint8Array(width * height);
    for (let r of layers.flatMap(l => l.rects)) for (let y = r.y; y < r.y + r.h; y++) map.fill(solid.includes(r.color) ? 255 : 0, y * width + r.x, y * width + r.x + r.w);
    return { from, solid: map };
  });
  return { width, height, solid: storeys[0].solid, storeys, iso: true, ground };
}

test('over a bridge and under it', () => {
  let map = mapOf(crossing, ['blue-500']), go = (from, ux, uy, far, size = 88) => { let walk = { ...from }; slide(map, walk, size, ux, uy, far); return [walk.x, walk.y, walk.up].map(Math.round); };
  assert.deepEqual(go({ x: 10, y: 96 }, 1, 0, 300), [310, 96, 10]); // up one ramp, over the river, and down the other
  assert.deepEqual(go({ x: 165, y: 20, up: 0 }, 0, 1, 150), [165, 170, 0]); // along the river's dry middle, under it
  assert.deepEqual(go({ x: 165, y: 96, up: 0 }, 0, -1, 60), [165, 36, 0]); // starting there
  assert.equal(go({ x: 165, y: 96 }, 0, 1, 60)[2], 100); // not off its side
  assert.ok(go({ x: 165, y: 96 }, 0, 1, 60)[1] < 120);
  let [x, , high] = go({ x: 165, y: 96, up: 0 }, 1, 0, 60); // under it, the water is still in the way
  assert.ok(x < 180 && high === 0);
  assert.ok(go({ x: 165, y: 20, up: 0 }, 0, 1, 150, 120)[1] < 72); // too tall to fit
});

test('several heights at a place', () => {
  let ground = groundOf(crossing), at = (...a) => ground(165, 96, ...a);
  assert.deepEqual([at(), at(12), at(112), at(12, 80), at(12, 95)], [100, 0, 100, 0, 100]);
  assert.deepEqual([ground.over(165, 96, 0), ground.over(165, 96, 100), ground.over(165, 20, 0)], [90, undefined, undefined]);
  assert.deepEqual([ground.apart(165, 96, 0, 100), ground.apart(165, 96, 100, 100), ground.apart(165, 20, 0, 100)], [true, false, false]);
  let pillar = { x: 150, y: 80, w: 20, h: 20, tall: 90 }, full = groundOf([...crossing, { visible: true, rects: [pillar] }]);
  assert.deepEqual(full.surfaces(160, 90), [{ up: 100, free: Infinity }]); // nothing is free on a pillar right under it
  assert.equal(groundOf(shown([ramp, deck])).bridges, false);
  // Pointing at the deck, and at the ground through the opening
  let [x, y] = iso.to(165, 100);
  assert.deepEqual(groundAt(iso, ground, x, y - 100), [165, 100, 100]);
  assert.equal(groundAt(iso, ground, ...iso.to(165, 118))[2], 0);
});

test('storeys', () => {
  let sign = { x: 100, y: 100, w: 8, h: 8, tall: 130, color: 'black', states: [{ solid: 8 }], state: 0 }, boat = { ...sign, x: 150, tall: 40 };
  let list = storeysOf([...crossing, { visible: true, rects: [sign, boat] }]).map(s => [s.from, s.layers.flatMap(l => l.rects)]);
  assert.deepEqual(list.map(x => x[0]), [0, 90]);
  assert.ok(list[0][1].includes(boat) && ![rail, sign, bridge].some(r => list[0][1].includes(r)));
  assert.deepEqual(list[1][1].slice(-3), [bridge, rail, sign]); // over everything below
  assert.equal(storeysOf(shown([ramp, deck])), null);
});

test('who hides whom at a bridge', () => {
  let boat = { x: 150, y: 90, w: 20, h: 20, tall: 40, states: [{ solid: 20 }], state: 0 }, lever = { ...boat, x: 200, tall: 130 }, rects = [bridge, rail, boat, lever];
  let [span, bar] = settle(rects), places = placesOf(rects), ground = groundOf(crossing);
  assert.deepEqual([span.bottom, bar.bottom, places.get(boat), places.get(lever)], [90, 100, { bottom: 0, ceiling: 90 }, { bottom: 100, ceiling: undefined }]);
  let who = (x, y, z) => areaOfPerson(x, y, z, ground.over(x, y, z)), thing = r => areaOfThing(r, 20, places.get(r));
  let on = who(165, 80, 100), below = who(165, 110, 0), before = who(165, 130, 0), behind = who(165, 60, 0);
  let order = (...list) => arrange(list, x => x);
  // The one below is nearer to the viewer than the one on top, but the deck is between them
  for (let list of [[on, span, below], [below, on, span], [span, below, on]]) assert.deepEqual(order(...list), [below, span, on]);
  assert.deepEqual(order(before, span, behind), [behind, span, before]);
  let hull = thing(boat), handle = thing(lever);
  for (let list of [[on, hull, span, handle], [handle, span, hull, on]]) assert.ok(order(...list).indexOf(hull) < order(...list).indexOf(span) && order(...list).indexOf(on) > order(...list).indexOf(span) && order(...list).indexOf(handle) > order(...list).indexOf(span));
  for (let list of [[bar, below, span], [span, bar, below], [below, bar, span], [bar, span, below]]) assert.deepEqual(order(...list), [below, span, bar]);
  assert.ok(outline(iso, span).every(([x, y]) => y <= iso.to(224, 120)[1] - 90)); // it hangs in the air
});

test('files keep bridges', async () => {
  let rects = [{ x: 96, y: 72, w: 128, h: 48, color: 'red-500', tall: 100, under: 90 }], sprites = [{ id: 1, sheet: 'siona_iso', x: 165, y: 96, up: 0, dir: 'down', height: 88, above: null }];
  let back = await unpackRoom(await packRoom({ name: 'R', ...room, layers: [{ id: 1, name: 'A', visible: true, autotile: false, rects }], layer: 1, images: [], effects: [], sprites }), ['red-500']);
  assert.deepEqual([back.layers[0].rects, back.sprites], [rects, sprites]);
  assert.deepEqual([heightsOf({ tall: 50, under: 50 }), heightsOf({ tall: 50, under: 20, rises: 'x+' }), heightsOf({ tall: 50, low: 30, under: 20, rises: 'x+' })], [{ tall: 50 }, { tall: 50, rises: 'x+' }, { tall: 50, low: 30, rises: 'x+', under: 20 }]);
  assert.equal(pieceOf(rects[0], { x: 100, y: 72, w: 10, h: 48 }).under, 90);
});

test('files keep characters that are 3D models', async () => {
  let sprites = [{ id: 1, model: 'people/carla_standing', x: 165, y: 96, dir: 'left', height: 112, above: null }], pack = sprites => packRoom({ name: 'R', ...room, layers: [{ id: 1, name: 'A', visible: true, autotile: false, rects: [] }], layer: 1, images: [], effects: [], sprites });
  assert.deepEqual((await unpackRoom(await pack(sprites), ['red-500'])).sprites, sprites);
  await assert.rejects(async () => unpackRoom(await pack([{ ...sprites[0], model: '../x' }]), ['red-500']));
});

test('ground that does not rise over their feet never covers them', () => {
  let flat = { x: 0, y: 0, w: 48, h: 48, tall: 36 }, next = (y, more) => ({ x: 0, y, w: 48, h: 48, ...more });
  let last = (person, ...boxes) => arrange([person, ...settle(boxes)], x => x).at(-1) === person;
  let edge = areaOfPerson(24, 44, 36);
  assert.ok(last(edge, flat, next(48, { tall: 36 }))); // just as high
  assert.ok(last(edge, flat, next(48, { tall: 36, low: 12, rises: 'y-' }))); // down from there
  assert.ok(last(areaOfPerson(24, 48, 36), flat, next(48, { tall: 36, low: 12, rises: 'y-' }))); // right on the edge
  assert.ok(last(areaOfPerson(40, 24, 24), { ...flat, low: 12, rises: 'y-' }, { ...flat, x: 48, low: 12, rises: 'y-' })); // the same slope goes on beside them
  assert.ok(!last(edge, flat, next(48, { tall: 80 }))); // a wall does hide them
  assert.ok(!last(edge, flat, next(48, { tall: 36 }), next(96, { tall: 120 }))); // also further on
});

test('what stands high behind a bridge makes no circle with the floor under it', () => {
  let cell = (x, y, tall, more) => ({ x: x * 48, y: y * 48, w: 48, h: 48, tall, ...more });
  let list = settle([cell(0, 0, 480), cell(1, 0, 480), cell(1, 1, 288), cell(1, 1, 384, { under: 372 }), { x: 6, y: 6, w: 36, h: 36, tall: 552 }]);
  for (let boxes of [list, list.toReversed()]) {
    let order = arrange(boxes, x => x);
    order.forEach((a, i) => order.slice(i + 1).forEach(b => assert.ok(compare(a, b) <= 0)));
  }
});

test('floors over someone are cut off where they hide them', () => {
  let floor = (k, more) => ({ x: 0, y: 0, w: 480, h: 480, tall: k * 120, under: k * 120 - 12, ...more });
  let boxes = settle([floor(1), floor(2), floor(3, { w: 96 }), { x: 200, y: 100, w: 20, h: 20, tall: 228 }, { x: 96, y: 240, w: 48, h: 240, tall: 240, low: 120, rises: 'y+' }]);
  assert.equal(cutOf({ x: 100, y: 100, z: 0 }, 92, boxes), 108);
  assert.equal(cutOf({ x: 100, y: 100, z: 120 }, 92, boxes), 228);
  assert.equal(cutOf({ x: 300, y: 100, z: 240 }, 92, boxes), undefined); // the small top floor is behind them
  assert.equal(cutOf({ x: 470, y: 470, z: 0 }, 92, boxes), undefined); // nearer than the floors' edge hides them
  // What stands on a floor comes and goes with it, also for someone on the last steps up to it.
  let more = settle([floor(1), { x: 100, y: 100, w: 48, h: 48, tall: 200 }, { x: 100, y: 100, w: 20, h: 20, tall: 230 }, { x: 500, y: 100, w: 20, h: 20, under: 110, tall: 200 }, { x: 0, y: 0, w: 480, h: 480, under: 300, tall: 312 }]);
  assert.deepEqual(more.map(r => r.deck), [108, 108, 108, 108, 300]);
  assert.deepEqual([100, 107, 108, 114, 120].map(z => cutOf({ x: 90, y: 90, z }, 92, more)), [108, 108, 300, 300, 300]);
  // A cable is too thin to hide anyone, but a beam isn't.
  let hangs = w => cutOf({ x: 100, y: 100, z: 0 }, 112, settle([{ x: 110, y: 110, w, h: 8, under: 20, tall: 300 }]));
  assert.deepEqual([hangs(8), hangs(80)], [undefined, 20]);
});

test('something far back above a floor makes no circle with the floor over both', () => {
  let ramp = { x: 192, y: 576, w: 240, h: 48, tall: 360, low: 240, rises: 'x-' }, list = settle([{ x: 480, y: 0, w: 192, h: 672, tall: 240, under: 228 }, { x: 0, y: 0, w: 672, h: 240, tall: 360, under: 348 }, { x: 0, y: 0, w: 480, h: 672, tall: 240, under: 228 }, ramp]);
  let order = arrange(list, x => x);
  order.forEach((a, i) => order.slice(i + 1).forEach(b => assert.ok(compare(a, b) <= 0)));
});

test('each box shows the picture of its own floor', async () => {
  let images = [{ id: 1 }, { id: 2, from: 108 }, { id: 3, from: 228 }];
  let own = box => pictureOf(images, box)?.id;
  assert.deepEqual([own({ tall: 108, bottom: 0 }), own({ tall: 120, under: 108 }), own({ tall: 228, bottom: 120 }), own({ tall: 240, under: 228 }), own({ tall: 432, bottom: 360 })], [undefined, 2, 2, 3, 3]);
  assert.deepEqual([undefined, 50, 108, 120, 240, 348].map(cut => floorCut(images, cut)), [undefined, undefined, 108, 108, 228, 228]);
  assert.equal(floorCut(images, 300, 240), 300); // nobody goes off with the floor they're on
  assert.equal(floorCut(images, 300, 120), 228);
  assert.deepEqual(swell([[0, 10], [20, 0], [40, 10], [20, 20]]), [[-1, 10], [20, -1], [41, 10], [20, 21]]);
  let pack = async from => unpackRoom(await packRoom({ name: 'R', ...room, layers: [{ id: 1, name: 'A', visible: true, autotile: false, rects: [] }], layer: 1, images: [{ id: 1, name: 'F', visible: true, from, blob: new Blob(['x'], { type: 'image/png' }) }] }), []);
  assert.equal((await pack(108)).images[0].from, 108);
  assert.ok(!('from' in (await pack()).images[0]));
  await assert.rejects(pack(1.5));
});

test('images can be placed, and files keep that', async () => {
  let img = { naturalWidth: 200, naturalHeight: 100 };
  assert.deepEqual(placeOf(img, { width: 400, height: 400 }), { x: -200, y: 0, w: 800, h: 400 });
  let at = { x: -3.5, y: 2, w: 390, h: 401.2 };
  assert.equal(placeOf(img, { width: 400, height: 400 }, at), at);
  let pack = async at => unpackRoom(await packRoom({ name: 'R', ...room, layers: [{ id: 1, name: 'A', visible: true, autotile: false, rects: [] }], layer: 1, images: [{ id: 1, name: 'F', visible: true, at, blob: new Blob(['x'], { type: 'image/png' }) }] }), []);
  assert.deepEqual((await pack(at)).images[0].at, at);
  await assert.rejects(pack({ ...at, w: 0 }));
});

test('a box has lines around each tile on its top', () => {
  assert.equal(tileTops(iso, { x: 0, y: 0, w: 64, h: 32, tall: 40 }, 32).length, 2);
  assert.equal(tileTops(iso, { x: 0, y: 0, w: 20, h: 20, tall: 40 }, 32).length, 0);
  assert.deepEqual(tileTops(iso, { x: 0, y: 0, w: 32, h: 32, tall: 40 }, 32)[0][0], iso.to(0, 0).map((v, i) => v - 40 * i));
});
