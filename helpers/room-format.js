// How rooms are measured. A room is cols × rows tiles of `tile` px, chosen when it's made. Everything in it is in whole
// pixels: rectangles, characters and effects can be anywhere, and the tiles are only what the builder snaps to.
export let VERSION = 2;
export let TILE = 32, TILES = [8, 128]; // px, the usual size, and the smallest and largest
export let MAX = 3200; // px a side

export let sizeOf = ({ cols, rows, tile = TILE }) => ({ width: cols * tile, height: rows * tile });
export let mostTiles = tile => Math.floor(MAX / tile);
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
