// The zone editor's mouse and undo, without a browser: node --test tests/zone_editor.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(globalThis, { window: globalThis, d: { update() {} }, location: { search: '', pathname: '/zone_editor.html' }, document: { activeElement: null }, addEventListener() {}, removeEventListener() {}, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
let { default: ZoneEditor } = await import('../controllers/zone_editor.js');
let { ZoneView } = await import('../helpers/zone_view.js');
let { PLANTS, TILE, landAt, newZone, pieceOf } = await import('../helpers/zone.js');
PLANTS.push('tree', 'shrub');

// Looks straight down at the middle, with a canvas of 1000 x 1000
function setup() {
  let app = new ZoneEditor(), { state } = app, zone = newZone({ name: 'Trial', size: 64 }), view = Object.create(ZoneView.prototype), middle = 32 * TILE;
  Object.assign(view, { zone, canvas: { width: 1000, height: 1000, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }) }, load: z => (view.zone = z), setModels() {}, _kind: () => ({ least: [-60, -60, 0], most: [60, 60, 120], bones: [], radius: 100 }) });
  Object.assign(state, { zone, id: 'trial' });
  Object.assign(app, { _view: view, _camera: { x: middle, y: middle, z: 3000, yaw: 0, pitch: -89.9, roll: 0, fov: 60 }, _host: { clientHeight: 1000, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }) }, _save() {}, _drawMap() {} });
  let at = (x, y, more) => ({ clientX: x, clientY: y, button: 0, preventDefault() {}, target: { closest: s => s === '[data-zone]' }, ...more });
  return { app, state, at, middle, drag: (...spots) => { app._down(at(...spots[0])); for (let s of spots.slice(1)) app._moveOn(at(...s)); app._up(); } };
}

test('a stroke of the land brush is one step to undo, and undo brings back what was there', () => {
  let { app, state, drag, middle } = setup(), before = state.zone;
  app.actions.setTool('shape'), app.actions.setBrush('much', 1);
  drag([500, 500], [520, 500], [540, 500]);
  assert.ok(landAt(state.zone, middle, middle) > landAt(before, middle, middle));
  assert.equal(state.canUndo, 1);
  let after = state.zone;
  app.actions.undo();
  assert.ok(state.zone === before);
  assert.equal(landAt(before, middle, middle), -700);
  app.actions.redo();
  assert.ok(state.zone === after);
});

test('objects are selected, dragged with the mouse, turned and deleted', async () => {
  let { app, state, at, drag, middle } = setup();
  app._models.set('sentry', { parts: [] });
  for (let id of PLANTS) app._models.set(id, { parts: [] });
  let made = await app.actions.place({ model: 'sentry', x: middle, y: middle, turn: 0 });
  drag([500, 500], [500, 500]);
  assert.equal(state.selected, made.id);
  assert.equal(state.canUndo, 1); // a click moves nothing
  drag([500, 500], [560, 500], [600, 500]);
  assert.ok(state.object.x > middle + 200, `${state.object.x}`);
  assert.ok(Math.abs(state.object.y - middle) < 20, `${state.object.y}`);
  assert.equal(state.canUndo, 2);
  app.actions.spin(1);
  assert.equal(state.object.turn, 15);
  app._down(at(50, 50)), app._up();
  assert.equal(state.selected, 0);
  app.actions.select(made.id), app.actions.remove();
  assert.equal(state.zone.objects.length, 0);
  app.actions.undo();
  assert.equal(state.zone.objects.length, 1);
});

test('dragging where nothing is looks around, and changes nothing', () => {
  let { app, state, drag } = setup(), before = state.zone, { yaw } = app._camera;
  app._camera.pitch = -20;
  drag([500, 500], [300, 450]);
  assert.notEqual(app._camera.yaw, yaw);
  assert.ok(state.zone === before);
});

test('a runway goes where it was dragged, on level ground, and clears its plants', () => {
  let { app, state, drag, middle } = setup();
  app.actions.island({ x: middle, y: middle, radius: 25 * TILE, height: 600, kind: 'hills', seed: 2 });
  app.actions.sow({ kind: 'tree', x: middle, y: middle, radius: 20 * TILE, thick: 1, seed: 1 });
  let palms = state.zone.plants.length;
  app.actions.setTool('piece'), app.actions.pick('pieceMode', 'runway');
  drag([200, 500], [800, 500]);
  let { zone } = state, on = zone.pieces.reduce((n, p) => n + !!p, 0);
  assert.equal(on % 3, 0);
  assert.ok(on >= 36, `${on}`);
  assert.match(pieceOf(zone.pieces[32 * 64 + 32]).piece, /runway/);
  assert.ok(palms && zone.plants.length < palms);
  assert.ok(zone.plants.every(([, x, y]) => !zone.pieces[Math.floor(y / TILE) * 64 + Math.floor(x / TILE)]));
});

