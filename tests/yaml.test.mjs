import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dump, headOf, load } from '../helpers/yaml.js';
import { problemWith, slug, withEnding } from '../helpers/projects.js';

test('what is written comes back the same', () => {
  let odd = { a: '', b: ' x', c: 'yes', d: 'No', e: '12', f: '1e5', g: 'a: b', h: 'a #b', i: '- x', j: 'it\'s "so"', k: 'two\nlines', l: '#ff0000', m: null, n: true, o: -0.5, p: 1e-7, q: 1e21, r: [], s: {}, t: [[], {}, [1, [2, 'x, y']]], 'odd key: x': 1, '12': 2, on: 3, u: 'ç日本\u2028', v: '2026-01-01', w: 'a\ttab', x: '~', y: 'null', z: '{x}', aa: 'end ', ab: 'x'.repeat(300), ac: [{ long: 'y'.repeat(130), b: [1, 2] }] };
  assert.deepEqual(load(dump(odd)), odd);
  for (let x of ['x', 5, null, [], {}, [null], [[1]], '']) assert.deepEqual(load(dump(x)), x);
  assert.deepEqual(load(dump({ a: undefined, b: 1 })), { b: 1 });
});
test('it reads JSON, and says where something is wrong', () => { assert.deepEqual(load('{"a": [1, 2], "b": "x"}'), { a: [1, 2], b: 'x' }); assert.throws(() => load('a: 1\nb: [1'), /line/); });
test('the top of a file is enough for its name', () => assert.deepEqual(headOf('format: room\nname: "A: b"\ncols: 20\nlayers:\n  - {id: 1}\nlater: 5\ncut'), { format: 'room', name: 'A: b', cols: 20 }));
test('only .yaml goes in the fixed folders', () => {
  assert.equal(problemWith('rooms/a.yaml'), ''), assert.equal(problemWith('rooms/town/a.yaml'), ''), assert.equal(problemWith('art/a.png'), ''), assert.equal(problemWith('models/.keep'), '');
  for (let bad of ['rooms/a.png', 'rooms/a.json', 'rooms', '', '/a', 'a//b', '../a', 'a/../b', 'a:b', ' a']) assert.notEqual(problemWith(bad), '', bad);
  assert.equal(withEnding('rooms/a'), 'rooms/a.yaml'), assert.equal(withEnding('zones/a.json'), 'zones/a.yaml'), assert.equal(withEnding('art/a'), 'art/a'), assert.equal(slug("Elder's Cottage & Shrine"), 'elders-cottage-shrine');
});
