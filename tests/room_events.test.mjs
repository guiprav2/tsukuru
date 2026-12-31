// The primary button, touching, and what their scripts can prevent: in a game's room, and in the builder
import assert from 'node:assert/strict';
import test from 'node:test';
Object.assign(globalThis, { window: globalThis, d: { update() {} }, location: { search: '', pathname: '/editor.html' }, post() {}, addEventListener() {} });
let { Target, fire, reached, switches } = await import('../helpers/room_events.js');
let { default: Room } = await import('../core/tsu_room.js');
let { default: Scene } = await import('../core/scene.js');
let { actionParts, actionState, actionActions } = await import('../helpers/action_edit.js');

let lever = more => ({ x: 100, y: 60, w: 32, h: 32, state: 0, states: [{ name: 'Up' }, { name: 'Middle' }, { name: 'Down' }], ...more });
// A room without a page: the hero stands right under the lever, and looks up
function roomWith(rects, scripts = {}, { flags = {}, portals } = {}) {
  let room = new Room(null, {}), went = [], failed = [];
  let raw = [{ id: 1, rects }], scene = Object.assign(Object.create(Scene.prototype), { id: 'here', states: {}, flags, people: [], floor: { width: 400, height: 300 }, room: { layers: raw, portals }, refresh() {}, cast() {}, step: (p, dir) => ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] })[dir], solidsFor: () => ({ iso: false, ground: null }) });
  scene.rects = rects.map(r => ({ ...r, from: r, kept: r.name || `@1:${r.x},${r.y}`, px: { x: r.x, y: r.y, w: r.w, h: r.h } }));
  scene.now = new Map(scene.rects.map(r => [r.from, r]));
  Object.assign(room, { scene, dark: false, hero: { x: 116, y: 100, dir: 'up', height: 88 }, inside: new Set(), landed: [], stand() {}, go: async (id, how) => { went.push([id, how.at]); } });
  room.engine = { play: { flags, vars: {} }, kits: [], action: async path => scripts[path], _fail: err => failed.push(err.message) };
  return { room, scene, went, failed, state: i => scene.rects[i || 0].states[scene.rects[i || 0].state].name };
}