test('things are blown up and repaired, one step each', async () => {
  let { app, state, middle } = setup(), hut = { size: [9, 9, 9], parts: [{ type: 'box', size: [9, 9, 9] }, { type: 'group', when: 'Destroyed', alone: 1, parts: [] }] };
  for (let id of [...PLANTS, 'plain']) app._models.set(id, { parts: [] });
  app._models.set('hut', hut), state.live = false;
  let a = await app.actions.place({ model: 'hut', x: middle, y: middle }), b = await app.actions.place({ model: 'plain', x: 500, y: 500 }), steps = state.canUndo;
  app.actions.select(a.id);
  assert.deepEqual([state.look, state.wrecked], ['Intact', false]);
  assert.deepEqual(app.actions.blowUp('all'), [a.id]);
  assert.deepEqual([state.look, state.wrecked, state.canUndo], ['Destroyed', true, steps + 1]);
  assert.deepEqual(app.actions.blowUp('all'), []);
  assert.deepEqual(app.actions.repair(), [a.id]);
  assert.equal('state' in state.object, false);
  assert.deepEqual(app.actions.blowUp([b.id]), []);
  assert.match(state.error, /no wreckage/);
});

test('Space flies and stops, WASD and the arrows are the stick meanwhile, and undo stays as it was', async () => {
  let { app, state, middle } = setup(), key = (code, more) => app._key({ code, key: code, preventDefault() {}, target: {}, ...more });
  app._need = async () => {};
  app.actions.aim({ z: 3000, pitch: 0, yaw: 0 });
  key('Space'), key('Space', { repeat: true });
  assert.ok(state.flying);
  for (let i = 0; i < 120; i++) app._fly(1 / 60);
  assert.ok(app._camera.y < middle - 1000 && app._camera.x === middle);
  key('KeyD'), key('KeyJ');
  for (let i = 0; i < 60; i++) app._fly(1 / 60);
  assert.ok(app._camera.yaw > 5 && app._flight.speed > 300);
  app._keyUp({ code: 'KeyD' }), app._keyUp({ code: 'KeyJ' }), key('ArrowUp');
  for (let i = 0; i < 30; i++) app._fly(1 / 60);
  assert.ok(app._camera.pitch < -3);
  app._keyUp({ code: 'ArrowUp' }), key('Space');
  assert.ok(!state.flying && !app._flight && app._camera.roll === 0 && state.canUndo === 0);
  clearTimeout(app._telling);
});

test('music is one step to undo, and follows a file that gets another name', () => {
  let { app, state } = setup(), file = 'media/sound/sky.ogg', to = 'media/sound/bgm/sky.ogg';
  app.actions.pickMusic(file), app.actions.setMusicFade('fadeIn', '2.5');
  assert.deepEqual(state.zone.music, { file, fadeIn: 2.5, fadeOut: 1 });
  assert.deepEqual([state.tune.file, state.tune.fadeIn, state.canUndo], [file, 2.5, 2]);
  app.actions.setMusicFade('fadeOut', '99'), app.actions.setMusicFade('fadeOut', '');
  assert.equal(state.canUndo, 2);
  app.actions.undo();
  assert.deepEqual([state.zone.music.fadeIn, state.tune.fadeIn], [0, 0]);
  app._moveMusic(m => (m?.file === file ? { ...m, file: to } : m));
  assert.equal(state.tune.file, to);
  app.actions.redo();
  assert.deepEqual(state.zone.music, { file: to, fadeIn: 2.5, fadeOut: 1 });
  app.actions.pickMusic('');
  assert.ok(!('music' in state.zone));
  assert.equal(state.tune.file, '');
  app.actions.undo(), app.actions.undo(), app.actions.undo();
  assert.equal(state.music, null);
});

test('flying plays the music and landing stops it, unless it was on before', async () => {
  let { app, state } = setup(), { player } = await import('../helpers/music_edit.js'), log = [], { play, stop } = player;
  Object.assign(player, { play: async m => (log.push(m?.file || 'none'), true), stop: () => log.push('stop') });
  try {
    app._need = async () => {}, app.actions.pickMusic('media/sound/sky.ogg');
    app.actions.toggleFlight(), assert.equal(state.tune.on, true), app.actions.toggleFlight();
    assert.deepEqual([log.splice(0), state.tune.on], [['media/sound/sky.ogg', 'stop'], false]);
    app.actions.toggleMusic(), app.actions.toggleFlight(), app.actions.toggleFlight();
    assert.deepEqual([log.splice(0), state.tune.on], [['media/sound/sky.ogg'], true]);
    app.actions.toggleMusic(), app.actions.toggleFlight(), app.actions.toggleMusic(), log.splice(0), app.actions.toggleFlight(); // turned off on the way
    assert.deepEqual([log, state.tune.on], [[], false]);
  } finally { Object.assign(player, { play, stop }); }
});
