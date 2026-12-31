// Flight zones: maps far too big for a room, seen from the air (controllers/zone_editor.js, helpers/zone_view.js). Mostly a flat sea,
// with land as a height map, flat pieces such as runways laid on it, and 3D models (helpers/model.js) standing on it.
//
// A zone is { name, size: tiles a side, repeat, sky, view, camera, heights, ground, pieces, objects, plants }.
//   Places are in px: x to the east, y to the south, z up from the sea's surface. A tile is 128 px, and stands for about 10 m.
//   heights  Int16Array, one for each tile's north-west corner, in px. Under 0 is under water. The last ones join the first ones.
//   cells    only for land made of cells (helpers/cells.js), which heights then come from, and ground isn't used
//   ground   Uint8Array, one for each tile: which of GROUNDS
//   pieces   Uint8Array, one for each tile: 0 for none, or the number in PIECES + 1, plus 64 for each quarter that it's turned
//   objects  [{ id, model, x, y, turn, up?, scale?, state?, name?, act?, pose? }], turn in degrees, clockwise. At 0 the front is south.
//            act: what its joints do (ACTS). pose: { [joint]: number }, how they are when they don't move by themselves.
//   plants   [[number in PLANTS, x, y, turn, scale], ...], for the many small things that only need to be somewhere
//   repeat   whether the zone goes on over its edges, with itself, so that one can fly on in any direction
//   view     how far one can see, in tiles
//   music    { file, fadeIn, fadeOut }, as rooms have it (helpers/room_music.js), or not there
// Arrays of an open zone are never changed in place, except by a stroke in the editor, which works on its own copy.
import { cleanCells } from './cells.js';
import { isModelName } from './model.js';
import { cleanMusic } from './room_music.js';

export let TILE = 128, MOST = 1024, DEEP = -700, VERSION = 1;
export let GROUNDS = ['seabed', 'sand', 'grass', 'dry grass', 'woods', 'dirt', 'rock', 'cliff', 'dark rock', 'snow', 'scrub', 'jungle', 'farmland', 'town', 'city'];
export let PIECES = ['concrete', 'worn concrete', 'runway', 'runway edge', 'runway line', 'threshold', 'number 09', 'number 27', 'touchdown', 'taxiway', 'taxi line', 'taxi corner', 'helipad', 'road', 'road corner', 'road tee', 'road cross', 'road end', 'hazard', 'parking', 'scorch'];
export let PLANTS = []; // models to sow. There are none for now, so the editor doesn't offer it. Zones keep their numbers, so only ever add at the end
export let SKIES = ['day', 'dusk', 'overcast', 'night', 'sea air', 'city haze'];
export let ACTS = ['still', 'idle', 'track', 'fire'];
export let LAND = ['hills', 'mountain', 'volcano', 'atoll', 'flat'];

let clamp = (n, a, b) => Math.max(a, Math.min(b, n)), smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
export let wrap = (n, size) => ((n % size) + size) % size;

export function newZone({ name = 'Zone', size = 500, repeat = true, sky = 'day', view = 260 } = {}) {
  return { name, size, repeat, sky, view, camera: { x: (size * TILE) / 2, y: size * TILE * 0.62, z: 2200, yaw: 0, pitch: -14, roll: 0, fov: 60 }, heights: new Int16Array(size * size).fill(DEEP), ground: new Uint8Array(size * size), pieces: new Uint8Array(size * size), objects: [], plants: [] };
}

