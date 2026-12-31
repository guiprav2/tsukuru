import assert from 'node:assert/strict';
import test from 'node:test';
Object.assign(globalThis, { window: globalThis, d: { update() {} }, location: { search: '', pathname: '/editor.html' } });
let { cleanPortal, cleanPortals, edgeAt, portalsAt, portalsIn } = await import('../helpers/portals.js');
let { cleanExtras } = await import('../helpers/room_extras.js');
let g = await import('../helpers/maze.js');

test('only right portals are kept', () => {
  assert.deepEqual(cleanPortal({ to: 'town/inn', x: 3, y: 4, dir: 'up', more: 1 }), { to: 'town/inn', x: 3, y: 4, dir: 'up' });
  assert.deepEqual(cleanPortal({ to: 'm', room: 2, toward: 9 }), { to: 'm', room: 2, toward: 0 });
  for (let bad of [null, {}, { to: '../x', x: 1, y: 1 }, { to: 'a', x: 1.5, y: 1 }, { to: 'a', x: -1, y: 1 }, { to: 'a', room: 0 }]) assert.equal(cleanPortal(bad), undefined);
  assert.deepEqual(cleanPortals({ 'x+': { to: 'a', x: 1, y: 1 }, top: { to: 'a', x: 1, y: 1 } }), { 'x+': { to: 'a', x: 1, y: 1, dir: 'down' } });
  assert.equal(cleanPortals({}), undefined);
  assert.deepEqual(cleanExtras({ local: true, portal: { to: 'a', x: 1, y: 2 } }), { portal: { to: 'a', x: 1, y: 2, dir: 'down' }, local: true });
});
test('only those of edges have scripts', () => {
  let p = { to: 'a', x: 1, y: 1, dir: 'down' }, script = { ontouch: 'game/actions/gate.js', params: { a: 1 } };
  assert.deepEqual(cleanPortals({ 'x+': { ...p, ...script }, 'x-': { ...p, ontouch: '../x.js', params: {} } }), { 'x+': { ...p, ...script }, 'x-': p });
  assert.deepEqual(cleanPortals({ 1: { ...p, ...script } }, 4), { 1: p });
});
test('one hits a portal by standing on it, or against it', () => {
  let rect = { x: 100, y: 100, w: 32, h: 32, portal: { to: 'a', x: 0, y: 0, dir: 'up' } }, layers = [{ rects: [rect, { x: 0, y: 0, w: 400, h: 400 }] }], map = { iso: false, ground: null };
  let at = (x, y, way, blocked) => portalsAt(layers, map, { x, y, height: 56 }, way, blocked).length;
  assert.equal(at(116, 116), 1);
  assert.equal(at(116, 138, [0, -1], false), 0);
  assert.equal(at(116, 138, [0, -1], true), 1);
  assert.equal(at(116, 138, [0, 1], true), 0);
  assert.equal(at(116, 150, [0, -1], true), 0);
});
test('edges only count on the way out', () => {
  let size = { width: 320, height: 200 };
  assert.equal(edgeAt(size, { x: 0, y: 50 }, [-1, 0]), 'x-');
  assert.equal(edgeAt(size, { x: 0, y: 50 }, [1, 0]), '');
  assert.equal(edgeAt(size, { x: 50, y: 200 }, [0, 1]), 'y+');
  assert.equal(edgeAt(size, { x: 50, y: 100 }, [0, 1]), '');
});
test('portals in mazes', () => {
  let m = g.newMaze({ sides: 4, radius: 300, content: { layers: [{ id: 1, rects: [] }], layer: 1 } }), to = { to: 'a', x: 1, y: 2, dir: 'up' };
  g.setDoor(m, 1, 2, g.CLOSED), g.setPortal(m, 1, 2, to);
  assert.equal(m.rooms[0].doors[2], g.OPEN);
  assert.equal(g.leadsNowhere(m, m.rooms[0], 2), false);
  g.closeLoose(m), g.replicate(m, 1, 0), g.weave(m, { seed: 1 });
  assert.equal(m.rooms[0].doors[2], g.OPEN);
  let again = g.cleanMaze(JSON.parse(JSON.stringify(m)), { sides: 4, radius: 300 });
  assert.deepEqual(again.rooms[0].portals, { 2: to });
  assert.equal(portalsIn({ maze: again }).length, 1);
  let copy = g.copyMaze(m); g.setPortal(copy, 1, 2, null);
  assert.equal(copy.rooms[0].portals, undefined);
  assert.ok(m.rooms[0].portals);
});
