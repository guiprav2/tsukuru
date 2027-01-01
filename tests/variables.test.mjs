import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanModel, inAnimation, inState, insideOf, know, meshOf, statesOf } from '../helpers/model.js';
import { asMade, dress, handsOf } from '../helpers/mannequin.js';
import { cleanExtras } from '../helpers/room_extras.js';
import { keyOf } from '../helpers/characters.js';
import { pick } from '../helpers/model_edit.js';
import { addValue, addVariable, removeValue, removeVariable, renameValue, setVariable, toggleIf, unusual, valuesOf, withValues } from '../helpers/variables.js';

let box = (name, more) => ({ type: 'box', name, size: [4, 4, 4], swatch: 'plush', ...more });
let kael = () => cleanModel({
  name: 'Kael', size: [64, 64, 108],
  variables: [{ name: 'Right Hand', values: ['Empty', 'Iron Sword', 'Jagged Sword'], value: 'Jagged Sword' }, { name: 'Left Hand', values: ['Empty', 'Round Shield'] }],
  parts: [box('Body'), { type: 'group', name: 'Right arm', parts: [box('Arm'), box('Iron', { if: { 'Right Hand': 'Iron Sword' } }), box('Jagged', { if: { 'Right Hand': ['Jagged Sword'] } })] }, box('Shield', { if: { 'Left Hand': ['Round Shield'] } }), box('Glow', { when: 'Lit', if: { 'Right Hand': ['Iron Sword', 'Jagged Sword'] } }), box('Dark', { when: 'Off' })],
  animations: [{ name: 'Blinking', states: ['Off', 'Lit'] }],
});
let names = parts => parts.flatMap(p => (p.type === 'group' ? names(p.parts) : [p.name]));

test('each value of a variable has its own parts, whatever the state', () => {
  let m = kael();
  assert.deepEqual(names(inState(m, 'Off').parts), ['Body', 'Arm', 'Jagged', 'Dark']); // as usual
  assert.deepEqual(names(inState(withValues(m, { 'Right Hand': 'Iron Sword', 'Left Hand': 'Round Shield' }), 'Lit').parts), ['Body', 'Arm', 'Iron', 'Shield', 'Glow']);
  assert.deepEqual(names(inState(withValues(m, { 'Right Hand': 'Empty' }), 'Lit').parts), ['Body', 'Arm']);
  assert.deepEqual(names(inAnimation(withValues(m, { 'Left Hand': 'Round Shield' }), m.animations[0]).parts), ['Body', 'Arm', 'Jagged', 'Shield', 'Glow', 'Dark']);
  assert.deepEqual(statesOf(m), ['Lit', 'Off']);
});

test('the same values give the same object, and share the parts that stay', () => {
  let m = kael(), a = withValues(m, { 'Right Hand': 'Iron Sword' });
  assert.equal(a, withValues(m, { 'Right Hand': 'Iron Sword', 'Left Hand': 'Empty', Hat: 'Red' }));
  assert.equal(a.parts[0], m.parts[0]);
  assert.equal(withValues(a, { 'Right Hand': 'Empty' }), a); // they're settled then
  assert.ok(meshOf(a, ['', 'plush']).length > 0);
});

test('what is not known counts as usual, and only what differs is kept', () => {
  let m = kael();
  assert.deepEqual(valuesOf(m, { 'Right Hand': 'Banana' }), { 'Right Hand': 'Jagged Sword', 'Left Hand': 'Empty' });
  assert.deepEqual(unusual(m, { 'Right Hand': 'Jagged Sword', 'Left Hand': 'Round Shield' }), { 'Left Hand': 'Round Shield' });
  assert.equal(unusual(m, { 'Left Hand': 'Empty' }), undefined);
  assert.deepEqual(valuesOf(m, Object.create({ 'Left Hand': 'Round Shield' })), { 'Right Hand': 'Jagged Sword', 'Left Hand': 'Empty' });
});

test('files: wrong variables are refused, and a round trip changes nothing', () => {
  let m = kael();
  assert.deepEqual(cleanModel(JSON.parse(JSON.stringify(m))), m);
  for (let variables of [[{ name: '', values: ['a'] }], [{ name: 'A', values: [] }], [{ name: 'A', values: ['x', 'x'] }], [{ name: 'A', values: ['x'] }, { name: 'A', values: ['y'] }], [{ name: 'A', values: ['x'], value: 'z' }]]) assert.throws(() => cleanModel({ ...m, variables }));
  assert.deepEqual(cleanExtras({ values: { 'Right Hand': 'Iron Sword', Bad: 7 } }), { values: { 'Right Hand': 'Iron Sword' } });
  assert.deepEqual(cleanExtras({ values: [1] }), {});
});

