// Recordings repeat without a seam: with a loop set, everything that moves is the same again after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, drawAmbience, setLoop } from '../helpers/ambience.js';
import { looks, shakeAt } from '../helpers/living.js';
import { flickerAt } from '../helpers/space.js';

// What gets drawn, as numbers rounded a little, since times are fractions
function drawn(effects, t) {
  let list = [], say = (...x) => list.push(x.map(n => (typeof n === 'number' ? Math.round(n * 1e4) / 1e4 + 0 : n)).join());
  let ctx = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: (...x) => say('stop', ...x) }) : (...x) => say(k, ...x)), set: (_, k, x) => (say(k, typeof x === 'string' ? x : ''), true) });
  drawAmbience({ width: 100, height: 100, getContext: () => ctx }, effects, t);
  return list;
}

for (let long of [3, 4, 6]) test(`everything repeats after ${long} seconds`, () => {
  setLoop(long);
  try {
    for (let kind of KINDS) for (let t of [0.5, 1.25, 2.75]) {
      let effects = [{ kind, x: 10, y: 20, w: 300, h: 200, color: '#ffaa33', strength: 0.8 }, { kind, x: 50, y: 60, w: 80, h: 90, color: '#33aaff', strength: 0.5 }];
      let a = drawn(effects, t), b = drawn(effects, t + long);
      assert.equal(a.length, b.length, kind);
      // The last digit can come out differently
      a.forEach((x, i) => { let p = x.split(','), q = b[i].split(','); p.forEach((n, j) => assert.ok(n === q[j] || Math.abs(parseFloat(n) - parseFloat(q[j])) < 0.01, `${kind} at ${t}: ${x} and ${b[i]}`)); });
    }
    for (let t of [0.52, 1.27, 2.77]) {
      for (let seed of [0, 1.7]) assert.ok(Math.abs(flickerAt(t, 0.5, seed) - flickerAt(t + long, 0.5, seed)) < 1e-6);
      assert.deepEqual(shakeAt({ strength: 1 }, t), shakeAt({ strength: 1 }, t + long));
      for (let [name, look] of Object.entries(looks)) for (let [x, y] of [[3, 4], [17, 22], [40, 9]]) assert.ok(Math.abs(look(x, y, t) - look(x, y, t + long)) < 1e-5, `${name} at ${t}`);
    }
  } finally { setLoop(0); }
});

test('without a loop, nothing is rounded', () => assert.notDeepEqual(drawn([{ kind: 'glow', x: 0, y: 0, w: 50, h: 50, color: '#ffffff', strength: 1 }], 1), drawn([{ kind: 'glow', x: 0, y: 0, w: 50, h: 50, color: '#ffffff', strength: 1 }], 5)));

test('guns and radars are the same again after a loop', async () => {
  let { stepJoints } = await import('../helpers/turrets.js');
  let bones = [{ parent: 0, pivot: [0, 0, 0] }, { joint: { name: 'Radar', idle: 'spin', speed: 50 }, parent: 0, pivot: [0, 0, 0] }, { joint: { name: 'Turn', idle: 'sweep', every: 11, speed: 9000 }, parent: 0, pivot: [0, 0, 0] }];
  let at = t => { let was; for (let i = 60; i >= 0; i--) was = stepJoints({ act: 'track' }, bones, was, { t: t - i / 10, dt: 0.1 }); return was.pose; };
  setLoop(8);
  try {
    let [a, b, c] = [at(3), at(11), at(6)];
    for (let k of ['Radar', 'Turn']) assert.ok(Math.abs(a[k] - b[k]) < 1e-6, `${k}: ${a[k]} and ${b[k]}`), assert.ok(Math.abs(a[k] - c[k]) > 1, `${k} moves`);
  } finally { setLoop(0); }
});
