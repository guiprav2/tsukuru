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
let { effects, hearSteps, footsteps } = await import('../core/footsteps.js');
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
test('sound effects play with their frame, walking or not, in the builder and in games', async () => {
  let { cleanModel, effectsOf, inAnimation } = await import('../helpers/model.js'), { Beats } = await import('../helpers/footsteps.js');
  let anim = (name, more) => ({ name, states: ['a', 'b', 'a'], fps: 10, ...more }), raw = { name: 'Fighter', size: [10, 10, 10], parts: ['a', 'b'].map(box), animations: [anim('Standing', { effects: ['', 'Shout!', ''], holds: [0, 300, 0] }), anim('Walking'), { name: 'Still', states: ['a'], fps: 10, effects: ['hum'] }] };
  let model = cleanModel(raw), [stand, , still] = model.animations;
  assert.deepEqual(stand.effects, ['', 'shout', '']), assert.equal('effects' in model.animations[1], false), assert.ok(inAnimation(model, stand));
  let at = (a, until) => { let beats = new Beats(), out = []; for (let t = 0; t < until; t += 10) if (beats.at(effectsOf(model, a), t / 1000)) out.push(t); return out; };
  assert.deepEqual(at(stand, 1100), [100, 700]); // once in a held frame, and again in the next round
  assert.deepEqual(at(still, 1100), [0]); // a single frame, only once
  await writeFiles({ 'media/sound/effect/shout.ogg': new Blob(['shout']) }), await soon();
  let sprite = { id: 1, model: 'fighter' }, app = { state: { sprites: [sprite] }, ...footstepParts, _actorOf: () => model, _isWalking: () => !!app._walk, _walk: null };
  app._effectSounds(0), await soon(), take();
  for (let t = 0; t < 1200; t += 50) app._effectSounds(t), await soon();
  assert.equal(take(), 'shout shout');
  await writeFiles({ 'media/sound/effect/swing.ogg': new Blob(['swing']) }); let two = cleanModel({ ...raw, animations: [anim('Standing', { effects: [' Shout,swing , shout,', '', ''] })] }); assert.equal(two.animations[0].effects[0], 'shout, swing');
  app._actorOf = () => two, app._effectSounds(0), await soon(), assert.equal(take(), 'shout swing'), (app._actorOf = () => model); // several at once
  app._walk = { from: 1200 }; for (let t = 1200; t < 1600; t += 50) app._effectSounds(t), await soon();
  assert.equal(take(), ''); // it walks, which has none
  app._walk = null; let plays = { effects: ['', 'shout', ''] };
  for (let beat of [0, 1, 1, 2, 0, 1]) app._effectSounds(0, () => ({ plays, beat })), await soon(); // the flat view says itself which frame shows
  assert.equal(take(), 'shout shout');
  effects.read = async path => new Blob([path.match(/([^/]+)\.ogg$/)[1]]);
  let ms = 0, figure = { getAnimations: () => [{ currentTime: ms }] }, hero = { walking: false, x: 1, y: 1, figure, look: { steps: { list: [] }, stand: { count: 3, ms: 300, effects: ['', 'shout', ''] }, walk: { count: 3, ms: 300 } } }, scene = { people: [hero], flags: {}, room: { layers: [] } };
  hearSteps(scene, hero, 0), await soon();
  for (ms = 0; ms < 600; ms += 50) hearSteps(scene, hero, ms), await soon();
  assert.equal(take(), 'shout shout');
  hero.walking = true; for (ms = 0; ms < 300; ms += 50) hearSteps(scene, hero, ms), await soon();
  assert.equal(take(), '');
});
