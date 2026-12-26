import { SCALE, drawAmbience } from '../helpers/ambience.js';
import { autotile } from '../helpers/autotile.js';
import Camera from '../helpers/camera.js';
import { slide, solidMap } from '../helpers/collision.js';
import { emit, startBridge, stopBridge } from '../helpers/bridge.js';
import { HEIGHT, SHEETS, frameOf, loadCharacter, showCharacter } from '../helpers/characters.js';
import { deleteImage, getImage, imageKeys, moveImages, putImage } from '../helpers/image-store.js';
import { fileName, packRoom, unpackRoom } from '../helpers/room-file.js';
import { harness } from '../helpers/room-harness.js';

let TILE = 32; // px
let MAX = 100; // tiles per side
let STEPS = 200; // to undo
let SPEED = 128; // px a second, for walking
let ARROWS = { ArrowDown: 'down', ArrowRight: 'right', ArrowUp: 'up', ArrowLeft: 'left' };

let hues = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo',
  'violet', 'purple', 'fuchsia', 'pink', 'rose', 'slate', 'gray', 'zinc', 'neutral', 'stone'];
let shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

let clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// The rectangle covering two tiles and everything between them.
let span = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x) + 1,
  h: Math.abs(a.y - b.y) + 1,
});

// Takes an area out of a list of rectangles: the ones it overlaps are split into what's left around it.
let cut = (rects, area) => rects.flatMap(r => {
  let x1 = Math.max(r.x, area.x), x2 = Math.min(r.x + r.w, area.x + area.w);
  let y1 = Math.max(r.y, area.y), y2 = Math.min(r.y + r.h, area.y + area.h);
  if (x1 >= x2 || y1 >= y2) return [r];
  return [
    { ...r, h: y1 - r.y }, // above
    { ...r, y: y2, h: r.y + r.h - y2 }, // below
    { ...r, y: y1, h: y2 - y1, w: x1 - r.x }, // left
    { ...r, y: y1, h: y2 - y1, x: x2, w: r.x + r.w - x2 }, // right
  ].filter(p => p.w > 0 && p.h > 0);
});

// Drawing over rectangles leaves them in pieces. Joins them again into as few as it easily can, and if they
// cover the whole room, gives the most common color as `fill` and only lists the others.
function tidy(rects, cols, rows) {
  // Works on the uneven grid that all the edges make, as rectangles can be off the tile grid.
  let edges = (from, size, end) => [...new Set([0, end, ...rects.flatMap(r => [r[from], r[from] + r[size]])])].sort((a, b) => a - b);
  let xs = edges('x', 'w', cols), ys = edges('y', 'h', rows);
  let across = xs.length - 1, down = ys.length - 1;
  let cells = Array(across * down).fill(null), areas = {};
  for (let { x, y, w, h, color } of rects) {
    areas[color] = (areas[color] || 0) + w * h;
    let left = xs.indexOf(x), right = xs.indexOf(x + w), bottom = ys.indexOf(y + h);
    for (let row = ys.indexOf(y); row < bottom; row++) cells.fill(color, row * across + left, row * across + right);
  }
  let fill = cells.includes(null) ? null : Object.keys(areas).sort((a, b) => areas[b] - areas[a])[0];

  let joined = [];
  for (let j = 0; j < down; j++) {
    for (let i = 0; i < across; i++) {
      let color = cells[j * across + i];
      if (!color || color === fill) continue;
      let w = 1, h = 1;
      let same = row => cells.slice(row * across + i, row * across + i + w).every(c => c === color);
      while (i + w < across && cells[j * across + i + w] === color) w++;
      while (j + h < down && same(j + h)) h++;
      for (let row = j; row < j + h; row++) cells.fill(null, row * across + i, row * across + i + w);
      joined.push({ x: xs[i], y: ys[j], w: xs[i + w] - xs[i], h: ys[j + h] - ys[j], color });
    }
  }
  return { fill, rects: joined };
}

// Closes the gap that taking a rectangle away leaves, with the color that most of its border touches.
// If most of it touches nothing, the gap stays.
function closeGap(rects, gap, cols, rows) {
  let overlap = (a, aSize, b, bSize) => Math.max(0, Math.min(a + aSize, b + bSize) - Math.max(a, b));
  let border = (gap.x > 0 ? gap.h : 0) + (gap.x + gap.w < cols ? gap.h : 0) + (gap.y > 0 ? gap.w : 0) + (gap.y + gap.h < rows ? gap.w : 0);
  let touching = {}, bare = border;
  for (let r of rects) {
    let length = 0;
    if (r.x + r.w === gap.x || gap.x + gap.w === r.x) length += overlap(r.y, r.h, gap.y, gap.h);
    if (r.y + r.h === gap.y || gap.y + gap.h === r.y) length += overlap(r.x, r.w, gap.x, gap.w);
    touching[r.color] = (touching[r.color] || 0) + length;
    bare -= length;
  }
  let [color, length] = Object.entries(touching).sort((a, b) => b[1] - a[1])[0] || [];
  return length > bare ? [...rects, { x: gap.x, y: gap.y, w: gap.w, h: gap.h, color }] : rects;
}

// Tailwind adds a color to the page's theme a moment after it's first used.
async function colorsReady() {
  d.update();
  await new Promise(resolve => setTimeout(resolve));
  await window.wfTailwindIdle?.();
}

// A Tailwind color's CSS value. The page's theme has every color in use on it.
let cssColor = color => getComputedStyle(document.documentElement).getPropertyValue(`--color-${color}`).trim();

function hexColor(color) {
  let ctx = document.createElement('canvas').getContext('2d');
  ctx.fillStyle = cssColor(color);
  ctx.fillRect(0, 0, 1, 1);
  return '#' + [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(n => n.toString(16).padStart(2, '0')).join('');
}

// Rooms live in localStorage: a list of { id, name, cols, rows }, and for each room its layers and what its images
// are. The images' files are in IndexedDB (helpers/image-store.js), each under a key of its own.
let LIST = 'tsukuru.rooms';
let roomKey = id => `tsukuru.room.${id}`;
let imagePrefix = id => `tsukuru.room.${id}.image`;
// The key of images from before they said theirs. Image 0 is from when rooms had a single one.
let oldKey = (id, imageId) => imagePrefix(id) + (imageId ? `.${imageId}` : '');
let OLD_KEYS = /^tsukuru\.room\.[a-z\d]+\.image(\.\d+)?$/;

let newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let newKey = id => `${imagePrefix(id)}.${newId()}`;

// Deletes what's stored of a room, other than its place on the list.
async function forget(id) {
  localStorage.removeItem(roomKey(id));
  for (let key of Object.keys(localStorage)) if (OLD_KEYS.test(key) && key.startsWith(imagePrefix(id))) localStorage.removeItem(key);
  for (let key of await imageKeys(imagePrefix(id))) await deleteImage(key);
}

// Deletes the files of images that a room doesn't have any more. Deleting an image leaves its file until then, for undo.
async function sweep(id) {
  let keys = await imageKeys(imagePrefix(id)), saved = read(roomKey(id));
  if (!saved?.images) return;
  let used = saved.images.map(x => x.key ?? oldKey(id, x.id));
  for (let key of keys) if (!used.includes(key)) await deleteImage(key);
}

let read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};

let SMALL_SIDE = 1600; // px

async function loadImage(uri) {
  let img = new Image();
  img.src = uri;
  await img.decode();
  return img;
}

// Gives versions of an image file to try storing, best first: `exact` ones have every pixel as it was, and the
// last ones are compressed. Throws if it isn't an image.
async function* imageVersions(file) {
  let uri = URL.createObjectURL(file);
  try {
    let img = await loadImage(uri);
    let redraw = async (scale, quality) => {
      let canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      let as = type => new Promise(resolve => canvas.toBlob(resolve, type, quality));
      let webp = await as('image/webp');
      // Browsers that can't write WebP answer with a PNG.
      return webp?.type === 'image/webp' ? webp : as('image/jpeg');
    };

    yield { blob: new Blob([file], { type: file.type }), exact: true };
    yield { blob: await redraw(1, 0.9), exact: false };
    yield { blob: await redraw(Math.min(1, SMALL_SIDE / Math.max(img.naturalWidth, img.naturalHeight)), 0.8), exact: false };
  } finally {
    URL.revokeObjectURL(uri);
  }
}