// Noise from 0 to 1, always the same for a seed
let hash = (x, y, s) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y, seed = 1) {
  let i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  return mix(mix(hash(i, j, seed), hash(i + 1, j, seed), u), mix(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), u), v);
}
export function rough(x, y, seed = 1, times = 5) {
  let sum = 0, all = 0;
  for (let i = 0, k = 1; i < times; i++, k /= 2) sum += noise(x / k, y / k, seed + i * 17) * k, all += k;
  return sum / all;
}
export function random(seed) { let n = seed | 0; return () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// How high the land is at a place in px, also under water. Off the edges, it's the deep sea, unless the zone repeats.
export function landAt({ heights, size, repeat }, x, y) {
  let u = x / TILE, v = y / TILE;
  if (!repeat && (u < 0 || v < 0 || u >= size || v >= size)) return DEEP;
  let i = Math.floor(u), j = Math.floor(v), at = (a, b) => heights[wrap(j + b, size) * size + wrap(i + a, size)];
  return mix(mix(at(0, 0), at(1, 0), u - i), mix(at(0, 1), at(1, 1), u - i), v - j);
}
export let surfaceAt = (zone, x, y) => Math.max(0, landAt(zone, x, y));
// How steep it is: px up per px
export function slopeAt({ heights, size }, i, j) {
  let at = (a, b) => heights[wrap(j + b, size) * size + wrap(i + a, size)];
  return Math.hypot(at(1, 0) - at(-1, 0), at(0, 1) - at(0, -1)) / (2 * TILE);
}

// Where a line of sight first meets the surface: [x, y, z], or null
export function meet(zone, [x, y, z], [dx, dy, dz], far = 60000) {
  let t = 0, last = 0;
  while (t < far) {
    let over = z + dz * t - surfaceAt(zone, x + dx * t, y + dy * t);
    if (over <= 0) {
      let a = last, b = t;
      for (let i = 0; i < 18; i++) { let m = (a + b) / 2; if (z + dz * m > surfaceAt(zone, x + dx * m, y + dy * m)) a = m; else b = m; }
      return [x + dx * b, y + dy * b, surfaceAt(zone, x + dx * b, y + dy * b)];
    }
    last = t;
    t += Math.max(10, Math.min(over * 0.35, 1500));
    if (dz >= 0 && z + dz * t > 12000) return null;
  }
  return null;
}

// Calls fn(number, i, j) for each tile corner around a place, over the edges too
function around({ size }, x, y, radius, fn) {
  let u = x / TILE, v = y / TILE, r = radius / TILE;
  for (let j = Math.floor(v - r); j <= Math.ceil(v + r); j++) for (let i = Math.floor(u - r); i <= Math.ceil(u + r); i++) fn(wrap(j, size) * size + wrap(i, size), i, j);
}
let whole = n => clamp(Math.round(n), -4000, 12000);

// Brushes, which change zone.heights. much: 0 to 1
export let BRUSHES = ['raise', 'lower', 'smooth', 'level', 'rough'];
export function sculpt(zone, { kind, x, y, radius, much = 0.5, to = 0, seed = 1 }) {
  let { heights, size } = zone, was = kind === 'smooth' ? heights.slice() : heights;
  around(zone, x, y, radius, (n, i, j) => {
    let k = smooth(1 - Math.hypot(i * TILE - x, j * TILE - y) / radius) * much;
    if (k <= 0) return;
    let h = was[n], next = h;
    if (kind === 'raise') next = h + 160 * k;
    if (kind === 'lower') next = h - 160 * k;
    if (kind === 'level') next = mix(h, to, Math.min(1, k * 1.5));
    if (kind === 'rough') next = h + (rough(i / 5, j / 5, seed, 3) - 0.5) * 260 * k;
    if (kind === 'smooth') { let sum = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) sum += was[wrap(j + b, size) * size + wrap(i + a, size)]; next = mix(h, sum / 9, k); }
    heights[n] = whole(next);
  });
}

