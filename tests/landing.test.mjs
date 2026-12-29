import test from 'node:test'; import assert from 'node:assert/strict';
let seers = []; globalThis.window = globalThis; globalThis.wfProjectUrl = p => '/preview/tab/game/' + p;
globalThis.IntersectionObserver = class { constructor(f) { this.f = f; seers.push(this); } observe() {} unobserve() {} };
let { default: Landing } = await import('../controllers/landing.js');
let video = () => { let on = {}, last = { addEventListener: (k, f) => { on.last = f; } }; return { on, last, paused: true, loads: 0, poster: '../media/a.jpg', getAttribute() { return this.poster; }, setAttribute(k, v) { this.poster = v; }, querySelector: () => last, addEventListener() {}, load() { this.loads++; }, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } }; };
test('videos load near the viewport, play in it and pause outside', () => {
  let c = new Landing(), el = video(); c.actions.watch(el); let [near, seen] = seers, tell = (o, isIntersecting) => o.f([{ target: el, isIntersecting }]);
  assert.equal(el.muted, true); assert.equal(el.poster, '/preview/tab/game/media/a.jpg');
  tell(near, false), tell(seen, false); assert.equal(el.loads, 0);
  tell(near, true); assert.equal(el.loads, 1); assert.equal(el.paused, true);
  tell(seen, true); assert.equal(el.paused, false); tell(seen, false); assert.equal(el.paused, true);
  tell(near, false), tell(near, true), tell(seen, true); assert.equal(el.loads, 1); assert.equal(el.paused, false);
  c.actions.forget(el); assert.equal(el.paused, true);
});
test('a video that fails is tried again', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); seers.length = 0; let c = new Landing(), el = video(); c.actions.watch(el); seers[1].f([{ target: el, isIntersecting: true }]);
  assert.equal(el.loads, 1); el.on.last(); t.mock.timers.tick(999); assert.equal(el.loads, 1); t.mock.timers.tick(1); assert.equal(el.loads, 2);
  for (let i = 0; i < 9; i++) el.on.last(), t.mock.timers.tick(60000); assert.equal(el.loads, 5);
});