// Stores the best version of an image file that fits, and gives it, or null if none does.
async function storeBest(key, file) {
  for await (let version of imageVersions(file)) {
    try {
      await putImage(key, version.blob);
      return version;
    } catch (err) {
      console.error(err);
    }
  }
  return null;
}

let noRoomFor = name => `"${name}" doesn't fit in the browser's storage. Try a smaller image, or delete others.`;
let onlyACopyOf = name => `There wasn't enough storage for the exact "${name}", so it's a compressed copy, and so are cutouts of it. To keep every pixel, delete other images and add it again.`;

// A copy of a list with an item swapped with the one `by` places on, if there is one.
function moved(list, item, by) {
  let from = list.indexOf(item), to = from + by;
  return to in list ? list.with(from, list[to]).with(to, item) : list;
}

export default class RoomBuilder {
  state = {
    setup: { name: '', cols: 20, rows: 15 },
    rooms: read(LIST, []),
    room: null, // the open one: { id, name, cols, rows }
    images: [], // under the tiles, bottom to top: { id, name, visible, key, blob, uri }, with the file's key in storage
    hideTiles: false, // to see only the images
    copied: false,
    error: '',
    palette: [
      ...hues.map(hue => ({ name: hue, colors: shades.map(shade => `${hue}-${shade}`) })),
      { name: 'other', colors: ['black', 'white'] },
    ],
    shades,
    color: 'green-500',
    solid: [], // the colors that characters can't walk on. Where layers overlap, the topmost visible one counts
    tool: 'draw', // or 'select' or 'sprite'
    // Characters (helpers/characters.js): { id, sheet, x, y, dir, height, above }. x and y are where its feet are, in
    // whole pixels, and above is the id of the image it's right on top of, or null for under all of them.
    sprites: [],
    sprite: 0, // the selected one's id
    effects: [], // moving lights over everything, bottom to top (helpers/ambience.js). Replaced, never changed in place
    zoom: 1, // or 2
    importing: false,
    sheets: SHEETS,
    placing: '', // the sheet that the next click in the room places
    spritesOn: image => this.state.sprites.filter(s => this._baseOf(s.above) === image),
    // Rectangles can have states, like a lever's: { ..., states: [{ name, image, solid }], state }, where state is the
    // index of the current one. It shows the part of that image (an id, or null for nothing) that's under the
    // rectangle. solid is how many px of it characters can't walk on, from its bottom, or null to go by its color.
    // A state can also have frames, more images that follow the first in a loop, fps of them a second.
    // Images that states use don't show otherwise.
    inStates: image => this.state.layers.some(l => l.rects.some(r => r.states?.some(s => s.image === image.id || s.frames?.includes(image.id)))),
    shows: image => image.visible && !this.state.inStates(image),
    pictured: () => this.state.images.some(this.state.shows) || [null, ...this.state.images].some(i => this.state.partsOn(i?.id ?? null).length),
    // What states show right above an image, or under all of them: { rect, image, front }. With front, characters
    // further up than its bottom are behind it.
    partsOn: base => this.state.layers.filter(l => l.visible).flatMap(l => l.rects).map(r => this._partOf(r)).filter(p => p && this._baseOf(p.image.id) === base),
    get stateful() { return this.selected.length === 1 ? this.selected[0] : null; },
    selected: [], // rectangles, on any layers
    menu: '',
    // Bottom to top. A layer's tiles are colored rectangles, { x, y, w, h, color }, that never overlap.
    // With `autotile`, they're drawn as rounded shapes that connect (helpers/autotile.js).
    // They're in tiles, but can be off the grid: a pixel is 1/32 (which floating point holds exactly).
    layers: [],
    layer: 0, // id of the one being drawn on
    erasing: false,
    canUndo: false,
    canRedo: false,
    // An autotile layer's shapes, bottom to top: { color, d }. The page keeps the elements of the same objects.
    shapesOf: layer => {
      if (!this._shapes.has(layer.rects)) this._shapes.set(layer.rects, autotile(layer.rects, this.state.room.cols, this.state.room.rows));
      return this._shapes.get(layer.rects);
    },
  };

  _shapes = new WeakMap(); // by list of rectangles
  _parts = new WeakMap(); // by rectangle

  _partOf(rect) {
    let now = rect.states?.[rect.state], image = now && this.state.images.find(i => i.id === now.image);
    if (!image) return null;
    let part = this._parts.get(rect), frames = [image, ...(now.frames || []).map(id => this.state.images.find(i => i.id === id)).filter(Boolean)];
    if (part?.frames.length !== frames.length || frames.some((x, i) => x !== part.frames[i])) this._parts.set(rect, (part = { rect, image, frames, fps: now.fps || 6, front: now.solid > 0 }));
    return part;
  }

  // The image that something right above this one is drawn with: itself, or if it's only for states, the next one
  // under it that isn't. null is under all of them.
  _baseOf(id) {
    let { images, inStates } = this.state;
    return images.slice(0, images.findIndex(i => i.id === id) + 1).findLast(i => !inStates(i))?.id ?? null;
  }

  // Puts others in place of rectangles, which never change in place. changes is a Map from old to new.
  _replace(changes) {
    for (let layer of this.state.layers) if (layer.rects.some(r => changes.has(r))) layer.rects = layer.rects.map(r => changes.get(r) || r);
    let was = this.state.selected;
    if (!was.some(r => changes.has(r))) return;
    // Not with _select, which would change what undo selects.
    this.state.selected = was.map(r => changes.get(r) || r);
    this._under = new Map();
    this._nudges = null;
  }

  // A state without an image that's going away
  _without(state, id) {
    if (state.image !== id && !state.frames?.includes(id)) return state;
    let { frames = [], fps, ...rest } = state, left = [state.image, ...frames].filter(x => x !== id && x !== null);
    return { ...rest, image: left[0] ?? null, ...(left.length > 1 && { frames: left.slice(1), fps }) };
  }

  // Goes on to the next state of each selected rectangle that has several.
  _nextState() {
    let several = this.state.selected.filter(r => r.states?.length > 1);
    if (!several.length) return false;
    this._replace(new Map(several.map(r => [r, { ...r, state: (r.state + 1) % r.states.length }])));
    this._save();
    return true;
  }

  _setStates(rect, states, state = rect.state ?? 0) {
    let { states: _, state: __, ...plain } = rect;
    this._replace(new Map([[rect, states.length ? { ...plain, states, state: clamp(state, 0, states.length - 1) } : plain]]));
    this._save();
  }

  _lastId = 0;
  _lastImageId = 0;
  _drag = null; // the tile where a drag began
  _lastSpriteId = 0;
  _elements = new Map(); // by sprite id
  _sheets = new Map(); // by name, once loaded
  _camera = new Camera();
  _pan = null; // { x, y }, where the mouse was, while panning
  _carry = null; // { sprite, dx, dy }, while dragging one
  _keys = new Set(); // the arrow keys being held, as directions, last pressed last
  _walk = null; // { sprite, x, y, at, moving, goal }, while one walks. x and y have fractions
  _under = new Map(); // by layer id, its rectangles without the selected ones, once those have moved

  get _layer() {
    return this.state.layers.find(x => x.id === this.state.layer);
  }

  _newLayer(name, rects = []) {
    let layer = { id: ++this._lastId, name, visible: true, autotile: false, rects };
    this.state.layer = layer.id;
    return layer;
  }

  get _sprite() {
    return this.state.sprites.find(x => x.id === this.state.sprite);
  }

