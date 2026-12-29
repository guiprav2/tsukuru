import { load } from '../helpers/yaml.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isTile, mostTiles, sizeOf, upgradeRoom } from '../helpers/room_format.js';
import { packRoom, unpackRoom } from '../helpers/room_file.js';
import { autotile } from '../helpers/autotile.js';

let rect = { x: 1.25, y: 0.5, w: 2, h: 3.03125, color: 'red-500' }, layer = rects => ({ id: 1, name: 'A', visible: true, autotile: false, rects });

test('rooms in tiles become rooms in pixels, once', () => {
  let now = upgradeRoom({ cols: 5, rows: 5, layers: [layer([{ ...rect, name: 'Door' }])] });
  assert.deepEqual(now.layers[0].rects, [{ x: 40, y: 16, w: 64, h: 97, color: 'red-500', name: 'Door' }]);
  assert.equal(upgradeRoom(now), now);
});

test('sizes', () => {
  assert.deepEqual(sizeOf({ cols: 3, rows: 2 }), { width: 96, height: 64 });
  assert.deepEqual(sizeOf({ cols: 3, rows: 2, tile: 48 }), { width: 144, height: 96 });
  assert.deepEqual([mostTiles(32), mostTiles(48), isTile(7), isTile(16), isTile(16.5)], [100, 66, false, true, false]);
});

test('files keep the tile size and every pixel, and old ones are read', async () => {
  let room = { name: 'R', cols: 4, rows: 4, tile: 48, layer: 1, images: [], layers: [layer([{ x: 7, y: 0, w: 185, h: 191, color: 'red-500' }])] };
  let back = await unpackRoom(await packRoom(room), ['red-500']);
  assert.equal(back.tile, 48);
  assert.deepEqual(back.layers, room.layers);
  await assert.rejects(async () => unpackRoom(await packRoom({ ...room, layers: [layer([{ x: 8, y: 0, w: 185, h: 1, color: 'red-500' }])] }), ['red-500']), /tiles/);
  await assert.rejects(async () => unpackRoom(await packRoom({ ...room, layers: [layer([{ x: 0.5, y: 0, w: 1, h: 1, color: 'red-500' }])] }), ['red-500']), /tiles/);
});

test('autotile shapes scale with the tile', () => {
  let at = tile => autotile([{ x: tile, y: tile, w: tile * 2, h: tile, color: 'a' }], tile * 5, tile * 5, tile)[0].d.match(/[\d.]+/g).map(n => n / tile);
  at(64).forEach((n, i) => assert.ok(Math.abs(n - at(32)[i]) < 0.001));
});

test("the game's rooms are in whole pixels", () => {
  for (let id of fs.readdirSync('game/rooms')) {
    let room = load(fs.readFileSync(`game/rooms/${id}/room.yaml`, 'utf8')), { width, height } = sizeOf(room);
    assert.equal(room.version, 2, id);
    for (let r of room.layers.flatMap(l => l.rects)) assert.ok([r.x, r.y, r.w, r.h].every(Number.isInteger) && r.x + r.w <= width && r.y + r.h <= height, id);
  }
});
