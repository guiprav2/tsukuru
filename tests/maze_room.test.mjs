// Mazes in the room builder: subrooms, undo and saving, without a browser: node --test tests/maze_room.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { install } from './fake_idb.mjs';
install();

let el = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'querySelectorAll' ? () => [] : k === 'querySelector' || k === 'then' ? undefined : k === 'length' ? 0 : el()), apply: () => el(), set: () => true });
Object.assign(globalThis, { window: globalThis, d: { update() {} }, location: { search: '', pathname: '/room_builder.html' }, history: { replaceState() {}, pushState() {} }, document: { activeElement: null, querySelector: () => null, querySelectorAll: () => [], createElement: el, addEventListener() {}, removeEventListener() {}, body: el(), documentElement: el() }, addEventListener() {}, removeEventListener() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, matchMedia: () => ({ matches: true, addEventListener() {} }), ResizeObserver: class { observe() {} disconnect() {} }, getComputedStyle: () => ({}), innerWidth: 1200, innerHeight: 800, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
await (await import('../helpers/projects.js')).createProject('Test');
let { default: RoomBuilder } = await import('../controllers/room_builder.js');

async function setup(view, walls = 6) {
  let app = new RoomBuilder(), { state, actions } = app;
  app._written = Promise.resolve(), app._list = async () => {};
  let saved = [];
  app._store = () => { let { layers, layer, images, sprites, effects } = state; saved.push(JSON.parse(JSON.stringify(state.maze ? app._mazeSaved() : { layers, layer, images, sprites, effects }))); };
  Object.assign(state.setup, { view, walls, name: 'Trial', cols: 20, rows: 20, tile: 32 });
  await actions.create();
  assert.equal(state.error, '');
  let draw = rect => { let l = state.layers.find(l => l.id === state.layer); l.rects = [...l.rects, rect]; app._save(); };
  return { app, state, actions, saved, draw, rects: () => state.layers.flatMap(l => l.rects) };
}
let box = { x: 200, y: 200, w: 64, h: 64, color: 'red-500', tall: 60 };

for (let view of ['', 'isometric']) test(`a usual room (${view || 'top-down'}) saves and undoes as before, with nothing of mazes`, async () => {
  let { state, actions, saved, draw, rects } = await setup(view);
  assert.equal(state.maze, null);
  draw({ ...box });
  assert.equal(rects().length, 2);
  assert.equal(saved.at(-1).layers[0].rects.length, 2);
  assert.equal('maze' in saved.at(-1), false);
  actions.undo(); assert.equal(rects().length, 1);
  actions.redo(); assert.equal(rects().length, 2);
});

test('linked rooms share changes until one gets a subroom of its own', async () => {
  let { state, actions, draw, rects } = await setup('maze');
  actions.replicateRoom(0), actions.replicateRoom(1);
  assert.equal(state.maze.rooms.length, 3);
  draw({ ...box });
  actions.pickMazeRoom(1);
  assert.equal(rects().length, 2);
  actions.makeSubroom();
  assert.equal(state.maze.types.length, 2);
  draw({ ...box, x: 400 });
  assert.equal(rects().length, 3);
  actions.pickMazeRoom(2);
  assert.equal(rects().length, 2);
});

test('states belong to one room, and undo goes back across rooms', async () => {
  let { state, actions, draw, rects } = await setup('maze', 8);
  draw({ ...box, states: [{ name: 'Closed', image: null }, { name: 'Open', image: null }], state: 0 });
  actions.replicateRoom(0);
  let app = state.layers[0].rects.find(r => r.states);
  state.layers[0].rects = state.layers[0].rects.map(r => (r === app ? { ...r, state: 1 } : r)); actions.pickMazeRoom(1);
  assert.equal(rects().find(r => r.states).state, 0);
  actions.pickMazeRoom(2);
  assert.equal(rects().find(r => r.states).state, 1);
  for (let i = 0; i < 9; i++) actions.undo();
  assert.equal(state.maze.rooms.length, 1);
  assert.equal(rects().length, 1);
});

let { cleanRoom } = await import('../helpers/room_file.js');
test('what is saved opens again the same', async () => {
  let { app, state, actions, saved, draw } = await setup('maze', 4);
  draw({ ...box }), actions.replicateRoom(2), actions.toggleDoor(0);
  let was = JSON.stringify(state.maze.rooms), room = state.room;
  app._open(room, await cleanRoom({ ...saved.at(-1), format: 'tsukuru-room', version: 2, ...room }, ['green-500', 'red-500'], () => null));
  assert.equal(JSON.stringify(state.maze.rooms), was);
  assert.equal(state.layers[0].rects.length, 2);
});

test('drawing always shows the tiles, and hiding them goes on to selecting', async () => {
  let { app, state, actions } = await setup('isometric');
  actions.pickTool('draw'), actions.toggleTiles();
  assert.deepEqual([state.hideTiles, state.tool], [true, 'select']);
  actions.pickTool('draw');
  assert.deepEqual([state.hideTiles, state.tool], [false, 'draw']);
  actions.pickTool('sprite'), actions.toggleTiles();
  assert.deepEqual([state.hideTiles, state.tool], [true, 'sprite']);
  actions.pickTool('select'), (state.tool = 'draw');
  app._open(state.room, { layers: state.layers, layer: state.layer, look: { tilesHidden: true } });
  assert.deepEqual([state.hideTiles, state.tool], [true, 'select']);
});

test("a ground's colors are kept within bounds, left out when they're as painted, and recolored as CSS filters do", async () => {
  let { cleanTone } = await import('../helpers/maze.js'), { toneOf } = await import('../helpers/maze_view.js');
  assert.equal(cleanTone(undefined), undefined);
  assert.equal(cleanTone({ hue: 0, color: 100, light: 100 }), undefined);
  assert.deepEqual(cleanTone({ hue: -999, color: '60', light: 'x' }), { hue: -180, color: 60, light: 100 });
  let near = (a, b) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 0.002, `${a} is not ${b}`));
  near(toneOf(), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  near(toneOf({ light: 50 }), [0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5]);
  near(toneOf({ color: 0 }), [0.213, 0.715, 0.072, 0.213, 0.715, 0.072, 0.213, 0.715, 0.072]);
  for (let hue of [-120, 30, 180]) { let m = toneOf({ hue }); near([0, 1, 2].map(i => m[i * 3] + m[i * 3 + 1] + m[i * 3 + 2]), [1, 1, 1]); } // gray stays gray
});