  // Moving doesn't go through rendering, so that it stays smooth.
  _showSprite(sprite) {
    let el = this._elements.get(sprite.id), sheet = this._sheets.get(sprite.sheet);
    if (!el || !sheet) return;
    el.style.left = sprite.x + 'px';
    el.style.top = sprite.y + 'px';
    el.style.zIndex = sprite.y; // on the same image, those further down are in front
    showCharacter(el.querySelector('[data-figure]'), sheet, sprite, this._walk?.sprite === sprite && this._walk.moving);
  }

  async _loadSheet(name) {
    if (!this._sheets.has(name)) this._sheets.set(name, await loadCharacter(name));
    return this._sheets.get(name);
  }

  _addSprite({ sheet, x, y, dir = 'down', height = HEIGHT, above = this.state.images[0]?.id ?? null }) {
    let sprite = { id: ++this._lastSpriteId, sheet, x, y, dir, height, above };
    this.state.sprites = [...this.state.sprites, sprite];
    this.state.sprite = sprite.id;
    this.state.placing = '';
    this._save();
    return sprite;
  }

  // What the camera keeps in view: about the middle of the selected character
  get _followed() {
    let sprite = this.state.tool === 'sprite' && this._sprite;
    return sprite && { x: sprite.x, y: sprite.y - Math.round(sprite.height / 3) };
  }

  _followSprite() {
    if (!this._followed) return;
    this._camera.follow(this._followed);
    if (!this._walk) this._settle();
  }

  // Finishes catching up with someone who isn't walking.
  _settle = () => {
    if (this.state.room && !this._walk && this._followed && this._camera.track(this._followed)) requestAnimationFrame(this._settle);
  };

  _roomPoint(ev) {
    let box = document.querySelector('[data-room]').getBoundingClientRect();
    return { x: Math.round((ev.clientX - box.left) / this.state.zoom), y: Math.round((ev.clientY - box.top) / this.state.zoom) };
  }

  _keepInRoom({ x, y }) {
    let { cols, rows } = this.state.room;
    return { x: clamp(x, 0, cols * TILE), y: clamp(y, 0, rows * TILE) };
  }

  // Selects the frontmost character under the mouse and picks it up, or places a new one.
  _pressSprite(ev) {
    let { x, y } = this._roomPoint(ev), { images, placing } = this.state;
    let front = [null, ...images.map(i => i.id)].flatMap(id => this.state.spritesOn(id).sort((a, b) => a.y - b.y)).reverse();
    let hit = front.find(s => {
      let sheet = this._sheets.get(s.sheet), f = sheet && frameOf(sheet, s);
      return f && Math.abs(x - s.x) < f.width / 4 && y > s.y + f.y && y < s.y + f.y + f.height; // about half the frame is empty
    });
    this._stopWalk();
    if (hit) {
      this.state.sprite = hit.id;
      this._carry = { sprite: hit, dx: hit.x - x, dy: hit.y - y };
    } else if (placing && this._inRoom(this._tileAt(ev))) this._addSprite({ sheet: placing, x, y });
    else this.state.sprite = 0;
  }

  _solidMap = null;
  _solidFor = []; // what it was made from

  _solids() {
    let { room, layers, solid } = this.state, shown = layers.filter(l => l.visible);
    let from = [solid, ...shown.flatMap(l => [l.rects, l.autotile])];
    if (this._solidMap && from.length === this._solidFor.length && from.every((x, i) => x === this._solidFor[i])) return this._solidMap;
    this._solidFor = from;
    return (this._solidMap = solidMap(room.cols * TILE, room.rows * TILE, ctx => {
      let over = color => (ctx.globalCompositeOperation = solid.includes(color) ? 'source-over' : 'destination-out');
      for (let layer of shown) {
        if (layer.autotile) for (let { color, d } of this.state.shapesOf(layer)) over(color), ctx.fill(new Path2D(d));
        for (let { x, y, w, h, color, states, state } of layer.rects) {
          let high = states?.[state].solid ?? null; // px. Above that, what's under it counts
          if (high === null && layer.autotile) continue;
          if (high === null) over(color), ctx.fillRect(x * TILE, y * TILE, w * TILE, h * TILE);
          else {
            if (layer.autotile) (ctx.globalCompositeOperation = 'destination-out'), ctx.fillRect(x * TILE, y * TILE, w * TILE, h * TILE);
            let tall = Math.min(high, h * TILE);
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillRect(x * TILE, (y + h) * TILE - tall, w * TILE, tall);
          }
        }
      }
    }));
  }

  // With a goal { legs: [[dir, px], ...], done }, walks those one after the other, each until something stops it.
  // Without one, walks the way of the last arrow key pressed that's still held, until there's none.
  _startWalk(sprite, goal) {
    if (this._walk) this._stopWalk();
    this._walk = { sprite, x: sprite.x, y: sprite.y, at: performance.now(), goal };
    if (sprite === this._sprite) this._followSprite();
    if (!goal) {
      this._walk.at -= 1000 / SPEED; // the first pixel at once, so that a tap moves it by one
      return this._step(performance.now());
    }
    this._walk.frame = requestAnimationFrame(this._step);
  }

  _step = now => {
    let walk = this._walk, { sprite, goal } = walk, leg = goal?.legs[0], dir = goal ? leg?.[0] : [...this._keys].at(-1);
    if (!dir) return this._stopWalk();
    let far = (SPEED * clamp(now - walk.at, 0, 50)) / 1000;
    walk.at = now;
    if (dir !== sprite.dir || !walk.dir) walk.side = walk.straight = 0;
    sprite.dir = walk.dir = dir;
    let { x, y } = walk, [ux, uy] = { down: [0, 1], right: [1, 0], up: [0, -1], left: [-1, 0] }[dir];
    slide(this._solids(), walk, sprite.height, ux, uy, leg ? Math.min(far, leg[1]) : far);
    Object.assign(walk, this._keepInRoom(walk));
    let ahead = (walk.x - x) * ux + (walk.y - y) * uy;
    let tiny = far < 0.1; // the first frame can come right away, which says nothing about being blocked
    if (!tiny) walk.moving = Math.hypot(walk.x - x, walk.y - y) > far / 20;
    if (leg && ((leg[1] -= ahead) < 0.01 || (!tiny && !walk.moving))) goal.legs.shift();
    sprite.x = Math.round(walk.x);
    sprite.y = Math.round(walk.y);
    this._showSprite(sprite);
    if (sprite === this._sprite && this._followed) this._camera.track(this._followed);
    walk.frame = requestAnimationFrame(this._step);
  };

  _lastWalk = null; // { sprite, at }, the undo group of walks without a pause between them

  _stopWalk() {
    let walk = this._walk;
    if (!walk) return;
    cancelAnimationFrame(walk.frame);
    this._walk = null;
    this._showSprite(walk.sprite);
    this._settle();
    if (this._lastWalk?.sprite !== walk.sprite || Date.now() - this._lastWalk.at > 1000) this._lastWalk = { sprite: walk.sprite };
    this._lastWalk.at = Date.now();
    this._save(this._lastWalk);
    d.update();
    walk.goal?.done();
  }

  _opening = null; // the last room asked for
  _ready = null; // once images from before are in IndexedDB
  _uris = []; // the open room's images' addresses, undone ones' too
  _ahead = new Map(); // by address, a promise of its Image
  _loaded = new Map(); // by address, its Image once loaded, so that states can switch without a blink

  // An image's file as an address that elements can show
  _withUri(image) {
    let uri = URL.createObjectURL(image.blob);
    this._uris.push(uri);
    this._ahead.set(uri, loadImage(uri).then(img => {
      if (this._ahead.has(uri)) this._loaded.set(uri, img); // unless the room was left meanwhile
      return img;
    }));
    this._ahead.get(uri).catch(() => {});
    return { ...image, uri };
  }