test('without a script, it goes on to the next state, and around', async () => {
  let { room, scene, state } = roomWith([lever({ name: 'Lever' })]), seen = [];
  for (let i = 0; i < 4; i++) await room.act(), seen.push(state());
  assert.deepEqual(seen, ['Middle', 'Down', 'Up', 'Middle']);
  assert.deepEqual(scene.states, { Lever: 'Middle' });
  room.hero.dir = 'down', await room.act();
  assert.equal(state(), 'Middle');
});
test('one without a name is kept by its place, and only it changes', async () => {
  let { room, scene } = roomWith([lever(), lever({ x: 200 })]);
  await room.act();
  assert.deepEqual(scene.states, { '@1:100,60': 'Middle' });
});
test('one that is fixed, has a single state, or whose condition does not hold stays', async () => {
  for (let more of [{ fixed: true }, { states: [{ name: 'Up' }] }, { when: 'power' }]) { let { room, state } = roomWith([lever(more)]); await room.act(); assert.equal(state(), 'Up'); }
});
test('the script gets one event, and can prevent the switch, also later', async () => {
  let got, scripts = {
    look: (...args) => { got = args; },
    stop: async event => { await null; await new Promise(done => setTimeout(done, 5)); event.preventDefault(); event.target.setState('Down'); },
    broken: () => { throw new Error('oh'); }, wrong: event => event.target.setState('Sideways'),
    outer: event => event.detail.run('stop'),
  };
  let of = async script => { let all = roomWith([lever({ onprimary: script, params: { a: 1 } })], scripts); await all.room.act(); return all; };
  assert.equal((await of('look')).state(), 'Middle');
  assert.equal(got.length, 1);
  let [event] = got;
  assert.ok(event instanceof CustomEvent);
  assert.deepEqual([event.type, event.target.name, event.target.params, event.target.states, event.detail.params], ['primary', undefined, { a: 1 }, ['Up', 'Middle', 'Down'], { a: 1 }]);
  assert.equal((await of('stop')).state(), 'Down');
  assert.equal((await of('outer')).state(), 'Down');
  let broken = await of('broken'); assert.equal(broken.state(), 'Up'); assert.match(broken.failed[0], /oh/); assert.equal(broken.room.busy, 0);
  assert.match((await of('wrong')).failed[0], /no state "Sideways", only Up, Middle, Down/);
});
test('a portal\'s script can keep the hero there, or send them elsewhere', async () => {
  let portal = { to: 'cellar', x: 5, y: 6, dir: 'up' }, door = more => ({ x: 100, y: 90, w: 32, h: 32, portal, ...more });
  let scripts = { locked: event => { if (!event.detail.flags.key) event.preventDefault(); }, other: async event => { event.preventDefault(); await event.detail.go('attic', { at: [1, 2] }); } };
  let through = async (all) => { let hit = all.room.portal(false); if (hit) await all.room.enterPortal(hit); return all.went; };
  assert.deepEqual(await through(roomWith([door()])), [['cellar', [5, 6, undefined]]]);
  let shut = roomWith([door({ ontouch: 'locked' })], scripts);
  assert.equal(shut.room.touching().length, 0); // or it would be called twice
  assert.deepEqual(await through(shut), []);
  assert.equal(shut.room.portal(false), undefined); // not again and again while one stands there
  assert.deepEqual(await through(roomWith([door({ ontouch: 'locked' })], scripts, { flags: { key: true } })), [['cellar', [5, 6, undefined]]]);
  assert.deepEqual(await through(roomWith([door({ ontouch: 'other' })], scripts)), [['attic', [1, 2]]]);
  let edge = roomWith([], scripts, { portals: { 'y-': { ...portal, ontouch: 'locked' } } }); edge.room.hero.y = 0;
  assert.deepEqual(await through(edge), []);
  assert.equal(edge.room.portal(false), undefined);
});
test('the scripts that come with it', async () => {
  let talk = (await import('../core/actions/talk.js')).default, go = (await import('../core/actions/go.js')).default;
  let run = async (script, params, flags = {}, it = {}) => { let said = [], goes = await fire('touch', new Target(it), script, { params, flags, target: it, say: async (who, text) => { said.push(text); }, sfx() {}, set() {}, go: async to => { said.push(to); } }); return [goes, ...said]; };
  let pages = [{ when: '!key', text: 'Locked.' }, { when: 'key & !used', text: 'It turns.', then: true }];
  assert.deepEqual(await run(talk, { pages }), [false, 'Locked.']);
  assert.deepEqual(await run(talk, { pages }, { key: 1 }), [true, 'It turns.']);
  assert.deepEqual(await run(talk, { pages }, { key: 1, used: 1 }), [true]);
  assert.deepEqual(await run(go, { to: 'inn' }), [false, 'inn']);
  assert.deepEqual(await run(go, { locked: { when: '!key', text: 'Locked.' } }, {}, { portal: {} }), [false, 'Locked.']);
  assert.deepEqual(await run(go, { locked: { when: '!key', text: 'Locked.' } }, { key: 1 }, { portal: {} }), [true]);
});
test('in the builder, whoever is selected switches what is in front of them', () => {
  let rects = [lever({ name: 'Trunk' }), lever({ name: 'Trunk', x: 300 }), lever({ x: 200 }), lever({ x: 100, y: 200, fixed: true })], saves = 0;
  let sprite = { sheet: 'x', x: 116, y: 100, dir: 'up' };
  let app = { state: { layers: [{ rects }], selected: [], ...structuredClone(actionState) }, _view: { iso: false, step: { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } }, _sprite: sprite, _heights: () => ({ ground: null }), _groundAt: () => 0, _save() { saves++; }, ...actionParts,
    _replace(changes) { for (let l of this.state.layers) l.rects = l.rects.map(r => changes.get(r) || r); this.state.selected = this.state.selected.map(r => changes.get(r) || r); } };
  assert.equal(app._primary(sprite).state, 1);
  assert.deepEqual(app.state.layers[0].rects.map(r => r.state), [1, 1, 0, 0]);
  assert.equal(rects[0].state, 0); // rectangles never change in place
  assert.equal(app._primary({ ...sprite, dir: 'left' }), null);
  assert.equal(saves, 1);
  let actions = actionActions(app), first = () => app.state.layers[0].rects[0];
  app.state.selected = [first()];
  actions.setAction('onprimary', ' game/actions/door.js '), actions.setAction('params', 'to: inn'), actions.setAction('fixed', true);
  assert.deepEqual([first().onprimary, first().params, first().fixed, app.state.acting.switches], ['game/actions/door.js', { to: 'inn' }, true, false]);
  actions.setAction('when', 'a &'); assert.match(app.state.acting.wrong, /condition/); assert.equal(first().when, undefined);
  actions.setAction('onprimary', ''), actions.setAction('fixed', false);
  assert.equal('onprimary' in first() || 'fixed' in first(), false);
  app.state.selected = [], assert.equal(app._seeActions(), true), assert.equal(app.state.acting.label, 'Sprite');
  actions.setAction('name', 'elder'), assert.equal(sprite.name, 'elder');
});
