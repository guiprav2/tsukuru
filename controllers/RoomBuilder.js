import { autotile } from '../helpers/autotile.js';
import { slide, solidMap } from '../helpers/collision.js';
import { emit, startBridge, stopBridge } from '../helpers/bridge.js';
import { HEIGHT, SHEETS, frameOf, loadCharacter, showCharacter } from '../helpers/characters.js';
import { harness } from '../helpers/room-harness.js';

let TILE = 32; // px
let MAX = 100; // tiles per side
let STEPS = 200; // to undo
let SPEED = 80; // px a second, for walking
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

// Rooms live in localStorage: a list of { id, name, cols, rows }, and for each room its layers and
// images. The images' data URIs are under keys of their own, so that drawing doesn't rewrite them.
let LIST = 'tsukuru.rooms';
let roomKey = id => `tsukuru.room.${id}`;
// Image 0 is from when rooms had a single one.
let imageKey = (id, imageId) => `tsukuru.room.${id}.image` + (imageId ? `.${imageId}` : '');

let read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};

let SPARE = 200_000; // characters to leave free for drawing, of the 5 million or so browsers give a site
let SMALL_SIDE = 1600; // px

async function loadImage(uri) {
  let img = new Image();
  img.src = uri;
  await img.decode();
  return img;
}