// An island, or more land on one. Only ever raises what's there.
export function raiseLand(zone, { x, y, radius, height = 1200, kind = 'hills', seed = 1 }) {
  let { heights } = zone;
  // As far out as its shallows can go, or they'd end in a straight line
  around(zone, x, y, radius * 1.85, (n, i, j) => {
    let u = (i * TILE - x) / radius, v = (j * TILE - y) / radius, bend = 0.34;
    let far = Math.hypot(u + (rough(i / 17, j / 17, seed) - 0.5) * bend * 2, v + (rough(i / 17, j / 17, seed + 91) - 0.5) * bend * 2);
    let inside = 1 - far, bumps = rough(i / 13, j / 13, seed + 7), ridge = 1 - Math.abs(rough(i / 15, j / 15, seed + 31) * 2 - 1), h;
    // A beach, then what the island is like
    let beach = inside * 1100, up = smooth((inside - 0.1) / 0.55);
    if (kind === 'flat') h = Math.min(beach, 130 + bumps * 60);
    if (kind === 'hills') h = Math.min(beach, 90 + bumps * 120) + up * height * (0.25 + 0.75 * bumps) * smooth((bumps - 0.25) / 0.4);
    if (kind === 'mountain') h = Math.min(beach, 120) + Math.pow(up, 1.5) * height * (0.35 + 0.65 * ridge * ridge);
    if (kind === 'volcano') { let cone = Math.pow(clamp(inside, 0, 1), 1.7) * 1.35; h = Math.min(beach, 110) + height * (cone > 0.86 ? 0.86 - (cone - 0.86) * 1.5 : cone) * (0.82 + 0.3 * ridge); }
    if (kind === 'atoll') { let ring = Math.abs(far - 0.72), gap = noise(Math.atan2(v, u) * 1.6 + 9, seed, seed); h = 150 - ring * 1500 - (gap > 0.62 ? (gap - 0.62) * 1400 : 0); if (far < 0.72) h = Math.max(h, -130 - bumps * 60); }
    if (inside < 0 && kind !== 'atoll') h = inside * 1500;
    heights[n] = whole(Math.max(heights[n], Math.max(DEEP, h)));
  });
}

// Makes an area level, for building on: tiles x, y, w, h, with a slope around it that's `edge` tiles wide. to: its height, or as high
// as its middle is on average.
export function levelArea(zone, { x, y, w, h, to, edge = 5 }) {
  let { heights, size } = zone, at = (i, j) => wrap(j, size) * size + wrap(i, size);
  if (to === undefined) { let sum = 0; for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) sum += heights[at(x + i, y + j)]; to = Math.max(60, sum / ((w + 1) * (h + 1))); }
  for (let j = -edge; j <= h + edge; j++) for (let i = -edge; i <= w + edge; i++) {
    let far = Math.hypot(Math.max(0, -i, i - w), Math.max(0, -j, j - h)), n = at(x + i, y + j);
    heights[n] = whole(mix(to, heights[n], smooth(far / (edge + 1e-6))));
  }
  return whole(to);
}

// What the ground is like by itself, from its height and slope, for an area of tiles or all
export function growGround(zone, { x = 0, y = 0, w = zone.size, h = zone.size, dark = false, seed = 5 } = {}) {
  let { heights, ground, size } = zone;
  for (let b = y; b < y + h; b++) for (let a = x; a < x + w; a++) {
    let [i, j] = [wrap(a, size), wrap(b, size)], n = j * size + i, high = heights[n], steep = slopeAt(zone, i, j), one = rough(i / 24, j / 24, seed), two = rough(i / 15, j / 15, seed + 40), name;
    if (high < -90) name = 'seabed';
    else if (high < 62 + one * 50 && steep < 0.7) name = 'sand';
    else if (steep > 0.85) name = dark ? 'dark rock' : 'cliff';
    else if (steep > 0.55 || high > 2900) name = dark ? 'dark rock' : 'rock';
    else if (dark && high > 500 + one * 900) name = 'dark rock';
    else name = one > 0.5 ? (high < 190 ? 'jungle' : 'woods') : one > 0.455 ? 'scrub' : two > 0.57 ? 'dry grass' : two < 0.27 ? 'dirt' : 'grass';
    ground[n] = GROUNDS.indexOf(name);
  }
}
export function paintGround(zone, { x, y, radius, ground }) {
  let id = GROUNDS.indexOf(ground);
  around(zone, x - TILE / 2, y - TILE / 2, radius, (n, i, j) => { if (Math.hypot((i + 0.5) * TILE - x, (j + 0.5) * TILE - y) <= Math.max(radius, TILE * 0.71)) zone.ground[n] = id; });
}

