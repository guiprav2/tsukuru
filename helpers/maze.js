// Mazes: rooms with view 'maze' (helpers/room_format.js), whose content repeats. No page or graphics here, so a game can use the same.
//   { sides: 4, 6 or 8 walls, radius: px from a room's middle to its walls, wide: px of an opening on the plan, look: one of LOOKS,
//     ground: the painting around it all, types: [...], rooms: [...], start: { room, yaw } }
// A type is a subroom, and whatever it has is in every room of it. It has all that other rooms of the builder have:
//   { id, name, color, ground: a painting for its floor, or '' for its own colors,
//     footstep: what its ground is for how steps sound (helpers/footsteps.js), walls: [{ open, closed }], one a side: the 3D models that stand
//     there while the way is open and while it's closed, or '' for none, layers, layer, images, sprites, effects }
//   The models of walls stand on y 0 with their front, y+, toward the room, and get as wide as the wall is.
// A room is one placed on the grid. It only has what's its own, which are states:
//   { id, type, q, r, turn: by how many sides, doors: ['open' or 'closed'], one a side, states: { [a rectangle's key]: its state's name },
//     portals: { [side]: where one goes on through it instead (helpers/portals.js) } }
// x goes east, y south, and z up. Side 0 is the north one, and the others go around clockwise. Doors go by the maze's sides, and walls
// by the type's own, which turn with the room. The doors of two rooms side by side are one, except across corners (8 walls).
import { isModelName } from './model.js';
import { cleanStep } from './footsteps.js';
import { cleanPortals } from './portals.js';
export let SIDES = [4, 6, 8], OPEN = 'open', CLOSED = 'closed', DEEP = 150; // px that walls take of a room
export let LOOKS = { plain: 'Daylight', emerald: 'Emerald woods', dusk: 'Amber dusk', azure: 'Moonlit', cavern: 'Underground' };
export let COLORS = ['#4ade80', '#f9a8d4', '#38bdf8', '#fbbf24', '#c084fc', '#fb923c', '#a3e635', '#f87171'];
let rad = Math.PI / 180, wrap = (n, by) => ((n % by) + by) % by, clamp = (n, a, b) => Math.max(a, Math.min(b, n)), fail = text => { throw new Error(text); };
let STEPS = { 4: [[0, -1], [1, 0], [0, 1], [-1, 0]], 6: [[0, -1], [1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0]], 8: [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] };
let same = (a, b) => a.q === b.q && a.r === b.r, key = (q, r) => `${q} ${r}`;

export let opposite = (d, side) => (side + d.sides / 2) % d.sides;
export let angleOf = (d, side) => (side * 360) / d.sides; // degrees, clockwise from north
export let longOf = d => 2 * d.radius * Math.tan(Math.PI / d.sides); // how long a wall is
export let isCorner = (d, side) => d.sides === 8 && side % 2 === 1; // goes to a room across a corner, through a small junction
export let stepOf = (d, side) => STEPS[d.sides][side];
export let centerOf = (d, { q, r }) => (d.sides === 6 ? [q * 2 * d.radius * Math.sin(60 * rad), 2 * d.radius * (r + q / 2)] : [q * 2 * d.radius, r * 2 * d.radius]);
// A place turned as a room is, from its type's coordinates to the maze's
export let turned = ([x, y], degrees) => { let c = Math.cos(degrees * rad), s = Math.sin(degrees * rad); return [c * x - s * y, s * x + c * y]; };
export let toMaze = (d, room, spot) => { let [x, y] = turned(spot, angleOf(d, room.turn)), [cx, cy] = centerOf(d, room); return [cx + x, cy + y]; };
export let toType = (d, room, [x, y]) => { let [cx, cy] = centerOf(d, room); return turned([x - cx, y - cy], -angleOf(d, room.turn)); };
export let cornersOf = (d, [x, y] = [0, 0], far = d.radius) => Array.from({ length: d.sides }, (_, i) => { let a = angleOf(d, i - 0.5) * rad, long = far / Math.cos(Math.PI / d.sides); return [x + Math.sin(a) * long, y - Math.cos(a) * long]; });