  // A saved room, as { room, layers, layer, images, ... }
  async _read(id) {
    await this._ready;
    let room = read(LIST, []).find(x => x.id === id), saved = read(roomKey(id));
    if (!room || !saved) {
      this.state.error = "That room isn't in this browser's storage any more.";
      return null;
    }
    let images = [];
    for (let x of saved.images || [{ id: 0, name: 'Image', visible: true }]) {
      let key = x.key ?? oldKey(id, x.id), old = localStorage.getItem(oldKey(id, x.id)), blob;
      try {
        blob = await getImage(key);
        blob ??= old ? await (await fetch(old)).blob() : null; // couldn't be moved
      } catch (err) {
        // Opening it without the image would save it that way.
        console.error(err);
        this.state.error = `"${room.name}" can't be opened now, because its images couldn't be read. Reload the page to try again.`;
        return null;
      }
      if (blob) images.push({ ...x, key, blob });
    }
    return { room, ...saved, images };
  }

  async _pack({ id }) {
    let saved = await this._read(id);
    return saved && packRoom({ ...saved, name: saved.room.name, cols: saved.room.cols, rows: saved.room.rows });
  }

  _saved = ''; // the open room as last saved
  _unsaved = false; // whether saving failed
  _byHarness = false; // whether an outside program is making changes (helpers/room-harness.js)

  // Every change goes through here, so this is also what makes the steps to undo. Changes in a row that have
  // the same group (any object) make a single step.
  _save(group) {
    if (!this.state.room) return;
    this._record(this._opGroup || group);
    this._store();
  }

  // Undo keeps copies of the room, from when it was opened. They share the rectangles and image data, which
  // never change in place, so they take little memory.
  _now = null; // a copy of the room as it is
  _undo = [];
  _redo = [];
  _group = null; // the last change's
  _opGroup = null; // while an outside program's operation runs, which is always one step
  _nudges = null; // { at }, the group of the moves being made

  _copy() {
    let { room, layers, layer, images, sprites, selected } = this.state;
    return {
      name: room.name, layers: layers.map(x => ({ ...x })), layer, images: images.map(x => ({ ...x })),
      sprites: sprites.map(x => ({ ...x })),
      solid: this.state.solid, effects: this.state.effects,
      selected, under: this._under, by: this._byHarness ? 'harness' : 'user',
    };
  }

  _record(group) {
    let same = (a, b) => a.length === b.length && a.every((x, i) => Object.keys(x).every(k => x[k] === b[i][k]));
    let was = this._now, now = this._copy();
    if (now.name === was.name && same(now.layers, was.layers) && same(now.images, was.images) && same(now.sprites, was.sprites) && now.solid === was.solid && now.effects === was.effects) return;
    if (!group || group !== this._group) {
      this._undo.push(was);
      if (this._undo.length > STEPS) this._undo.shift();
    }
    this._group = group;
    this._redo = [];
    this._now = now;
    this._showSteps();
  }

  _showSteps() {
    this.state.canUndo = this._undo.length > 0;
    this.state.canRedo = this._redo.length > 0;
  }

  // Puts the room back as it was in a copy.
  _restore(copy) {
    let { room, layers, images, sprites, tool } = this.state;
    // A deleted image's file is normally still there, but another tab can have swept it.
    let back = copy.images.filter(x => !images.some(y => y.id === x.id));
    for (let x of back) putImage(x.key, x.blob).catch(() => {
      this.state.error = `"${x.name}" couldn't be saved again, so it'll be gone once you leave this room.`;
      d.update();
    });
    // Keeps the objects there are, so that the page only redraws what differs.
    let into = (list, copies) => copies.map(x => Object.assign(list.find(y => y.id === x.id) || {}, x));
    room.name = copy.name;
    this.state.layers = into(layers, copy.layers);
    this.state.images = into(images, copy.images);
    this.state.sprites = into(sprites, copy.sprites);
    this.state.solid = copy.solid;
    this.state.effects = copy.effects;
    for (let x of this.state.sprites) this._showSprite(x);
    if (!copy.images.length) this.state.hideTiles = false;
    this.state.layer = copy.layer;
    if (!this._layer) this.state.layer = copy.layers.at(-1).id;
    this._now = copy;
    this._group = this._nudges = null;
    let selectable = tool === 'select';
    this.state.selected = selectable ? copy.selected : [];
    this._under = selectable ? copy.under : new Map();
    this._store();
    this._showSteps();
    return true;
  }

  // from and to are the two lists of copies.
  _travel(from, to) {
    if (!this.state.room || this._drag || this._carry) return false;
    this._stopWalk();
    this._save(); // a name being typed
    let copy = from.at(-1), now = this._now;
    if (!copy || !this._restore(copy)) return false;
    from.pop();
    to.push(now);
    this._showSteps();
    return true;
  }

  _store() {
    let { room, layers, layer, sprites, solid, effects } = this.state;
    let images = this.state.images.map(({ id, name, visible, key }) => ({ id, name, visible, key }));
    let { id, name, cols, rows } = room;
    let json = JSON.stringify({ layers, layer, images, sprites, solid, effects });
    if (json + name === this._saved) return;
    try {
      localStorage.setItem(roomKey(id), json);
      // Read again first, as another tab may have added rooms.
      let rooms = read(LIST, []), entry = { id, name, cols, rows };
      this._saveList(rooms.some(x => x.id === id) ? rooms.map(x => (x.id === id ? entry : x)) : [...rooms, entry]);
      emit('edit', { room: name, by: this._byHarness ? 'harness' : 'user' });
      this._saved = json + name;
      this._unsaved = false;
      this.state.error = '';
    } catch {
      this._unsaved = true;
      this.state.error = "Your last changes aren't saved: the browser's storage is full. Remove a room.";
    }
  }

  _saveList(rooms) {
    localStorage.setItem(LIST, JSON.stringify(rooms));
    this.state.rooms = rooms;
  }

  _open(room, { layers, layer, images = [], sprites = [], solid = [], effects = [] }) {
    for (let uri of this._uris.splice(0)) URL.revokeObjectURL(uri);
    this._ahead.clear();
    this._loaded.clear();
    images = images.map(x => this._withUri(x));
    layers = layers.map(x => ({ ...x, autotile: !!x.autotile })); // rooms from before it don't say
    Object.assign(this.state, { room, layers, layer, images, sprites, solid, effects, sprite: 0, placing: '', hideTiles: false, menu: '', error: '' });
    this._select([]);
    this._lastId = Math.max(...layers.map(x => x.id));
    this._lastImageId = Math.max(0, ...images.map(x => x.id));
    this._lastSpriteId = Math.max(0, ...sprites.map(x => x.id));
    this._elements.clear();
    if (this.state.tool === 'sprite') this.actions.pickTool('sprite');
    this._saved = '';
    this._unsaved = false;
    this._undo = [];
    this._redo = [];
    this._group = null;
    this._now = this._copy();
    this._showSteps();
  }

  _tileAt(ev) {
    let box = document.querySelector('[data-room]').getBoundingClientRect(), tile = TILE * this.state.zoom;
    return { x: Math.floor((ev.clientX - box.left) / tile), y: Math.floor((ev.clientY - box.top) / tile) };
  }

  _inRoom({ x, y }) {
    let { cols, rows } = this.state.room;
    return x >= 0 && y >= 0 && x < cols && y < rows;
  }

  // What a drag covers so far. Outside the room, it stops at the edge.
  _dragArea(ev) {
    let { cols, rows } = this.state.room;
    let { x, y } = this._tileAt(ev);
    return span(this._drag, { x: clamp(x, 0, cols - 1), y: clamp(y, 0, rows - 1) });
  }

  // Set straight on the element, as it follows every mouse move. Without an area, the tile cursor hides.
  _showCursor(area) {
    let el = document.querySelector('[data-cursor]');
    if (!el) return;
    el.style.visibility = area ? 'visible' : 'hidden';
    if (!area) return;
    el.style.left = area.x * TILE + 'px';
    el.style.top = area.y * TILE + 'px';
    el.style.width = area.w * TILE + 'px';
    el.style.height = area.h * TILE + 'px';
    el.style.opacity = this._inRoom(area) ? 1 : 0.4;
  }

  _select(rects) {
    this.state.selected = rects;
    this._under = new Map();
    this._nudges = null;
    if (this._now) Object.assign(this._now, { selected: rects, under: this._under }); // to select them again on undo
  }