// Reads an image file, and gives data URIs of it to try storing, best first: `exact` ones have every pixel
// as it was, and the last ones are compressed.
async function* imageVersions(file) {
  let uri = await new Promise((resolve, reject) => {
    let reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  let img = await loadImage(uri);
  let redraw = (scale, quality) => {
    let canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    let webp = canvas.toDataURL('image/webp', quality);
    // Browsers that can't write WebP answer with a PNG.
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
  };

  yield { uri, exact: true };
  yield { uri: redraw(1, 0.9), exact: false };
  yield { uri: redraw(Math.min(1, SMALL_SIDE / Math.max(img.naturalWidth, img.naturalHeight)), 0.8), exact: false };
}

// Stores an image if it fits with room to spare. If not, what was there stays.
function storeImage(key, uri) {
  let old = localStorage.getItem(key), spare = key + '.spare';
  try {
    localStorage.setItem(key, uri);
    localStorage.setItem(spare, ' '.repeat(SPARE));
    return true;
  } catch {
    if (old === null) localStorage.removeItem(key);
    else localStorage.setItem(key, old);
    return false;
  } finally {
    localStorage.removeItem(spare);
  }
}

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
    images: [], // under the tiles, bottom to top: { id, name, visible, uri }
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
    sheets: SHEETS,
    placing: '', // the sheet that the next click in the room places
    spritesOn: image => {
      let { sprites, images } = this.state;
      return sprites.filter(s => (images.some(i => i.id === s.above) ? s.above : null) === image);
    },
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

  _lastId = 0;
  _lastImageId = 0;
  _drag = null; // the tile where a drag began
  _lastSpriteId = 0;
  _elements = new Map(); // by sprite id
  _sheets = new Map(); // by name, once loaded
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

  _roomPoint(ev) {
    let box = document.querySelector('[data-room]').getBoundingClientRect();
    return { x: Math.round(ev.clientX - box.left), y: Math.round(ev.clientY - box.top) };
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
        else for (let { x, y, w, h, color } of layer.rects) over(color), ctx.fillRect(x * TILE, y * TILE, w * TILE, h * TILE);
      }
    }));
  }

  // With a goal { legs: [[dir, px], ...], done }, walks those one after the other, each until something stops it.
  // Without one, walks the way of the last arrow key pressed that's still held, until there's none.
  _startWalk(sprite, goal) {
    if (this._walk) this._stopWalk();
    this._walk = { sprite, x: sprite.x, y: sprite.y, at: performance.now(), goal };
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
    walk.frame = requestAnimationFrame(this._step);
  };

  _lastWalk = null; // { sprite, at }, the undo group of walks without a pause between them

  _stopWalk() {
    let walk = this._walk;
    if (!walk) return;
    cancelAnimationFrame(walk.frame);
    this._walk = null;
    this._showSprite(walk.sprite);
    if (this._lastWalk?.sprite !== walk.sprite || Date.now() - this._lastWalk.at > 1000) this._lastWalk = { sprite: walk.sprite };
    this._lastWalk.at = Date.now();
    this._save(this._lastWalk);
    d.update();
    walk.goal?.done();
  }

  _saved = ''; // the open room as last saved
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
      solid: this.state.solid,
      selected, under: this._under, by: this._byHarness ? 'harness' : 'user',
    };
  }

  _record(group) {
    let same = (a, b) => a.length === b.length && a.every((x, i) => Object.keys(x).every(k => x[k] === b[i][k]));
    let was = this._now, now = this._copy();
    if (now.name === was.name && same(now.layers, was.layers) && same(now.images, was.images) && same(now.sprites, was.sprites) && now.solid === was.solid) return;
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

  // Puts the room back as it was in a copy. False if an image that was deleted doesn't fit in storage any more.
  _restore(copy) {
    let { room, layers, images, sprites, tool } = this.state;
    let key = x => imageKey(room.id, x.id), without = (a, b) => a.filter(x => !b.some(y => y.id === x.id));
    let gone = without(images, copy.images), back = without(copy.images, images);
    for (let x of gone) localStorage.removeItem(key(x));
    if (!back.every(x => storeImage(key(x), x.uri))) {
      for (let x of back) localStorage.removeItem(key(x));
      for (let x of gone) localStorage.setItem(key(x), x.uri);
      this.state.error = "An image doesn't fit in the browser's storage any more, so it can't come back. Delete other images first.";
      return false;
    }
    // Keeps the objects there are, so that the page only redraws what differs.
    let into = (list, copies) => copies.map(x => Object.assign(list.find(y => y.id === x.id) || {}, x));
    room.name = copy.name;
    this.state.layers = into(layers, copy.layers);
    this.state.images = into(images, copy.images);
    this.state.sprites = into(sprites, copy.sprites);
    this.state.solid = copy.solid;
    for (let x of this.state.sprites) this._showSprite(x);
    if (!copy.images.length) this.state.hideTiles = false;
    this.state.layer = copy.layer;
    if (!this._layer) this.state.layer = copy.layers.at(-1).id;
    this._now = copy;
    this._group = this._nudges = null;
    let selectable = tool === 'select' && !this.state.hideTiles;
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
    let { room, layers, layer, sprites, solid } = this.state;
    let images = this.state.images.map(({ id, name, visible }) => ({ id, name, visible }));
    let { id, name, cols, rows } = room;
    let json = JSON.stringify({ layers, layer, images, sprites, solid });
    if (json + name === this._saved) return;
    try {
      localStorage.setItem(roomKey(id), json);
      // Read again first, as another tab may have added rooms.
      let rooms = read(LIST, []), entry = { id, name, cols, rows };
      this._saveList(rooms.some(x => x.id === id) ? rooms.map(x => (x.id === id ? entry : x)) : [...rooms, entry]);
      emit('edit', { room: name, by: this._byHarness ? 'harness' : 'user' });
      this._saved = json + name;
      this.state.error = '';
    } catch {
      this.state.error = "Your last changes aren't saved: the browser's storage is full. Remove an image or a room.";
    }
  }

  _saveList(rooms) {
    localStorage.setItem(LIST, JSON.stringify(rooms));
    this.state.rooms = rooms;
  }

  _open(room, { layers, layer, images = [], sprites = [], solid = [] }) {
    layers = layers.map(x => ({ ...x, autotile: !!x.autotile })); // rooms from before it don't say
    Object.assign(this.state, { room, layers, layer, images, sprites, solid, sprite: 0, placing: '', hideTiles: false, menu: '', error: '' });
    this._select([]);
    this._lastId = Math.max(...layers.map(x => x.id));
    this._lastImageId = Math.max(0, ...images.map(x => x.id));
    this._lastSpriteId = Math.max(0, ...sprites.map(x => x.id));
    this._elements.clear();
    if (this.state.tool === 'sprite') this.actions.pickTool('sprite');
    this._saved = '';
    this._undo = [];
    this._redo = [];
    this._group = null;
    this._now = this._copy();
    this._showSteps();
  }

  _tileAt(ev) {
    let box = document.querySelector('[data-room]').getBoundingClientRect();
    return { x: Math.floor((ev.clientX - box.left) / TILE), y: Math.floor((ev.clientY - box.top) / TILE) };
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
    let box = document.querySelector('[data-room]').getBoundingClientRect();
    let x = (ev.clientX - box.left) / TILE, y = (ev.clientY - box.top) / TILE;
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
    let { room, selected, images } = this.state;
    let shown = await Promise.all(images.filter(x => x.visible).map(x => loadImage(x.uri)));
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
    ctx.beginPath();
    for (let { x, y, w, h } of selected) {
      let left = onImage(x, room.cols, canvas.width), right = onImage(x + w, room.cols, canvas.width);
      let top = onImage(y, room.rows, canvas.height), bottom = onImage(y + h, room.rows, canvas.height);
      ctx.rect(left, top, right - left, bottom - top);
    }
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    for (let img of shown) {
      let by = cover(img.naturalWidth, img.naturalHeight) / scale;
      let width = img.naturalWidth * by, height = img.naturalHeight * by;
      ctx.drawImage(img, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    }
    return canvas;
  }

  // The room as it looks on the page.
  async _pictureCanvas() {
    let { images, sprites, hideTiles } = this.state;
    let pictures = await Promise.all(images.map(x => x.visible && loadImage(x.uri)));
    for (let x of sprites) await this._loadSheet(x.sheet);
    let tiles = await this._tilesCanvas();
    let canvas = document.createElement('canvas');
    canvas.width = tiles.width;
    canvas.height = tiles.height;
    let ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let people = on => {
      for (let x of this.state.spritesOn(on).sort((a, b) => a.y - b.y)) {
        let { img } = this._sheets.get(x.sheet), f = frameOf(this._sheets.get(x.sheet), x), by = 1 / f.scale;
        ctx.drawImage(img, -f.offsetX(f.still) * by, -f.offsetY * by, f.width * by, f.height * by, x.x + f.x, x.y + f.y, f.width, f.height);
      }
    };
    people(null);
    for (let [i, img] of pictures.entries()) {
      if (img) {
        let by = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
        let width = img.naturalWidth * by, height = img.naturalHeight * by;
        ctx.drawImage(img, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      }
      people(images[i].id);
    }
    if (pictures.some(Boolean)) ctx.globalAlpha = 0.4;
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
    let link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = (name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'room') + '.png';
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
    if (this.state.room && this.state.tool === 'sprite') {
      if (ev.button === 0 && ev.target.closest?.('[data-stage]')) {
        document.activeElement?.blur(); // so that the arrow keys walk
        this._pressSprite(ev);
        d.update();
      }
      return;
    }
    if (!this.state.room || this.state.hideTiles || this._drag || ![0, 2].includes(ev.button) || !ev.target.closest?.('[data-stage]')) return;
    if (this.state.tool === 'select') {
      if (ev.button === 0) this._selectAt(ev);
      d.update();
      return;
    }
    let tile = this._tileAt(ev);
    if (!this._inRoom(tile)) return;
    this._drag = tile;
    this.state.erasing = ev.button === 2;
    this._showCursor(this._dragArea(ev));
    d.update();
  };

  _onPointerMove = ev => {
    if (!this.state.room) return;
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

  _onPointerUp = ev => {
    if (this._carry && ev.button === 0) return this._putDown();
    if (!this._drag || ev.button !== (this.state.erasing ? 2 : 0)) return;
    this._draw(this._dragArea(ev), this.state.erasing ? null : this.state.color);
    this._endDrag();
    this._hover(ev);
  };

  _onPointerCancel = () => {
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
    if (this.state.selected.length && !ev.target.closest?.('input') && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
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
  };

  actions = {
    init: () => {
      for (let [type, fn] of Object.entries(this._listeners)) window.addEventListener(type, fn);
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
      let id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      let name = this.state.setup.name.trim() || `Room ${this.state.rooms.length + 1}`;
      let ground = { id: 1, name: 'Ground', visible: true, autotile: false, rects: [{ x: 0, y: 0, w: cols, h: rows, color: 'green-500' }] };
      this._open({ id, name, cols, rows }, { layers: [ground], layer: ground.id });
      this.state.setup.name = '';
      this._save();
    },

    openRoom: ({ id }) => {
      let room = read(LIST, []).find(x => x.id === id), saved = read(roomKey(id));
      if (!room || !saved) {
        this.state.error = "That room isn't in this browser's storage any more.";
        return;
      }
      let images = (saved.images || [{ id: 0, name: 'Image', visible: true }])
        .map(x => ({ ...x, uri: localStorage.getItem(imageKey(id, x.id)) }))
        .filter(x => x.uri);
      this._open(room, { ...saved, images });
    },

    closeRoom: sure => {
      this._stopWalk();
      this._save();
      if (this.state.error && !sure && !confirm("Your last changes aren't saved, and will be lost. Leave this room?")) return;
      this._showCursor(null);
      this._select([]);
      Object.assign(this.state, { room: null, images: [], sprites: [], sprite: 0, menu: '', error: '', rooms: read(LIST, []) });
    },

    removeRoom: (room, sure) => {
      if (!sure && !confirm(`Delete "${room.name}"? This can't be undone.`)) return;
      localStorage.removeItem(roomKey(room.id));
      let images = imageKey(room.id, 0);
      for (let key of Object.keys(localStorage)) if (key === images || key.startsWith(images + '.')) localStorage.removeItem(key);
      this._saveList(read(LIST, []).filter(x => x.id !== room.id));
    },

    save: () => this._save(),

    undo: () => this._travel(this._undo, this._redo),
    redo: () => this._travel(this._redo, this._undo),

    // Adds image files on top of the other images.
    addImages: async files => {
      let { room } = this.state, errors = [], group = {};
      for (let file of files) {
        let id = ++this._lastImageId, key = imageKey(room.id, id), stored = null;
        try {
          for await (let version of imageVersions(file)) {
            if (!storeImage(key, version.uri)) continue;
            stored = version;
            break;
          }
        } catch {
          errors.push(`"${file.name}" couldn't be read as an image.`);
          continue;
        }
        if (this.state.room !== room) { // left meanwhile
          localStorage.removeItem(key);
          return;
        }
        if (!stored) {
          errors.push(`"${file.name}" doesn't fit in the browser's storage. Try a smaller image, or delete others.`);
          continue;
        }
        if (!stored.exact) {
          errors.push(`There wasn't enough storage for the exact "${file.name}", so it's a compressed copy, and so are cutouts of it. To keep every pixel, delete other images and add it again.`);
        }
        let name = file.name.replace(/\.[^.]+$/, '');
        this.state.images = [...this.state.images, { id, name, visible: true, uri: stored.uri }];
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
      localStorage.removeItem(imageKey(this.state.room.id, image.id));
      let { images } = this.state, i = images.indexOf(image);
      this.state.images = images.filter(x => x !== image);
      // Its characters go on the one under it.
      for (let x of this.state.spritesOn(null)) if (x.above === image.id) x.above = (images[i - 1] || images[i + 1])?.id ?? null;
      if (!this.state.images.length) this.state.hideTiles = false;
      this._save(); // may fit now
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
      this._select([]);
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

    // Sizes the map, leaving space around it to scroll big rooms out from under the menus.
    mountRoom: async canvas => {
      let width = this.state.room.cols * TILE, height = this.state.room.rows * TILE;
      canvas.style.width = `max(100%, ${width + 576}px)`;
      canvas.style.height = `max(100%, ${height + 128}px)`;
      let room = canvas.querySelector('[data-room]');
      room.style.width = width + 'px';
      room.style.height = height + 'px';
      // The stage only scrolls once Tailwind has built its classes, which it starts after this.
      await new Promise(resolve => setTimeout(resolve));
      await window.wfTailwindIdle?.();
      let stage = canvas.parentElement;
      stage.scrollTo((stage.scrollWidth - stage.clientWidth) / 2, (stage.scrollHeight - stage.clientHeight) / 2);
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