// The spot on the grid that a place is in: [q, r]
export function spotAt(d, x, y) {
  let q = Math.round(d.sides === 6 ? x / (2 * d.radius * Math.sin(60 * rad)) : x / (2 * d.radius)), best = null;
  for (let a = q - 1; a <= q + 1; a++) {
    let r = Math.round(y / (2 * d.radius) - (d.sides === 6 ? a / 2 : 0)), [cx, cy] = centerOf(d, { q: a, r }), far = Math.hypot(x - cx, y - cy);
    if (!best || far < best.far) best = { far, at: [a, r] };
  }
  return best.at.map(n => n + 0);
}
export let roomAt = (d, q, r) => d.rooms.find(x => x.q === q && x.r === r) || null;
export let roomOf = (d, id) => d.rooms.find(x => x.id === id) || fail(`There's no room ${id}`);
export let typeOf = (d, id) => d.types.find(x => x.id === id) || fail(`There's no subroom "${id}"`);
export let nextTo = (d, room, side) => { let [q, r] = stepOf(d, side); return roomAt(d, room.q + q, room.r + r); };
export let wallOf = (d, room, side) => typeOf(d, room.type).walls[wrap(side - room.turn, d.sides)];

// Rooms that one can get to through a side. Across corners, four rooms meet in one junction.
export function waysFrom(d, room, side) {
  if (room.doors[side] !== OPEN) return [];
  if (!isCorner(d, side)) { let to = nextTo(d, room, side); return to?.doors[opposite(d, side)] === OPEN ? [to] : []; }
  return junctionOf(d, room, side).filter(x => x.room && x.room !== room && x.room.doors[x.side] === OPEN).map(x => x.room);
}
// The four spots around a corner, and which of their sides is there: [{ room or null, q, r, side }]
export function junctionOf(d, room, side) {
  let [dq, dr] = stepOf(d, side), at = (q, r) => { let side = STEPS[8].findIndex(([a, b]) => a === (q ? -dq : dq) && b === (r ? -dr : dr)), spot = { q: room.q + (q ? dq : 0), r: room.r + (r ? dr : 0) }; return { ...spot, side, room: roomAt(d, spot.q, spot.r) }; };
  return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
}
export let leadsNowhere = (d, room, side) => room.doors[side] === OPEN && !room.portals?.[side] && !waysFrom(d, room, side).length;

