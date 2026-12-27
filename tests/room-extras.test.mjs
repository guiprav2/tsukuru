import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanExtras, holds, parse } from '../helpers/room-extras.js';

test('conditions', () => {
  let flags = { sword: true, festival: false };
  for (let [when, is] of [['sword', true], ['!sword', false], ['sword & !festival', true], ['festival | sword & !x', true], ['!(sword | x)', false], ['a-b.c', false], [undefined, true]]) assert.equal(holds(when, flags), is, when);
  for (let bad of ['', 'a b', '(a', 'a &', 'a; b', '$']) assert.equal(parse(bad), null, bad);
});

test('only what is right is kept', () => {
  assert.deepEqual(cleanExtras({ name: ' Door ', onaction: 'game/actions/door.js', ontouch: 'https://x.example/a.js', onlook: '../a.js', params: { to: 'inn' }, when: 'a &', evil: 1 }),
    { name: 'Door', onaction: 'game/actions/door.js', params: { to: 'inn' } });
});
