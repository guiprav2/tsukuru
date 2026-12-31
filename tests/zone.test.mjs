import { load } from '../helpers/yaml.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from '../helpers/zone.js';
import { bonesOf, cleanModel, meshOf, posed, STRIDE } from '../helpers/model.js';

z.PLANTS.push('tree');
let small = () => z.newZone({ size: 64 }), T = z.TILE;

test('a zone goes on over its edges', () => {
  let zone = small(), all = 64 * T;
  z.raiseLand(zone, { x: 0, y: 0, radius: 12 * T, height: 900, kind: 'mountain', seed: 3 });
  for (let [x, y] of [[100, 50], [-300, 200], [500, -700]]) for (let [a, b] of [[all, 0], [0, -all], [3 * all, 2 * all]]) assert.equal(z.landAt(zone, x, y), z.landAt(zone, x + a, y + b));
  assert.ok(z.landAt(zone, 0, 0) > 100);
  assert.equal(z.landAt({ ...zone, repeat: false }, -5, 100), z.DEEP);
});

test('files come back the same', async () => {
  let zone = small();
  z.raiseLand(zone, { x: 4000, y: 4000, radius: 2200, height: 1500, seed: 8 });
  z.growGround(zone);
  z.layRunway(zone, { x: 20, y: 30, long: 16 });
  zone.objects = [{ id: 1, model: 'sentry', x: 10, y: 20, turn: 45, act: 'idle', pose: { Turn: 20 } }];
  zone.plants = [[0, 5, 6, 7, 1]];
  zone.camera = z.cleanCamera(zone.camera, 64);
  assert.deepEqual(await z.unpackZone(JSON.parse(JSON.stringify(await z.packZone(zone)))), zone);
  let file = await z.packZone(zone);
  for (let bad of [{ size: 63 }, { version: 9 }, { heights: 'AAAA' }, { objects: [{ id: 1, model: '../x', x: 0, y: 0 }] }, { plants: [[0, 0, 0, 0]] }]) await assert.rejects(z.unpackZone({ ...file, ...bad }));
  assert.deepEqual((await z.unpackZone({ ...file, plants: [[0, 5, 6, 7, 1], [3, 5, 6, 7, 1]] })).plants, [[0, 5, 6, 7, 1]]); // one that there's no model for any more
});

test('roads join, and runways are readable from both ends', () => {
  let zone = small(), at = (x, y) => z.pieceOf(zone.pieces[y * 64 + x]);
  z.layRoad(zone, { x: 5, y: 5, x2: 10, y2: 9 });
  assert.deepEqual([at(5, 5), at(7, 5), at(10, 5), at(10, 9)], [{ piece: 'road end', quarter: 3 }, { piece: 'road', quarter: 1 }, { piece: 'road corner', quarter: 1 }, { piece: 'road end', quarter: 2 }]);
  z.layRoad(zone, { x: 7, y: 5, x2: 7, y2: 8 });
  assert.deepEqual(at(7, 5), { piece: 'road tee', quarter: 1 });
  z.layRunway(zone, { x: 20, y: 20, long: 20 });
  assert.equal(at(21, 21).piece, 'number 09'), assert.equal(at(38, 21).piece, 'number 27');
  assert.deepEqual([at(21, 21).quarter, at(38, 21).quarter], [1, 3]); // their tops point away from whoever lands there
});