// --- Making them. All of these change the maze that they get.
let nextId = list => list.reduce((n, x) => Math.max(n, x.id), 0) + 1;
export let newMaze = ({ sides = 6, radius = 560, content }) => cleanMaze({ sides, radius, look: 'plain', types: [{ id: 's1', name: 'Subroom 1', walls: [], ...content }], rooms: [{ id: 1, type: 's1', q: 0, r: 0, doors: [] }] }, { sides, radius });
// A copy to change with these functions. What's in subrooms never changes in place, so the copy shares it.
export let copyMaze = d => ({ ...d, start: { ...d.start }, types: d.types.map(t => ({ ...t, walls: t.walls.map(w => ({ ...w })) })), rooms: d.rooms.map(r => ({ ...r, doors: [...r.doors], states: { ...r.states } })) });
export function addRoom(d, { type, q, r, turn = 0 }) {
  typeOf(d, type);
  if (roomAt(d, q, r)) fail(`There's a room at ${q}, ${r} already`);
  if (d.rooms.length >= 600) fail('That would be more than 600 rooms');
  let room = { id: nextId(d.rooms), type, q, r, turn: wrap(turn, d.sides), doors: Array(d.sides).fill(OPEN), states: {} };
  for (let i = 0; i < d.sides; i++) if (!isCorner(d, i)) { let to = nextTo(d, room, i); if (to) room.doors[i] = to.doors[opposite(d, i)]; } // a closed one stays so
  d.rooms.push(room);
  return room;
}
// Another room of the same type beside one, with the way between them open
export function replicate(d, id, side) {
  let room = roomOf(d, id), [q, r] = stepOf(d, side), made = addRoom(d, { type: room.type, turn: room.turn, q: room.q + q, r: room.r + r });
  setDoor(d, id, side, OPEN), setDoor(d, made.id, opposite(d, side), OPEN);
  return made;
}
export function removeRoom(d, id) {
  roomOf(d, id);
  if (d.rooms.length === 1) fail('A maze needs a room');
  d.rooms = d.rooms.filter(x => x.id !== id);
  if (d.start.room === id) d.start = { room: d.rooms[0].id, yaw: 0 };
}
export function setDoor(d, id, side, state) {
  let room = roomOf(d, id), to = !isCorner(d, side) && nextTo(d, room, side);
  room.doors[side] = state;
  if (to) to.doors[opposite(d, side)] = state;
}
// Has a side lead elsewhere, or no more with null. It's open then
export function setPortal(d, id, side, portal) {
  let room = roomOf(d, id), { [side]: _, ...rest } = room.portals || {};
  if (portal) rest[side] = portal, setDoor(d, id, side, OPEN);
  if (Object.keys(rest).length) room.portals = rest; else delete room.portals;
}
// Closes the ways that lead nowhere, of some rooms or all, and gives how many
export function closeLoose(d, ids) {
  let loose = d.rooms.filter(x => !ids || ids.includes(x.id)).flatMap(x => x.doors.map((_, i) => [x, i]).filter(([, i]) => leadsNowhere(d, x, i)));
  for (let [x, i] of loose) setDoor(d, x.id, i, CLOSED);
  return loose.length;
}
// "Make new subroom": the room gets a type of its own, the same as before at first
export function makeType(d, id) {
  let room = roomOf(d, id), was = typeOf(d, room.type), n = 2, base = was.name.replace(/ \d+$/, ''), names = d.types.map(t => t.name), i = 1;
  while (names.includes(`${base} ${n}`)) n++;
  while (d.types.some(t => t.id === `s${i}`)) i++;
  let type = { ...was, walls: was.walls.map(w => ({ ...w })), id: `s${i}`, name: `${base} ${n}`, color: COLORS.find(c => !d.types.some(t => t.color === c)) || COLORS[i % COLORS.length] };
  d.types.push(type);
  room.type = type.id;
  return type;
}
export function setType(d, id, type) { let room = roomOf(d, id); typeOf(d, type); if (room.type !== type) room.type = type, room.states = {}; }
export function removeType(d, id) { typeOf(d, id); if (d.rooms.some(x => x.type === id)) fail('Rooms still use this subroom'); d.types = d.types.filter(t => t.id !== id); }
export let turnRoom = (d, id, by) => { let room = roomOf(d, id); room.turn = wrap(room.turn + by, d.sides); };
// Closes ways until there's only one from each room to each other, but for some more: loops, 0 to 1, is how many of the rest stay open
export function weave(d, { seed = 1, loops = 0.1 } = {}) {
  let rnd = random(seed), left = new Set(d.rooms.map(x => x.id)), links = d.rooms.flatMap(a => a.doors.map((_, side) => ({ a, side, b: nextTo(d, a, side) })).filter(l => l.b && !isCorner(d, l.side) && l.a.id < l.b.id));
  for (let r of d.rooms) r.doors = r.doors.map((_, i) => (r.portals?.[i] ? OPEN : CLOSED));
  while (left.size) {
    let path = [d.rooms.find(x => left.has(x.id))];
    left.delete(path[0].id);
    while (path.length) {
      let at = path.at(-1), ways = links.filter(l => (l.a === at && left.has(l.b.id)) || (l.b === at && left.has(l.a.id)));
      if (!ways.length) { path.pop(); continue; }
      let l = ways[Math.floor(rnd() * ways.length)], to = l.a === at ? l.b : l.a;
      setDoor(d, l.a.id, l.side, OPEN), left.delete(to.id), path.push(to);
    }
  }
  for (let l of links) if (l.a.doors[l.side] === CLOSED && rnd() < loops) setDoor(d, l.a.id, l.side, OPEN);
}
// How many rooms away each one is that can be reached: Map of id to number
export function reach(d, id = d.start.room) {
  let far = new Map([[id, 0]]), next = [roomOf(d, id)];
  for (let room of next) for (let i = 0; i < d.sides; i++) for (let to of waysFrom(d, room, i)) if (!far.has(to.id)) far.set(to.id, far.get(room.id) + 1), next.push(to);
  return far;
}
export function random(seed) { let n = (seed * 2654435761) >>> 0 || 1; return () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// --- Walking, from the middle of one room to the next
// The room behind one of a room's walls, if that's open, or undefined
export let through = (d, room, side) => (room.doors[side] === OPEN && nextTo(d, room, side)) || undefined;
// The side that someone faces, from their yaw
export let sideOf = (d, yaw) => { let step = 360 / d.sides; return ((Math.round(yaw / step) % d.sides) + d.sides) % d.sides; };

// --- Checks for what comes from files
let text = (x, or, long = 60) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, long) : or), num = (x, a, b, or) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? clamp(Number(x), a, b) : or), oneOf = (x, list, or) => (Object.hasOwn(list, x) ? x : or), round = n => Math.round(n * 100) / 100;
let model = x => (isModelName(x) ? x : ''), painting = x => (typeof x === 'string' && /^[\w-]+\/[\w-]+$/.test(x) ? x : '');
// frame: { sides, radius } of the room. content(type) gives what's checked of a subroom's layers and all, if they're to be
// How a ground's painting is recolored: hue in degrees, color and light in percent. Not there if it's as painted
export let TONES = { hue: [-180, 180, 0], color: [0, 200, 100], light: [20, 200, 100] };
export let cleanTone = x => { let out = Object.fromEntries(Object.entries(TONES).map(([k, [a, b, or]]) => [k, Math.round(num(x?.[k], a, b, or))])); return Object.entries(TONES).some(([k, [, , or]]) => out[k] !== or) ? out : undefined; };
export function cleanMaze(x, { sides: n, radius }, content = ({ layers, layer, images = [], sprites = [], effects = [] }) => ({ layers, layer, images, sprites, effects })) {
  if (!x || typeof x !== 'object' || !Array.isArray(x.types) || !Array.isArray(x.rooms) || !x.types.length) fail("its maze can't be right");
  let types = [];
  for (let [i, t] of x.types.slice(0, 60).entries()) {
    let id = typeof t?.id === 'string' && /^[\w-]{1,20}$/.test(t.id) ? t.id : `s${i + 1}`;
    if (types.some(o => o.id === id)) fail(`two of its subrooms are named "${id}"`);
    types.push({ id, name: text(t.name, `Subroom ${i + 1}`), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : COLORS[i % COLORS.length], ground: painting(t.ground), ...(cleanTone(t.tone) && { tone: cleanTone(t.tone) }), ...(cleanStep(t.footstep) && { footstep: cleanStep(t.footstep) }), walls: Array.from({ length: n }, (_, k) => ({ open: model(t.walls?.[k]?.open), closed: model(t.walls?.[k]?.closed) })), ...content(t) });
  }
  let rooms = [], ids = new Set(), spots = new Set();
  for (let r of x.rooms.slice(0, 600)) {
    let [id, q, y] = [r?.id, r?.q, r?.r].map(Number);
    if (![id, q, y].every(Number.isInteger) || Math.abs(q) > 999 || Math.abs(y) > 999 || ids.has(id) || spots.has(key(q, y)) || !types.some(t => t.id === r.type)) fail("one of its rooms can't be right");
    ids.add(id), spots.add(key(q, y));
    rooms.push({ id, type: r.type, q, r: y, turn: wrap(Math.round(num(r.turn, -1e4, 1e4, 0)), n), doors: Array.from({ length: n }, (_, i) => (r.doors?.[i] === CLOSED ? CLOSED : OPEN)), states: Object.fromEntries(Object.entries(r.states || {}).filter(([k, v]) => /^\d+$/.test(k) && typeof v === 'string').map(([k, v]) => [k, v.slice(0, 60)])), ...(cleanPortals(r.portals, n) && { portals: cleanPortals(r.portals, n) }) });
  }
  if (!rooms.length) fail('its maze has no rooms');
  let start = { room: ids.has(x.start?.room) ? x.start.room : rooms[0].id, yaw: round(wrap(num(x.start?.yaw, -1e5, 1e5, 0), 360)) }, long = 2 * radius * Math.tan(Math.PI / n), out = { sides: n, radius, wide: Math.round(num(x.wide, 60, long - 60, long * 0.53)), look: oneOf(x.look, LOOKS, 'plain'), ...(cleanTone(x.tone) && { tone: cleanTone(x.tone) }), ground: painting(x.ground), types, rooms, start };
  for (let room of rooms) room.doors.forEach((s, i) => { if (s === CLOSED) setDoor(out, room.id, i, CLOSED); }); // both sides of a door
  return out;
}
