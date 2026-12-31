// Portals lead to another place, in the same room or in another one. A rectangle has one as `portal`, a room has them by edge as `portals: { 'x+': portal }`,
// and a room of a maze by side, as `portals: { 2: portal }` (helpers/maze.js). A portal is:
//   { to: the room's id, x, y: where one comes out on its floor, up: how high, where there's a bridge, dir: where one looks then, height: how tall one is there, if not as before }
//   { to, room: a room of the maze, toward: the side that one looks to }, if `to` is a maze. Those are walked in first person, so whoever goes in waits where they were
// Those of edges can have `ontouch`, a script's path, and `params` for it (helpers/room_events.js), which can keep the hero from going through. Rectangles have their own.
// Characters with `local: true` only walk in their own room, and portals do nothing to them.
import { CLIMB, footOf, standAt } from './collision.js';
import { DIRS } from './characters.js';
import { listFiles, readYaml, writeFiles, yamlBlob } from './projects.js';
import { MAX } from './room_format.js';
import { isPath, plain } from './room_extras.js';
import { roomIdOf } from './room_store.js';

export let EDGES = ['y-', 'x+', 'y+', 'x-'];
export let edgeName = (edge, iso) => (iso ? { 'x-': 'Upper left', 'y-': 'Upper right', 'x+': 'Lower right', 'y+': 'Lower left' } : { 'x-': 'Left', 'y-': 'Top', 'x+': 'Right', 'y+': 'Bottom' })[edge];
let whole = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;

// Only what's right, in the same order each time, or undefined. Files can come from anyone
export function cleanPortal(x) {
  if (!x || typeof x !== 'object' || typeof x.to !== 'string' || !x.to.trim() || x.to.length > 200 || /[\\:*?"<>|\x00-\x1f]|(^|\/)\.{0,2}(\/|$)/.test(x.to)) return;
  if (x.room !== undefined) return whole(x.room, 1, 1e6) ? { to: x.to, room: x.room, toward: whole(x.toward, 0, 7) ? x.toward : 0 } : undefined;
  if (!whole(x.x, 0, MAX) || !whole(x.y, 0, MAX)) return;
  return { to: x.to, x: x.x, y: x.y, ...(whole(x.up, 0, MAX) && { up: x.up }), dir: DIRS.includes(x.dir) ? x.dir : 'down', ...(whole(x.height, 24, 160) && { height: x.height }) };
}
let scriptOf = x => (isPath(x.ontouch) ? { ontouch: x.ontouch, ...(plain(x.params) && { params: x.params }) } : {});
// Those of a room's edges, or with a number of sides, of a maze's room. undefined if there are none
export function cleanPortals(x, sides) {
  let keys = sides ? Array.from({ length: sides }, (_, i) => String(i)) : EDGES, out = Object.fromEntries(keys.map(k => [k, cleanPortal(x?.[k])]).filter(([, p]) => p).map(([k, p]) => [k, sides ? p : { ...p, ...scriptOf(x[k]) }]));
  return Object.keys(out).length ? out : undefined;
}

let has = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
// The rectangles with portals that someone stands on, or pushes against while they can't go on (blocked). Topmost first. Where there are bridges, it has to be
// at their height: that of the ground, or the rectangle's own `tall`. map: a solidMap, way: [ux, uy]
export function portalsAt(layers, map, { x, y, up = 0, height }, [ux, uy] = [0, 0], blocked = false) {
  let foot = footOf(map.iso, height), ax = x + ux * (foot.x + 3), ay = y + uy * (foot.y + 3), low = map.ground ? standAt(map, x, y, height, 0) : 0;
  let level = r => !map.ground?.bridges || [low, r.tall || 0].some(at => Math.abs(up - at) <= CLIMB);
  return layers.flatMap(l => l.rects).filter(r => r.portal && ((has(r, x, y) && level(r)) || (blocked && has(r, ax, ay) && level(r)))).reverse();
}
// The edge that someone walks out of, or ''
export let edgeAt = ({ width, height }, { x, y }, [ux, uy]) => (x <= 0 && ux < -0.1 ? 'x-' : x >= width && ux > 0.1 ? 'x+' : y <= 0 && uy < -0.1 ? 'y-' : y >= height && uy > 0.1 ? 'y+' : '');

// All portals in what a room's file has: [{ portal, ... }]
export let portalsIn = room => [...Object.values(room?.portals || {}), ...(room?.layers || []).flatMap(l => (l.rects || []).map(r => r.portal)), ...(room?.maze?.rooms || []).flatMap(r => Object.values(r.portals || {}))].filter(Boolean);
// After rooms were renamed or moved, has portals lead to them still
export async function followRooms(pairs) {
  let ids = new Map(pairs.map(([a, b]) => [roomIdOf(a), roomIdOf(b)]).filter(([a, b]) => a && b)), out = {};
  if (!ids.size) return;
  for (let path of await listFiles('rooms')) {
    if (!roomIdOf(path)) continue;
    let room = await readYaml(path).catch(() => null), hit = portalsIn(room).filter(p => ids.has(p.to));
    for (let p of hit) p.to = ids.get(p.to);
    if (hit.length) out[path] = yamlBlob(room);
  }
  if (Object.keys(out).length) await writeFiles(out);
}