  // Selects the frontmost rectangle under the mouse, and its layer. With Shift, adds it to the selection or takes it out.
  _selectAt(ev) {
    document.activeElement?.blur(); // so that the keys are for the selection
    let box = document.querySelector('[data-room]').getBoundingClientRect(), tile = TILE * this.state.zoom;
    let x = (ev.clientX - box.left) / tile, y = (ev.clientY - box.top) / tile;
    let { selected, layers } = this.state;
    for (let layer of layers.filter(l => l.visible).toReversed()) {
      let rect = layer.rects.find(r => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
      if (!rect) continue;
      this.state.layer = layer.id;
      if (!ev.shiftKey) this._select([rect]);
      else this._select(selected.includes(rect) ? selected.filter(r => r !== rect) : [...selected, rect]);
      return;
    }
    if (!ev.shiftKey) this._select([]);
  }

  // Takes the selected rectangles off a layer, and returns what's left.
  _lift(layer) {
    if (!this._under.has(layer.id)) {
      let { selected, room } = this.state;
      let rest = layer.rects.filter(r => !selected.includes(r));
      for (let gap of layer.rects.filter(r => selected.includes(r))) rest = closeGap(rest, gap, room.cols, room.rows);
      this._under.set(layer.id, rest);
    }
    return this._under.get(layer.id);
  }

  get _selectedLayers() {
    return this.state.layers.filter(l => l.rects.some(r => this.state.selected.includes(r)));
  }

  // While they stay selected, they cut into what was there to begin with, so passing over things doesn't eat them.
  _nudge(dx, dy) {
    let { selected, room } = this.state;
    // They move together, until the first one meets the room's edge.
    dx = clamp(dx / TILE, -Math.min(...selected.map(r => r.x)), Math.min(...selected.map(r => room.cols - r.x - r.w)));
    dy = clamp(dy / TILE, -Math.min(...selected.map(r => r.y)), Math.min(...selected.map(r => room.rows - r.y - r.h)));
    if (!dx && !dy) return;
    let moved = new Map(selected.map(r => [r, { ...r, x: r.x + dx, y: r.y + dy }]));
    for (let layer of this._selectedLayers) {
      let here = layer.rects.filter(r => moved.has(r)).map(r => moved.get(r));
      layer.rects = [...here.reduce(cut, this._lift(layer)), ...here];
    }
    this.state.selected = [...moved.values()];
    // Moves without a pause between them are undone together.
    if (!this._nudges || Date.now() - this._nudges.at > 1000) this._nudges = {};
    this._nudges.at = Date.now();
    this._save(this._nudges);
  }

  // The visible layers' tiles as a PNG, at 32 px a tile, without the image under them.
  // Where there are no tiles, it's transparent.
  async _tilesCanvas() {
    let { room, layers } = this.state;
    let canvas = document.createElement('canvas');
    canvas.width = room.cols * TILE;
    canvas.height = room.rows * TILE;
    await colorsReady();
    let ctx = canvas.getContext('2d');
    for (let layer of layers.filter(l => l.visible)) {
      if (layer.autotile) {
        for (let { color, d } of this.state.shapesOf(layer)) {
          ctx.fillStyle = cssColor(color);
          ctx.fill(new Path2D(d));
        }
        continue;
      }
      for (let { x, y, w, h, color } of layer.rects) {
        ctx.fillStyle = cssColor(color);
        ctx.fillRect(x * TILE, y * TILE, w * TILE, h * TILE);
      }
    }
    return canvas;
  }

  // The parts of the visible images under the selected rectangles as one PNG, in their places, with
  // everything else transparent. It has the images' own size, or the largest one's if they differ.
  async _cutoutCanvas() {
    let { room, selected } = this.state;
    let stack = await this._stack(), shown = stack.map(x => x.img);
    if (!shown.length || !selected.length) return null;
    let largest = shown.reduce((a, b) => (b.naturalWidth * b.naturalHeight > a.naturalWidth * a.naturalHeight ? b : a));
    let canvas = document.createElement('canvas');
    canvas.width = largest.naturalWidth;
    canvas.height = largest.naturalHeight;
    // Images cover the room, centered (object-cover). This finds where a room's position is on the PNG, to the
    // nearest whole pixel, so edges are sharp and rectangles that touch still do.
    let cover = (width, height) => Math.max((room.cols * TILE) / width, (room.rows * TILE) / height);
    let scale = cover(canvas.width, canvas.height);
    let onImage = (tiles, roomTiles, size) => Math.round(((tiles - roomTiles / 2) * TILE) / scale + size / 2);
    let ctx = canvas.getContext('2d');
    let trace = ({ x, y, w, h }) => {
      let left = onImage(x, room.cols, canvas.width), right = onImage(x + w, room.cols, canvas.width);
      let top = onImage(y, room.rows, canvas.height), bottom = onImage(y + h, room.rows, canvas.height);
      ctx.rect(left, top, right - left, bottom - top);
    };
    ctx.beginPath();
    selected.forEach(trace);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    for (let { img, rect } of stack) {
      ctx.save();
      if (rect) ctx.beginPath(), trace(rect), ctx.clip();
      let by = cover(img.naturalWidth, img.naturalHeight) / scale;
      let width = img.naturalWidth * by, height = img.naturalHeight * by;
      ctx.drawImage(img, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      ctx.restore();
    }
    return canvas;
  }

  // The pictures that show, bottom to top, without characters: { img, rect }, with a rect if only that part does.
  async _stack() {
    let { images, partsOn, shows } = this.state;
    let list = [null, ...images].flatMap(i => [...(i && shows(i) ? [{ image: i }] : []), ...partsOn(i?.id ?? null)]);
    return Promise.all(list.map(async ({ image, rect }) => ({ img: await loadImage(image.uri), rect })));
  }

  // Characters whose feet are further down than this are in front.
  _depth = ({ rect, front }) => (front ? Math.round((rect.y + rect.h) * TILE) : 0);

  // Which picture a part shows at a time in seconds
  _frameAt = ({ frames, fps }, t) => Math.floor(t * fps) % frames.length;

  // The effects that show now, the same list while nothing changes
  _shownEffects() {
    let { effects, layers } = this.state;
    if (!effects.some(e => e.when)) return effects;
    let on = effects.map(e => !e.when || layers.some(l => l.rects.some(r => r.states?.[r.state].name === e.when))), key = on.join();
    if (this._lit?.effects !== effects || this._lit.key !== key) this._lit = { effects, key, shown: effects.filter((e, i) => on[i]) };
    return this._lit.shown;
  }

  _moving = new Set(); // { el, show } for each part with frames on the page
  _ambience = null; // the canvas that effects are drawn on
  _motion = 0; // the running loop's

  // Plays frames and effects while a room is open. The browser pauses it in tabs that don't show.
  _animate() {
    cancelAnimationFrame(this._motion);
    let still = matchMedia('(prefers-reduced-motion: reduce)'), last = -1, drawn;
    let step = now => {
      if (!this.state.room) return;
      this._motion = requestAnimationFrame(step);
      let t = still.matches ? 0 : now / 1000, tick = Math.floor(t * 15), effects = this._shownEffects();
      for (let x of this._moving) if (x.el.isConnected) x.show(t); else this._moving.delete(x);
      if (!this._ambience || (tick === last && drawn === effects)) return;
      if (effects.length || drawn?.length) drawAmbience(this._ambience, effects, t);
      last = tick;
      drawn = effects;
    };
    this._motion = requestAnimationFrame(step);
  }

  // The room as it looks on the page, at a time in seconds for what moves.
  async _pictureCanvas(t = 0) {
    let { images, sprites, hideTiles, partsOn, spritesOn, shows, pictured } = this.state;
    let loaded = new Map();
    for (let x of images) loaded.set(x, await loadImage(x.uri));
    for (let x of sprites) await this._loadSheet(x.sheet);
    let tiles = await this._tilesCanvas();
    let canvas = document.createElement('canvas');
    canvas.width = tiles.width;
    canvas.height = tiles.height;
    let ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let picture = (image, rect) => {
      let img = loaded.get(image), by = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
      let width = img.naturalWidth * by, height = img.naturalHeight * by;
      ctx.save();
      if (rect) {
        ctx.beginPath();
        ctx.rect(rect.x * TILE, rect.y * TILE, rect.w * TILE, rect.h * TILE);
        ctx.clip();
      }
      ctx.drawImage(img, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      ctx.restore();
    };
    let person = x => {
      let { img } = this._sheets.get(x.sheet), f = frameOf(this._sheets.get(x.sheet), x), by = 1 / f.scale;
      ctx.drawImage(img, -f.offsetX(f.still) * by, -f.offsetY * by, f.width * by, f.height * by, x.x + f.x, x.y + f.y, f.width, f.height);
    };
    for (let image of [null, ...images]) {
      let on = image?.id ?? null;
      if (image && shows(image)) picture(image);
      let things = [
        ...partsOn(on).map(p => ({ at: this._depth(p), draw: () => picture(p.frames[this._frameAt(p, t)], p.rect) })),
        ...spritesOn(on).map(s => ({ at: s.y, draw: () => person(s) })),
      ];
      for (let x of things.sort((a, b) => a.at - b.at)) x.draw();
    }
    let effects = this._shownEffects();
    if (effects.length) {
      let over = Object.assign(document.createElement('canvas'), { width: canvas.width * SCALE, height: canvas.height * SCALE });
      drawAmbience(over, effects, t);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(over, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    if (pictured()) ctx.globalAlpha = 0.4;
    if (!hideTiles) ctx.drawImage(tiles, 0, 0);
    return canvas;
  }

  // The visible layers' tiles as JSON that explains itself, to paste into a prompt.
  async _json() {
    let { room, layers } = this.state;
    let shown = layers.filter(l => l.visible).map(l => ({ name: l.name, autotile: l.autotile, ...tidy(l.rects, room.cols, room.rows) }));
    let colors = new Set(shown.flatMap(l => [l.fill, ...l.rects.map(r => r.color)]).filter(Boolean));
    let inPixels = ({ x, y, w, h, color }) => ({ x: x * TILE, y: y * TILE, w: w * TILE, h: h * TILE, color });
    let line = value => JSON.stringify(value);
    let list = (items, indent) => (items.length ? `[\n${items.map(x => indent + '  ' + x).join(',\n')}\n${indent}]` : '[]');
    await colorsReady();
    return `{
  "about": "Top-down map. x, y, w and h are in pixels; x: 0, y: 0 is the top-left corner, x grows to the right and y grows down. Layers go from bottom to top. A layer's fill covers the whole map, under its rects. Characters can't walk where the topmost color is one of solidColors.${shown.some(l => l.autotile) ? ' In layers with autotile, rects of the same color that touch, even at a corner, are one shape with rounded corners, set in a little from the edges of its rects.' : ''}",
  "name": ${line(room.name)},
  "width": ${room.cols * TILE},
  "height": ${room.rows * TILE},
  "tileSizeInPixels": ${TILE},
  "colors": ${line(Object.fromEntries([...colors].map(c => [c, hexColor(c)])))},
  "solidColors": ${line([...colors].filter(c => this.state.solid.includes(c)))},
  "layers": ${list(shown.map(l => `{ "name": ${line(l.name)}, ${l.autotile ? '"autotile": true, ' : ''}"fill": ${line(l.fill)}, "rects": ${list(l.rects.map(x => line(inPixels(x))), '    ')} }`), '  ')}
}`;
  }

  async _download(canvas, name) {
    let blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      this.state.error = "The PNG couldn't be made.";
      return;
    }
    this._saveFile(blob, name, '.png');
  }

  _saveFile(blob, name, ext) {
    let link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = (fileName(name) || 'room') + ext;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  _hover(ev) {
    if (this.state.tool !== 'draw') return;
    let onStage = !this.state.hideTiles && ev.target.closest?.('[data-stage]');
    this._showCursor(onStage && { ...this._tileAt(ev), w: 1, h: 1 });
  }

  // Without a color, erases.
  _draw(area, color, layer = this._layer) {
    layer.rects = cut(layer.rects, area);
    if (color) layer.rects.push({ ...area, color });
    layer.visible = true; // drawing on a hidden layer shows it
    this._save();
  }

  _deleteSelected() {
    for (let layer of this._selectedLayers) layer.rects = this._lift(layer);
    this._save();
    this._select([]); // after saving, so that undo selects them again
  }

  _endDrag() {
    this._drag = null;
    this.state.erasing = false;
    d.update();
  }

  _onPointerDown = ev => {
    if (this.state.menu && !ev.target.closest?.('.menu')) {
      this.state.menu = '';
      d.update();
      return;
    }
    if (this.state.room && !this._drag && !this._carry && ev.button === 0 && (ev.ctrlKey || ev.metaKey) && ev.target.closest?.('[data-stage]')) {
      document.activeElement?.blur();
      this._pan = { x: ev.clientX, y: ev.clientY };
      this._showCursor(null);
      document.querySelector('[data-stage]').style.cursor = 'grabbing';
      return;
    }
    if (this.state.room && this.state.tool === 'sprite') {
      if (ev.button === 0 && ev.target.closest?.('[data-stage]')) {
        document.activeElement?.blur(); // so that the arrow keys walk
        this._pressSprite(ev);
        d.update();
      }
      return;
    }
    if (!this.state.room || this._drag || ![0, 2].includes(ev.button) || !ev.target.closest?.('[data-stage]')) return;
    if (this.state.tool === 'select') {
      if (ev.button === 0) this._selectAt(ev);
      d.update();
      return;
    }
    let tile = this._tileAt(ev);
    if (this.state.hideTiles || !this._inRoom(tile)) return;
    this._drag = tile;
    this.state.erasing = ev.button === 2;
    this._showCursor(this._dragArea(ev));
    d.update();
  };

  _onPointerMove = ev => {
    if (!this.state.room) return;
    if (this._pan) {
      this._camera.pan(ev.clientX - this._pan.x, ev.clientY - this._pan.y);
      this._pan = { x: ev.clientX, y: ev.clientY };
      return;
    }
    if (this._carry) {
      let { sprite, dx, dy } = this._carry, { x, y } = this._roomPoint(ev);
      Object.assign(sprite, this._keepInRoom({ x: x + dx, y: y + dy }));
      this._showSprite(sprite);
      return;
    }
    if (this._drag) this._showCursor(this._dragArea(ev));
    else this._hover(ev);
  };

  _putDown() {
    this._carry = null;
    this._save();
    d.update();
  }

  _endPan() {
    this._pan = null;
    let stage = document.querySelector('[data-stage]');
    if (stage) stage.style.cursor = '';
  }

  _onPointerUp = ev => {
    if (this._pan && ev.button === 0) return this._endPan();
    if (this._carry && ev.button === 0) return this._putDown();
    if (!this._drag || ev.button !== (this.state.erasing ? 2 : 0)) return;
    this._draw(this._dragArea(ev), this.state.erasing ? null : this.state.color);
    this._endDrag();
    this._hover(ev);
  };

  _onPointerCancel = () => {
    if (this._pan) this._endPan();
    if (this._carry) this._putDown();
    if (this._drag) this._endDrag();
    this._showCursor(null);
  };

  _onPointerOut = ev => {
    if (!ev.relatedTarget && !this._drag) this._showCursor(null); // left the window
  };

  _onKeyDown = ev => {
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && this.state.room && !ev.target.closest?.('input')) {
      let key = ev.key.toLowerCase(), undo = key === 'z' && !ev.shiftKey;
      if (undo || key === 'z' || (key === 'y' && !ev.shiftKey)) {
        ev.preventDefault();
        if (undo) this.actions.undo();
        else this.actions.redo();
        d.update();
        return;
      }
    }
    if (this.state.tool === 'sprite' && this._sprite && !this._carry && !ev.target.closest?.('input') && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      if (ARROWS[ev.key]) {
        ev.preventDefault(); // arrows would scroll
        if (!ev.repeat) {
          this._keys.delete(ARROWS[ev.key]);
          this._keys.add(ARROWS[ev.key]);
          if (this._walk) this._followSprite(); // again, if it was panned away
        }
        if (!this._walk) this._startWalk(this._sprite);
        return;
      }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault();
        this.actions.removeSprite();
        d.update();
        return;
      }
    }
    if (ev.key === 'Enter' && !ev.repeat && !ev.target.closest?.('input, button, select') && !ev.ctrlKey && !ev.altKey && !ev.metaKey && this._nextState()) {
      ev.preventDefault();
      d.update();
      return;
    }
    if (this.state.selected.length && !ev.target.closest?.('input, select') && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      let step = ev.shiftKey ? TILE : 1;
      let move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
      if (move || ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault(); // arrows would scroll
        if (move) {
          this._nudge(...move);
        } else {
          this._deleteSelected();
        }
        d.update();
        return;
      }
    }
    if (ev.key !== 'Escape') return;
    this.state.menu = '';
    this.state.placing = '';
    this.state.sprite = 0;
    this._stopWalk();
    this._select([]);
    if (this._drag) this._showCursor(null);
    this._endDrag();
  };

  _onKeyUp = ev => {
    this._keys.delete(ARROWS[ev.key]);
  };

  // The window won't hear of the keys being released.
  _onBlur = ev => {
    if (ev.target !== window) return;
    this._keys.clear();
    if (this._walk && !this._walk.goal) this._stopWalk();
  };

  _onResize = () => {
    if (this.state.room) this._camera.resized();
  };

  _onPageHide = () => this._save(); // a name being typed

  _listeners = {
    pointerdown: this._onPointerDown,
    pointermove: this._onPointerMove,
    pointerup: this._onPointerUp,
    pointercancel: this._onPointerCancel,
    pointerout: this._onPointerOut,
    keydown: this._onKeyDown,
    keyup: this._onKeyUp,
    blur: this._onBlur,
    pagehide: this._onPageHide,
    resize: this._onResize,
  };

  actions = {
    init: () => {
      for (let [type, fn] of Object.entries(this._listeners)) window.addEventListener(type, fn);
      this._ready ||= moveImages(OLD_KEYS);
      startBridge(harness(this));
    },

    destroy: () => {
      for (let [type, fn] of Object.entries(this._listeners)) window.removeEventListener(type, fn);
      stopBridge();
      this._drag = this._carry = null;
      this._stopWalk();
      this._save();
    },

    create: () => {
      let size = n => clamp(Math.round(Number(n)) || 1, 1, MAX);
      let cols = size(this.state.setup.cols), rows = size(this.state.setup.rows);
      let id = newId();
      let name = this.state.setup.name.trim() || `Room ${this.state.rooms.length + 1}`;
      let ground = { id: 1, name: 'Ground', visible: true, autotile: false, rects: [{ x: 0, y: 0, w: cols, h: rows, color: 'green-500' }] };
      this._open({ id, name, cols, rows }, { layers: [ground], layer: ground.id });
      this.state.setup.name = '';
      this._save();
    },

    openRoom: async ({ id }) => {
      let opening = (this._opening = {}), saved = await this._read(id);
      if (!saved || opening !== this._opening || this.state.room) return; // another was picked meanwhile
      this._open(saved.room, saved);
      sweep(id).catch(console.error);
    },

    exportRoom: async room => {
      let blob = await this._pack(room);
      if (blob) this._saveFile(blob, room.name, '.zip');
    },

    // Adds the room in a ZIP file that exportRoom made, and opens it. Never replaces another.
    importRoom: async file => {
      if (!file || this.state.importing) return;
      this.state.importing = true;
      this.state.error = '';
      let id = newId(), notes, images = [];
      try {
        let { name, cols, rows, images: files, ...saved } = await unpackRoom(file, this.state.palette.flatMap(hue => hue.colors));
        notes = saved.notes;
        for (let { file, ...image } of files) {
          let key = newKey(id), stored = await storeBest(key, file).catch(() => notes.push(`"${image.name}" couldn't be read as an image.`) && 0);
          if (stored === 0) continue;
          if (!stored) notes.push(noRoomFor(image.name));
          else images.push({ ...image, key, blob: stored.blob });
          if (stored && !stored.exact) notes.push(onlyACopyOf(image.name));
        }
        if (this.state.room) throw new Error('another room was opened meanwhile');
        let names = read(LIST, []).map(x => x.name), free = name;
        for (let n = 2; names.includes(free); n++) free = `${name} (${n})`;
        this._open({ id, name: free, cols, rows }, { ...saved, images });
        this._save();
        if (this._unsaved) {
          this.state.room = null; // before anyone draws on it
          throw new Error("the browser's storage is full. Delete a room first");
        }
        this.state.error = notes.join(' ');
      } catch (err) {
        forget(id).catch(console.error);
        this.state.error = `"${file.name}" couldn't be imported: ${err.message}.`;
      } finally {
        this.state.importing = false;
      }
    },

    closeRoom: sure => {
      this._stopWalk();
      this._save();
      if (this._unsaved && !sure && !confirm("Your last changes aren't saved, and will be lost. Leave this room?")) return;
      this._showCursor(null);
      this._select([]);
      sweep(this.state.room.id).catch(console.error);
      Object.assign(this.state, { room: null, images: [], sprites: [], sprite: 0, menu: '', error: '', rooms: read(LIST, []) });
    },

    removeRoom: (room, sure) => {
      if (!sure && !confirm(`Delete "${room.name}"? This can't be undone.`)) return;
      forget(room.id).catch(console.error);
      this._saveList(read(LIST, []).filter(x => x.id !== room.id));
    },

    save: () => this._save(),

    undo: () => this._travel(this._undo, this._redo),
    redo: () => this._travel(this._redo, this._undo),

    // Adds image files on top of the other images.
    addImages: async files => {
      let { room } = this.state, errors = [], group = {};
      for (let file of files) {
        let id = ++this._lastImageId, key = newKey(room.id), stored = null;
        try {
          stored = await storeBest(key, file);
        } catch {
          errors.push(`"${file.name}" couldn't be read as an image.`);
          continue;
        }
        if (this.state.room !== room) { // left meanwhile
          deleteImage(key).catch(console.error);
          return;
        }
        if (!stored) {
          errors.push(noRoomFor(file.name));
          continue;
        }
        if (!stored.exact) errors.push(onlyACopyOf(file.name));
        let name = file.name.replace(/\.[^.]+$/, '');
        this.state.images = [...this.state.images, this._withUri({ id, name, visible: true, key, blob: stored.blob })];
        this._save(group);
      }
      if (errors.length) this.state.error = errors.join(' ');
    },

    toggleImage: image => {
      image.visible = !image.visible;
      this._save();
    },

    // by: 1 brings it forward, -1 sends it back.
    moveImage: (image, by) => {
      this.state.images = moved(this.state.images, image, by);
      this._save();
    },

    removeImage: (image, sure) => {
      if (!sure && !confirm(`Delete the image "${image.name}" from this room?`)) return;
      let { images } = this.state, i = images.indexOf(image);
      this.state.images = images.filter(x => x !== image);
      let without = r => ({ ...r, states: r.states.map(s => this._without(s, image.id)) });
      this._replace(new Map(this.state.layers.flatMap(l => l.rects).filter(r => r.states?.some(s => this._without(s, image.id) !== s)).map(r => [r, without(r)])));
      // Its characters go on the one under it.
      for (let x of this.state.spritesOn(null)) if (x.above === image.id) x.above = (images[i - 1] || images[i + 1])?.id ?? null;
      if (!this.state.images.length) this.state.hideTiles = false;
      this._save();
    },

    // Shows the part of an image that a state does, in place on an element with a canvas.
    mountPart: (el, part) => {
      let { rect: { x, y, w, h }, frames } = part, { cols, rows } = this.state.room, canvas = el.querySelector('canvas');
      Object.assign(el.style, { left: x * TILE + 'px', top: y * TILE + 'px', width: w * TILE + 'px', height: h * TILE + 'px', zIndex: this._depth(part) });
      let draw = img => {
        // The image covers the room, centered, as object-cover does. The canvas has as many pixels as that part of it.
        let by = Math.max((cols * TILE) / img.naturalWidth, (rows * TILE) / img.naturalHeight);
        let left = (img.naturalWidth - (cols * TILE) / by) / 2 + (x * TILE) / by, top = (img.naturalHeight - (rows * TILE) / by) / 2 + (y * TILE) / by;
        // Whole pixels, so none are blended: it can reach a bit past the rectangle, where the element cuts it off.
        let x1 = Math.floor(left), y1 = Math.floor(top);
        canvas.width = Math.ceil(left + (w * TILE) / by) - x1;
        canvas.height = Math.ceil(top + (h * TILE) / by) - y1;
        canvas.getContext('2d').drawImage(img, -x1, -y1);
        Object.assign(canvas.style, { left: (x1 - left) * by + 'px', top: (y1 - top) * by + 'px', width: canvas.width * by + 'px', height: canvas.height * by + 'px' });
      };
      let shown = -1;
      let show = t => {
        let i = this._frameAt(part, t), { uri } = frames[i], img = this._loaded.get(uri);
        if (i === shown) return;
        if (img) draw(img);
        else if (shown >= 0) return; // until it's loaded, the one before stays
        else this._ahead.get(uri)?.then(draw, () => {});
        shown = i;
      };
      show(0);
      if (frames.length > 1) this._moving.add({ el, show });
    },

    mountAmbience: el => {
      let { cols, rows } = this.state.room;
      Object.assign(el, { width: cols * TILE * SCALE, height: rows * TILE * SCALE });
      this._ambience = el;
      this._animate();
    },

    // The rest are for the states of the selected rectangle.
    nextState: () => this._nextState(),

    addState: () => {
      let rect = this.state.stateful, states = rect.states || [];
      this._setStates(rect, [...states, { name: `State ${states.length + 1}`, image: null, solid: null }], states.length);
    },

    pickState: state => this._setStates(this.state.stateful, this.state.stateful.states, this.state.stateful.states.indexOf(state)),

    // values: { name, image, solid }
    setState: (state, values) => {
      let { states } = this.state.stateful;
      this._setStates(this.state.stateful, states.map(s => (s === state ? { ...s, ...values } : s)));
    },

    removeState: state => {
      let rect = this.state.stateful, i = rect.states.indexOf(state);
      this._setStates(rect, rect.states.filter(s => s !== state), rect.state - (i < rect.state ? 1 : 0));
    },

    pickTool: tool => {
      this._select([]);
      this._showCursor(null);
      this._stopWalk();
      this.state.tool = tool;
      let { sprites, sheets } = this.state;
      this.state.placing = tool === 'sprite' && !sprites.length ? sheets[0] : '';
      if (tool === 'sprite' && !this._sprite) this.state.sprite = sprites[0]?.id || 0;
    },

    mountSprite: async (el, sprite) => {
      this._elements.set(sprite.id, el);
      await this._loadSheet(sprite.sheet);
      this._showSprite(sprite);
    },

    mountSheet: async (el, name) => {
      showCharacter(el, await this._loadSheet(name), { height: HEIGHT, dir: 'down' }, false);
    },

    pickSheet: name => {
      this.state.placing = this.state.placing === name ? '' : name;
      this.state.sprite = 0;
    },

    // values: { above, height, ... }
    setSprite: (values, sprite = this._sprite) => {
      this._stopWalk();
      Object.assign(sprite, values);
      this._showSprite(sprite);
      this._save();
    },

    removeSprite: (sprite = this._sprite) => {
      this._stopWalk();
      this.state.sprites = this.state.sprites.filter(x => x !== sprite);
      if (this.state.sprite === sprite.id) this.state.sprite = 0;
      this._save();
    },

    toggleTiles: () => {
      if (this.state.selected.length) document.activeElement?.blur(); // so that Enter goes on to their next state, not here
      this.state.hideTiles = !this.state.hideTiles;
    },

    exportPng: async () => this._download(await this._tilesCanvas(), this.state.room.name),

    exportCutout: async () => {
      let canvas = await this._cutoutCanvas();
      if (canvas) await this._download(canvas, this.state.room.name + ' cutout');
    },

    copyJson: async () => {
      let json = await this._json();
      try {
        await navigator.clipboard.writeText(json);
      } catch {
        this.state.error = "The browser didn't allow copying to the clipboard.";
        return;
      }
      this.state.error = '';
      this.state.copied = true;
      clearTimeout(this._copiedTimer);
      this._copiedTimer = setTimeout(() => {
        this.state.copied = false;
        d.update();
      }, 1500);
    },

    dismissError: () => {
      this.state.error = '';
    },

    toggleZoom: () => {
      this.state.zoom = this.state.zoom === 1 ? 2 : 1;
      this._showCursor(null);
      this._camera.zoom(this.state.zoom, this._followed);
    },

    mountRoom: async () => {
      let { room, zoom } = this.state;
      this._camera.layout({ x: room.cols * TILE, y: room.rows * TILE }, zoom);
      // The stage only scrolls once Tailwind has built its classes, which it starts after this.
      await new Promise(resolve => setTimeout(resolve));
      await window.wfTailwindIdle?.();
      if (this.state.room !== room) return;
      this._camera.center();
      if (this._followed) this._camera.follow(this._followed, true);
    },

    toggleMenu: name => {
      this.state.menu = this.state.menu === name ? '' : name;
    },

    pickColor: color => {
      this.state.color = color;
      this.state.menu = '';
    },

    // Whether characters can walk on it
    toggleSolid: color => {
      let { solid } = this.state;
      this.state.solid = solid.includes(color) ? solid.filter(x => x !== color) : [...solid, color];
      this._save();
    },

    addLayer: () => {
      this._select([]);
      let layer = this._newLayer(`Layer ${this._lastId + 1}`);
      this.state.layers = [...this.state.layers, layer];
      this._save();
    },

    // Moves the selected rectangles into a new layer, right above the one they're on (the highest, if several).
    // What they covered comes back, or the gap closes, as when they're moved away.
    selectionToLayer: () => {
      let { selected } = this.state, sources = this._selectedLayers;
      if (!sources.length) return;
      let rects = [];
      for (let source of sources) {
        // From different layers they can overlap, so the higher ones cut into the lower ones.
        let here = source.rects.filter(r => selected.includes(r));
        rects = [...here.reduce(cut, rects), ...here];
        source.rects = this._lift(source);
      }
      let layer = this._newLayer(`Layer ${this._lastId + 1}`, rects);
      this.state.layers = this.state.layers.toSpliced(this.state.layers.indexOf(sources.at(-1)) + 1, 0, layer);
      layer.autotile = sources.at(-1).autotile;
      this._save();
      this._select(layer.rects);
    },

    selectLayer: id => {
      if (id !== this.state.layer) this._select([]);
      this.state.layer = id;
    },

    toggleLayer: layer => {
      this._select([]);
      layer.visible = !layer.visible;
      this._save();
    },

    toggleAutotile: (layer = this._layer) => {
      layer.autotile = !layer.autotile;
      this._save();
    },

    // by: 1 brings it forward, -1 sends it back.
    moveLayer: (layer, by) => {
      this.state.layers = moved(this.state.layers, layer, by);
      this._save();
    },

    removeLayer: (layer, sure) => {
      let { layers } = this.state;
      if (layers.length < 2 || (layer.rects.length && !sure && !confirm(`Delete "${layer.name}" and its tiles?`))) return;
      this._select([]);
      let i = layers.indexOf(layer);
      this.state.layers = layers.filter(x => x !== layer);
      if (this.state.layer === layer.id) this.state.layer = this.state.layers[Math.max(0, i - 1)].id;
      this._save();
    },
  };
}
