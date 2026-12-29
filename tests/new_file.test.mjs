import test from 'node:test'; import assert from 'node:assert/strict'; import { install } from './fake_idb.mjs'; install();
globalThis.location = { search: '', pathname: '/editor.html' };
let files = await import('../helpers/projects.js'), { newFile, settings } = await import('../helpers/new_file.js'), { load } = await import('../helpers/yaml.js');
let read = async (path, set) => load(await (await newFile(path, set)).text());
test('nothing is made or opened by itself', async () => {
  files.onlyAsked(); await assert.rejects(files.currentProject(), /No project/); assert.deepEqual(await files.listProjects(), []);
  let p = await files.createProject('A game'); await assert.rejects(files.currentProject(), /No project/); await files.useProject(p.id); assert.equal(await files.currentProject(), p.id);
});
test('media/ is always there, with files of any kind', async () => {
  await files.writeFile('media/a.png', 'x'); assert.equal(files.withEnding('media/a.ogg'), 'media/a.ogg'); await assert.rejects(files.removeFile('media/'), /always there/); await assert.rejects(files.moveFile('media/', 'art/'), /always there/);
});
test('new rooms, models and zones open as they were set', async () => {
  let { cleanRoom } = await import('../helpers/room_file.js'), { cleanModel } = await import('../helpers/model.js'), { unpackZone } = await import('../helpers/zone.js'), set = settings();
  let json = await read('rooms/town/inn.yaml', set), room = await cleanRoom(json, ['green-500'], () => null); assert.equal(json.name, 'inn'); assert.deepEqual([json.cols, json.rows, json.tile, json.view], [20, 15, 32, undefined]); assert.equal(room.layers[0].rects[0].w, 640);
  set.room.view = 'isometric', set.room.cols = '12'; json = await read('rooms/a.yaml', set); assert.equal(json.cols, 12), assert.equal(json.view, 'isometric'); await cleanRoom(json, ['green-500'], () => null);
  Object.assign(set.room, { view: 'maze', rows: 35, headroom: 800, walls: 8 }); json = await read('rooms/m.yaml', set); assert.equal(json.maze.rooms.length, 1); await cleanRoom(json, ['green-500'], () => null);
  set.room.rows = 3; await assert.rejects(newFile('rooms/m.yaml', set), /maze/);
  assert.deepEqual(cleanModel(await read('models/chair.yaml')).size, [48, 48, 48]); set.model.w = 0; await assert.rejects(newFile('models/x.yaml', set), /at least 1 px/);
  set.zone.size = 64; assert.equal((await unpackZone(await read('zones/bay.yaml', set))).size, 64); assert.equal(await newFile('notes.md'), '');
});
