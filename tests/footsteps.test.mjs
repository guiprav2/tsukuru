import assert from 'node:assert/strict';
import test from 'node:test';
Object.assign(globalThis, { window: globalThis, d: { update() {} }, location: { search: '', pathname: '/editor.html' } });
let { Beats, cleanStep, groundUnder, groundsIn, soundsFor } = await import('../helpers/footsteps.js');
let { cleanExtras } = await import('../helpers/room_extras.js');
let { cleanModel, gaitOf, stepsOf } = await import('../helpers/model.js');
let g = await import('../helpers/maze.js');

test('names are as files have them', () => {
  assert.equal(cleanStep(' Heavy boots! '), 'heavy_boots');
  for (let bad of [null, 3, '', '../', {}]) assert.equal(cleanStep(bad), '');
  assert.deepEqual(cleanExtras({ footstep: 'Tall grass' }), { footstep: 'tall_grass' });
  assert.deepEqual(cleanExtras({ footstep: '' }), {});
});
test('the closest sound comes first', () => {
  assert.deepEqual(soundsFor('boots', 'grass', ''), ['boots_on_grass', 'grass', 'boots']);
  assert.deepEqual(soundsFor('boots', 'grass', 'stone'), ['boots_on_grass', 'grass', 'boots', 'boots_on_stone', 'stone']);
  assert.deepEqual(soundsFor('boots', '', 'stone'), ['boots_on_stone', 'stone', 'boots']);
  assert.deepEqual(soundsFor('boots', '', ''), ['boots']);
  assert.deepEqual(soundsFor('', 'web', 'stone'), ['web', 'stone']);
  assert.deepEqual(soundsFor('', '', ''), []);
});
test('with ownSteps, the ground only counts if there is no sound for the step', () => {
  assert.deepEqual(soundsFor('heavy_boots', 'grass', 'stone', true), ['heavy_boots', 'heavy_boots_on_grass', 'grass', 'heavy_boots_on_stone', 'stone']);
  assert.deepEqual(soundsFor('', 'grass', '', true), ['grass']);
  let model = cleanModel({ name: 'A', size: [1, 1, 1], ownSteps: 1, parts: [] });
  assert.equal(model.ownSteps, 1);
  assert.equal(stepsOf(model, null).own, true);
  assert.equal('ownSteps' in cleanModel({ name: 'A', size: [1, 1, 1], ownSteps: 0, parts: [] }), false);
});
test('the topmost ground at the height of the feet counts', () => {
  let r = (x, w, more) => ({ x, y: 0, w, h: 100, ...more }), layers = [{ rects: [r(0, 300, { footstep: 'water' })] }, { visible: false, rects: [r(100, 100, { footstep: 'wood', tall: 100, under: 80 })] }, { rects: [r(0, 300)] }];
  assert.equal(groundUnder(layers, { x: 50, y: 50 }), 'water');
  assert.equal(groundUnder(layers, { x: 150, y: 50 }), 'wood');
  assert.equal(groundUnder(layers, { x: 150, y: 50, up: 0 }), 'water');
  assert.equal(groundUnder(layers, { x: 150, y: 50, up: 100 }), 'wood');
  assert.equal(groundUnder(layers, { x: 150, y: 50, up: 100 }, () => false), '');
  assert.equal(groundUnder(layers, { x: 400, y: 50 }), '');
  let ramp = [{ rects: [r(0, 100, { footstep: 'metal', tall: 100, rises: 'x+' })] }];
  assert.equal(groundUnder(ramp, { x: 50, y: 50, up: 50 }), 'metal');
  assert.equal(groundUnder(ramp, { x: 50, y: 50, up: 0 }), '');
});
test('each frame has its own, and is heard once', () => {
  let box = (name, when) => ({ type: 'box', name, when, at: [0, 0, 0], size: [10, 10, 10], swatch: 'plain' }), raw = { name: 'A', size: [10, 10, 10], parts: ['a', 'b', 'c'].map(w => box(w, w)), animations: [{ name: 'Walking', states: ['a', 'gone', 'b', 'c'], fps: 4, footsteps: ['Heavy boots', 'x', ''] }] };
  let model = cleanModel(raw), steps = stepsOf(model, gaitOf(model, true));
  assert.deepEqual(model.animations[0].footsteps, ['heavy_boots', 'x', '', '']);
  assert.deepEqual(steps, { list: ['heavy_boots', '', ''], fps: 4 });
  let beats = new Beats(), heard = Array.from({ length: 121 }, (_, i) => beats.at(steps, i / 80)).filter(Boolean);
  assert.equal(heard.length, 3); // at 0, 0.75 and 1.5 s
  assert.equal('footsteps' in cleanModel({ ...raw, animations: [{ name: 'W', states: ['a'], footsteps: [''] }] }).animations[0], false);
  assert.deepEqual(stepsOf(model, null), { list: [], fps: 6 });
});
test('subrooms keep theirs', () => {
  let m = g.newMaze({ sides: 4, radius: 300, content: { layers: [{ id: 1, rects: [{ footstep: 'web' }] }], layer: 1 } });
  m.types[0].footstep = 'stone';
  let again = g.cleanMaze(JSON.parse(JSON.stringify(m)), { sides: 4, radius: 300 });
  assert.equal(again.types[0].footstep, 'stone');
  assert.deepEqual(groundsIn({ maze: again }), ['stone', 'web']);
});
