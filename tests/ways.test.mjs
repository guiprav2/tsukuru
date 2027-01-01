// Walking and facing in any direction: helpers/ways.js, and what goes by it
import assert from 'node:assert/strict';
import test from 'node:test';
Object.assign(globalThis, { window: globalThis, d: { update() {} }, post() {}, location: { search: '', pathname: '/editor.html' } });
let { DIRS, WAYS, Steer, degreesOf, eighthOf, isWay, offBy, sideOf, stickOf, turnWalk, turnWay, wayOf } = await import('../helpers/ways.js');
let { frameOf, stepOf } = await import('../helpers/characters.js');
let { viewOf } = await import('../helpers/view.js');
let { Leash } = await import('../helpers/strings.js');
let { default: Input } = await import('../helpers/input.js');
let iso = viewOf({ view: 'isometric', cols: 10, rows: 10, tile: 32, headroom: 0, footroom: 0 }), flat = viewOf({ cols: 10, rows: 10, tile: 32 });
let near = (a, b) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 1e-9, `${a} is not ${b}`)), H = Math.SQRT1_2;

test('ways have names where they can, and turn', () => {
  for (let w of WAYS) assert.equal(wayOf(degreesOf(w)), w);
  assert.deepEqual([wayOf(-90), wayOf(360), wayOf(20.4), turnWay('down', 90), turnWay('left', 90), turnWay(30, 180)], ['left', 'down', 20, 'right', 'down', 210]);
  assert.deepEqual([350, 'up-left', 0.5, 360, 'north', undefined].map(isWay), [true, true, false, false, false, false]);
  assert.equal(offBy(350, 'down'), 10);
  assert.deepEqual([...DIRS, 'down-right', 'up-left', 20, 340, 200].map(sideOf), [...DIRS, 'right', 'left', 'down', 'down', 'up']);
  assert.deepEqual([20, 30, 350].map(eighthOf), ['down', 'down-right', 'down']);
});
test('steps are equally long in every way, and usual ones as ever', () => {
  for (let view of [iso, flat]) for (let sheet of [undefined, 'hero', 'hero_iso']) {
    for (let w of [...WAYS, 20, 200]) assert.ok(Math.abs(Math.hypot(...stepOf(view, sheet, w)) - 1) < 1e-9);
    for (let w of DIRS) assert.deepEqual(stepOf(view, sheet, w), (sheet === 'hero' ? view.step : view.tiles)[w]);
  }
  near(stepOf(flat, undefined, 'up-left'), [-H, -H]);
  let [x, y] = iso.to(...stepOf(iso, undefined, 'down-right')), [ox, oy] = iso.to(0, 0); // straight down on the picture
  near([x - ox], [0]), assert.ok(y > oy);
});
test('sheets with eight rows show corners, others their nearest side', () => {
  let img = { naturalWidth: 400, naturalHeight: 800 }, row = (sheet, dir) => Math.round(-frameOf(sheet, { height: 56, dir }).offsetY / 56);
  assert.deepEqual(WAYS.map(w => row({ img, rows: 8 }, w)), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(WAYS.map(w => row({ img }, w)), [0, 1, 2, 3, 1, 1, 3, 3]);
  near([frameOf({ img, rows: 8 }, { height: 56, dir: 'down' }).width], [56]);
});
test('two keys go between, and letting go of both keeps the corner', () => {
  let s = new Steer();
  assert.equal(s.way(['up'], 0), 'up');
  assert.equal(s.way(['up', 'right'], 10), 'up-right');
  assert.equal(s.way(['up'], 50), 'up-right'); // the other one may follow
  assert.equal(s.way([], 70), null);
  assert.equal(s.way(['right', 'down'], 100), 'down-right');
  assert.equal(s.way(['down'], 181), 'down');
  assert.equal(s.way(['left', 'right'], 300), 'right');
  assert.equal(s.way(['right', 'left', 'up'], 400), 'up-left');
  assert.equal(s.way(['down'], 410), 'down'); // another key counts at once
});
test('a stick points anywhere, in games along the screen', () => {
  let axes = [0, 0], pad = { connected: true, index: 0, id: 'pad', buttons: [], get axes() { return axes; } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [null, pad] } });
  let input = new Input({ press() {} });
  assert.equal(stickOf([null, pad]), null);
  axes = [1, 0.1], input.readPad(pad);
  assert.equal(input.way(false), 84), assert.equal(input.dir, 'right'); // menus and drawn heroes have four
  axes = [0, 1];
  assert.equal(input.way(false), 'down'), assert.equal(input.way(true), 'down-right');
  axes = [0.1, 0.1];
  assert.equal(input.way(false), null); // before it's read again too
  input.readPad(pad), assert.equal(input.dir, null);
  input.down('up', 'KeyW'), input.down('left', 'KeyA');
  assert.equal(input.way(true), 'up-left');
});
test('a stick that trembles keeps sliding to one side', () => {
  let walk = {};
  turnWalk(walk, 90), (walk.side = 1);
  turnWalk(walk, 97), assert.equal(walk.side, 1);
  turnWalk(walk, 120), assert.equal(walk.side, 0);
});
