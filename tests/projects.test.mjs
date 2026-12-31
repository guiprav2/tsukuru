// Projects' files, and moving what was there before into one, with IndexedDB in memory
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { install } from './fake_idb.mjs';
install();
globalThis.location = { search: '', pathname: '/room_builder.html' };
let db = await import('../helpers/db.js'), files = await import('../helpers/projects.js'), rooms = await import('../helpers/room_store.js'), { load } = await import('../helpers/yaml.js');
let png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

test('what was made before there were projects goes into one', async () => {
  let saved = { version: 2, layers: [{ id: 1, name: 'Ground', visible: true, autotile: false, rects: [{ x: 0, y: 0, w: 640, h: 480, color: 'green-500' }] }], layer: 1, images: [{ id: 0, name: 'Old', visible: true }, { id: 2, name: 'A/b', visible: true, key: 'tsukuru.room.r1.image.k2' }], sprites: [], effects: [], solid: ['red-500'], look: { zoom: 2 } };
  await db.set('rooms', [{ id: 'r1', name: 'Town Square', cols: 20, rows: 15, tile: 32 }, { id: 'r2', name: 'town square', cols: 20, rows: 15, tile: 32 }]);
  await db.set('room.r1', saved), await db.set('room.r2', { ...saved, images: [] });
  for (let k of ['tsukuru.room.r1.image', 'tsukuru.room.r1.image.k2']) await db.transact(['images'], 'readwrite', s => s('images').put(png, k));
  await db.set('model.my_bush', { name: 'My bush', size: [10, 10, 10], parts: [] });
  await db.set('paintings', { 'sheets/my_bush': ['#112233', 1.5] }), await db.set('painting.sheets/my_bush', new Blob(['x'], { type: 'image/webp' }));

  await files.currentProject();
  let [project] = await files.listProjects();
  assert.deepEqual([project.name, project.missing], ['My game', undefined]);
  assert.deepEqual(await files.listFiles(), ['media/models/paintings.yaml', 'media/models/sheets/my_bush.webp', 'media/rooms/town_square/A b.png', 'media/rooms/town_square/Old.png', 'models/my_bush.yaml', 'rooms/town_square.yaml', 'rooms/town_square_2.yaml']);
  assert.deepEqual((await rooms.listRooms())[0], { id: 'town_square', name: 'Town Square', cols: 20, rows: 15, tile: 32 });
  let json = await rooms.readRoom('town_square');
  assert.deepEqual(json.layers, saved.layers), assert.deepEqual(json.look, saved.look), assert.equal(json.images[1].file, 'media/rooms/town_square/A b.png');
  assert.equal((await db.get('rooms')).length, 2, 'the old ones are still there');
});

test("rooms' files open checked, and save the same again", async () => {
  let { cleanRoom } = await import('../helpers/room_file.js'), json = await rooms.readRoom('town_square'), room = await cleanRoom(json, ['green-500', 'red-500'], files.readFile);
  assert.equal(room.images.length, 2), assert.equal(room.images[0].path, 'media/rooms/town_square/Old.png'), assert.deepEqual(room.solid, ['red-500']);
  await rooms.deleteRoom('town_square');
  assert.equal((await files.listFiles('media/rooms')).length, 0);
  await assert.rejects(cleanRoom({ ...json, layers: [{ id: 1, rects: [{ x: -5, y: 0, w: 1, h: 1, color: 'green-500' }] }] }, ['green-500'], () => null), /tiles can't be right/);
});

test('files move, folders stay when they get empty, and fixed ones always', async () => {
  await files.writeFile('art/a.png', png), await files.writeFile('art/deep/b.txt', 'hello');
  assert.deepEqual(await files.moveFile('art/', 'pics/'), [['art/a.png', 'pics/a.png'], ['art/deep/b.txt', 'pics/deep/b.txt']]);
  assert.equal(await (await files.readFile('pics/deep/b.txt')).text(), 'hello');
  await files.removeFile('pics/a.png'), await files.removeFile('pics/deep/');
  assert.deepEqual(await files.listFiles('pics'), ['pics/.keep']);
  await assert.rejects(files.removeFile('rooms/'), /always there/), await assert.rejects(files.moveFile('models/', 'x/'), /always there/);
  await assert.rejects(files.writeFile('rooms/a.png', png), /Only .yaml/), await assert.rejects(files.moveFile('models/my_bush.yaml', 'rooms/town_square_2.yaml'), /already/);
  await files.writeFile('x', '1'); await assert.rejects(files.moveFile('nope', 'y'), /no nope/);
  assert.equal(await files.freePath('models/my_bush.yaml'), 'models/my_bush_2.yaml');
});

test('projects are apart from each other', async () => {
  let b = await files.createProject('Other', { 'notes.txt': 'n' }), a = await files.currentProject();
  assert.deepEqual(await files.listFiles('', { project: b.id }), ['notes.txt']);
  await files.useProject(b.id), assert.deepEqual(await files.listFiles(), ['notes.txt']);
  await files.deleteProject(b.id), assert.equal(await files.currentProject(), a);
});

test('what was there before projects comes back only once', async () => {
  let { migrate } = await import('../helpers/migrate.js');
  assert.equal(await migrate(), null), await files.deleteProject('first'), assert.equal(await migrate(), null), assert.deepEqual(await files.listProjects(), []);
});

test('every model and zone that comes with Tsukuru is there', async () => {
  let { cleanModel } = await import('../helpers/model.js'), list = load(fs.readFileSync('library/models.yaml', 'utf8'));
  assert.deepEqual(list.filter(id => !fs.existsSync(`library/models/${id}.yaml`)), []);
  for (let id of Object.keys(load(fs.readFileSync('library/zones.yaml', 'utf8')))) assert.ok(fs.existsSync(`library/zones/${id}.yaml`));
  assert.ok(cleanModel(load(fs.readFileSync('library/models/reactor_tower/pump.yaml', 'utf8'))).parts.length);
});
test('models of the library are found by the names they had before they were in folders, and zones and mazes take ids with folders', async () => {
  let { nowAt } = await import('../helpers/models.js'), { modelsIn } = await import('../helpers/model.js'), list = load(fs.readFileSync('library/models.yaml', 'utf8'));
  assert.deepEqual(['pump', 'mig-31', 'forest_maze/arch_wall', 'nothing_like_it'].map(id => nowAt(id, list)), ['reactor_tower/pump', 'twin_forts/mig_31', 'forest_maze/arch_wall', 'nothing_like_it']);
  assert.equal(new Set(list.map(id => id.split('/').at(-1))).size, list.length); // or an old name could mean two
  for (let id of list) for (let x of modelsIn(load(fs.readFileSync(`library/models/${id}.yaml`, 'utf8')))) assert.ok(list.includes(x), `${id} has ${x} in it`);
  let { JET } = await import('../helpers/zone.js'); assert.ok(list.includes(JET));
});