export let pieceOf = value => (value ? { piece: PIECES[(value & 63) - 1], quarter: value >> 6 } : null);
export let valueOf = (piece, quarter = 0) => (piece ? PIECES.indexOf(piece) + 1 + (wrap(quarter, 4) << 6) : 0);
export function layPieces(zone, { x, y, w = 1, h = 1, piece, quarter = 0 }) {
  let { pieces, size } = zone;
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) pieces[wrap(j, size) * size + wrap(i, size)] = valueOf(piece, quarter);
}

// Roads fit themselves to the road tiles beside them. x, y to x2, y2: straight, one way and then the other
let isRoad = value => !!value && PIECES[(value & 63) - 1].startsWith('road');
export function layRoad(zone, { x, y, x2 = x, y2 = y, erase = false }) {
  let { pieces, size } = zone, at = (i, j) => wrap(j, size) * size + wrap(i, size), cells = [];
  for (let i = Math.min(x, x2); i <= Math.max(x, x2); i++) cells.push([i, y]);
  for (let j = Math.min(y, y2); j <= Math.max(y, y2); j++) cells.push([x2, j]);
  for (let [i, j] of cells) { let n = at(i, j); if (erase ? isRoad(pieces[n]) : !pieces[n]) pieces[n] = erase ? 0 : valueOf('road'); }
  for (let [i, j] of cells.flatMap(([i, j]) => [[i, j], [i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]])) {
    if (!isRoad(pieces[at(i, j)])) continue;
    let sides = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([a, b]) => +isRoad(pieces[at(i + a, j + b)])), many = sides.reduce((a, b) => a + b); // north, east, south, west
    let turned = shape => [0, 1, 2, 3].find(q => sides.every((s, k) => s === shape[(k - q + 4) % 4])), [piece, quarter] = many === 4 ? ['road cross', 0] : many === 3 ? ['road tee', turned([1, 1, 1, 0])] : many === 1 ? ['road end', turned([0, 0, 1, 0])] : many === 0 ? ['road', 0] : turned([1, 0, 1, 0]) !== undefined ? ['road', turned([1, 0, 1, 0])] : ['road corner', turned([0, 1, 1, 0])];
    pieces[at(i, j)] = valueOf(piece, quarter);
  }
}
// A runway, 3 tiles wide, from its north-west tile. along: 'x' (east and west) or 'y'
export function layRunway(zone, { x, y, long, along = 'x' }) {
  let put = (k, side, piece, quarter = 0) => (along === 'y' ? layPieces(zone, { x: x + side, y: y + k, piece, quarter }) : layPieces(zone, { x: x + long - 1 - k, y: y + side, piece, quarter: quarter + 1 }));
  for (let k = 0; k < long; k++) {
    let end = k === 0 || k === long - 1, spin = k ? 2 : 0;
    for (let side of [0, 1, 2]) {
      if (end) put(k, side, 'threshold', spin);
      else if ((k === 1 || k === long - 2) && side === 1) put(k, side, k === 1 ? 'number 27' : 'number 09', k === 1 ? 2 : 0);
      else if ((k === 4 || k === long - 5) && side !== 1) put(k, side, 'touchdown', side ? 2 : 0);
      else put(k, side, side === 1 ? 'runway line' : 'runway edge', side === 2 ? 2 : 0);
    }
  }
}

