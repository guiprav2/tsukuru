import { load } from '../helpers/yaml.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRIDE, meshOf } from '../helpers/model.js';

let corners = part => { let m = meshOf({ parts: [part] }, ['a', 'b']); return Array.from({ length: m.length / STRIDE }, (_, i) => [...m.slice(i * STRIDE, (i + 1) * STRIDE)]); };
let sub = (a, b) => a.map((n, i) => n - b[i]), cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x], dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0);
let volume = list => { let sum = 0; for (let i = 0; i < list.length; i += 3) sum += dot(list[i].slice(0, 3), cross(list[i + 1].slice(0, 3), list[i + 2].slice(0, 3))) / 6; return sum; };
let near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} isn't about ${b}`);

test('shapes are closed, face outward and have the right size', () => {
  near(volume(corners({ type: 'box', size: [10, 20, 30] })), 6000, 0.01);
  near(volume(corners({ type: 'box', size: [10, 20, 30], bevel: 2 })), 5562.67, 0.01);
  let barrel = { type: 'turned', outline: [[0, 0], [10, 0], [10, 30], [0, 30]], sides: 48 };
  for (let axis of ['x', 'y', 'z']) near(volume(corners({ ...barrel, axis, at: [5, 6, 7] })), Math.PI * 3000, 40);
  near(volume(corners({ type: 'tube', path: [[0, 0, 0], [40, 0, 0]], radius: 5, sides: 48 })), Math.PI * 1000, 10);
  near(volume(corners({ type: 'tube', path: [[0, 0, 0], [40, 0, 0], [40, 0, 40]], radius: 5, bend: 10, sides: 48 })), Math.PI * 25 * (60 + 5 * Math.PI), 40);
  near(volume(corners({ type: 'cut', outline: [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]], thick: 4 })), 1200, 0.01);
  near(volume(corners({ type: 'cut', outline: [[0, 20], [10, 20], [10, 10], [20, 10], [20, 0], [0, 0]], thick: 4, axis: 'x' })), 1200, 0.01);
  near(volume(corners({ type: 'beam', from: [0, 0, 0], to: [30, 40, 0], size: [2, 3] })), 300, 0.01);
});

test('repeats, mirrors and groups', () => {
  let one = { type: 'box', size: [2, 2, 2], at: [5, 0, 0] };
  near(volume(corners({ type: 'group', parts: [one], repeat: [{ mirror: 'x' }, { row: [3, [0, 10, 0]] }] })), 48, 0.01);
  let ring = corners({ type: 'box', size: [2, 2, 2], repeat: [{ ring: 6, radius: 20 }] });
  near(volume(ring), 48, 0.01);
  assert.ok(ring.every(v => Math.hypot(v[0], v[1]) > 18 && Math.hypot(v[0], v[1]) < 22));
});

test('normals are as long as they should be, and swatches go by name', () => {
  let list = corners({ type: 'turned', outline: [[0, 0], [5, 0], [6, 2], [6, 9], [0, 9]], swatch: 'b', rotate: [30, 40, 50] });
  for (let v of list) near(Math.hypot(...v.slice(3, 6)), 1, 1e-4), near(Math.hypot(...v.slice(6, 9)), 1, 1e-4), assert.equal(v[11], 1);
});

import fs from 'node:fs';
import { cleanModel, frameOf } from '../helpers/model.js';
import * as edit from '../helpers/model_edit.js';

let models = ['pump', 'barrels'].map(n => load(fs.readFileSync(`library/models/reactor_tower/${n}.yaml`, 'utf8')));
let snap = n => Math.round(n);