test('renaming and deleting take the parts along', () => {
  let m = kael(), iron = x => x.parts[1].parts[1].if;
  assert.deepEqual(iron(renameValue(m, 'Right Hand', 'Iron Sword', 'Steel Sword')), { 'Right Hand': ['Steel Sword'] });
  assert.equal(renameValue(m, 'Right Hand', 'Jagged Sword', 'Saw').variables[0].value, 'Saw');
  assert.deepEqual(iron(setVariable(m, 'Right Hand', { name: 'Weapon' })), { Weapon: ['Iron Sword'] });
  let gone = removeVariable(m, 'Right Hand');
  assert.equal(iron(gone), undefined);
  assert.equal(gone.parts[0], m.parts[0]);
  assert.equal(removeVariable(gone, 'Left Hand').variables, undefined);
  assert.equal(valuesOf(removeValue(m, 'Right Hand', 'Jagged Sword'))['Right Hand'], 'Empty');
  assert.deepEqual(addValue(addVariable(m, { name: 'Hat' }), 'Hat', 'Cap').variables[2], { name: 'Hat', values: ['Empty', 'Cap'] });
  let part = toggleIf(box('Hat'), 'Hat', 'Cap');
  assert.deepEqual(part.if, { Hat: ['Cap'] });
  assert.equal(toggleIf(part, 'Hat', 'Cap').if, undefined);
});

test('clicks only find what is there', () => {
  let m = cleanModel({ name: 'A', size: [9, 9, 9], variables: [{ name: 'Hand', values: ['Empty', 'Box'] }], parts: [box('Held', { if: { Hand: ['Box'] } })] });
  assert.equal(pick(m, 0, [0, 0], undefined, undefined, { Hand: 'Empty' }), null);
  assert.deepEqual(pick(m, 0, [0, 0], undefined, undefined, { Hand: 'Box' }).path, [0]);
});

test('a model in another one has values of its own', () => {
  know('kael', kael());
  let held = cleanModel({ name: 'Scene', size: [9, 9, 9], parts: [{ type: 'model', model: 'kael', state: 'Off', values: { 'Right Hand': 'Iron Sword' } }] });
  assert.deepEqual(names(held.parts[0].parts), ['Body', 'Arm', 'Iron', 'Dark']);
  assert.ok(insideOf('kael', 'Off')[1].parts.every(p => !p.if));
});

test('characters with a body hold things in every pose, and keep their hands', () => {
  let bone = (b, at, parts) => ({ type: 'group', bone: b, at, parts });
  let m = cleanModel({ name: 'Ana', size: [64, 64, 108], variables: [{ name: 'Right Hand', values: ['Empty', 'Sword'] }], poses: [{ name: 'One', turns: {} }, { name: 'Two', turns: { left_thigh: [20, 0, 0] } }], parts: [bone('hips', [0, 0, 50], [box('Hips'), bone('torso', [0, 0, 8], [box('Torso'), bone('upper_arm', [9, 0, 10], [box('Upper'), bone('forearm', [0, 0, -12], [box('Fore'), bone('hand', [0, 0, -12], [box('Palm'), box('Sword', { only: 'right', if: { 'Right Hand': ['Sword'] } })])])])]), bone('thigh', [5, 0, 0], [box('Thigh'), bone('shin', [0, 0, -20], [box('Shin'), bone('foot', [0, 0, -20], [box('Foot')])])])])] });
  let whole = dress(m), armed = withValues(whole, { 'Right Hand': 'Sword' }), count = (x, n) => JSON.stringify(x.parts).split(`"${n}"`).length - 1;
  assert.equal(count(inState(whole, 'One'), 'Sword'), 0);
  for (let pose of ['One', 'Two']) assert.ok(count(inState(armed, pose), 'Sword') >= 1, pose);
  assert.ok(handsOf(armed, 'Two').right);
  assert.equal(asMade(armed), m);
});

test('sprites with other values get a sheet of their own', () => {
  assert.notEqual(keyOf({ model: 'kael' }, true), keyOf({ model: 'kael', values: { 'Right Hand': 'Iron Sword' } }, true));
});
