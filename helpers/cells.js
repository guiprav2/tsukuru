// Land made of big square cells, as in flight games of the 1990s: a zone with "cells" has these in place of land shaped freely.
//
//   cells.kinds    for each cell, west to east and then south: its number in CELLS, plus 64 for each quarter that it's turned
//   cells.corners  for each cell's north-west corner: how high the land is there in px, or SEA
//
// Coasts come from the corners alone. Where some of a cell's corners are sea, the coast goes straight from the middle of one side to
// the middle of another, so it's either straight or cuts a corner off, and all of the cell is flat. Other cells are two flat triangles.
import { TILE, wrap } from './zone.js';

export let CELL = 16; // tiles across
export let SEA = -1;
// The squares in media/zones/cells.png, one under the other, each 2 cells wide. Neighbors of the same kind go on in one picture. The last one is the sea's, which isn't for cells.
export let CELLS = ['grass', 'dry grass', 'forest', 'jungle', 'scrub', 'farmland', 'town', 'city', 'industry', 'concrete', 'rock', 'cliff', 'dark rock', 'sand', 'snow', 'downtown', 'suburb', 'port', 'woods', 'airfield'];
export let BUILT = ['town', 'city', 'industry', 'concrete', 'downtown', 'suburb', 'port', 'airfield']; // these end in a wall at the coast, and others in a strip of sand

// Where two kinds meet, media/zones/borders.png has a painting for each of PAIRS: 4 by 4 cells that repeat, laid out as in PLAN, with 1 for
// the first of the pair. All 16 ways in which two kinds can be around a corner are in it once, so the map takes the piece that fits each corner.
export let PAIRS = [['town', 'forest'], ['town', 'grass'], ['farmland', 'grass'], ['forest', 'grass'], ['city', 'town'], ['industry', 'town'], ['rock', 'forest'], ['dry grass', 'grass']];
let PLAN = [[1, 1, 1, 0], [1, 1, 0, 1], [0, 1, 0, 0], [1, 0, 0, 0]];
// Kinds without a painting of their own meet others as these do. Pavement isn't here, as it ends in straight lines
let FAMILIES = ['grass', 'dry grass', 'forest', 'farmland', 'town', 'city', 'industry', 'rock'];
let KIN = { jungle: 'forest', woods: 'forest', scrub: 'grass', airfield: 'dry grass', downtown: 'city', suburb: 'town', cliff: 'rock', 'dark rock': 'rock', sand: 'dry grass' };
let STAND_INS = { 'dry grass': ['grass'], farmland: ['grass'], city: ['town'], industry: ['town'], rock: ['forest'] };
export let families = CELLS.map(k => FAMILIES.indexOf(KIN[k] || k));
// For each two families, one after the other: the number of their painting, plus 8 if it has them the other way around, or -1
export let meetings = FAMILIES.flatMap(a => FAMILIES.map(b => {
  if (a === b) return -1;
  for (let [x, y] of [[a, b], ...(STAND_INS[b] || []).map(y => [a, y]), ...(STAND_INS[a] || []).map(x => [x, b]), ...(STAND_INS[a] || []).flatMap(x => (STAND_INS[b] || []).map(y => [x, y]))]) {
    let straight = PAIRS.findIndex(p => p[0] === x && p[1] === y), turned = PAIRS.findIndex(p => p[0] === y && p[1] === x);
    if (straight >= 0) return straight;
    if (turned >= 0) return turned + 8;
  }
  return -1;
}));
// Where the piece is, across + 4 * down, by which corners are the first kind's: 1 for north-west, 2 north-east, 4 south-west, 8 south-east
export let pieces = Array.from({ length: 16 }, (_, n) => { for (let k = 0; k < 16; k++) { let x = k % 4, y = k >> 2, at = (a, b) => PLAN[(y + b) % 4][(x + a) % 4]; if (at(0, 0) + 2 * at(1, 0) + 4 * at(0, 1) + 8 * at(1, 1) === n) return k; } });

