// Walks in the builder, in a maze and in a game, with real files. Only the sound card isn't there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { install } from './fake_idb.mjs';
install();
let played = [], node = () => ({ connect: x => x, start() { played.push(this.buffer); }, gain: { value: 0 }, playbackRate: { value: 1 } });
Object.assign(globalThis, {
  window: globalThis, d: { update() {} }, location: { search: '', pathname: '/editor.html' }, post() {},
  OfflineAudioContext: class { async decodeAudioData(bytes) { return new TextDecoder().decode(bytes); } },
  AudioContext: class { state = 'running'; destination = {}; createGain = node; createBufferSource = node; },
});
let { createProject, openProject, writeFiles, yamlBlob } = await import('../helpers/projects.js');
let { footstepParts } = await import('../helpers/footstep_edit.js');
let { mazeParts } = await import('../helpers/maze_edit.js');
let { hearSteps, footsteps } = await import('../core/footsteps.js');
let g = await import('../helpers/maze.js');
let soon = () => new Promise(done => setTimeout(done, 100)), take = () => played.splice(0).join(' ');

let box = w => ({ type: 'box', name: w, when: w, at: [0, 0, 0], size: [10, 10, 10], swatch: 'plain' });
let project = await createProject('Steps');
await openProject?.(project.id ?? project);
await writeFiles({
  'models/walker.yaml': yamlBlob({ name: 'Walker', size: [10, 10, 10], parts: ['a', 'b'].map(box), animations: [{ name: 'Walking', states: ['a', 'b'], fps: 10, footsteps: ['boots', ''] }] }),
  ...Object.fromEntries(['boots', 'boots_on_wood', 'stone', 'wood', 'water'].map(n => [`media/sound/footstep/${n}.ogg`, new Blob([n])])),
});

test('in the builder, each step sounds like what is under it', async () => {
  let layers = [{ rects: [{ x: 0, y: 0, w: 100, h: 100, footstep: 'wood' }, { x: 100, y: 0, w: 100, h: 100, footstep: 'lava' }] }];
  let app = { state: { layers, footstep: 'stone' }, ...footstepParts }, walk = { sprite: { model: 'walker' }, x: 50, y: 50, from: 0, moving: true };
  app._stepSounds(walk, 0);
  for (let i = 0; i < 100 && !walk.steps; i++) await soon(); // its model loads first, which takes longer on a busy computer
  assert.ok(walk.steps, 'the model is loaded');
  let at = async (now, x, more) => { Object.assign(walk, { x, moving: true }, more), app._stepSounds(walk, now), await soon(); return take(); };
  assert.equal(await at(10, 50), 'boots_on_wood');
  assert.equal(await at(20, 50), ''); // still the same frame
  assert.equal(await at(110, 50), ''); // one without a footstep
  assert.equal(await at(210, 150), 'boots'); // no boots_on_lava, nor lava
  await at(310, 250);
  assert.equal(await at(410, 250), 'stone'); // the room's
  await at(510, 50);
  assert.equal(await at(610, 50, { moving: false }), ''); // against a wall
});
test('in a maze, twice on the way to the next room, where the camera is lowest', async () => {
  let maze = g.newMaze({ sides: 4, radius: 300, content: { layers: [{ id: 1, rects: [{ x: 200, y: 0, w: 200, h: 200, footstep: 'water' }] }], layer: 1 } });
  maze.types[0].footstep = 'stone';
  let lows = [], app = { state: { maze, room: {} }, _size: { width: 600, height: 600 }, ...footstepParts };
  Object.defineProperties(app, { _mazeMove: { value: mazeParts._mazeMove }, _mazeEye: { value: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, writable: true }, _mazeGlide: { value: { from: { x: 0, y: 0, yaw: 0, pitch: 0 }, to: { x: 0, y: -290, yaw: 0, pitch: 0 }, long: 0.5, at: 0 }, writable: true } });
  let sound = app._mazeStepSound; app._mazeStepSound = function () { lows.push(this._mazeEye.z); return sound.call(this); };
  let all = []; while (app._mazeGlide) app._mazeMove(1 / 240), all.push(app._mazeEye.z);
  await soon();
  assert.equal(lows.length, 2);
  for (let z of lows) assert.ok(z - Math.min(...all) < 0.05);
  assert.equal(take(), 'stone water');
});
test('in a game, for everyone who walks', async () => {
  let there = { boots: 1, stone: 1 };
  footsteps.read = async path => { let n = path.match(/([^/]+)\.ogg$/)[1]; return there[n] ? new Blob([n]) : null; };
  let hero = { walking: true, x: 1, y: 1, look: { steps: { list: ['boots', ''], fps: 10 } } }, scene = { people: [hero, { walking: true, x: 1, y: 1, look: {} }], flags: {}, room: { layers: [], footstep: 'stone' } };
  for (let now = 0; now < 400; now += 20) hearSteps(scene, hero, now), await soon();
  assert.equal(take(), 'stone stone');
  hero.walking = false, hearSteps(scene, hero, 400), await soon();
  assert.equal(take(), '');
});
