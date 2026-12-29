// How rooms are measured. A room is cols × rows tiles of `tile` px, chosen when it's made. Everything in it is in whole
// pixels: rectangles, characters and effects can be anywhere, and the tiles are only what the builder snaps to.
// view is 'isometric' or not there, for top-down, and headroom and footroom are the px over and under an isometric floor (helpers/view.js).
// Its corners are rounded by `radius` px. That one and the name can be changed later.
// With view 'maze', it's a room that repeats (helpers/maze.js): isometric in the editor, with a floor of 4, 6 or 8 `walls` that's `rows` tiles
// from one wall to the one across, and cols follows from that. It's walked through in first person.
export let VERSION = 2;
export let TILE = 32, TILES = [8, 128]; // px, the usual size, and the smallest and largest
export let MAX = 3200; // px a side

export let sizeOf = ({ cols, rows, tile = TILE }) => ({ width: cols * tile, height: rows * tile });
export let mostTiles = tile => Math.floor(MAX / tile); // each way, or both ways together if isometric
export let HEADROOM = 96, RADIUS = 24;

export let WALLS = [4, 6, 8];
export let colsOf = (rows, walls) => (walls === 6 ? Math.ceil(rows / Math.cos(Math.PI / 6)) : rows);
export let isIso = view => view === 'isometric' || view === 'maze';

// What there is to a room besides its name and what's in it
export let frameOf = ({ cols, rows, tile = TILE, view, walls = 6, headroom = HEADROOM, footroom = 0, radius = RADIUS }) => (view === 'maze' ? { cols: colsOf(rows, walls), rows, tile, view, walls, headroom, ...(footroom && { footroom }) } : { cols, rows, tile, ...(view === 'isometric' && { view, headroom, ...(footroom && { footroom }), radius }) });

// Says what's wrong with that, or gives ''
export function wrongFrame({ cols, rows, tile, view, walls, headroom, footroom = 0, radius = 0 }) {
  let count = n => Number.isInteger(n) && n >= 1, most = mostTiles(tile);
  if (!isTile(tile)) return `Tiles can be from ${TILES[0]} to ${TILES[1]} px`;
  if (!count(cols) || !count(rows)) return 'A room needs at least one tile each way';
  if (view !== undefined && !isIso(view)) return 'A room is seen top-down or isometric, or is a maze';
  if (view === 'maze' && !WALLS.includes(walls)) return 'The rooms of a maze have 4, 6 or 8 walls';
  if (view === 'maze' && (rows * tile < 480 || rows * tile > 1600)) return `A maze's rooms can be from 480 to 1600 px wide: ${Math.ceil(480 / tile)} to ${Math.floor(1600 / tile)} tiles of ${tile} px`;
  if (view && ![headroom, footroom].every(n => Number.isInteger(n) && n >= 0 && n <= MAX / 4)) return `The space over and under the floor can be from 0 to ${MAX / 4} px`;
  if (!(Number.isInteger(radius) && radius >= 0 && radius <= MAX)) return `The corners' radius can be from 0 to ${MAX} px`;
  if (view ? cols + rows > most : cols > most || rows > most) return `With tiles of ${tile} px, a room can be up to ${most} tiles ${view ? 'wide and high together' : 'each way'} (${MAX} px)`;
  return '';
}
export let isTile = n => Number.isInteger(n) && n >= TILES[0] && n <= TILES[1];

// Rectangles used to be in tiles, with fractions, before rooms said their version. A tile was always 32 px then.
export let unitOf = version => ((version ?? 1) < 2 ? 32 : 1);

// Gives a room, or what's saved of one, as this version has it. One that already is comes back as it is.
export function upgradeRoom(room) {
  let by = unitOf(room.version);
  if (by === 1) return room;
  let rects = list => list.map(r => ({ ...r, x: r.x * by, y: r.y * by, w: r.w * by, h: r.h * by }));
  return { ...room, version: VERSION, layers: room.layers.map(l => ({ ...l, rects: rects(l.rects) })) };
}