// Plants on land that suits them, away from what's built. Gives how many
export function sowPlants(zone, { x, y, radius, kind, thick = 0.5, seed = 1, low = 80, high = 2600, steep = 0.6 }) {
  let next = random(seed), id = PLANTS.indexOf(kind), { size, pieces } = zone, many = Math.round((Math.PI * radius * radius) / (TILE * TILE) * thick), added = [];
  for (let k = 0; k < many; k++) {
    let a = next() * 2 * Math.PI, r = Math.sqrt(next()) * radius, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r, i = Math.floor(px / TILE), j = Math.floor(py / TILE), h = landAt(zone, px, py), turn = Math.floor(next() * 360), scale = 0.75 + next() * 0.6, keep = next();
    if (h < low || h > high || slopeAt(zone, i, j) > steep || keep > 0.2 + rough(px / TILE / 6, py / TILE / 6, 77) * 1.1) continue;
    let built = false;
    for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) built ||= !!pieces[wrap(j + b, size) * size + wrap(i + c, size)];
    if (built || zone.objects.some(o => Math.hypot(o.x - px, o.y - py) < 420)) continue;
    added.push([id, Math.round(wrap(px, size * TILE)), Math.round(wrap(py, size * TILE)), turn, Math.round(scale * 100) / 100]);
  }
  zone.plants = [...zone.plants, ...added];
  return added.length;
}
export let pullPlants = (zone, { x, y, radius }) => { let all = zone.size * TILE, off = n => Math.abs(wrap(n + all / 2, all) - all / 2), left = zone.plants.filter(p => Math.hypot(off(p[1] - x), off(p[2] - y)) > radius), gone = zone.plants.length - left.length; if (gone) zone.plants = left; return gone; };

// Takes away plants that stand on what's built now, or under water
export function clearPlants(zone) {
  let { size, pieces } = zone, left = zone.plants.filter(([, x, y]) => !pieces[wrap(Math.floor(y / TILE), size) * size + wrap(Math.floor(x / TILE), size)] && landAt(zone, x, y) > 0);
  if (left.length < zone.plants.length) zone.plants = left;
}