test('what one sees is where it is', () => {
  let zone = small(), { ahead, right, up } = z.facingOf({ yaw: 90, pitch: 0, roll: 0 });
  assert.deepEqual([ahead, right, up].map(v => v.map(n => Math.round(n) + 0)), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  let hit = z.meet(zone, [1000, 1000, 500], [Math.SQRT1_2, 0, -Math.SQRT1_2]);
  assert.ok(Math.abs(hit[0] - 1500) < 1 && hit[2] === 0);
  assert.equal(z.meet(zone, [0, 0, 500], [0, 0, 1]), null);
});

test('joints turn what is in them, and bones do the same', () => {
  let box = { type: 'box', size: [2, 2, 2] }, joint = (name, axis, at, ...parts) => ({ type: 'group', joint: { name, axis }, at, parts });
  let model = cleanModel({ name: 'Gun', size: [9, 9, 9], parts: [box, joint('Turn', 'z', [0, 0, 5], box, joint('Tilt', 'x', [0, 3, 4], { ...box, at: [0, 6, 0] }))] });
  let list = bonesOf(model), pose = { Turn: 90, Tilt: 90 };
  assert.deepEqual(list.map(b => [b.joint?.name, b.parent, b.pivot]), [[undefined, -1, [0, 0, 0]], ['Turn', 0, [0, 0, 5]], ['Tilt', 1, [0, 3, 9]]]);
  let mesh = meshOf(posed(model, pose), ['']), last = mesh.slice(-36 * STRIDE), low = [0, 1, 2].map(i => Math.min(...Array.from({ length: last.length / STRIDE }, (_, k) => last[k * STRIDE + i])));
  assert.deepEqual(low.map(n => Math.round(n)), [-3, -1, 14]); // 6 in front of it is now 6 over it, and front is west
  assert.throws(() => cleanModel({ name: 'x', size: [1, 1, 1], parts: [{ type: 'group', parts: [joint('A', 'z', [0, 0, 0], box)] }] }));
});

test('guns turn to their target at their own speed, then fire', async () => {
  let { stepJoints, framesOf, placeOf, through } = await import('../helpers/turrets.js'), fs = await import('node:fs');
  let bones = bonesOf(cleanModel(load(fs.readFileSync(new URL('../library/models/twin_forts/sentry.yaml', import.meta.url), 'utf8')))), target = [3000, -1500, 2200], gun = { act: 'fire', turn: 30 }, now;
  now = stepJoints(gun, bones, now, { dt: 0.1, target });
  assert.ok(Math.abs(now.pose.Turn) <= 9.01 && !now.firing);
  for (let i = 0; i < 60; i++) now = stepJoints(gun, bones, now, { t: i / 10, dt: 0.1, target });
  assert.ok(now.firing);
  let frame = framesOf(bones, now.pose, placeOf(0, 0, 0, 30))[2], from = through(frame, bones[2].pivot), way = through(frame, [0, 1, 0], 0), to = target.map((n, i) => n - from[i]), long = Math.hypot(...to);
  assert.ok(way.every((n, i) => Math.abs(n - to[i] / long) < 0.01), `${way} and ${to.map(n => n / long)}`);
  assert.equal(stepJoints(gun, bones, now, { dt: 0.1, target: [0, 0, -5000] }).firing, false);
});

test('wreckage takes the place of all else in a model, and is not how it usually is', async () => {
  let { INTACT, cleanModel, inState, statesOf } = await import('../helpers/model.js'), box = { type: 'box', size: [9, 9, 9] };
  let m = cleanModel({ name: 'Hut', size: [9, 9, 9], parts: [box, { type: 'group', when: 'Destroyed', alone: 1, parts: [box, { type: 'glow', radius: 5, strength: 0, flames: 1, smoke: 0.5 }] }] });
  assert.deepEqual(statesOf(m), [INTACT, 'Destroyed']);
  assert.deepEqual(inState(m).parts.map(p => p.type), ['box']);
  assert.deepEqual(inState(m, 'Destroyed').parts.map(p => p.type), ['group']);
  assert.equal(inState(m, 'Destroyed').parts[0].parts[1].smoke, 0.5);
  assert.throws(() => cleanModel({ name: 'x', size: [9, 9, 9], parts: [{ type: 'glow', radius: 5, flames: 2 }] }));
});

test("everything in the project's zone can be blown up, and each has its own fire", async () => {
  let fs = await import('node:fs'), { cleanModel, glowsOf, inState, statesOf } = await import('../helpers/model.js'), { unpackZone } = await import('../helpers/zone.js'), read = file => load(fs.readFileSync(new URL(`../library/${file}`, import.meta.url), 'utf8'));
  let zone = await unpackZone(read('zones/twin_forts.yaml'));
  for (let id of new Set(zone.objects.map(o => o.model))) {
    let model = cleanModel(read(`models/${id}.yaml`));
    assert.ok(statesOf(model).includes('Destroyed'), id);
    assert.ok(glowsOf(inState(model, 'Destroyed')).some(g => g.part.flames && g.part.smoke), id);
  }
});

test("an island's shallows never end in a straight line", async () => {
  let { DEEP, TILE, newZone, raiseLand } = await import('../helpers/zone.js');
  for (let kind of ['hills', 'mountain', 'volcano', 'atoll', 'flat']) {
    let zone = newZone({ name: 'x', size: 128 }), radius = 28;
    raiseLand(zone, { x: 64 * TILE, y: 64 * TILE, radius: radius * TILE, height: 900, kind, seed: 6 });
    let edge = Math.floor(radius * 1.85) - 1;
    for (let k = -edge; k <= edge; k++) for (let [i, j] of [[k, edge], [k, -edge], [edge, k], [-edge, k]]) assert.equal(zone.heights[(64 + j) * 128 + 64 + i], DEEP, kind);
  }
});

test('land made of cells: straight coasts, flat hillsides, and files', async () => {
  let c = await import('../helpers/cells.js'), { TILE, landAt, newZone, packZone, unpackZone } = await import('../helpers/zone.js'), px = c.CELL * TILE;
  let zone = newZone({ name: 'x', size: 128 }); zone.cells = c.newCells(128), c.foldLand(zone);
  assert.ok(zone.heights.every(h => h < 0));
  c.layCells(zone, { x: 2, y: 2, w: 3, h: 3, kind: 'forest' });
  assert.ok(landAt(zone, 3.5 * px, 3.5 * px) > 0);
  assert.deepEqual([1.6, 1.4].map(n => landAt(zone, 3.5 * px, n * px) > 0), [true, false]); // halfway to the next corner
  assert.deepEqual([1.8, 1.6].map(n => landAt(zone, n * px, n * px) > 0), [true, false]); // corners are cut off
  assert.equal(c.cellAt(zone, 1.8 * px, 3 * px).kind, 'forest');
  assert.equal(c.raiseCorner(zone, { x: 0, y: 0, by: 100 }), null);
  c.raiseCorner(zone, { x: 2, y: 2, to: 900 }), assert.ok(landAt(zone, 2 * px, 2 * px) < 10); // stays flat at the coast
  c.raiseCorner(zone, { x: 3, y: 3, to: 800 }), assert.equal(landAt(zone, 3 * px, 3 * px), 800);
  let again = await unpackZone(JSON.parse(JSON.stringify(await packZone(zone))));
  assert.deepEqual([again.cells, again.heights], [zone.cells, zone.heights]);
  c.layCells(zone, { x: 2, y: 2, w: 3, h: 3, kind: null });
  assert.ok(zone.heights.every(h => h < 0));
  assert.throws(() => c.cleanCells({ kinds: [1], corners: [1] }, 128));
});

test('things that stand still can be saved and opened again', async () => {
  let { cleanZone, newZone } = await import('../helpers/zone.js'), zone = newZone({ name: 'x', size: 64 });
  zone.objects = [{ id: 1, model: 'house', x: 10, y: 10, turn: 0, act: null }];
  let [o] = cleanZone(zone).objects;
  assert.equal(o.model, 'house'), assert.ok(!o.act);
});

test('every way that two kinds of ground can meet has its painting', async () => {
  let { CELLS, PAIRS, families, meetings, pieces } = await import('../helpers/cells.js');
  assert.equal(new Set(pieces).size, 16);
  assert.equal(families.length, CELLS.length);
  let family = k => families[CELLS.indexOf(k)];
  PAIRS.forEach(([a, b], i) => { assert.equal(meetings[family(a) * 8 + family(b)], i); assert.equal(meetings[family(b) * 8 + family(a)], i + 8); });
  assert.equal(meetings[family('city') * 8 + family('woods')], 0); // as towns do
});

test('the view loads, and its shaders have no words that are reserved', async () => {
  await import('../helpers/zone_view.js');
  let { readFile } = await import('node:fs/promises'), code = await readFile(new URL('../helpers/zone_view.js', import.meta.url), 'utf8');
  assert.equal(code.match(/\b(?:float|int|uint|bool|[iu]?vec[234])\s+(?:long|short|double|half|fixed|input|output|filter|sample|patch|active|common)\b/), null);
});
