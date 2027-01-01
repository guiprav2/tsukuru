// Parts that add light, arcs, and frames that are held: node --test tests/model_light.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { LIGHT, STRIDE, beatAt, blinksOf, cleanModel, coatsOf, inAnimation, isThere, lightsOf, meshOf, stepsOf, timeOfBeat, timingOf } from '../helpers/model.js'; import { Beats } from '../helpers/footsteps.js';
let names = ['', 'x/cut'], near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} isn't ${b}`), box = { type: 'box', size: [10, 10, 10] }, arc = { type: 'arc', radius: 50, wide: 20, from: 0, to: 90, swatch: 'x/cut' };
let of = (parts, more) => cleanModel({ name: 'Trial', size: [99, 99, 99], parts, ...more });

test('light is apart from what is solid, in groups too, and only with a painting', () => {
  let m = of([box, { type: 'group', parts: [{ ...arc, add: 1, bright: 1.5 }, box] }]), plain = of([box, { type: 'group', parts: [box] }]), light = lightsOf(m, names);
  assert.deepEqual(meshOf(m, names), meshOf(plain, names)); assert.ok(light.length); assert.equal(light[12], LIGHT); near(light[13], 1.5);
  let [coat, ...others] = coatsOf(light, names); assert.ok(!others.length && coat.add && coat.card && !coat.lying && coat.painting === 'x/cut');
  assert.equal(lightsOf(plain, names).length, 0); assert.equal(lightsOf(of([{ ...arc, swatch: '', add: 1 }]), names).length, 0); assert.ok(!('add' in of([{ ...box, add: 1 }]).parts[0]));
});
test('an arc goes from ahead toward x+, with its painting once along it and its top outside', () => {
  let mesh = meshOf(of([arc]), names), spots = []; for (let i = 0; i < mesh.length; i += STRIDE) spots.push([mesh[i], mesh[i + 1], mesh[i + 9] / 64, mesh[i + 10] / 64]);
  for (let [x, y, u, v] of spots) { near(Math.hypot(x, y), 50 - 20 * v); near(Math.atan2(x, y) / (Math.PI / 2), u); }
  let bowl = meshOf(of([{ ...arc, rise: 8 }]), names); for (let i = 0; i < bowl.length; i += STRIDE) near(bowl[i + 2], (bowl[i + 10] / 64) * 8);
  assert.throws(() => of([{ type: 'arc', wide: 3 }]));
});
test('held frames stay longer, and everything else goes by that', () => {
  let parts = ['A', 'B', 'C'].map(when => ({ ...box, when })), a = { name: 'Hit', states: ['A', 'B', 'Gone', 'C'], fps: 10, holds: [0, 150, 70, 0], footsteps: ['', 'boots', '', ''] }, m = of(parts, { animations: [a, { name: 'Even', states: ['A', 'B', 'C'], fps: 10, holds: [0, 0, 0] }] }), [hit, even] = m.animations;
  assert.deepEqual(hit.holds, [0, 150, 70, 0]); assert.ok(!('holds' in even)); near(timingOf(m, even).every, 0.3);
  let { starts, every } = timingOf(m, hit); [0, 0.1, 0.35].forEach((n, i) => near(starts[i], n)); near(every, 0.45);
  for (let [t, beat] of [[0, 0], [0.09, 0], [0.11, 1], [0.34, 1], [0.36, 2], [0.46, 0]]) assert.equal(beatAt(m, hit, t), beat, `${t}`);
  let there = t => blinksOf(inAnimation(m, hit)).filter(s => isThere(s.blink, t)).length; for (let i = 0; i < 90; i++) assert.equal(there(i * 0.00511), 1);
  for (let i of [0, 1, 2]) assert.equal(beatAt(m, hit, timeOfBeat(m, hit, i)), i);
  let beats = new Beats(), heard = []; for (let t = 0; t < 0.9; t += 0.01) if (beats.at(stepsOf(m, hit), t)) heard.push(t); assert.equal(heard.length, 2); near(heard[0], 0.1); near(Math.round(heard[1] * 100), 55);
  assert.throws(() => of(parts, { animations: [{ ...a, holds: [-5] }] }));
});