test('models from files are checked', () => {
  for (let m of models) assert.deepEqual(cleanModel(m), m);
  let bad = part => assert.throws(() => cleanModel({ name: 'x', size: [9, 9, 9], parts: [part] }), /can't be right/);
  bad({ type: 'sphere' }); bad({ type: 'box', size: [1, 2] }); bad({ type: 'box', size: [1, 2, NaN] }); bad({ type: 'tube', path: [[0, 0, 0]], radius: 1 });
  assert.deepEqual(cleanModel({ name: 'x', size: [9, 9, 9], parts: [{ type: 'box', size: [1, 1, 1], evil: 1 }] }).parts, [{ type: 'box', size: [1, 1, 1] }]);
});

test('parts can be added, grouped, moved and removed, and the rest stays as it was', () => {
  let m = { name: 'x', size: [9, 9, 9], parts: ['a', 'b', 'c'].map(name => ({ ...edit.NEW.box, name, at: [1, 2, 3] })) };
  let g = edit.group(m, [[2], [0]]);
  assert.deepEqual([g.path, g.model.parts.map(p => p.name), g.model.parts[0].parts.map(p => p.name)], [[0], ['Group', 'b'], ['a', 'c']]);
  assert.equal(g.model.parts[1], m.parts[1]);
  assert.equal(edit.group(g.model, [[0, 0], [1]]), null);
  let moved = edit.changePart(g.model, [0], p => ({ ...p, at: [10, 0, 0] })), u = edit.ungroup(moved, [0]);
  assert.deepEqual([u.model.parts.map(p => p.name), u.model.parts[1].at, u.paths], [['a', 'c', 'b'], [11, 2, 3], [[0], [1]]]);
  assert.equal(edit.ungroup(edit.changePart(moved, [0], p => ({ ...p, rotate: [0, 0, 90] })), [0]), null);
  assert.deepEqual(edit.removeParts(g.model, [[0, 1], [1]]).parts.map(p => p.name), ['Group']);
  assert.deepEqual(edit.shiftPart(m, [0], 5).model.parts.map(p => p.name), ['b', 'c', 'a']);
  assert.deepEqual(edit.find(g.model, 'c'), [0, 1]);
});

test('picking finds what is in front, from every side', () => {
  let m = { size: [9, 9, 9], parts: [{ type: 'box', size: [10, 10, 10], at: [20, 0, 0] }, { type: 'group', parts: [{ type: 'box', size: [10, 10, 10], at: [-20, 0, 0] }] }] };
  for (let yaw of [0, 1, 2, 3, 0.4]) {
    assert.deepEqual(edit.pick(m, yaw, edit.onPicture([20, 0, 9.9], yaw)).path, [0]);
    assert.deepEqual(edit.pick(m, yaw, edit.onPicture([-20, 0, 9.9], yaw)).path, [1, 0]);
  }
  assert.equal(edit.pick(m, 0, [0, 200]), null);
  assert.equal(edit.pick(edit.changePart(m, [1], p => ({ ...p, locked: true })), 0, edit.onPicture([-20, 0, 9.9], 0)), null);
  assert.equal(edit.pick(m, 0, edit.onPicture([20, 0, 10], 0)).face, 'z+');
});

test('dragging a side leaves the opposite one, also when turned', () => {
  for (let rotate of [undefined, [0, 0, 90], [20, 40, 70]]) {
    let part = { type: 'box', size: [10, 10, 10], at: [5, 6, 7], ...(rotate && { rotate }) }, [right, left] = edit.sizers(part), was = frameOf({ parts: [part] }, [0]).place([-5, 0, 0]);
    let after = right.pull(4.2, snap), now = frameOf({ parts: [after] }, [0]).place([-7, 0, 0]);
    assert.deepEqual(after.size, [14, 10, 10]);
    was.forEach((n, i) => near(n, now[i], 0.01));
    assert.deepEqual(left.pull(-50, snap).size, [0.5, 10, 10]);
  }
  let barrel = { ...edit.NEW.turned, axis: 'y' }, [wide, long] = edit.sizers(barrel);
  assert.deepEqual([wide.pull(3, snap).outline[1], long.pull(-14, snap).outline[2]], [[15, 0], [12, 14]]);
  for (let yaw of [0, 1, 2, 3]) for (let way of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { let [x, y] = edit.onPicture(way.map(n => n * 7), yaw); near(edit.along(way, yaw, [x, y]), 7, 1e-6); }
});

test('swatches tile, and lose their light', () => {
  let size = 64, pixels = new Uint8ClampedArray(size * size * 4).map((_, i) => (i % 4 === 3 ? 255 : 40 + 2 * (Math.floor(i / 4) % size))), out = edit.toSwatch(pixels, size), at = (x, y) => out[(y * size + x) * 4];
  for (let y of [0, 30, 63]) near(at(0, y), at(63, y), 12);
  assert.ok(Math.abs(at(5, 30) - at(58, 30)) < 45);
  assert.match(edit.swatchPrompt(['rusty steel', 'oak']), /1\. rusty steel\n2\. oak/);
});

test('mirrors go across the middle of what the part is in', () => {
  let box = { type: 'box', size: [2, 2, 2], at: [10, 5, 0], repeat: [{ mirror: 'x' }, { mirror: 'y' }] }, xs = m => { let mesh = meshOf({ parts: [m] }, ['']), out = new Set(); for (let i = 0; i < mesh.length; i += STRIDE) out.add([mesh[i], mesh[i + 1]].map(n => Math.round(n)).join()); return out; };
  for (let spot of ['11,6', '-11,6', '11,-6', '-11,-6']) assert.ok(xs(box).has(spot), spot);
  assert.ok(xs({ type: 'group', at: [100, 0, 0], parts: [box] }).has('89,6'));
});

test('swatches read the right way round on all sides of a box', () => {
  let mesh = meshOf({ parts: [{ type: 'box', size: [10, 10, 10] }] }, ['']);
  // Seen from outside, x goes to the right on the y+ side, and y to the left on the x+ side.
  for (let i = 0; i < mesh.length; i += STRIDE) { let [x, y, z, nx, ny, nz] = mesh.slice(i, i + 6); if (Math.abs(nz) < 0.1) { near(mesh[i + 9], ny * x - nx * y, 1e-3); near(mesh[i + 10], 5 - z, 1e-3); } }
});

test('states and glows', async () => {
  let { cleanModel, glowsOf, inState, meshOf, statesOf, STRIDE } = await import('../helpers/model.js'), box = { type: 'box', size: [2, 2, 2] }, shine = { type: 'glow', radius: 9, at: [0, 0, 5] };
  let m = cleanModel({ name: 'x', size: [9, 9, 9], parts: [box, { ...box, when: 'Off' }, { type: 'group', when: 'On', rotate: [0, 0, 90], parts: [box, { ...shine, at: [4, 0, 0], repeat: [{ mirror: 'x' }] }] }] });
  assert.deepEqual(statesOf(m), ['Off', 'On']);
  let count = x => meshOf(x, []).length / STRIDE / 36;
  assert.deepEqual([undefined, 'Off', 'On', 'Broken'].map(s => count(inState(m, s))), [2, 2, 2, 1]);
  assert.deepEqual([glowsOf(inState(m, 'Off')).length, glowsOf(inState(m, 'On')).map(g => g.at.map(n => Math.round(n) + 0).join())], [0, ['0,4,0', '0,-4,0']]);
  assert.equal(inState(m, 'On'), inState(m, 'On')); // kept, so that shapes are too
  let plain = { ...m, parts: [box] };
  assert.equal(inState(plain), plain);
  for (let bad of [{ radius: 0 }, { color: 'red' }, { flicker: 2 }]) assert.throws(() => cleanModel({ ...m, parts: [{ ...shine, ...bad }] }), /can't be right/);
});

test('blinking parts take turns', async () => {
  let { blinksOf, cleanModel, isThere } = await import('../helpers/model.js'), box = { type: 'box', size: [2, 2, 2] };
  let m = cleanModel({ name: 'x', size: [9, 9, 9], parts: [box, { type: 'group', blink: [1, 0, 0.5], parts: [box, { ...box, blink: [1, 0.5, 1] }] }] }), list = blinksOf(m);
  assert.deepEqual(list.map(p => [p.blink, meshOf(p.model, []).length / STRIDE / 36]), [[undefined, 1], [[1, 0, 0.5], 1], [[1, 0.5, 1], 1]]);
  for (let t of [0, 0.49, 0.5, 0.99, 7.2, 7.8]) assert.equal(list.slice(1).filter(p => isThere(p.blink, t)).length, 1, t);
  assert.equal(isThere(undefined, 3), true);
  assert.deepEqual([0, 0.3, 0.8].map(t => isThere([1, 0.75, 0.25], t)), [true, false, true]); // on into the next round
  assert.throws(() => cleanModel({ ...m, parts: [{ ...box, blink: [0, 0, 1] }] }), /can't be right/);
});

test('skins are closed, face outward, and take paint piece by piece, which moves along with more points and sections', () => {
  let ring = (y, r) => Array.from({ length: 32 }, (_, i) => [Math.cos((i / 16) * Math.PI) * r, y, Math.sin((i / 16) * Math.PI) * r]), skin = { type: 'skin', swatch: 'a', sections: [ring(0, 10), ring(30, 10)], faces: { '0.3': 'b' } };
  near(volume(corners(skin)), Math.PI * 3000, 80);
  near(volume(corners({ ...skin, sections: skin.sections.toReversed() })), Math.PI * 3000, 80);
  let painted = p => corners(p).filter(v => v[11] === 1).length;
  assert.equal(painted(skin), 6);
  let more = edit.addSection(skin, 0);
  assert.deepEqual([more.sections.length, more.sections[1][0][1], more.faces], [3, 15, { '0.3': 'b', '1.3': 'b' }]);
  assert.deepEqual(edit.removeSection(more, 1).faces, skin.faces);
  let point = edit.addPointTo(skin, { after: 0, place: [10, 0, 1] });
  assert.deepEqual([point.sections.map(s => s.length), point.faces], [[33, 33], { '0.4': 'b' }]);
  near(volume(corners(edit.removePointFrom(point, 1))), volume(corners(skin)), 0.5);
  assert.equal(cleanModel({ name: 'S', size: [9, 9, 9], parts: [{ ...skin, faces: { '0.3': 'b', nose: 'b' } }] }).parts[0].faces.nose, undefined);
  assert.throws(() => cleanModel({ name: 'S', size: [9, 9, 9], parts: [{ ...skin, sections: [ring(0, 5), [[0, 0, 0]]] }] }));
});

import { bonesOf, posed, sliderOf } from '../helpers/model.js';
import { framesOf, placeOf, stepJoints, through } from '../helpers/turrets.js';
test('what stretches gets longer along its axis by its percentage, in the editor as in zones, and is gone at 0', () => {
  let model = cleanModel({ name: 'E', size: [9, 9, 9], parts: [{ type: 'group', at: [0, -10, 5], joint: { name: 'Exhaust', axis: 'y', stretch: 1, range: [0, 200] }, parts: [{ type: 'box', size: [2, 20, 2], at: [0, -10, 0] }, { type: 'glow', at: [0, -20, 0], radius: 4, strength: 0.4 }] }] });
  let ends = n => { let m = meshOf(posed(model, { Exhaust: n }), ['a']), ys = Array.from({ length: m.length / STRIDE }, (_, i) => m[i * STRIDE + 1]); return ys.length ? [Math.min(...ys), Math.max(...ys)] : null; };
  assert.deepEqual([ends(100), ends(50), ends(0)], [[-30, -10], [-20, -10], null]);
  let bones = bonesOf(model), { pose } = stepJoints({ pose: { Exhaust: 50 } }, bones), frames = framesOf(bones, pose, placeOf(0, 0, 0));
  assert.deepEqual(through(frames[1], [0, -30, 5]).map(n => Math.round(n)), [0, -20, 5]);
  assert.deepEqual(sliderOf(model.parts[0].joint), { name: 'Exhaust', least: 0, most: 200, unit: '%' });
});

import { blinksOf, inAnimation, inLook, inState, isThere, looksOfModel, piecesOf } from '../helpers/model.js';
let box = (name, more) => ({ name, type: 'box', size: [2, 2, 2], ...more });
let walker = { name: 'Walker', size: [9, 9, 9], parts: [box('Body'), box('Lamp', { blink: [1, 0, 0.5] }), { type: 'group', name: 'Legs', parts: [box('Hip'), box('Left', { when: 'A' }), box('Right', { when: 'B' })] }, box('Both', { when: 'C' })] };
let seen = (model, t) => blinksOf(model).filter(b => isThere(b.blink, t)).flatMap(b => b.model.parts.flatMap(piecesOf)).map(p => p.part.name).filter(n => n !== 'Lamp').sort();

test('one animation plays first in the asset library', async () => {
  let { firstOf } = await import('../helpers/model.js'), raw = { name: 'x', size: [9, 9, 9], parts: [{ type: 'box', size: [2, 2, 2] }], animations: [{ name: 'A', states: ['a'] }, { name: 'B', states: ['a'], gallery: 1 }, { name: 'C', states: ['a'], gallery: true }] }, m = cleanModel(raw);
  assert.deepEqual(m.animations.map(a => a.gallery), [undefined, 1, undefined]); assert.equal(firstOf(m).name, 'B'); assert.equal(firstOf(cleanModel({ ...raw, animations: raw.animations.slice(0, 1) })).name, 'A'); assert.equal(firstOf({}), undefined);
});
test('an animation shows its states in order, one at a time, over and over', () => {
  for (let fps of [3, 6, 12]) {
    let model = inAnimation(walker, { states: ['A', 'B', 'C', 'B'], fps });
    for (let i = 0; i < 40; i++) assert.deepEqual(seen(model, i / fps), ['Body', 'Hip', { A: 'Left', B: 'Right', C: 'Both' }['ABCB'[i % 4]]].sort(), `${fps} fps, frame ${i}`);
  }
  assert.ok(seen(inAnimation(walker, { states: ['A', 'gone', 'B'] }), 1 / 6).includes('Right')); // skips what isn't there
  assert.equal(inAnimation(walker, { states: ['A'] }), inState(walker, 'A'));
});

test('states that are alone hide the rest during their frames', () => {
  let ruin = { ...walker, parts: [...walker.parts, box('Rubble', { when: 'D', alone: 1 })] }, model = inAnimation(ruin, { states: ['A', 'D'], fps: 1 });
  assert.deepEqual(seen(model, 1), ['Rubble']);
  assert.ok(!seen(model, 0).includes('Rubble') && seen(model, 0).includes('Body') && seen(model, 0).includes('Left'));
  assert.ok(!seen(model, 0).includes('Right'));
});

test('animations are cleaned, and go before states', () => {
  let animations = [{ name: ' Walk ', states: ['A', 'B'] }], model = cleanModel({ ...walker, animations });
  assert.deepEqual(model.animations, [{ name: 'Walk', states: ['A', 'B'], fps: 6 }]);
  assert.deepEqual(looksOfModel(model), ['Walk', 'C']);
  assert.deepEqual(looksOfModel(walker), ['A', 'B', 'C']);
  assert.equal(inLook(model, 'C'), inState(model, 'C'));
  assert.equal(inLook(model), inLook(model, 'Walk'));
  for (let bad of [[{ name: '', states: [] }], [{ name: 'x', states: 'A' }], [{ name: 'x', states: [] }, { name: 'x', states: [] }], [{ name: 'x', states: [], fps: 99 }], 'x']) assert.throws(() => cleanModel({ ...walker, animations: bad }));
  assert.ok(!('animations' in cleanModel({ ...walker, animations: [] })));
});

test('models can be as large as someone wants', async () => {
  let { cleanModel, meshOf } = await import('../helpers/model.js'), box = { type: 'box', size: [2, 2, 2] }, clean = parts => cleanModel({ name: 'Big', size: [9, 9, 9], parts });
  assert.equal(clean(Array.from({ length: 3000 }, () => box)).parts.length, 3000);
  let ring = z => Array.from({ length: 100 }, (_, i) => [Math.cos(i / 16) * 5000, Math.sin(i / 16) * 5000, z]), skin = clean([{ type: 'skin', faces: { '120.99': 'b' }, sections: Array.from({ length: 150 }, (_, z) => ring(z)) }]);
  assert.equal(skin.parts[0].faces['120.99'], 'b');
  let one = meshOf(clean([box]), ['']).length, many = meshOf(clean([{ ...box, repeat: [{ row: [100, [3, 0, 0]] }, { row: [100, [0, 3, 0]] }] }]), ['']);
  assert.equal(many.length, one * 10000);
  let deep = box; for (let i = 0; i < 30; i++) deep = { type: 'group', parts: [deep] };
  assert.equal(meshOf(clean([deep]), ['']).length, one);
  for (let n of [NaN, Infinity]) assert.throws(() => clean([{ ...box, at: [n, 0, 0] }]), /can't be right/);
});

test('characters play Walking and Standing, or else their first animation, and face where they go', async () => {
  let { beatsOf, gaitOf, headingOf } = await import('../helpers/model.js');
  let parts = ['A', 'B', 'C'].map(when => ({ type: 'box', size: [1, 1, 1], when })), named = (...names) => ({ parts, animations: names.map(name => ({ name, states: ['A', 'B', 'gone'], fps: 6 })) }), plays = model => [false, true].map(m => gaitOf(model, m)?.name);
  assert.deepEqual(plays(named('Wave', 'Walking', 'Standing')), ['Standing', 'Walking']);
  assert.deepEqual(plays(named('Wave', 'Spin')), ['Wave', 'Wave']);
  assert.deepEqual(plays(named('Standing', 'Spin')), ['Standing', 'Standing']);
  assert.deepEqual(plays({ parts }), [undefined, undefined]);
  assert.deepEqual([beatsOf({ parts }, null), beatsOf({ parts }, { states: ['C'] }), beatsOf({ parts }, { states: ['A', 'B', 'gone', 'A'] })], [1, 1, 3]);
  for (let [x, y] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { let a = headingOf([x, y]); near(-Math.sin(a), x, 1e-9), near(Math.cos(a), y, 1e-9); }
});