let LOW = 3; // px: land at the coast, and as much under 0 for the sea next to it
let across = zone => zone.size / CELL;
export let newCells = size => ({ kinds: Array((size / CELL) ** 2).fill(0), corners: Array((size / CELL) ** 2).fill(SEA) });
let cornerOf = (zone, i, j) => { let n = across(zone); return zone.cells.corners[wrap(j, n) * n + wrap(i, n)]; };
let isSea = (zone, i, j) => cornerOf(zone, i, j) === SEA;
// The land at a corner. Next to the sea it's flat, however high it's been made.
export function heightOf(zone, i, j) {
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (isSea(zone, i + a, j + b)) return isSea(zone, i, j) ? SEA : LOW;
  return Math.max(LOW, cornerOf(zone, i, j));
}
// How far inland a place in a cell is, in cells, and under 0 at sea. land: whether its north-west, north-east, south-west and south-east corners are
export function inland([a, b, c, d], u, v) {
  let many = a + b + c + d, cut = (x, y) => 0.5 - Math.abs(u - x) - Math.abs(v - y);
  if (many === 4) return 1;
  if (!many) return -1;
  if (many === 1) return a ? cut(0, 0) : b ? cut(1, 0) : c ? cut(0, 1) : cut(1, 1);
  if (many === 3) return -(!a ? cut(0, 0) : !b ? cut(1, 0) : !c ? cut(0, 1) : cut(1, 1));
  if (a && b) return 0.5 - v;
  if (c && d) return v - 0.5;
  if (a && c) return 0.5 - u;
  if (b && d) return u - 0.5;
  return a ? Math.max(cut(0, 0), cut(1, 1)) : Math.max(cut(1, 0), cut(0, 1));
}

// Makes the zone's heights from its cells. Everything else goes by those.
export function foldLand(zone) {
  let { size } = zone, n = across(zone), out = new Int16Array(size * size);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let [a, b, c, d] = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => heightOf(zone, i + x, j + y)), land = [a, b, c, d].map(h => h !== SEA), coast = land.includes(false), other = Math.abs(a - d) > Math.abs(b - c);
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      let u = x / CELL, v = y / CELL, h;
      if (coast) h = land.includes(true) || !x || !y ? (inland(land, u, v) > 0 ? LOW : -LOW) : -300;
      else if (other) h = u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
      else h = u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
      out[(j * CELL + y) * size + i * CELL + x] = Math.round(h);
    }
  }
  zone.heights = out;
}

// Lays cells. kind: one of CELLS, which makes land of the sea, or null for sea
export function layCells(zone, { x, y, w = 1, h = 1, kind, quarter = 0 }) {
  let n = across(zone), kinds = zone.cells.kinds.slice(), corners = zone.cells.corners.slice(), at = (i, j) => wrap(j, n) * n + wrap(i, n);
  for (let j = y; j <= y + h; j++) for (let i = x; i <= x + w; i++) { let k = at(i, j); if (kind === null) corners[k] = SEA; else if (corners[k] === SEA) corners[k] = 0; }
  if (kind !== null) {
    let id = CELLS.indexOf(kind) + (wrap(quarter, 4) << 6), all = [[0, 0], [1, 0], [0, 1], [1, 1]];
    for (let j = y - 1; j <= y + h; j++) for (let i = x - 1; i <= x + w; i++) {
      let inside = i >= x && j >= y && i < x + w && j < y + h;
      if (inside || all.every(([a, b]) => isSea(zone, i + a, j + b))) kinds[at(i, j)] = id; // new coasts around it are of its kind too
    }
  }
  zone.cells = { kinds, corners };
  foldLand(zone);
}
// Moves a corner up or down, or to a height. Corners at sea stay there
export function raiseCorner(zone, { x, y, by = 0, to }) {
  let n = across(zone), k = wrap(y, n) * n + wrap(x, n), corners = zone.cells.corners.slice();
  if (corners[k] === SEA) return null;
  corners[k] = Math.max(0, Math.min(6000, Math.round(to ?? corners[k] + by)));
  zone.cells = { ...zone.cells, corners };
  foldLand(zone);
  return corners[k];
}
export let cellAt = (zone, x, y) => { let n = across(zone), k = wrap(Math.floor(y / TILE / CELL), n) * n + wrap(Math.floor(x / TILE / CELL), n), v = zone.cells.kinds[k]; return { kind: CELLS[v & 63], quarter: v >> 6 }; };
// Only what's right, from a file. Throws an error for users
export function cleanCells(cells, size) {
  let all = (size / CELL) ** 2, right = (list, fn) => Array.isArray(list) && list.length === all && list.every(v => Number.isInteger(v) && fn(v));
  if (size % CELL || !right(cells?.kinds, v => v >= 0 && v < 256 && (v & 63) < CELLS.length) || !right(cells?.corners, v => v >= SEA && v <= 6000)) throw new Error("The zone's cells can't be right");
  return { kinds: cells.kinds, corners: cells.corners };
}
