import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanExtras, holds, parse } from '../helpers/room_extras.js';

test('conditions', () => {
  let flags = { sword: true, festival: false };
  for (let [when, is] of [['sword', true], ['!sword', false], ['sword & !festival', true], ['festival | sword & !x', true], ['!(sword | x)', false], ['a-b.c', false], [undefined, true]]) assert.equal(holds(when, flags), is, when);
  for (let bad of ['', 'a b', '(a', 'a &', 'a; b', '$']) assert.equal(parse(bad), null, bad);
});

test('only what is right is kept', () => {
  assert.deepEqual(cleanExtras({ name: ' Door ', onaction: 'game/actions/door.js', ontouch: 'https://x.example/a.js', onlook: '../a.js', params: { to: 'inn' }, when: 'a &', evil: 1 }),
    { name: 'Door', onprimary: 'game/actions/door.js', params: { to: 'inn' } }); // onaction was its name once
  assert.deepEqual(cleanExtras({ onaction: 'old.js', onprimary: 'new.js', fixed: true }), { onprimary: 'new.js', fixed: true });
  assert.deepEqual(cleanExtras({ fixed: 1 }), {});
});

test('a box that gets another model gets that one\'s states, but keeps its own pictures', async () => {
  let { statesFor } = await import('../helpers/room_extras.js'), blank = names => names.map(name => ({ name, image: null, solid: 10 })), box = { w: 10, h: 20 };
  assert.deepEqual(statesFor(box, 'chest', ['Closed', 'Open']), { states: blank(['Closed', 'Open']), state: 0 });
  assert.deepEqual(statesFor({ ...box, model: 'lamp', states: blank(['Off', 'On']), state: 1 }, 'chest', ['Closed', 'Open']), { states: blank(['Closed', 'Open']), state: 0 });
  assert.equal(statesFor({ ...box, model: 'chest', states: blank(['Closed', 'Open']), state: 1 }, 'moon', ['Closed', 'Open']).state, 1);
  assert.equal(statesFor({ ...box, model: 'lamp', states: blank(['Off', 'On']), state: 1 }, undefined, []), null);
  let { stateFor } = await import('../helpers/room_extras.js');
  assert.equal(stateFor({ states: blank(['Off', 'On']), state: 1 }, ['Closed', 'Open']), undefined);
  assert.equal(stateFor({ states: blank(['On', 'Broken']), state: 1 }, ['On']), 'Broken'); // with nothing of its own, on purpose
  let own = { states: [{ name: 'Up', image: 3, solid: 5 }], state: 0 };
  assert.deepEqual(statesFor({ ...box, model: 'lamp', ...own }, 'chest', ['Closed', 'Open']), own);
});