// --- Files: JSON, with the big arrays packed. Works in Node too. ---
let through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
let to64 = bytes => { let out = ''; for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(out); };
// Neighbors are alike, so what's packed is how much each differs from the one before.
let differences = list => { let out = new Int16Array(list.length); for (let i = 0, was = 0; i < list.length; was = list[i++]) out[i] = list[i] - was; return new Uint8Array(out.buffer); };
export async function packZone(zone) {
  let pack = async bytes => to64(await through(bytes, new CompressionStream('deflate-raw')));
  let { heights, ground, pieces, ...rest } = zone;
  return { version: VERSION, ...rest, heights: await pack(differences(heights)), ground: await pack(ground), pieces: await pack(pieces) };
}
export async function unpackZone(file) {
  if (!file || typeof file !== 'object' || file.version !== VERSION) throw new Error("This isn't a zone's file");
  let cells = file.size * file.size, unpack = async (text, bytes) => {
    if (typeof text !== 'string' || !(cells > 0) || file.size > MOST) throw new Error("This zone's file is damaged");
    let out = await through(Uint8Array.from(atob(text), c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
    if (out.length !== bytes) throw new Error("This zone's file is damaged");
    return out;
  };
  let heights = new Int16Array((await unpack(file.heights, cells * 2)).buffer);
  for (let i = 1; i < heights.length; i++) heights[i] += heights[i - 1];
  return cleanZone({ ...file, heights, ground: await unpack(file.ground, cells), pieces: await unpack(file.pieces, cells) });
}

// Only what's right in a zone. Files can come from anyone, so it throws an error for users if something can't be.
export function cleanZone(z) {
  let ok = (is, what) => { if (!is) throw new Error(`${what} can't be right`); }, number = (n, what, a, b) => { ok(typeof n === 'number' && n >= a && n <= b, what); return n; }, text = (s, what) => { ok(typeof s === 'string' && s.length <= 80, what); return s; };
  ok(Number.isInteger(z.size) && z.size >= 32 && z.size <= MOST, "The zone's size");
  let all = z.size * TILE, cells = z.size * z.size;
  ok(z.heights?.length === cells && z.ground?.length === cells && z.pieces?.length === cells, "The zone's land");
  ok(z.ground.every(n => n < GROUNDS.length) && z.pieces.every(n => (n & 63) <= PIECES.length), "The zone's ground");
  ok(Array.isArray(z.objects) && z.objects.length <= 3000 && Array.isArray(z.plants) && z.plants.length <= 30000, 'What stands in the zone');
  let ids = new Set(), objects = z.objects.map(o => {
    ok(Number.isInteger(o.id) && !ids.has(o.id) && isModelName(o.model), 'An object'), ids.add(o.id);
    ok(o.act == null || ACTS.includes(o.act), `What ${o.model} does`);
    return {
      id: o.id, model: o.model, x: number(o.x, 'A place', 0, all), y: number(o.y, 'A place', 0, all), turn: number(o.turn ?? 0, 'A turn', -360, 360),
      ...(o.up && { up: number(o.up, 'A height', -5000, 12000) }), ...(o.scale && o.scale !== 1 && { scale: number(o.scale, 'A scale', 0.1, 10) }), ...(o.name && { name: text(o.name, 'A name') }), ...(o.state && { state: text(o.state, 'A state') }), ...(o.act && o.act !== 'still' && { act: o.act }),
      ...(o.pose && Object.keys(o.pose).length && { pose: Object.fromEntries(Object.entries(o.pose).slice(0, 20).map(([k, v]) => [text(k, 'A joint'), number(v, 'A joint', -5000, 5000)])) }),
    };
  });
  let plants = z.plants.filter(p => !Array.isArray(p) || PLANTS[p[0]]).map(p => { ok(Array.isArray(p) && p.length === 5, 'A plant'); return [p[0], number(p[1], 'A plant', 0, all), number(p[2], 'A plant', 0, all), number(p[3], 'A plant', -360, 360), number(p[4], 'A plant', 0.1, 10)]; });
  return { name: text(z.name || 'Zone', 'The name'), size: z.size, repeat: z.repeat !== false, sky: SKIES.includes(z.sky) ? z.sky : 'day', ...(typeof z.jet === 'string' && z.jet !== JET && isModelName(z.jet) && { jet: z.jet }), ...(cleanMusic(z.music) && { music: cleanMusic(z.music) }), view: clamp(Math.round(Number(z.view) || 260), 40, 380), ...(z.cells && { cells: cleanCells(z.cells, z.size) }), camera: cleanCamera(z.camera, z.size), heights: z.heights, ground: z.ground, pieces: z.pieces, objects, plants };
}
export let CEILING = 14000;
export let JET = 'twin_forts/mig_31'; // the model that flies in zones that don't name another one, as `jet`
export function cleanCamera(c = {}, size = 500) {
  let all = size * TILE, n = (key, a, b, or) => { let v = Number(c?.[key]); return Math.round((Number.isFinite(v) ? clamp(v, a, b) : or) * 100) / 100; }, angle = key => { let v = Number(c?.[key]); return Number.isFinite(v) ? Math.round((wrap(v + 180, 360) - 180) * 100) / 100 : 0; };
  return { x: n('x', -1e7, 1e7, all / 2), y: n('y', -1e7, 1e7, all / 2), z: n('z', -DEEP * -1, CEILING, 2000), yaw: angle('yaw'), pitch: angle('pitch'), roll: angle('roll'), fov: n('fov', 20, 110, 60) };
}
// Which way a camera looks. yaw: 0 is north, 90 east. pitch: up. roll: to the right. Gives three directions of length 1.
export function facingOf({ yaw, pitch, roll }) {
  let rad = Math.PI / 180, [sy, cy, sp, cp, sr, cr] = [Math.sin(yaw * rad), Math.cos(yaw * rad), Math.sin(pitch * rad), Math.cos(pitch * rad), Math.sin(roll * rad), Math.cos(roll * rad)];
  let ahead = [sy * cp, -cy * cp, sp], r = [cy, sy, 0], u = [-sy * sp, cy * sp, cp];
  return { ahead, right: r.map((n, i) => n * cr - u[i] * sr), up: u.map((n, i) => n * cr + r[i] * sr) };
}
