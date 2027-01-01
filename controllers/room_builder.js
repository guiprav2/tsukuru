import { KINDS, LIVING, Pace, SCALE, cleanEffect, drawAmbience, rounds } from '../helpers/ambience.js';
import { autotile } from '../helpers/autotile.js';
import Camera from '../helpers/camera.js';
import { slide, solidMap, standAt } from '../helpers/collision.js';
import { emit, startBridge, stopBridge } from '../helpers/bridge.js';
import { DIRS, FEET, HEIGHT, SHEETS, frameOf as spriteFrame, keyOf, loadCharacter, showCharacter, stepOf } from '../helpers/characters.js';
import { loadFigure } from '../helpers/figures.js';
import { Steer, sideOf, stickOf, turnWalk, turnWay } from '../helpers/ways.js';
import { unusual, valuesOf, withValues } from '../helpers/variables.js';
import { hearFiles, readFile } from '../helpers/projects.js';
import { guard } from '../helpers/license.js';
import { goTo, isFront, listenToShell, paneFile, paneFolder, sayOpen } from '../helpers/pane.js';
import { deleteImage, getImage, putImage } from '../helpers/image_store.js';
import { Living, isScreen, mountLiving, mountRising, shakeAt, shakes, shownOn, sourceOf, trace } from '../helpers/living.js';
import { cleanRoom, fileName, packRoom, unpackRoom } from '../helpers/room_file.js';
import { HEADROOM, MAX, RADIUS, TILE, VERSION, WALLS, frameOf, isIso, isTile, mostTiles, sizeOf, wrongFrame } from '../helpers/room_format.js';
import { newMaze, roomOf } from '../helpers/maze.js';
import { mazeActions, mazeParts, mazeState } from '../helpers/maze_edit.js';
import { actionActions, actionParts, actionState } from '../helpers/action_edit.js';
import { keepSound, musicActions, musicParts, musicState } from '../helpers/music_edit.js';
import { footstepActions, footstepParts, footstepState } from '../helpers/footstep_edit.js';
import { portalActions, portalParts, portalState } from '../helpers/portal_edit.js';
import { harness } from '../helpers/room_harness.js';
import { beatAt, beatsOf, gaitOf, headingOf, RISE, inLook, looksOfModel, namesOf } from '../helpers/model.js';
import { stateFor, statesFor } from '../helpers/room_extras.js';
import { listModels, loadModel, loadSwatches, modelPath, newModelId, saveModel, savePictures, touchModels } from '../helpers/models.js';
import { LIMITS, USUAL, cleanCamera, hitOf, lensOf, middleOf, sameCamera, viewThrough } from '../helpers/lens.js';
import { Space, spaceIn } from '../helpers/space.js';
import { LENGTHS, Leash, THICK, USUAL as USUAL_STRING, flatStrings, frameShown, showStrings, stringsIn } from '../helpers/strings.js';
import { areaOfPerson, areaOfThing, arrange, bottomOf, bounds, cutOf, FADE, floorCut, groundAt, groundOf, heightsOf, isPlace, outline, pictureOf, pieceOf, placeOf, placesOf, settle, sides, startOf, swell, tileTops, traceFloor, viewOf, within } from '../helpers/view.js';
import { deleteRoom, imagePath, listRooms, newRoomId, readRoom, roomIdOf, roomPath, saveRoom } from '../helpers/room_store.js';

let STEPS = 200; // to undo
let SPEED = 128; // px a second, for walking
let ARROWS = { ArrowDown: 'down', ArrowRight: 'right', ArrowUp: 'up', ArrowLeft: 'left' };

let hues = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo',
  'violet', 'purple', 'fuchsia', 'pink', 'rose', 'slate', 'gray', 'zinc', 'neutral', 'stone'];
let shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

// What effects are called on the page
let EFFECTS = {
  pulse: 'Glowing machine', ripple: 'Shimmering water', glint: 'Glinting reflections', blink: 'Blinking lamps', shake: 'Shaking',
  text: 'Screen: text', bars: 'Screen: bars', radar: 'Screen: radar', graph: 'Screen: graph',
  smoke: 'Steam or smoke', glow: 'Flickering light', mist: 'Mist', embers: 'Embers', fireflies: 'Fireflies', leaves: 'Leaves', glimmer: 'Glimmer', eyes: 'Blinking eyes',
};

let clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// The rectangle covering two others and everything between them.
let span = (a, b) => {
  let x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

// Takes an area out of a list of rectangles: the ones it overlaps are split into what's left around it.
let cut = (rects, area) => rects.flatMap(r => {
  let x1 = Math.max(r.x, area.x), x2 = Math.min(r.x + r.w, area.x + area.w);
  let y1 = Math.max(r.y, area.y), y2 = Math.min(r.y + r.h, area.y + area.h);
  if (x1 >= x2 || y1 >= y2) return [r];
  return [
    { h: y1 - r.y }, // above
    { y: y2, h: r.y + r.h - y2 }, // below
    { y: y1, h: y2 - y1, w: x1 - r.x }, // left
    { y: y1, h: y2 - y1, x: x2, w: r.x + r.w - x2 }, // right
  ].map(p => ({ x: r.x, y: r.y, w: r.w, h: r.h, ...p })).filter(p => p.w > 0 && p.h > 0).map(p => pieceOf(r, p));
});

// Drawing over rectangles leaves them in pieces. Joins them again into as few as it easily can, and if they
// cover the whole room, gives the most common color as `fill` and only lists the others.
function tidy(rects, width, height) {
  // Works on the uneven grid that all the edges make, as rectangles can be off the tile grid.
  let edges = (from, size, end) => [...new Set([0, end, ...rects.flatMap(r => [r[from], r[from] + r[size]])])].sort((a, b) => a - b);
  let xs = edges('x', 'w', width), ys = edges('y', 'h', height);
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
function closeGap(rects, gap, width, height) {
  let overlap = (a, aSize, b, bSize) => Math.max(0, Math.min(a + aSize, b + bSize) - Math.max(a, b));
  let border = (gap.x > 0 ? gap.h : 0) + (gap.x + gap.w < width ? gap.h : 0) + (gap.y > 0 ? gap.w : 0) + (gap.y + gap.h < height ? gap.w : 0);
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
// Waits until the page's theme has these layers' colors. It only has those that are in a class somewhere, and hidden tiles
// aren't on the page, so an element that nobody sees names them all.
let palette = null;
async function colorsReady(layers) {
  d.update();
  if (!palette?.isConnected) palette = document.body.appendChild(Object.assign(document.createElement('div'), { hidden: true }));
  palette.className = [...new Set(layers.flatMap(l => l.rects.map(r => `bg-${r.color}`)))].join(' ');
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

// Stores the best version of an image file that fits as one of a room's, and gives it with its path as `key`, or null if none does.
async function storeBest(room, file) {
  for await (let version of imageVersions(file)) {
    try {
      let key = await imagePath(room, file.name.split('/').at(-1), version.blob.type);
      await putImage(key, version.blob);
      return { ...version, key };
    } catch (err) {
      console.error(err);
    }
  }
  return null;
}

let noRoomFor = name => `"${name}" doesn't fit in the browser's storage. Try a smaller image, or delete others.`;
let LINE = '#141419'; // around tiles

let onlyACopyOf = name => `There wasn't enough storage for the exact "${name}", so it's a compressed copy, and so are cutouts of it. To keep every pixel, delete other images and add it again.`;

// A copy of a list with an item swapped with the one `by` places on, if there is one.
function moved(list, item, by) {
  let from = list.indexOf(item), to = from + by;
  return to in list ? list.with(from, list[to]).with(to, item) : list;
}

// this._boxes() has copies, with what they stand on
let NONE = []; // the same one each time, for the page
let actorKey = ({ model, values }) => model + (values ? `\0${JSON.stringify(values)}` : '');
let sameBox = (a, b) => ['x', 'y', 'w', 'h', 'tall', 'under', 'color'].every(k => a[k] === b[k]);

export default class RoomBuilder {
  state = {
    setup: { name: '', cols: 20, rows: 15, tile: TILE, view: '', walls: 6, headroom: HEADROOM, footroom: 0, radius: RADIUS }, // view is 'isometric', or '' for top-down
    mostTiles: () => mostTiles(isTile(+this.state.setup.tile) ? +this.state.setup.tile : TILE), // a side, for that size
    wallCounts: WALLS,
    snap: true, // whether drawing keeps to the tile grid. Holding Shift does the opposite
    rooms: [], // the saved ones: { id, name, cols, rows, tile }, and view, headroom, footroom and radius if isometric
    saving: false,
    room: null, // the open one, like those. Only its name and radius ever change
    get iso() { return isIso(this.room?.view); }, // mazes too: see helpers/maze_edit.js for what only those have
    tall: 0, // px that new rectangles stand up from the floor, in isometric rooms
    low: 0, // and where they start from, if they're ramps
    rises: '', // toward one of RISES (helpers/view.js), or '' for flat tops
    under: 0, // px from the ground that they're open for, if they're bridges
    // Under the tiles, bottom to top: { id, name, visible, key, blob, uri }, with the file's key in storage. With `from`, one
    // is the picture of an upper floor of a building, for the boxes that begin that high or more. `at` is where one goes on
    // the room's picture, { x, y, w, h }, if it doesn't cover it. That's replaced, never changed in place.
    images: [],
    // How high the next floor up or down is where a character stands, or undefined
    floorFrom: (s, by) => {
      let { ground } = this._heights(), up = this._groundAt(s.x, s.y, s.up), all = ground?.surfaces(s.x, s.y).map(f => f.up) || [];
      return by > 0 ? all.find(z => z > up + 0.5) : all.findLast(z => z < up - 0.5);
    },
    place: null, // that image's, { x, y, w, h }
    fitting: 0, // the id of the image whose place and floor are being set
    lines: false, // whether there are lines around tiles, here and in exported PNGs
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
    // Characters (helpers/characters.js): { id, sheet, x, y, dir, height, above }, or with `model`, the id of a 3D model, in place
    // of a sheet (helpers/figures.js). x and y are where its feet are, in
    // whole pixels, up is how high they are if they're not on the highest ground there, but under a bridge,
    // and above is the id of the image it's right on top of, or null for under all of them.
    sprites: [],
    sprite: 0, // the selected one's id
    effects: [], // moving lights over everything, bottom to top (helpers/ambience.js). Replaced, never changed in place
    lighting: null, // the effect that's open on the list
    paused: false, // whether everything that moves by itself stands still
    effectKinds: Object.keys(EFFECTS).map(kind => ({ kind, name: EFFECTS[kind] })),
    effectName: ({ kind }) => EFFECTS[kind],
    needsImage: ({ kind }) => LIVING.includes(kind),
    isScreen: ({ kind }) => isScreen(kind),
    imageName: ({ image }) => this.state.images.find(i => i.id === image)?.name || 'the whole room',
    // The effects to draw right on an image, what rises from the boxes over it, and those on a part of it (helpers/living.js)
    lightsOn: image => this._livingOn(image).filter(() => this.state.shows(image)),
    risingOn: image => this._shownEffects().filter(e => e.image && !LIVING.includes(e.kind) && this._baseOf(e.image) === image.id),
    lightsIn: part => (part.cover ? this._livingOn(part.image).filter(e => shownOn(e, bounds(this._shapeOf(part)))) : []),
    zoom: 1, // or 2
    space: false, // whether an isometric room shows in 3D (helpers/space.js), where it can be turned
    turn: 0, // the quarters that it's turned by, from 0 to 3: the nearest ones, if it's between them
    camera: USUAL, // where the 3D view is seen from (helpers/lens.js)
    homeCamera: USUAL, // the same as the room opens with, which is saved with it
    aim: { x: 0, y: 0, up: 0, ...USUAL }, // the camera as the fields for it have it
    aimLimits: LIMITS,
    get cameraMoved() { return !sameCamera(this.camera, this.homeCamera); },
    importing: false,
    sheets: SHEETS,
    placing: '', // the sheet that the next click in the room places, or `model:` and a 3D model's id
    spritesOn: image => this.state.sprites.filter(s => this._baseOf(s.above) === image),
    // Rectangles can have states, like a lever's: { ..., states: [{ name, image, solid }], state }, where state is the
    // index of the current one. It shows the part of that image (an id, or null for nothing) that's under the
    // rectangle. solid is how many px of it characters can't walk on, from its bottom, or null to go by its color.
    // A state can also have frames, more images that follow the first in a loop, fps of them a second.
    // Images that states use don't show otherwise, and neither do the pictures of upper floors, except on their boxes.
    inStates: image => image.from > 0 || this.state.layers.some(l => l.rects.some(r => r.states?.some(s => s.image === image.id || s.frames?.includes(image.id)))),
    // Whether its eye button works, and is open
    canHide: image => !!image.from || !!image.side || !this.state.inStates(image),
    isSeen: image => image.visible && this.state.canHide(image),
    shows: image => image.visible && !image.side && !this.state.inStates(image),
    pictured: () => this.state.images.some(this.state.shows) || [null, ...this.state.images].some(i => this.state.partsOn(i?.id ?? null).length),
    // What states show right above an image, or under all of them: { rect, image, front }. With front, characters
    // further up than its bottom are behind it.
    partsOn: base => this.state.layers.filter(l => l.visible).flatMap(l => l.rects).map(r => this._partOf(r)).filter(p => p && this._baseOf(p.image.id) === base).concat(this._covers(base)),
    models: [], // the 3D models there are: { id, own, project }
    get stateful() { return this.selected.length === 1 ? this.selected[0] : null; },
    selected: [], // rectangles, on any layers
    menu: '',
    // Bottom to top. A layer's tiles are colored rectangles, { x, y, w, h, color }, that never overlap.
    // With `autotile`, they're drawn as rounded shapes that connect (helpers/autotile.js).
    // They're in whole pixels of the room's floor, anywhere on it. In isometric rooms they can also be `tall`, and then
    // stand on it as boxes or ramps, which are ground to walk on (helpers/view.js).
    // The tall ones on layers that show, for each to be drawn as a box. front: over the images, or else among the characters
    boxes: front => (this.state.iso && !this.state.hideTiles && front === !!this.state.pictured() ? this._boxes() : []),
    layers: [],
    layer: 0, // id of the one being drawn on
    ...mazeState,
    ...portalState,
    ...structuredClone(footstepState),
    ...structuredClone(musicState),
    ...structuredClone(actionState),
    acts: () => this._seeActions(),
    get spriteLocal() { return !!this.sprites.find(x => x.id === this.sprite)?.local; },
    set spriteLocal(on) {}, // the checkbox does it with setSprite
    canTie: () => this.state.tieable().length > 0 && !!this.state.sprites.find(x => x.id === this.state.sprite)?.model,
    tieable: () => this.state.sprites.filter(x => x.model && x.id !== this.state.sprite), // who its string can go to
    // The selected sprite's string, or what a new one starts with. The fields change it with setString
    get string() { return this.sprites.find(x => x.id === this.sprite)?.string; },
    get stringTo() { return String(this.string?.to || ''); }, set stringTo(x) {},
    get stringHand() { return this.string?.hand || USUAL_STRING.hand; }, set stringHand(x) {},
    get stringToHand() { return this.string?.toHand || USUAL_STRING.toHand; }, set stringToHand(x) {},
    get stringLength() { return this.string?.length || USUAL_STRING.length; }, set stringLength(x) {},
    // Overrides for which animation a 3D model plays while still / moving (e.g. All fours / Crawling)
    get spriteWalk() { return this.sprites.find(x => x.id === this.sprite)?.walk || ''; }, set spriteWalk(x) {},
    get spriteStand() { return this.sprites.find(x => x.id === this.sprite)?.stand || ''; }, set spriteStand(x) {},
    // The variables of a sprite's or a box's model, for the panel: [{ name, value, values, of: that one }]
    variablesOf: x => this._variablesOf(x),
    spriteGaits: () => {
      let s = this.state.sprites.find(x => x.id === this.state.sprite), model = s?.model && this._wholeOf(s.model); // in any view, and _actors only has those of the 3D one
      return (model?.animations || []).map(a => a.name);
    },
    erasing: false,
    canUndo: false,
    canRedo: false,
    // A layer's flat rectangles, and the shapes of those. Tall ones are drawn as boxes, which can be far over the floor.
    onFloor: ({ rects }) => {
      if (!rects.some(r => r.tall)) return rects;
      if (!this._floors.has(rects)) this._floors.set(rects, rects.filter(r => !r.tall));
      return this._floors.get(rects);
    },
    shapesOf: layer => this._shapesOf({ rects: this.state.onFloor(layer) }),
  };

  _floors = new WeakMap(); // by list of rectangles
  _shapes = new WeakMap(); // the same

  // An autotile layer's shapes, bottom to top: { color, d }. The page keeps the elements of the same objects.
  _shapesOf = ({ rects }) => {
    let { width, height } = this._size;
    if (!this._shapes.has(rects)) this._shapes.set(rects, autotile(rects, width, height, this.state.room.tile));
    return this._shapes.get(rects);
  };

  _parts = new WeakMap(); // by rectangle

  _partOf(rect) {
    let now = rect.states?.[rect.state], image = now && this.state.images.find(i => i.id === now.image);
    if (!image) return null;
    let part = this._parts.get(rect), frames = [image, ...(now.frames || []).map(id => this.state.images.find(i => i.id === id)).filter(Boolean)];
    if (part?.frames.length !== frames.length || frames.some((x, i) => x !== part.frames[i] || x.at !== part.ats[i])) this._parts.set(rect, (part = { rect, image, frames, ats: frames.map(x => x.at), fps: now.fps || 6, front: now.solid > 0 }));
    return part;
  }

  // The image that something right above this one is drawn with: itself, or if it's only for states, the next one
  // under it that isn't. null is under all of them.
  _baseOf(id) {
    let { images, inStates } = this.state;
    return images.slice(0, images.findIndex(i => i.id === id) + 1).findLast(i => !i.side && !inStates(i))?.id ?? null;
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

  get _size() { return sizeOf(this.state.room); } // the floor's { width, height } in px

  _boxed = { from: [], list: [], ground: null, places: new Map(), covers: new Map() }; // what's made from the layers that show, until they change

  // The tall rectangles that show, with what they stand on: see settle in helpers/view.js
  _heights() {
    let shown = this.state.iso ? this.state.layers.filter(l => l.visible) : [], from = shown.map(l => l.rects), had = this._boxed.from;
    if (from.length !== had.length || from.some((x, i) => x !== had[i])) this._boxed = { from, list: settle(from.flat()), ground: groundOf(shown), places: placesOf(from.flat()), covers: new Map() };
    return this._boxed;
  }

  _boxes() { return this._heights().list; }

  // How high the ground is somewhere on the floor, and where that is on the picture. Where there's a bridge, that's on top
  // of it, or with `up`, where someone would stand who's that high.
  _groundAt(x, y, up) { return standAt(this._heights(), x, y, 0, up); }
  _standsAt({ x, y, up }, view = this._view) {
    let [left, top] = view.to(x, y);
    return [left, top - this._groundAt(x, y, up)];
  }

  // Puts a character somewhere. It only keeps its height where there's a bridge over it.
  _putSprite(sprite, { x, y, up }) {
    Object.assign(sprite, { x, y });
    let now = this._groundAt(x, y, up);
    if (now < this._groundAt(x, y)) sprite.up = Math.round(now);
    else delete sprite.up;
  }

  // Over tall rectangles, an image shows once more in front of whoever is behind them.
  _covers(id) {
    let image = this.state.iso && this.state.images.find(i => i.id === id);
    if (!image || !this.state.shows(image)) return [];
    let { list, covers } = this._heights();
    let floors = this.state.images.filter(i => i.from && i.visible && !i.side), key = JSON.stringify([image, ...floors].map(i => [i.id, i.from, i.at, this._baseOf(i.id)]));
    if (covers.get(image)?.key !== key) covers.set(image, { key, list: list.filter(r => !r.states).flatMap(rect => {
      let own = pictureOf(floors, rect);
      return own && this._baseOf(own.id) !== id ? [] : [{ rect, image: own || image, frames: [own || image], fps: 6, front: true, cover: true }];
    }) });
    return covers.get(image).list;
  }

  // How the floor shows on the picture (helpers/view.js)
  get _view() {
    if (this._viewed?.room !== this.state.room) this._viewed = { room: this.state.room, view: viewOf(this.state.room) };
    return this._viewed.view;
  }

  // The same as it's seen now, which can be from another side in 3D. The mouse, the camera and the arrow keys go by this one.
  get _seen() {
    let { room, camera, space } = this.state;
    if (!space) return this._view;
    if (this._turned?.room !== room || this._turned.camera !== camera) this._turned = { room, camera, view: viewThrough(room, camera) };
    return this._turned.view;
  }

  // Which way someone goes on the floor for a direction on the screen, or the other way around with by = -1
  _dirOf = (dir, by = 1) => turnWay(dir, by * this.state.turn * 90);

  _spaceFailed = err => { this.state.error = `The 3D view didn't work: ${err.message}`; this._spaceReady = false; console.error(err); d.update(); };
  _space = null; // the 3D view, while it shows
  _eye = null; // the camera as it's drawn, on its way to _eyeTo. Both always have an `at`, and their yaw goes on past 360 and under 0
  _eyeTo = null;

  // Takes the camera to other values than it has, some or all. It goes there smoothly, unless now.
  _aim(values, now) {
    let { room } = this.state, was = this._eyeTo, { at, ...camera } = cleanCamera({ ...was, ...values }, room);
    this.state.camera = at ? { ...camera, at } : camera;
    // The shorter way around, unless it says how far to go
    let by = values.yaw === undefined || !was ? 0 : values.yaw - was.yaw;
    if (Math.abs(by) > 180) by -= Math.round(by / 360) * 360;
    this._eyeTo = { ...camera, yaw: was ? was.yaw + by : camera.yaw, at: at || middleOf(room) };
    if (now || !this._eye) this._eye = this._eyeTo;
    this._showCamera();
  }

  // What else on the page goes by the camera
  _showCamera() {
    let { room, camera, space } = this.state, [x, y, up] = camera.at || middleOf(room);
    this.state.turn = space ? Math.round(camera.yaw / 90) % 4 : 0;
    this.state.aim = { ...camera, x, y, up };
    this._showCursor(null);
    let floor = document.querySelector('[data-cursor]')?.parentElement;
    if (floor) this.actions.mountFloor(floor);
    this._drawPortals();
    for (let [el, rect] of this._outlined) if (el.isConnected) this.actions.mountSelected(el, rect); else this._outlined.delete(el);
    this._followSprite();
  }

  // Gives the 3D view what's in the room now, if that changed. Says whether it's there.
  async _loadSpace() {
    let { room, layers, images } = this.state, space = this._space, shown = layers.filter(l => l.visible);
    let from = [space, room, room.radius, ...this._mazeLook(), ...shown.flatMap(l => [l.rects, l.autotile]), ...images.flatMap(i => [i.uri, i.at, i.from, i.side, i.visible]), ...this._actorIds()], side = this._side;
    from.push(side);
    if (!space) return false;
    if (this._spaceFrom?.length === from.length && from.every((x, i) => x === this._spaceFrom[i])) return this._spaceReady;
    this._spaceFrom = from;
    let ready = (this._spaceReady = this._inSpace(side).then(what => {
      // It changed again meanwhile, or the view was closed, and then there's nothing newer to wait for.
      if (this._spaceFrom !== from) return this._spaceReady === ready ? false : this._spaceReady;
      space.load(what);
      this._spaceDrawn = null;
      return true;
    }));
    return ready;
  }

  // The 3D models that characters here are
  // The 3D models that are sprites, each with the values of its variables: [its key, { model, values }]
  _actorList() { return [...new Map(this.state.sprites.filter(s => s.model).map(s => [actorKey(s), s]))]; }
  _actorIds() { return this._actorList().map(([key]) => key); }
  // While one with other values is made ready, it shows as before
  _actorOf(s) { return this._actors.get(actorKey(s)) || this._actors.get([...this._actors.keys()].find(k => k.split('\0')[0] === s.model)); }
  _actors = new Map(); // those that are loaded, by id

  // The side whose paintings show: the nearest one while it turns
  get _side() { return ((Math.round(this._eye.yaw / 90) % 4) + 4) % 4; }

  // The visible paintings of a side of the room. Each side only shows its own, because stretched onto others they look bad,
  // except for floors, which borrow those of the usual side.
  _paintingsOf = side => this.state.images.filter(i => i.visible && (i.side || 0) === side && (side || i.from || this.state.shows(i)));

  // All that Space.load wants to know
  async _inSpace(side) {
    let { room, layers, images, inStates, onFloor } = this.state, { list } = this._heights(), view = this._view, shown = layers.filter(l => l.visible);
    let all = this._paintingsOf(side), usual = side ? this._paintingsOf(0) : [], floors = all.filter(i => i.from), used = new Set([...all, ...usual, ...(side ? [] : images.filter(inStates))]);
    let flats = await this._flatCanvas(), loaded = new Map(await Promise.all([...used].map(async i => [i, await (this._ahead.get(i.uri) || loadImage(i.uri))])));
    let pictureOn = (image, more) => ({ key: image.id, source: loaded.get(image), from: image.from, at: placeOf(loaded.get(image), view, image.at), ...more });
    let baseOf = (images, more) => {
      let base = images.filter(i => !i.from);
      if (base.length < 2) return base.length ? pictureOn(base[0], more) : null;
      let canvas = Object.assign(document.createElement('canvas'), { width: view.width, height: view.height }), ctx = canvas.getContext('2d');
      for (let image of base) { let { x, y, w, h } = placeOf(loaded.get(image), view, image.at); ctx.drawImage(loaded.get(image), x, y, w, h); }
      return { key: `under ${more ? 'usual' : ''}`, source: canvas, at: { x: 0, y: 0, w: view.width, h: view.height }, ...more };
    };
    let under = baseOf(all), borrowed = baseOf(usual, { side: 0 }), big = room.tile * 2, isFloor = r => !r.rises && !r.states && !r.model && (r.under || (r.w >= big && r.h >= big));
    let models = new Map(await Promise.all([...new Set(list.map(r => r.model).filter(Boolean))].map(async name => [name, await loadModel(name).catch(err => void (this.state.error = err.message))])));
    let actors = new Map(await Promise.all(this._actorList().map(async ([key, { model, values }]) => [key, withValues(await loadModel(model).catch(err => void (this.state.error = err.message)), values)])));
    let boxes = list.map(rect => {
      let now = !side && rect.states?.[rect.state], own = now ? images.find(i => i.id === now.image) : pictureOf(floors, rect), hex = hexColor(rect.color);
      // An upper floor that isn't painted from this side yet doesn't get the ground's picture.
      let bare = side && !own && pictureOf(images.filter(i => i.from && !i.side), rect);
      let picture = own ? pictureOn(own) : now || bare ? null : under, lent = side && !picture && isFloor(rect) && pictureOf(usual.filter(i => i.from), rect);
      return { rect, floor: lent ? pictureOn(lent, { side: 0 }) : side && !picture && !bare && isFloor(rect) ? borrowed : null, rgb: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), start: startOf(rect), model: models.get(rect.model)?.parts.length ? inLook(withValues(models.get(rect.model), rect.values), stateFor(rect, namesOf(models.get(rect.model)))) : null, picture };
    });
    let walls = await this._wallBoxes(), swatches = models.size || actors.size || walls.length || this.state.ground ? await loadSwatches() : null;
    await swatches?.ready([...models.values(), ...actors.values(), ...walls.map(b => b.model)]);
    if (this.state.ground) flats = await this._groundCanvas(flats, swatches);
    boxes.push(...walls);
    this._actors = actors;
    return { swatches, actors: [...new Set(actors.values())].filter(Boolean), view, side, tile: room.tile, flats, rects: shown.filter(l => !l.autotile).flatMap(l => onFloor(l)), boxes, floorPicture: under || borrowed, slab: room.footroom || 0 };
  }

  // The part of each side's painting around a box, for the model editor (see loadPictures in helpers/models.js)
  async _picturesAround(rect) {
    let out = {}, { w, h, tall } = rect, under = rect.under || rect.bottom || 0, wide = Math.ceil((w + h) / 2) + 40, deep = Math.ceil((w + h) / 4) + 30, high = tall - under + deep + 10;
    for (let side of [0, 1, 2, 3]) {
      if (!this._paintingsOf(side).length) continue;
      let { picture } = (await this._inSpace(side)).boxes.find(b => sameBox(b.rect, rect)) || {};
      if (!picture) continue;
      let [cx, cy] = viewOf(this.state.room, side).to(rect.x + w / 2, rect.y + h / 2), { source, at } = picture, k = (source.naturalWidth || source.width) / at.w;
      let canvas = Object.assign(document.createElement('canvas'), { width: Math.round(wide * 2 * k), height: Math.round((high + deep) * k) });
      canvas.getContext('2d').drawImage(source, (at.x - cx + wide) * k, (at.y - cy + under + high) * k, at.w * k, at.h * k);
      out[side] = { blob: await new Promise(done => canvas.toBlob(done, 'image/png')), x: -wide, y: -high, w: wide * 2, h: high + deep };
    }
    return out;
  }

  // What the 3D view shows at a time in ms. done: as it is at the end of turning, without the ring around who's selected
  _spaceLook(now, done, t) {
    let { hideTiles, lines, sprites, pictured, tool, sprite: chosen } = this.state;
    let by = new Map(), ground = (x, y, up) => this._groundAt(x, y, up), figures = sprites.flatMap(s => {
      let walking = this._isWalking(s), place = { x: s.x, y: s.y, up: this._groundAt(s.x, s.y, s.up), height: s.height, chosen: !done && tool === 'sprite' && chosen === s.id };
      if (s.model) { let list = this._acting(s, place, walking, now, done, t); by.set(s.id, list[0]); return list; }
      let sheet = this._sheets.get(s.sheet);
      if (!sheet) return void this._loadSheet(s).catch(console.error) || [];
      let column = s.step ?? (walking ? (Math.floor((now - this._walk.from) / 120) + 1) % 4 : 2);
      return { ...place, sheet: sheet.img, column, row: DIRS.indexOf(sideOf(this._dirOf(s.dir, -1))) };
    });
    let side = done ? this.state.turn : this._side, painted = (side && this._paintingsOf(side).length > 0) || pictured();
    return { camera: this._cameraOf(done ? this._eyeTo : this._eye), cut: this._cut(), painted, tint: painted && !hideTiles ? 0.4 : 0, lines, figures, strings: stringsIn(sprites, by, ground, this._walk?.taut), t };
  }

  _facing = new WeakMap(); // by character that's a 3D model, { angle, at }: how far it's turned, and since when

  // How one of those shows: turned to where it goes, a little at a time unless it's done, in a frame of what it plays then
  _acting(s, place, walking, now, done, t) {
    let model = this._actorOf(s), angle = headingOf(stepOf(this._view, s.sheet, s.dir)), walks = walking || s.step !== undefined;
    if (!model) return [];
    if (!done) {
      let was = this._facing.get(s) || { angle, at: now }, left = Math.atan2(Math.sin(angle - was.angle), Math.cos(angle - was.angle));
      if (Math.abs(left) > 0.01) angle = was.angle + left * (1 - Math.exp(-Math.min(50, now - was.at) / 70));
      this._facing.set(s, { angle, at: now });
    }
    let plays = gaitOf(model, walks, walks ? s.walk : s.stand), beats = beatsOf(model, plays), seconds = walking ? Math.max(0, (done ? performance.now() : now) - this._walk.from) / 1000 : done ? t || 0 : this.state.paused ? 0 : now / 1000;
    return [{ ...place, model, walks, beat: (s.step ?? beatAt(model, plays, seconds)) % beats, angle, plays }];
  }

  // Without its `at` if that's the usual one, so that it can be the usual camera
  _cameraOf({ at, ...camera }) { return at.some((n, i) => n !== middleOf(this.state.room)[i]) ? { ...camera, at } : camera; }

  // Draws the 3D view if something changed. still: turns at once. t: seconds, for what moves by itself
  _drawSpace(now, still, t) {
    let space = this._space;
    if (!space) return;
    this._loadSpace().catch(this._spaceFailed);
    if (!space.view) return;
    let to = this._eyeTo, part = still ? 1 : 1 - Math.exp(-Math.min(50, now - (this._yawAt ?? now)) / 90);
    if (this._eye !== to) {
      let near = (a, b, by) => Math.abs(a - b) < by, go = (a, b) => a + (b - a) * part, was = this._eye;
      let there = part === 1 || (['yaw', 'pitch', 'fov'].every(k => near(was[k], to[k], 0.15)) && near(was.scale, to.scale, 0.002) && was.at.every((n, i) => near(n, to.at[i], 0.3)));
      this._eye = there ? to : { ...Object.fromEntries(['yaw', 'pitch', 'fov', 'scale'].map(k => [k, go(was[k], to[k])])), at: was.at.map((n, i) => go(n, to.at[i])) };
    }
    this._yawAt = now;
    let look = this._spaceLook(now, false, t), key = JSON.stringify({ ...look, t: space.phase(t), figures: look.figures.map(f => ({ ...f, sheet: f.sheet?.src, model: f.model?.name })) });
    if (key === this._spaceDrawn) return;
    this._spaceDrawn = space.draw({ ...look, now }) ? null : key;
  }

  // Whether the 3D view on the page itself is fine. See Space.check.
  _checkSpace() {
    let space = this._space, el = space?.canvas, box = el?.getBoundingClientRect(), now = performance.now();
    if (!space) return { mounted: false };
    return { ...space.check({ ...this._spaceLook(now, false, now / 1000), now }), onPage: el.isConnected && [box.width, box.height].map(Math.round), hidden: document.hidden, frame: Math.round(now - (this._yawAt ?? 0)) };
  }

  // The same as a picture, also while the page is in the background. In a canvas of its own, so that the page's isn't disturbed
  // shot: another camera, and characters in other places, for this picture alone: { camera, poses: [{ sprite, step, x, y, up, dir }], w, h }.
  // The first of the poses is who the floors above open up for. With w and h, only that much around the place that the camera looks at.
  async _spaceCanvas(t = 0, { camera, poses = [], w, h } = {}) {
    for (let x of this.state.sprites) if (!x.model) await this._loadSheet(x);
    let { state } = this, eye = camera && { at: middleOf(state.room), ...camera }, turn = eye ? Math.round(eye.yaw / 90) % 4 : state.turn;
    let what = await this._inSpace(turn), space = new Space(document.createElement('canvas')), out = document.createElement('canvas');
    let posed = fn => { // nothing waits in here, so the page never shows any of it
      let { sprites, sprite, tool, camera: was } = state, to = this._eyeTo, wasTurn = state.turn;
      try {
        if (eye) this._eyeTo = eye, state.camera = this._cameraOf(eye), state.turn = turn;
        if (poses.length) state.sprites = sprites.map(s => { let pose = poses.find(p => p.sprite === s.id); return pose ? { ...s, ...pose, id: s.id } : s; }), state.sprite = poses[0].sprite, state.tool = 'sprite';
        return fn();
      } finally { Object.assign(state, { sprites, sprite, tool, camera: was, turn: wasTurn }), this._eyeTo = to; }
    };
    try {
      space.load(what);
      let look = posed(() => this._spaceLook(0, true, t));
      space.draw({ ...look, now: Infinity });
      let { canvas } = space;
      if (w && h) {
        let { mid, window } = lensOf(viewOf(state.room), look.camera);
        Object.assign(out, { width: w, height: h }).getContext('2d').drawImage(canvas, Math.round(window.x - mid[0] + w / 2), Math.round(window.y - mid[1] + h / 2));
      } else Object.assign(out, { width: canvas.width, height: canvas.height }).getContext('2d').drawImage(canvas, 0, 0); // right away, before the browser clears it
    } finally {
      space.close();
    }
    return out;
  }

  _outlined = new Map(); // the elements around the selected rectangles

  _placed = new Map(); // by part, box or character, its element, for putting them in order in isometric rooms

  // Who and what is in front of whom. A single number for each does in top-down rooms: see mountPart and _showSprite.
  _arrange() {
    if (!this.state.room || !this._view.iso) return;
    let groups = new Map();
    for (let [x, el] of this._placed) {
      if (!el.isConnected) this._placed.delete(x);
      else groups.set(el.parentElement, [...(groups.get(el.parentElement) || []), x]);
    }
    // Those that are equal otherwise are in the page's order.
    for (let [parent, list] of groups) arrange([...parent.children].flatMap(el => list.find(x => this._placed.get(x) === el) ?? []), x => this._areaOf(x)).forEach((x, i) => { this._placed.get(x).style.zIndex = i + 1; });
    this._openUp();
  }

  // While a character is selected, the floors over them that hide them don't show, nor what's on those. In a painting, only
  // floors with pictures of their own can come off. Gives from how high up, or undefined.
  _cut() {
    let x = this.state.tool === 'sprite' && this._sprite;
    if (!x || !this.state.room || !this._view.iso) return;
    let z = this._groundAt(x.x, x.y, x.up), { turned } = this._seen, { list } = this._heights();
    if (turned && this._turnedBoxes?.list !== list) this._turnedBoxes = { list };
    let boxes = turned ? (this._turnedBoxes[this.state.turn] ||= list.map(turned)) : list, { x: px, y: py } = turned ? turned({ x: x.x, y: x.y }) : x, cut = cutOf({ x: px, y: py, z }, x.height, boxes, this.state.space ? Math.tan((Math.min(89.9, this.state.camera.pitch) * Math.PI) / 180) * Math.sqrt(3) : 1);
    let paintings = this._paintingsOf(this.state.turn);
    // On the other sides, floors without a painting yet come off as boxes.
    return paintings.some(i => !i.from) ? (floorCut(paintings, cut, z) ?? (this.state.turn ? cut : undefined)) : cut;
  }

  // Whether something isn't there any more when all from `cut` up is off
  _isOff(x, cut) {
    if (cut === undefined || (x.cover && !x.image.from)) return false;
    return startOf(this._areaOf(x)) >= cut;
  }

  _openUp() {
    if (!this.state.room || !this._view.iso) return;
    let cut = this._cut();
    for (let [x, el] of this._placed) Object.assign(el.style, { transition: FADE, opacity: this._isOff(x, cut) ? 0 : '' });
    this._placeRising();
  }

  // The area of the floor that a part, a box or a character stands on
  _areaOf(x) {
    if (x.sheet || x.dir) {
      let up = this._groundAt(x.x, x.y, x.up);
      return areaOfPerson(x.x, x.y, up, this._heights().ground?.over(x.x, x.y, up));
    }
    if (!x.rect) return x;
    return x.cover ? x.rect : areaOfThing(x.rect, x.rect.states[x.rect.state].solid, this._heights().places.get(x.rect));
  }

  // What's under everything: a white sheet, or in isometric rooms, only the floor, until there's an image. Those rarely end
  // right where the floor does.
  _showFloor() {
    let { iso, floor, matrix, width, height, radius, corners } = this._view, sheet = document.querySelector('[data-room]')?.firstElementChild;
    if (!sheet) return;
    let svg = iso && `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${floor.width}" height="${floor.height}" rx="${radius}" fill="${this.state.images.length ? 'none' : 'white'}" transform="matrix(${matrix})"/></svg>`.replace(corners ? /<rect.*?rx="\d+"/ : /$^/, `<polygon points="${corners?.map(p => p.join()).join(' ')}"`);
    Object.assign(sheet.style, iso ? { background: `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / 100% 100%`, boxShadow: 'none', borderRadius: 0 } : { background: '', boxShadow: '', borderRadius: '' });
    for (let el of sheet.querySelectorAll('[data-floor]')) el.style.borderRadius = radius + 'px', el.style.clipPath = corners ? `polygon(${corners.map(p => p.map(n => n + 'px').join(' ')).join()})` : '';
  }

  _lastId = 0;
  _lastImageId = 0;
  _drag = null; // the cell where a drag began
  _lastSpriteId = 0;
  _elements = new Map(); // by sprite id
  _sheets = new Map(); // by keyOf in helpers/characters.js, once loaded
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
    let el = this._elements.get(sprite.id), sheet = this._sheets.get(this._keyOf(sprite));
    if (!el?.isConnected || !this.state.room) return;
    if (!sheet) return void this._loadSheet(sprite).then(() => this.state.sprites.includes(sprite) && this._showSprite(sprite), err => { console.error(err), (this.state.error = err.message), d.update(); });
    let [left, top] = this._standsAt(sprite);
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
    if (!this._view.iso) el.style.zIndex = sprite.y; // on the same image, those further down are in front
    else this._placed.set(sprite, el), this._arrange();
    showCharacter(el.querySelector('[data-figure]'), sheet, sprite, this._isWalking(sprite));
  }

  _figureOf = s => this._elements.get(s.id)?.querySelector('[data-figure]'); // what shows a sprite in the flat view, if it's there

  // Strings between hands, where it isn't drawn in 3D: on the page, and in pictures, which are still
  _strings = new Map(); // the elements of those that show, by sprite id
  _showStrings() {
    let { sprites } = this.state;
    if (!this._strings.size && !sprites.some(s => s.string)) return;
    showStrings(this._flatStrings(s => { let sheet = this._sheets.get(this._keyOf(s)), walks = this._isWalking(s), el = this._figureOf(s); return sheet?.model && el && { sheet, walks, beat: frameShown(el, sheet, walks) }; }), s => [this._elements.get(s.id), this._figureOf(s)], this._strings);
  }
  _flatStrings(look) { return flatStrings(this.state.sprites, look, this._view, this._view.iso && ((x, y, up) => this._groundAt(x, y, up)), this._walk?.taut); }

  // Takes a sprite's strings off it, its own and those to it
  _untie(sprite) {
    for (let s of this.state.sprites) if (s === sprite || s.string?.to === sprite.id) s.string = undefined;
  }

  _keyOf(sprite) { return keyOf(sprite, this._view.iso); }

  // The sheet of a character, { sheet } or { model }
  async _loadSheet(sprite) {
    let key = this._keyOf(sprite);
    if (!this._sheets.has(key)) this._sheets.set(key, await loadFigure(sprite, this._view.iso));
    return this._sheets.get(key);
  }

  _whole = new Map(); // models by id, for their variables. undefined while one loads
  _varied = new Map(); // the lists of those, since the page needs the same objects each time
  // A model as in its file, by id, or undefined until it's loaded
  _wholeOf(id) {
    if (!this._whole.has(id)) this._whole.set(id, undefined), loadModel(id).then(model => { this._whole.set(id, model), d.update(); }, () => {});
    return this._whole.get(id);
  }
  _variablesOf(x) {
    if (!x?.model) return NONE;
    let model = this._wholeOf(x.model), key = `${x.id ?? 'box'} ${actorKey(x)}`;
    if (!model?.variables) return NONE;
    if (!this._varied.has(key)) { let now = valuesOf(model, x.values); this._varied.set(key, model.variables.map(({ name, values }) => ({ name, value: now[name], values }))); }
    return this._varied.get(key);
  }

  // Has those that are 3D models be drawn again, after some changed
  _redrawFigures() {
    this._whole.clear(), this._varied.clear();
    for (let key of this._sheets.keys()) if (key.startsWith('model ')) this._sheets.delete(key);
    if (this.state.room) for (let s of this.state.sprites) if (s.model) this._showSprite(s);
  }

  _addSprite({ sheet, model, x, y, up, dir = 'down', height = HEIGHT, above = this.state.images[0]?.id ?? null }) {
    let sprite = { id: ++this._lastSpriteId, ...(model ? { model } : { sheet }), x, y, dir, height, above };
    this._putSprite(sprite, { x, y, up });
    this.state.sprites = [...this.state.sprites, sprite];
    this.state.sprite = sprite.id;
    this.state.placing = '';
    this._save();
    return sprite;
  }

  // What the camera keeps in view: about the middle of the selected character
  get _followed() {
    let sprite = this.state.tool === 'sprite' && this._sprite;
    if (!sprite) return sprite;
    let [x, y] = this._standsAt(sprite, this._seen);
    return { x, y: y - Math.round(sprite.height / 3) };
  }

  _followSprite() {
    if (!this._followed || !this._camera._room) return; // the page isn't showing the room yet
    this._camera.follow(this._followed);
    if (!this._walk) this._settle();
  }

  // Finishes catching up with someone who isn't walking.
  _settle = () => {
    if (this.state.room && !this._walk && this._followed && this._camera.track(this._followed)) requestAnimationFrame(this._settle);
  };

  // Where the mouse is on the picture, and on the floor
  _spot(ev) {
    let box = document.querySelector('[data-room]').getBoundingClientRect(), { zoom } = this.state;
    return [(ev.clientX - box.left) / zoom, (ev.clientY - box.top) / zoom];
  }

  // The floor under the mouse, where a character would stand, and how high: on a platform, or under a bridge, if that's what
  // it points at
  _roomPoint(ev) {
    // Not on floors that are off just now
    let cut = this._cut(), { ground } = this._heights();
    if (cut !== undefined) ground = groundOf([{ visible: true, rects: this._heights().list.filter(r => startOf(r) < cut).map(r => r.of) }]);
    let [x, y, up] = groundAt(this._seen, ground, ...this._spot(ev)).map(Math.round);
    return { x, y, up };
  }

  _keepInRoom({ x, y }) {
    let { width, height } = this._size;
    return { x: clamp(x, 0, width), y: clamp(y, 0, height) };
  }

  // Selects the frontmost character under the mouse and picks it up, or places a new one.
  _pressSprite(ev) {
    let { x, y, up } = this._roomPoint(ev), [left, top] = this._spot(ev), { images, placing } = this.state;
    let front = [null, ...images.map(i => i.id)].flatMap(id => this.state.spritesOn(id).sort((a, b) => this._seen.to(a.x, a.y)[1] - this._seen.to(b.x, b.y)[1])).reverse();
    let hit = front.find(s => {
      let sheet = this._sheets.get(s.sheet), f = s.model ? { width: s.height, y: -s.height * FEET, height: s.height } : sheet && spriteFrame(sheet, s), [sx, sy] = this._standsAt(s, this._seen);
      return f && Math.abs(left - sx) < f.width / 4 && top > sy + f.y && top < sy + f.y + f.height; // about half the frame is empty
    });
    this._stopWalk();
    if (hit) {
      this.state.sprite = hit.id;
      this._openUp();
      this._carry = { sprite: hit, dx: hit.x - x, dy: hit.y - y };
    } else if (placing && this._inRoom({ x, y })) this._addSprite({ ...(placing.startsWith('model:') ? { model: placing.slice(6) } : { sheet: placing }), x, y, up });
    else this.state.sprite = 0, this._openUp();
  }

  _solidMap = null;
  _solidFor = []; // what it was made from

  _solids() {
    let { layers, solid } = this.state, { iso, radius, corners } = this._view, shown = layers.filter(l => l.visible);
    let from = [this.state.room, solid, ...shown.flatMap(l => [l.rects, l.autotile])];
    if (this._solidMap && from.length === this._solidFor.length && from.every((x, i) => x === this._solidFor[i])) return this._solidMap;
    this._solidFor = from;
    return (this._solidMap = solidMap(this._size, { iso, radius, corners, ground: this._heights().ground }, { layers: shown, solid, shapesOf: this._shapesOf }));
  }

  // With a goal { legs: [[dir, px], ...], done }, walks those one after the other, each until something stops it.
  // Without one, walks the way of the last arrow key pressed that's still held, until there's none.
  // Whether someone moves: who walks, and those that are pulled along on strings
  _isWalking(sprite) { let walk = this._walk; return !!walk && (walk.sprite === sprite ? !!walk.moving : performance.now() - walk.towed.get(sprite)?.moved < 100); }

  // The strings on who walks, for a step (Leash in helpers/strings.js). Those pulled have fractions too, in walk.towed
  _leash(walk) {
    let body = s => { if (s === walk.sprite) return walk; if (!walk.towed.has(s)) walk.towed.set(s, { x: s.x, y: s.y, up: this._groundAt(s.x, s.y, s.up) }); return walk.towed.get(s); };
    return new Leash({
      view: this._view, sprites: this.state.sprites, taut: walk.taut, body,
      modelOf: s => s.model && (this._actorOf(s) || this._sheets.get(this._keyOf(s))?.model),
      go: (s, at, ux, uy, far) => {
        let { x, y } = at;
        slide(this._solids(), at, s.height, ux, uy, far), Object.assign(at, this._keepInRoom(at));
        if (Math.hypot(at.x - x, at.y - y) > far / 20) at.moved = performance.now();
      },
    }, walk.sprite);
  }

  _startWalk(sprite, goal) {
    if (this._passing) return void goal?.done(); // it's on its way through a portal
    if (this._walk) this._stopWalk();
    this._walk = { sprite, x: sprite.x, y: sprite.y, up: sprite.up, at: performance.now(), from: performance.now(), goal, towed: new Map(), taut: new Set() };
    if (sprite === this._sprite) this._followSprite();
    if (!goal) {
      this._walk.at -= 1000 / SPEED; // the first pixel at once, so that a tap moves it by one
      return this._step(performance.now());
    }
    this._walk.frame = requestAnimationFrame(this._step);
  }

  _steer = new Steer();
  _stick = null; // where a gamepad's left stick points, in degrees (stickOf in helpers/ways.js)
  _padFrame = 0;

  // Which way the arrow keys and the stick mean, on the floor. 3D models go in any, except in mazes, where there are four, as for drawn ones
  _wayHeld(sprite, now) {
    let { maze, space, camera } = this.state, keys = [...this._keys], stick = this._stick;
    if (maze || !sprite.model) { let dir = stick !== null && !maze ? sideOf(stick) : keys.at(-1); return dir && this._dirOf(dir); }
    if (stick !== null) return turnWay(stick, (this._view.iso ? 45 : 0) + (space ? camera.yaw : 0)); // on the screen, not along the tiles
    let way = this._steer.way(keys, now);
    return way && this._dirOf(way);
  }

  // Looks at the gamepads for as long as there are any
  _watchPads = () => {
    cancelAnimationFrame(this._padFrame);
    let pads = [...(navigator.getGamepads?.() || [])].filter(p => p?.connected), { room, maze, tool, walking } = this.state;
    if (pads.length) this._padFrame = requestAnimationFrame(this._watchPads);
    this._stick = room && !maze && !walking && tool === 'sprite' && this._sprite && !this._carry && isFront('room_builder') ? stickOf(pads) : null;
    if (this._stick !== null && !this._walk && !this._passing) this._startWalk(this._sprite);
  };

  _step = now => {
    let walk = this._walk, { sprite, goal } = walk, leg = goal?.legs[0], dir = goal ? leg?.[0] : this._wayHeld(sprite, now);
    if (!dir) return this._stopWalk();
    let far = (SPEED * clamp(now - walk.at, 0, 50)) / 1000;
    walk.at = now;
    turnWalk(walk, dir);
    sprite.dir = dir;
    let { x, y } = walk, [ux, uy] = stepOf(this._view, sprite.sheet, dir), leash = this._leash(walk);
    slide(this._solids(), walk, sprite.height, ux, uy, leg ? Math.min(far, leg[1]) : far);
    Object.assign(walk, this._keepInRoom(walk));
    let tugged = leash.pull(far); // whoever is on the other end is stuck
    for (let [s, at] of walk.towed) this._putSprite(s, { x: Math.round(at.x), y: Math.round(at.y), up: at.up }), this._showSprite(s);
    let ahead = (walk.x - x) * ux + (walk.y - y) * uy;
    let tiny = far < 0.1; // the first frame can come right away, which says nothing about being blocked
    if (!tiny) walk.moving = Math.hypot(walk.x - x, walk.y - y) > far / 20;
    if (leg && ((leg[1] -= ahead) < 0.01 || (!tiny && !walk.moving))) goal.legs.shift();
    this._putSprite(sprite, { x: Math.round(walk.x), y: Math.round(walk.y), up: walk.up });
    this._showSprite(sprite);
    this._stepSounds(walk, now);
    if (sprite === this._sprite && this._followed) this._camera.track(this._followed);
    if (this._checkPortals(walk, [ux, uy], !tiny && !tugged && ahead < far / 2)) return;
    walk.frame = requestAnimationFrame(this._step);
  };

  _lastWalk = null; // { sprite, at }, the undo group of walks without a pause between them

  _stopWalk() {
    let walk = this._walk;
    if (!walk) return;
    cancelAnimationFrame(walk.frame);
    this._walk = null;
    for (let s of [walk.sprite, ...walk.towed.keys()]) if (this.state.sprites.includes(s)) this._showSprite(s);
    this._settle();
    if (this._lastWalk?.sprite !== walk.sprite || Date.now() - this._lastWalk.at > 1000) this._lastWalk = { sprite: walk.sprite };
    this._lastWalk.at = Date.now();
    this._save(this._lastWalk);
    d.update();
    walk.goal?.done();
  }

  _opening = null; // the last room asked for
  _ready = null; // once rooms from before are in IndexedDB, and the list has been read

  async _begin() {
    try {
      await this._list();
    } catch (err) {
      console.error(err);
      this.state.error = "The browser's storage couldn't be read. Reload the page to try again.";
      d.update();
      throw err;
    }
  }

  _showModels() {
    let el = this._modelPicker, { models, stateful } = this.state, now = stateful?.model || '';
    if (!el?.isConnected) return;
    let names = [...new Set([...models.map(m => m.id), now])].filter(Boolean), key = names.join();
    if (el.dataset.names !== key) el.dataset.names = key, el.replaceChildren(new Option('None', ''), ...names.map(n => new Option(n, n)));
    el.value = now;
  }

  _figurePickers = new Map(); // the lists of models in the characters' panel, and whether each is for the selected one

  _showFigures() {
    let { models, sheets, placing } = this.state, ids = models.map(m => m.id), sprite = this._sprite;
    for (let [el, own] of this._figurePickers) {
      if (!el.isConnected) { this._figurePickers.delete(el); continue; }
      let now = own ? (sprite?.model ? `model:${sprite.model}` : sprite?.sheet || '') : placing.startsWith('model:') ? placing : '', all = [...new Set([...ids, ...(now.startsWith('model:') ? [now.slice(6)] : [])])], key = all.join();
      let group = (label, list) => { let g = document.createElement('optgroup'); g.label = label, g.append(...list); return g; };
      if (el.dataset.names !== key) el.dataset.names = key, el.replaceChildren(...(own ? [] : [new Option('Pick one', '')]), group('3D models', all.map(n => new Option(n, `model:${n}`))), ...(own ? [group('Drawn', sheets.map(n => new Option(n, n)))] : []));
      el.value = now;
    }
  }

  async _listModels() {
    this.state.models = await listModels().catch(err => (console.error(err), []));
    if (this.state.maze) this._refreshMaze();
    this._showModels(), this._showFigures();
    d.update();
  }

  async _list() {
    this.state.rooms = await listRooms();
    this._refreshPortals();
    this._refreshFootsteps();
    this._refreshActions();
    d.update();
  }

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
    await this._written; // what's still being saved
    let blobs = new Map(), stuck, saved;
    try {
      let json = await readRoom(id);
      if (!json) { this.state.error = "That room isn't in the project any more."; return null; }
      // It can have been changed by hand, so it's checked like any other file
      saved = await cleanRoom(json, this.state.palette.flatMap(hue => hue.colors), async path => {
        if (!blobs.has(path)) blobs.set(path, await getImage(path).catch(err => { stuck = err; throw err; }));
        return blobs.get(path);
      });
    } catch (err) {
      console.error(err);
      // Opening it without the image would save it that way.
      this.state.error = stuck ? `"${id}" can't be opened now, because its images couldn't be read. Reload the page to try again.` : `"${id}" can't be opened: ${err.message}.`;
      return null;
    }
    let keyed = ({ file, path, ...image }) => ({ ...image, key: path, blob: file }), room = { id, name: saved.name, ...frameOf(saved) };
    if (saved.maze) for (let t of saved.maze.types) t.images = t.images.map(keyed);
    return { ...saved, images: saved.images.map(keyed), room };
  }

  // To the room in a file, or the list with ''
  async _goTo(file) {
    await this._ready;
    if (!this._passing) this._traveler = null;
    let id = roomIdOf(file);
    if (this.state.room && this.state.room.id !== id) await this.actions.closeRoom();
    if (id && !this.state.room) await this.actions.openRoom({ id });
    d.update();
    if (id && this.state.room?.id !== id) throw new Error(this.state.error || `${file} couldn't be opened`);
  }

  // The open room's file was changed elsewhere, so this shows what's in it now
  async _again() {
    let { room, saving } = this.state;
    if (saving || this._drag || this._carry) return;
    let saved = await this._read(room.id);
    if (this.state.room !== room || this.state.saving) return;
    if (saved) this._open(saved.room, saved);
    d.update();
  }

  async _pack({ id }) {
    let saved = await this._read(id);
    return saved && packRoom({ ...saved, ...saved.room, ...(saved.music && { sound: await readFile(saved.music.file) }) });
  }

  _saved = ''; // the open room as last saved
  _unsaved = false; // whether saving failed
  _byHarness = false; // whether an outside program is making changes (helpers/room_harness.js)

  // Every change goes through here, so this is also what makes the steps to undo. Changes in a row that have
  // the same group (any object) make a single step.
  _save(group) {
    if (!this.state.room) return;
    if (this.state.maze) this._keyStates();
    this._record(this._opGroup || group);
    this._store();
    if (this.state.iso) this._showFloor();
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
      name: room.name, layers: layers.map(x => ({ ...x })), layer, images: images.map(x => ({ from: undefined, side: undefined, at: undefined, ...x })),
      portals: this.state.portals, footstep: this.state.footstep, music: this.state.music, sprites: sprites.map(x => ({ up: undefined, sheet: undefined, model: undefined, local: undefined, string: undefined, ...x })), // those too, so that undo takes them away again
      solid: this.state.solid, effects: this.state.effects,
      maze: this.state.maze, mazeStep: this._mazeStep || 0, subroom: this.state.subroom, mazeRoom: this.state.mazeRoom,
      selected, under: this._under, by: this._byHarness ? 'harness' : 'user',
    };
  }

  _record(group) {
    let same = (a, b) => a.length === b.length && a.every((x, i) => Object.keys(x).every(k => x[k] === b[i][k]));
    let was = this._now, now = this._copy();
    if (now.name === was.name && now.mazeStep === was.mazeStep && same(now.layers, was.layers) && same(now.images, was.images) && same(now.sprites, was.sprites) && now.solid === was.solid && now.portals === was.portals && now.footstep === was.footstep && now.music === was.music && now.effects === was.effects) return;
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
    this._refreshMusic();
    this._refreshPortals();
    this._refreshFootsteps();
    this._refreshActions();
    this.state.canUndo = this._undo.length > 0;
    this.state.canRedo = this._redo.length > 0;
    this._showFigures();
    for (let [image, el] of this._pictures) if (el.isConnected) this._fit(el, image); else this._pictures.delete(image);
  }

  _pictures = new Map(); // each image's element, for when its place changes

  _fit(el, { at }) {
    Object.assign(el.style, at ? { inset: 'auto', left: at.x + 'px', top: at.y + 'px', width: at.w + 'px', height: at.h + 'px', maxWidth: 'none', objectFit: 'fill' } : { inset: '', left: '', top: '', width: '', height: '', maxWidth: '', objectFit: '' });
  }

  // Puts the room back as it was in a copy.
  _restore(copy) {
    let { room, layers, images, sprites, tool } = this.state;
    if (this.state.sprite && copy.subroom !== this.state.subroom) this.state.sprite = 0;
    // A deleted image's file is normally still there, but another tab can have swept it.
    let back = copy.images.filter(x => !images.some(y => y.id === x.id));
    // Keeps the objects there are, so that the page only redraws what differs.
    let into = (list, copies) => copies.map(x => Object.assign(list.find(y => y.id === x.id) || {}, x));
    room.name = copy.name;
    if (copy.maze) {
      if (copy.subroom !== this.state.subroom) layers = images = sprites = []; // another subroom's
      Object.assign(this.state, { maze: copy.maze, subroom: copy.subroom, mazeRoom: copy.mazeRoom });
      this._mazeStep = copy.mazeStep, this._mazeSynced = null;
    }
    this.state.layers = into(layers, copy.layers);
    this.state.images = into(images, copy.images);
    this.state.sprites = into(sprites, copy.sprites);
    this.state.solid = copy.solid;
    this.state.effects = copy.effects;
    this.state.portals = copy.portals;
    this.state.footstep = copy.footstep;
    this.state.music = copy.music;
    for (let x of this.state.sprites) this._showSprite(x);
    if (!copy.images.length) this.state.hideTiles = false;
    if (this.state.iso) this._showFloor();
    this.state.layer = copy.layer;
    if (!this._layer) this.state.layer = copy.layers.at(-1).id;
    this._now = copy;
    this._group = this._nudges = null;
    let selectable = tool === 'select';
    this.state.selected = selectable ? copy.selected : [];
    this._under = selectable ? copy.under : new Map();
    this._store(back);
    this._showSteps();
    if (this.state.maze) this._refreshMaze();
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

  _written = null; // done once everything so far is saved, or couldn't be. Never rejects
  _writes = 0; // how many are on their way

  // Saves in the background. blobs are images whose files are to be written again.
  _store(blobs = []) {
    let { room, layers, layer, sprites, solid, effects } = this.state;
    let images = this.state.images.map(({ id, name, visible, key, from, side, at }) => ({ id, name, visible, key, from, side, at }));
    let { id, name } = room;
    let inside = this.state.maze ? this._mazeSaved() : { layers, layer, images, sprites, effects, ...(this.state.portals && { portals: this.state.portals }), ...(this.state.footstep && { footstep: this.state.footstep }) };
    let json = JSON.stringify({ version: VERSION, ...inside, ...(this.state.music && { music: this.state.music }), solid, look: this._look() });
    if (json + name === this._saved && !blobs.length) return;
    this._saved = json + name;
    this._writes++;
    this.state.saving = true;
    // Only the latest result says whether the room as it is now is saved.
    let mine = (this._latest = {}), write = saveRoom({ id, name, ...frameOf(room) }, JSON.parse(json), blobs.map(({ key, blob }) => ({ key, blob })));
    this._written = Promise.all([this._written, write.then(() => {
      if (mine !== this._latest) return;
      if (this._unsaved) this.state.error = '';
      this._unsaved = false;
    }, err => {
      console.error(err);
      if (mine !== this._latest) return;
      this._unsaved = true;
      this._saved = ''; // to try again on the next change
      this.state.error = "Your last changes aren't saved: the browser's storage may be full. Remove a room.";
    })]).then(async () => {
      if (--this._writes) return;
      this.state.saving = false;
      await this._list().catch(console.error);
    });
    emit('edit', { room: name, by: this._byHarness ? 'harness' : 'user' });
  }

  // How the room shows when it's opened. Changing that is no step to undo.
  _look() {
    let { zoom, space, hideTiles, homeCamera } = this.state;
    return { zoom, space, tilesHidden: hideTiles, camera: homeCamera };
  }

  _open(room, { layers, layer, images = [], sprites = [], solid = [], effects = [], look = {}, maze, subroom, mazeRoom, portals, footstep, music }) {
    if (this.state.walking) { this.state.walking = false; if (!this._passing) this._modeMusic(false); }
    for (let uri of this._uris.splice(0)) URL.revokeObjectURL(uri);
    this._ahead.clear();
    this._loaded.clear();
    if (maze) {
      let shown = new Map(); // by file, since subrooms share them
      maze = { ...maze, types: maze.types.map(t => ({ ...t, images: t.images.map(x => { if (!shown.has(x.blob)) shown.set(x.blob, this._withUri(x).uri); return { ...x, uri: shown.get(x.blob) }; }) })) };
      if (!maze.types.some(t => t.id === subroom)) subroom = roomOf(maze, maze.start.room).type;
      if (!maze.rooms.some(r => r.id === mazeRoom && r.type === subroom)) mazeRoom = (maze.rooms.find(r => r.id === maze.start.room && r.type === subroom) || maze.rooms.find(r => r.type === subroom))?.id || 0;
      ({ layers, layer, images, sprites, effects } = this._insideOf(maze, subroom, mazeRoom));
    } else images = images.map(x => this._withUri(x));
    this._mazeSynced = null;
    this._landed = [];
    Object.assign(this.state, { portals: portals || null, footstep: footstep || '', music: music || null, maze: maze || null, subroom: subroom || '', mazeRoom: mazeRoom || 0 });
    layers = layers.map(x => ({ ...x, autotile: !!x.autotile })); // rooms from before it don't say
    sayOpen('room_builder', roomPath(room.id));
    Object.assign(this.state, { room, layers, layer, images, sprites, solid, effects, sprite: 0, placing: '', fitting: 0, lighting: null, hideTiles: !!look.tilesHidden, menu: '', error: '', zoom: look.zoom === 2 ? 2 : 1, space: isIso(room.view) && !!look.space, homeCamera: cleanCamera(look.camera, room) });
    this._eye = this._eyeTo = null;
    this._outlined.clear();
    this._aim(this.state.homeCamera, true);
    this._select([]);
    this._lastId = Math.max(...layers.map(x => x.id));
    this._lastImageId = Math.max(0, ...images.map(x => x.id), ...(maze?.types || []).flatMap(t => t.images.map(x => x.id)));
    this._lastSpriteId = Math.max(0, ...sprites.map(x => x.id));
    this._elements.clear();
    this._placed.clear();
    this._rising.clear();
    this._shaken.clear();
    if (this.state.tool === 'sprite') this.actions.pickTool('sprite');
    if (this.state.hideTiles && this.state.tool === 'draw') this.actions.pickTool('select');
    this._saved = '';
    this._unsaved = false;
    this._undo = [];
    this._redo = [];
    this._group = null;
    this._now = this._copy();
    this._refreshMusic();
    this._showSteps();
    if (maze) this._refreshMaze();
  }

  // What drawing covers at the mouse: a tile of the grid, or a single pixel without snapping to it
  _cellAt(ev) {
    let { room, snap } = this.state, size = snap !== !!ev.shiftKey ? room.tile : 1;
    let [x, y] = this._seen.from(...this._spot(ev)).map(n => Math.floor(n / size) * size);
    return { x, y, w: size, h: size };
  }

  _inRoom({ x, y }) {
    let { width, height } = this._size;
    return x >= 0 && y >= 0 && x < width && y < height;
  }

  // What a drag covers so far. Outside the room, it stops at the edge.
  _dragArea(ev) {
    let { width, height } = this._size, { x, y, w, h } = this._cellAt(ev);
    return span(this._drag, { x: clamp(x, 0, width - w), y: clamp(y, 0, height - h), w, h });
  }

  // Set straight on the element, as it follows every mouse move. Without an area, the cursor hides.
  _showCursor(area) {
    let el = document.querySelector('[data-cursor]');
    if (!el) return;
    el.style.visibility = area ? 'visible' : 'hidden';
    if (!area) return;
    el.style.left = area.x + 'px';
    el.style.top = area.y + 'px';
    el.style.width = area.w + 'px';
    el.style.height = area.h + 'px';
    el.style.opacity = this._inRoom(area) ? 1 : 0.4;
    this._showCursorBox(el, area);
  }

  // The box that would stand on the cursor, if new rectangles are tall. The cursor lies on the floor, so the box's
  // corners go from the picture back to the floor, for the floor's own turning to put them in place.
  _showCursorBox(el, area) {
    let { iso, tall, low, rises, under, tool, erasing, color, pictured } = this.state, box = el.querySelector('[data-cursor-box]');
    if (!iso || !tall || erasing || tool !== 'draw') return void box?.remove();
    if (!box) {
      box = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      box.setAttribute('data-cursor-box', '');
      box.setAttribute('class', 'absolute inset-0 size-full overflow-visible');
      el.append(box);
    }
    let rect = { ...area, ...heightsOf({ tall, low, rises, under }) }, view = this._seen;
    let list = this.state.layers.flatMap(l => (l === this._layer ? [...cut(l.rects, area), rect] : l.visible ? l.rects : []));
    rect.bottom = bottomOf(rect, list);
    let at = points => points.map(p => view.from(...p)).map(([x, y]) => `${x - area.x},${y - area.y}`).join(' ');
    box.innerHTML = `<g opacity="${pictured() ? 0.4 : 0.8}">${sides(view, rect).map(s => `<polygon points="${at(s.points)}" class="fill-${color}"/><polygon points="${at(s.points)}" fill="black" opacity="${s.dark}"/>`).join('')}</g>
      <polygon points="${at(outline(view, rect))}" class="fill-none stroke-amber-400" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }

  _select(rects) {
    this.state.selected = rects;
    this._under = new Map();
    this._nudges = null;
    this._refreshPortals();
    this._refreshFootsteps();
    this._refreshActions();
    if (this._now) Object.assign(this._now, { selected: rects, under: this._under }); // to select them again on undo
  }

  // Selects the frontmost rectangle under the mouse, and its layer. With Shift, adds it to the selection or takes it out.
  _selectAt(ev) {
    document.activeElement?.blur(); // so that the keys are for the selection
    let { selected, layers, iso } = this.state, spot = this._spot(ev), view = this._seen, [x, y] = view.from(...spot);
    // Boxes hide what's behind them, on any layer.
    let boxes = iso && !this.state.hideTiles ? this._boxes() : [];
    let hits = view.lens && boxes.map(r => [r, hitOf(view, r, ...spot)]).filter(h => h[1] !== undefined).sort((a, b) => a[1] - b[1]);
    let box = (hits ? hits.at(view.lens.up < 0 ? 0 : -1)?.[0] : arrange(boxes, r => (view.turned ? view.turned(r) : r)).findLast(r => within(outline(view, r), ...spot)))?.of;
    for (let layer of layers.filter(l => l.visible).toReversed()) {
      let rect = box ? layer.rects.find(r => r === box) : layer.rects.find(r => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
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
      let { selected } = this.state, { width, height } = this._size;
      let rest = layer.rects.filter(r => !selected.includes(r));
      for (let gap of layer.rects.filter(r => selected.includes(r))) rest = closeGap(rest, gap, width, height);
      this._under.set(layer.id, rest);
    }
    return this._under.get(layer.id);
  }

  get _selectedLayers() {
    return this.state.layers.filter(l => l.rects.some(r => this.state.selected.includes(r)));
  }

  // While they stay selected, they cut into what was there to begin with, so passing over things doesn't eat them.
  _nudge(dx, dy) {
    let { selected } = this.state, { width, height } = this._size;
    // They move together, until the first one meets the room's edge.
    dx = clamp(dx, -Math.min(...selected.map(r => r.x)), Math.min(...selected.map(r => width - r.x - r.w)));
    dy = clamp(dy, -Math.min(...selected.map(r => r.y)), Math.min(...selected.map(r => height - r.y - r.h)));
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

  // Adds a shape given by its corners to a canvas's path
  _trace(ctx, points) {
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  // Around tiles and boxes, for painters to follow
  _paintLines(ctx, shapes) {
    Object.assign(ctx, { strokeStyle: LINE, lineWidth: 1.5, lineJoin: 'round' });
    for (let points of shapes) ctx.beginPath(), this._trace(ctx, points), ctx.stroke();
  }

  _linesOf = (rect, view = this._view) => [...sides(view, rect).map(s => s.points), ...tileTops(view, rect, this.state.room.tile)];

  _paintBox(ctx, rect, lines, view = this._view) {
    for (let { points, dark } of sides(view, rect)) {
      ctx.beginPath();
      this._trace(ctx, points);
      for (let color of [cssColor(rect.color), `rgb(0 0 0 / ${dark})`]) ctx.fillStyle = color, ctx.fill();
    }
    if (lines) this._paintLines(ctx, this._linesOf(rect, view));
  }

  // The visible layers' colors on the floor, seen from above. It's drawn flat, and then turned as one, or there'd be thin
  // lines where rectangles meet.
  async _flatCanvas(layers = this.state.layers) {
    await colorsReady(layers);
    let flat = Object.assign(document.createElement('canvas'), this._view.floor), ctx = flat.getContext('2d');
    for (let layer of layers.filter(l => l.visible)) {
      if (layer.autotile) {
        for (let { color, d } of this.state.shapesOf(layer)) {
          ctx.fillStyle = cssColor(color);
          ctx.fill(new Path2D(d));
        }
        continue;
      }
      for (let { x, y, w, h, color } of this.state.onFloor(layer)) {
        ctx.fillStyle = cssColor(color);
        ctx.fillRect(x, y, w, h);
      }
    }
    if (this._view.corners) ctx.globalCompositeOperation = 'destination-in', ctx.drawImage(this._floorShape(), 0, 0);
    return flat;
  }
  _floorShape() { let out = Object.assign(document.createElement('canvas'), this._view.floor), ctx = out.getContext('2d'); ctx.beginPath(), traceFloor(ctx, this._view), ctx.fill(); return out; }
  _hex(color) { return hexColor(color); }

  // The visible layers' tiles as a PNG, in the picture's size, without the image under them.
  // Where there are no tiles, it's transparent. With lines, for painters to follow, it's twice as big. turn: the side of an
  // isometric room to see it from.
  async _tilesCanvas({ boxes = true, lines = false, by = lines ? 2 : 1, turn = 0 } = {}) {
    let { layers, room } = this.state, view = turn ? viewOf(room, turn) : this._view, canvas = Object.assign(document.createElement('canvas'), { width: view.width * by, height: view.height * by });
    let flat = await this._flatCanvas(), ctx = canvas.getContext('2d');
    ctx.scale(by, by);
    ctx.save();
    ctx.transform(...view.matrix);
    ctx.beginPath();
    traceFloor(ctx, view);
    ctx.clip();
    ctx.drawImage(flat, 0, 0);
    ctx.restore();
    if (lines) for (let layer of layers.filter(l => l.visible && !l.autotile)) for (let r of this.state.onFloor(layer)) this._paintLines(ctx, tileTops(view, r, room.tile));
    if (boxes) for (let r of arrange(this._boxes(), r => (view.turned ? view.turned(r) : r))) this._paintBox(ctx, r, lines, view);
    return canvas;
  }

  // The parts of the visible images under the selected rectangles as one PNG, in their places, with
  // everything else transparent. It has the images' own size, or the largest one's if they differ.
  async _cutoutCanvas() {
    let { selected } = this.state, room = this._view;
    let stack = await this._stack(), shown = stack.map(x => x.img);
    if (!shown.length || !selected.length) return null;
    let first = stack.reduce((a, b) => (b.img.naturalWidth * b.img.naturalHeight > a.img.naturalWidth * a.img.naturalHeight ? b : a)), largest = first.img;
    let canvas = document.createElement('canvas');
    canvas.width = largest.naturalWidth;
    canvas.height = largest.naturalHeight;
    // This finds where a room's position is on the PNG, to the nearest whole pixel, so edges are sharp and rectangles
    // that touch still do.
    let whole = placeOf(largest, room, first.at), onImage = (x, y) => [((x - whole.x) * canvas.width) / whole.w, ((y - whole.y) * canvas.height) / whole.h];
    let ctx = canvas.getContext('2d');
    let trace = rect => this._trace(ctx, outline(room, rect).map(p => onImage(...p).map(Math.round)));
    ctx.beginPath();
    selected.forEach(trace);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    for (let { img, rect, at } of stack) {
      ctx.save();
      if (rect) ctx.beginPath(), trace(rect), ctx.clip();
      let { x, y, w, h } = placeOf(img, room, at), [left, top] = onImage(x, y), [right, bottom] = onImage(x + w, y + h);
      ctx.drawImage(img, left, top, right - left, bottom - top);
      ctx.restore();
    }
    return canvas;
  }

  // The pictures that show, bottom to top, without characters: { img, rect, at }, with a rect if only that part does.
  async _stack() {
    let { images, partsOn, shows } = this.state;
    let list = [null, ...images].flatMap(i => [...(i && shows(i) ? [{ image: i }] : []), ...partsOn(i?.id ?? null).filter(p => !p.cover)]);
    return Promise.all(list.map(async ({ image, rect }) => ({ img: await loadImage(image.uri), rect, at: image.at })));
  }

  // Where a part shows its image
  _shapeOf = ({ rect, image }) => (image.from ? swell(outline(this._view, rect)) : outline(this._view, rect));

  // Characters whose feet are further down than this are in front.
  _depth = ({ rect, front }) => (front ? rect.y + rect.h : 0);

  // Which picture a part shows at a time in seconds
  _frameAt = ({ frames, fps }, t) => Math.floor(t * rounds(fps / frames.length) * frames.length + 1e-6) % frames.length;

  // What the selected rectangles cover on the picture, and the id of the image that shows there. null if none are.
  _selectedPlace() {
    let { selected, images } = this.state, { width, height } = this._view;
    if (!selected.length) return null;
    let settled = this._heights().list, { x, y, w, h } = bounds(selected.flatMap(r => outline(this._view, settled.find(s => s.of === r) || r)));
    let left = clamp(Math.floor(x), 0, width - 1), top = clamp(Math.floor(y), 0, height - 1), box = settled.find(s => s.of === selected[0]);
    let own = (box && pictureOf(images.filter(i => i.visible && !i.side), box)) || images.find(this.state.shows);
    return { area: { x: left, y: top, w: clamp(Math.ceil(x + w) - left, 1, width - left), h: clamp(Math.ceil(y + h) - top, 1, height - top) }, image: own?.id };
  }

  // The effects that show now, the same list while nothing changes
  _shownEffects() {
    let { effects, layers } = this.state;
    if (!effects.some(e => e.when)) return effects;
    let on = effects.map(e => !e.when || layers.some(l => l.rects.some(r => r.states?.[r.state].name === e.when))), key = on.join();
    if (this._lit?.effects !== effects || this._lit.key !== key) this._lit = { effects, key, shown: effects.filter((e, i) => on[i]) };
    return this._lit.shown;
  }

  _livingOn = image => this._shownEffects().filter(e => e.image === image.id && LIVING.includes(e.kind) && e.kind !== 'shake');

  _living = new WeakMap(); // by effect, { key, living, ready }

  // An effect on its picture as that is now, or undefined until it's loaded. _living has its promise.
  _livingOf(effect) {
    let image = this.state.images.find(i => i.id === effect.image), key = image && image.uri + JSON.stringify(image.at), had = this._living.get(effect);
    if (!image) return;
    if (had?.key !== key) {
      this._living.set(effect, (had = { key }));
      had.ready = (this._ahead.get(image.uri) || loadImage(image.uri)).then(img => (had.living = new Living(effect, img, image.at, this._view)));
      had.ready.catch(() => {}); // the room was left meanwhile
    }
    return had.living;
  }

  _rising = new Map(); // by effect, its element

  // The boxes that show parts of an effect's picture, back to front
  _boxesOf(effect) {
    return [...this._placed].filter(([x]) => x.cover && x.image.id === effect.image).sort((a, b) => a[1].style.zIndex - b[1].style.zIndex).map(([x]) => x);
  }

  // Puts steam and the like right in front of the box that it comes from.
  _placeRising() {
    for (let [effect, el] of this._rising) {
      if (!el.isConnected) { this._rising.delete(effect); continue; }
      let boxes = this._boxesOf(effect), from = sourceOf(effect, this._view, boxes.map(x => x.rect)), part = boxes.find(x => x.rect === from);
      el.style.zIndex = part ? this._placed.get(part).style.zIndex : 0;
      Object.assign(el.style, { transition: FADE, opacity: part ? this._placed.get(part).style.opacity : '' });
    }
  }

  _shaken = new Set(); // the elements that are off their place

  _shakesOf = part => (part.cover ? this._shownEffects().find(e => e.kind === 'shake' && e.image === part.image.id && shakes(e, outline(this._view, part.rect))) : undefined);

  _shake(t) {
    if (!this._shaken.size && !this._shownEffects().some(e => e.kind === 'shake')) return;
    for (let [part, el] of this._placed) {
      let effect = part.cover && this._shakesOf(part), by = effect ? shakeAt(effect, t) : [0, 0], to = by.some(Boolean) ? `${by[0]}px ${by[1]}px` : '';
      if (el.style.translate !== to) el.style.translate = to;
      if (effect) this._shaken.add(el); else this._shaken.delete(el);
    }
  }

  _moving = new Set(); // { el, show } for each part with frames on the page
  _ambience = null; // the canvas that effects are drawn on
  _motion = 0; // the running loop's

  // Plays frames and effects while a room is open. The browser pauses it in tabs that don't show.
  _animate() {
    cancelAnimationFrame(this._motion);
    let still = matchMedia('(prefers-reduced-motion: reduce)'), pace = new Pace(), drawn, beat = 0;
    let step = now => {
      if (!this.state.room) return;
      this._motion = requestAnimationFrame(step);
      if (!still.matches && !this.state.paused && !this.state.maze && isFront('room_builder')) this._effectSounds(now, !this.state.space && (s => { let sheet = this._sheets.get(this._keyOf(s)), walks = this._isWalking(s), el = this._figureOf(s); return sheet?.model && el && { plays: walks ? sheet.walk : sheet.stand, beat: frameShown(el, sheet, walks) }; }));
      if (this.state.space) {
        if (still.matches) beat = 0;
        else if (this._space?.moves && !this.state.paused && pace.due(now)) beat = now / 1000;
        return void this._drawSpace(now, still.matches, beat);
      }
      this._showStrings();
      let t = still.matches ? 0 : now / 1000, effects = this._shownEffects(), fresh = drawn !== effects || [...this._moving].some(x => x.fresh);
      if ((!pace.due(now) || this.state.paused) && !fresh) return;
      for (let x of this._moving) {
        x.fresh = false;
        if (x.el.isConnected) x.show(t); else this._moving.delete(x);
      }
      this._shake(t);
      if (!this._ambience) return;
      let free = effects.filter(e => !e.image);
      this._ambience.style.display = free.length ? '' : 'none'; // blending takes long, even with nothing in it
      if (free.length) drawAmbience(this._ambience, free, t);
      drawn = effects;
    };
    this._motion = requestAnimationFrame(step);
  }

  // The room as it looks on the page, at a time in seconds for what moves.
  async _pictureCanvas(t = 0, shot) {
    if (this.state.space || shot) return this._spaceCanvas(t, shot);
    let { images, sprites, hideTiles, partsOn, spritesOn, shows, pictured, iso, boxes } = this.state, among = !pictured(), cut = this._cut();
    let loaded = new Map();
    for (let x of images) loaded.set(x, await loadImage(x.uri));
    let effects = this._shownEffects(), living = effects.filter(e => images.some(i => i.id === e.image) && LIVING.includes(e.kind) && e.kind !== 'shake');
    for (let e of living) if (!this._livingOf(e)) await this._living.get(e).ready;
    for (let x of sprites) await this._loadSheet(x);
    let tiles = await this._tilesCanvas({ boxes: !among, lines: this.state.lines, by: 1 });
    let canvas = document.createElement('canvas');
    canvas.width = tiles.width;
    canvas.height = tiles.height;
    let ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.save();
    ctx.setTransform(...this._view.matrix);
    ctx.beginPath();
    traceFloor(ctx, this._view);
    if (!iso || !images.length) ctx.fill();
    ctx.restore();
    if (among && !hideTiles) ctx.drawImage(tiles, 0, 0);
    let picture = (image, shape) => {
      let img = loaded.get(image), { x, y, w, h } = placeOf(img, canvas, image.at);
      ctx.save();
      if (shape) {
        ctx.beginPath();
        this._trace(ctx, shape);
        ctx.clip();
      }
      ctx.drawImage(img, x, y, w, h);
      ctx.imageSmoothingEnabled = false;
      for (let e of living) if (e.image === image.id && shownOn(e, shape && bounds(shape))) {
        let it = this._livingOf(e);
        it.draw(t);
        ctx.drawImage(it.canvas, e.x, e.y, e.w, e.h);
      }
      ctx.restore();
    };
    let rise = effect => {
      let over = document.createElement('canvas');
      mountRising(over, effect)(t);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(over, effect.x, effect.y, over.width / SCALE, over.height / SCALE);
      ctx.restore();
    };
    let strings = this._flatStrings(s => { let sheet = this._sheets.get(this._keyOf(s)); return sheet?.model && { sheet, walks: false, beat: 0 }; }), drawn = new Set();
    let person = x => {
      let sheet = this._sheets.get(this._keyOf(x)), { img } = sheet, f = spriteFrame(sheet, x), [left, top] = this._standsAt(x).map(Math.round), by = 1 / f.scale;
      ctx.drawImage(img, -f.offsetX(f.still) * by, -f.offsetY * by, f.width * by, f.height * by, left + f.x, top + f.y, f.width, f.height);
      drawn.add(x);
      for (let { sprite, other, points } of strings) if ((sprite === x || other === x) && drawn.has(sprite) && drawn.has(other)) { // with whoever is in front
        ctx.save(), ctx.beginPath();
        for (let p of points) ctx.lineTo(...p);
        Object.assign(ctx, { strokeStyle: '#000', lineWidth: THICK, lineJoin: 'round', lineCap: 'round' }), ctx.stroke(), ctx.restore();
      }
    };
    for (let image of [null, ...images]) {
      let on = image?.id ?? null;
      if (image && shows(image)) picture(image);
      let things = [
        ...partsOn(on).map(p => ({ it: p, at: this._depth(p), draw: () => {
          let off = this._shakesOf(p), by = off ? shakeAt(off, t) : [0, 0];
          ctx.save();
          ctx.translate(...by);
          picture(p.frames[this._frameAt(p, t)], this._shapeOf(p));
          ctx.restore();
        } })),
        ...(image ? [] : boxes(false)).map(r => ({ it: r, at: 1, draw: () => this._paintBox(ctx, r, this.state.lines) })),
        ...spritesOn(on).map(s => ({ it: s, at: s.y, draw: () => person(s) })),
      ];
      if (iso) things = things.filter(x => !this._isOff(x.it, cut));
      let flat = things.filter(x => !iso && x.it.frames && !x.it.front), rest = things.filter(x => !flat.includes(x));
      let all = [...flat, ...(iso ? arrange(rest, x => this._areaOf(x.it)) : rest.sort((a, b) => a.at - b.at))];
      // What rises comes right after its box, or after nothing if that isn't there.
      let from = new Map((image ? this.state.risingOn(image) : []).map(e => {
        let boxes = partsOn(on).filter(p => p.cover && p.image.id === e.image), order = iso ? arrange(boxes, x => this._areaOf(x)) : boxes, rect = sourceOf(e, this._view, order.map(p => p.rect));
        return [e, boxes.find(p => p.rect === rect)];
      }));
      for (let [e, part] of from) if (!part) rise(e);
      for (let x of all) {
        x.draw();
        for (let [e, part] of from) if (part && part === x.it) rise(e);
      }
    }
    effects = effects.filter(e => !e.image);
    if (effects.length) {
      let over = Object.assign(document.createElement('canvas'), { width: canvas.width * SCALE, height: canvas.height * SCALE });
      drawAmbience(over, effects, t);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(over, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    ctx.globalAlpha = 0.4;
    if (!hideTiles && !among) ctx.drawImage(tiles, 0, 0);
    return canvas;
  }

  // The visible layers' tiles as JSON that explains itself, to paste into a prompt.
  async _json() {
    let { room, layers, iso } = this.state, { width, height } = this._size;
    let plain = rects => ({ fill: null, rects: rects.map(({ x, y, w, h, color, ...r }) => ({ x, y, w, h, color, ...heightsOf(r) })) });
    let shown = layers.filter(l => l.visible).map(l => ({ name: l.name, autotile: l.autotile, ...(iso ? plain(l.rects) : tidy(l.rects, width, height)) }));
    let colors = new Set(shown.flatMap(l => [l.fill, ...l.rects.map(r => r.color)]).filter(Boolean));
    let line = value => JSON.stringify(value);
    let list = (items, indent) => (items.length ? `[\n${items.map(x => indent + '  ' + x).join(',\n')}\n${indent}]` : '[]');
    await colorsReady(this.state.layers);
    return `{
  "about": "${iso ? `Isometric map. x, y, w and h are in pixels on a flat floor; x: 0, y: 0 is its far corner, x grows down to the right and y grows down to the left. A place on the floor is at (x - y + ${height}, (x + y) / 2 + ${room.headroom}) on the picture, which is ${this._view.width} x ${this._view.height} px. Rects with tall stand up from the floor as boxes, that many px high. Those with rises are ramps, from low px (0 if not given) up to tall, toward the side where x or y grows (x+, y+) or gets less (x-, y-). Characters walk on top of boxes and ramps, and can step up or down 12 px at once. Those with under are bridges: open from the ground up to that many px, so that characters can also walk below.` : 'Top-down map. x, y, w and h are in pixels; x: 0, y: 0 is the top-left corner, x grows to the right and y grows down.'} Layers go from bottom to top. A layer's fill covers the whole map, under its rects. Characters can't walk where the topmost color is one of solidColors.${shown.some(l => l.autotile) ? ' In layers with autotile, rects of the same color that touch, even at a corner, are one shape with rounded corners, set in a little from the edges of its rects.' : ''}",
  "name": ${line(room.name)},
  "width": ${width},
  "height": ${height},
  "tileSizeInPixels": ${room.tile},
  "colors": ${line(Object.fromEntries([...colors].map(c => [c, hexColor(c)])))},
  "solidColors": ${line([...colors].filter(c => this.state.solid.includes(c)))},
  "layers": ${list(shown.map(l => `{ "name": ${line(l.name)}, ${l.autotile ? '"autotile": true, ' : ''}"fill": ${line(l.fill)}, "rects": ${list(l.rects.map(x => line(x)), '    ')} }`), '  ')}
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
    this._showCursor(onStage && this._cellAt(ev));
  }

  // Without a color, erases.
  _draw(area, color, layer = this._layer, heights = {}) {
    layer.rects = cut(layer.rects, area);
    if (color) layer.rects.push({ ...area, color, ...(this.state.iso && heightsOf(heights)) });
    layer.visible = true; // drawing on a hidden layer shows it
    this._save();
  }

  _deleteSelected() {
    for (let layer of this._selectedLayers) layer.rects = this._lift(layer);
    this._save();
    this._select([]); // after saving, so that undo selects them again
  }

  // Makes the selected rectangles stand up from the floor, or lie flat with tall: 0. Only changes what's given.
  _raise(heights) {
    let changes = new Map(this.state.selected.map(r => { let { tall, low, rises, under, ...flat } = r; return [r, { ...flat, ...heightsOf({ tall, low, rises, under, ...heights }) }]; }));
    for (let [r, now] of changes) if (['tall', 'low', 'rises', 'under'].every(k => r[k] === now[k])) changes.delete(r);
    if (!changes.size) return;
    this._replace(changes);
    this._save();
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
    if (this.state.space && !this._drag && !this._carry && (ev.button === 1 || (ev.button === 0 && ev.altKey)) && ev.target.closest?.('[data-stage]')) {
      ev.preventDefault();
      document.activeElement?.blur();
      this._orbit = { x: ev.clientX, y: ev.clientY, button: ev.button };
      this._showCursor(null);
      document.querySelector('[data-stage]').style.cursor = 'move';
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
    let cell = this._cellAt(ev);
    if (this.state.hideTiles || !this._inRoom(cell)) return;
    this._drag = cell;
    this.state.erasing = ev.button === 2;
    this._showCursor(this._dragArea(ev));
    d.update();
  };

  _onPointerMove = ev => {
    if (!this.state.room) return;
    if (this._orbit) {
      let { x, y, button } = this._orbit, { yaw, pitch } = this._eyeTo;
      this._orbit = { x: ev.clientX, y: ev.clientY, button };
      this._aim({ yaw: yaw - (ev.clientX - x) * 0.4, pitch: pitch + (ev.clientY - y) * 0.3 }, true);
      d.update();
      return;
    }
    if (this._pan) {
      this._camera.pan(ev.clientX - this._pan.x, ev.clientY - this._pan.y);
      this._pan = { x: ev.clientX, y: ev.clientY };
      return;
    }
    if (this._carry) {
      let { sprite, dx, dy } = this._carry, { x, y, up } = this._roomPoint(ev);
      this._putSprite(sprite, { ...this._keepInRoom({ x: x + dx, y: y + dy }), up });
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

  _orbit = null; // { x, y, button }, where the mouse was, while it moves the 3D view's camera around

  _endPan() {
    this._pan = this._orbit = null;
    let stage = document.querySelector('[data-stage]');
    if (stage) stage.style.cursor = '';
  }

  _onPointerUp = ev => {
    if (this._orbit && ev.button === this._orbit.button) return this._endPan();
    if (this._pan && ev.button === 0) return this._endPan();
    if (this._carry && ev.button === 0) return this._putDown();
    if (!this._drag || ev.button !== (this.state.erasing ? 2 : 0)) return;
    this._draw(this._dragArea(ev), this.state.erasing ? null : this.state.color, this._layer, this.state);
    this._endDrag();
    this._hover(ev);
  };

  _onPointerCancel = () => {
    if (this._pan || this._orbit) this._endPan();
    if (this._carry) this._putDown();
    if (this._drag) this._endDrag();
    this._showCursor(null);
  };

  _onPointerOut = ev => {
    if (!ev.relatedTarget && !this._drag) this._showCursor(null); // left the window
  };

  _onKeyDown = ev => {
    if (!isFront('room_builder')) return;
    if (this.state.maze && this._mazeKey(ev)) return;
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && this.state.room && !ev.target.closest?.('input, textarea')) {
      let key = ev.key.toLowerCase(), undo = key === 'z' && !ev.shiftKey;
      if (undo || key === 'z' || (key === 'y' && !ev.shiftKey)) {
        ev.preventDefault();
        if (undo) this.actions.undo();
        else this.actions.redo();
        d.update();
        return;
      }
    }
    if (this.state.space && ['q', 'e'].includes(ev.key.toLowerCase()) && !ev.repeat && !ev.target.closest?.('input, select, textarea') && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      this.actions.turnBy(ev.key.toLowerCase() === 'q' ? 1 : -1);
      d.update();
      return;
    }
    if (this.state.tool === 'sprite' && this._sprite && !this._carry && !ev.target.closest?.('input, textarea') && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      if (['PageUp', 'PageDown'].includes(ev.key) && this.state.iso) {
        ev.preventDefault();
        this.actions.changeFloor(ev.key === 'PageUp' ? 1 : -1);
        d.update();
        return;
      }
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
      // The primary button. Enter presses a button that has the focus, though
      if ((ev.code === 'KeyK' || (ev.key === 'Enter' && !ev.target.closest?.('button'))) && !ev.target.closest?.('select') && !ev.repeat && this.actions.primary()) {
        ev.preventDefault();
        d.update();
        return;
      }
      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault();
        this.actions.removeSprite();
        d.update();
        return;
      }
    }
    if (ev.key === 'Enter' && !ev.repeat && !ev.target.closest?.('input, button, select, textarea') && !ev.ctrlKey && !ev.altKey && !ev.metaKey && this._nextState()) {
      ev.preventDefault();
      d.update();
      return;
    }
    if (this.state.selected.length && !ev.target.closest?.('input, select, textarea') && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      let step = ev.shiftKey ? this.state.room.tile : 1;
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
    this._openUp();
    this._stopWalk();
    this._select([]);
    if (this._drag) this._showCursor(null);
    this._endDrag();
  };

  _onKeyUp = ev => {
    if (!isFront('room_builder')) return void this._keys.clear();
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

  // The browser asks whether to leave while something isn't saved yet.
  _onBeforeUnload = ev => {
    this._save();
    if (this._writes || this._unsaved) ev.preventDefault();
  };

  // What fails in a handler or while the page is drawn would only be in the browser's console. This says it on the page,
  // and to the bridge (/events).
  _onFail = ev => {
    let err = ev.reason ?? ev.error, what = err?.message || ev.message || String(err);
    if (!err || what === this._failure) return; // the same again, as when every drawing fails
    this._failure = what;
    emit('error', { message: what, stack: String(err.stack || '').slice(0, 2000) });
    this.state.error = `Something went wrong: ${what}`;
    try {
      d.update();
    } catch {} // it's what failed
  };

  _listeners = {
    error: this._onFail,
    unhandledrejection: this._onFail,
    pointerdown: this._onPointerDown,
    pointermove: this._onPointerMove,
    pointerup: this._onPointerUp,
    pointercancel: this._onPointerCancel,
    pointerout: this._onPointerOut,
    keydown: this._onKeyDown,
    keyup: this._onKeyUp,
    blur: this._onBlur,
    pagehide: this._onPageHide,
    beforeunload: this._onBeforeUnload,
    resize: this._onResize,
    gamepadconnected: this._watchPads,
  };

  actions = {
    init: async () => {
      let here = (this._here = {});
      this._ready ||= this._begin();
      if (!(await guard()) || this._here !== here) return; // or it was left meanwhile
      for (let [type, fn] of Object.entries(this._listeners)) window.addEventListener(type, fn);
      this._deaf ||= hearFiles(what => {
        if (what.files?.some(p => p.startsWith('rooms/'))) this._list().catch(console.error);
        if (this.state.room && what.files?.includes(roomPath(this.state.room.id))) this._again().catch(console.error);
      });
      this._deafToModels ||= hearFiles(what => { if (what.files && touchModels(what.files)) this._spaceFrom = null, this._redrawFigures(), this._listModels(); }, { own: true }); // a 3D model changed, here or in another tab
      this._watchPads();
      startBridge((this._bridge = harness(this)));
      this._musicDeaf ||= this._hearMusicFiles();
      this._shell?.();
      this._shell = listenToShell('room_builder', { open: file => this._goTo(file), flush: async () => { this._stopWalk(); this._save(); await this._written; if (this._unsaved) throw new Error(this.state.error); } });
      this._spaceFrom = null; // models may have changed in their editor
      this._redrawFigures();
      this._listModels();
    },

    destroy: () => {
      this._here = null;
      for (let [type, fn] of Object.entries(this._listeners)) window.removeEventListener(type, fn);
      cancelAnimationFrame(this._padFrame), (this._stick = null);
      stopBridge(this._bridge);
      this._deaf?.();
      this._deaf = null;
      this._musicDeaf?.(), (this._musicDeaf = null), this._listen(false);
      this._deafToModels?.(), (this._deafToModels = null);
      this._shell?.(), (this._shell = null);
      this._drag = this._carry = null;
      this._stopWalk();
      this._save();
      this._ready = null; // the next time may be in another project
      this._sizes?.disconnect();
    },

    create: async () => {
      let { setup } = this.state, [cols, rows, tile, headroom, footroom, radius] = ['cols', 'rows', 'tile', 'headroom', 'footroom', 'radius'].map(k => Math.round(Number(setup[k])));
      let frame = frameOf({ cols, rows, tile, view: setup.view || undefined, walls: Number(setup.walls), headroom, footroom, radius }), wrong = wrongFrame(frame);
      if (wrong) return void (this.state.error = wrong + '.');
      await this._ready;
      let name = this.state.setup.name.trim() || `Room ${this.state.rooms.length + 1}`, id = await newRoomId(name, paneFolder('rooms'));
      if (this.state.room) return;
      let { width: w, height: h } = sizeOf(frame), ground = { id: 1, name: 'Ground', visible: true, autotile: false, rects: [{ x: 0, y: 0, w, h, color: 'green-500' }] }, content = { layers: [ground], layer: ground.id };
      this._open({ id, name, ...frame }, frame.view === 'maze' ? { maze: newMaze({ sides: frame.walls, radius: h / 2, content }), look: { space: true } } : content);
      this.state.setup.name = '';
      this._save();
    },

    // How a new room is seen: 'isometric', or '' for top-down
    pickWalls: walls => { this.state.setup.walls = walls; },
    pickView: view => { this.state.setup.view = view; if (view === 'maze' && this.state.setup.rows < 20) this.state.setup.rows = 35; this.state.setup.headroom = view === 'maze' ? 800 : HEADROOM; }, // the walls of a maze are high

    openRoom: async ({ id }) => {
      let opening = (this._opening = {}), saved = await this._read(id);
      if (!saved || opening !== this._opening || this.state.room) return; // another was picked meanwhile
      this._open(saved.room, saved);
      this.state.error = saved.notes.join(' ');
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
      let id, notes, images = [];
      try {
        let { name, cols, rows, tile, view, walls, headroom, footroom, radius, images: files, sound, ...saved } = await unpackRoom(file, this.state.palette.flatMap(hue => hue.colors));
        notes = saved.notes;
        id = await newRoomId(name, paneFolder('rooms'));
        let kept = new Map(), keep = async files => { // several subrooms of a maze can have the same file
          let out = [];
          for (let { file, path, ...image } of files) {
            let known = kept.get(file), stored = known?.stored ?? (await storeBest(id, file).catch(() => notes.push(`"${image.name}" couldn't be read as an image.`) && 0));
            if (!known) kept.set(file, { stored });
            if (stored === 0) continue;
            if (stored) out.push({ ...image, key: stored.key, blob: stored.blob });
            else if (!known) notes.push(noRoomFor(image.name));
            if (stored && !stored.exact && !known) notes.push(onlyACopyOf(image.name));
          }
          return out;
        };
        images = await keep(files);
        if (saved.maze) for (let t of saved.maze.types) t.images = await keep(t.images);
        if (saved.music) saved.music = await keepSound(saved.music, sound, notes);
        if (this.state.room) throw new Error('another room was opened meanwhile');
        let names = (await listRooms()).map(x => x.name), free = name;
        for (let n = 2; names.includes(free); n++) free = `${name} (${n})`;
        this._open({ id, name: free, ...frameOf({ cols, rows, tile, view, walls, headroom, footroom, radius }) }, { ...saved, images });
        this._store();
        await this._written;
        if (this._unsaved) {
          this.state.room = null; // before anyone draws on it
          throw new Error("the browser's storage is full. Delete a room first");
        }
        this.state.error = notes.join(' ');
      } catch (err) {
        if (id) deleteRoom(id).catch(console.error);
        this.state.error = `"${file.name}" couldn't be imported: ${err.message}.`;
      } finally {
        this.state.importing = false;
      }
    },

    closeRoom: async sure => {
      this._stopWalk();
      this._save();
      let leaving = this.state.room;
      await this._written;
      if (this.state.room !== leaving) return;
      if (this._unsaved && !sure && !confirm("Your last changes aren't saved, and will be lost. Leave this room?")) return;
      this._showCursor(null);
      this._select([]);
      sayOpen('room_builder', '');
      if (!this._passing) this._listen(false); // through a portal, the next room's takes over
      Object.assign(this.state, { room: null, images: [], sprites: [], sprite: 0, menu: '', error: '', maze: null, walking: false });
    },

    removeRoom: async (room, sure) => {
      if (!sure && !confirm(`Delete "${room.name}"? This can't be undone.`)) return;
      await deleteRoom(room.id);
      await this._list();
    },

    save: () => this._save(),

    undo: () => this._travel(this._undo, this._redo),
    redo: () => this._travel(this._redo, this._undo),

    // Adds image files on top of the other images.
    addImages: async files => {
      let { room } = this.state, errors = [], group = {};
      for (let file of files) {
        let id = ++this._lastImageId, stored = null;
        let slow = setTimeout(() => {
          this.state.error = `"${file.name}" still isn't stored. The browser's storage may be stuck: if this stays, reload the page and add it again.`;
          emit('error', { message: 'storing an image takes too long', size: file.size });
          d.update();
        }, 8000);
        try {
          stored = await storeBest(room.id, file);
        } catch (err) {
          console.error(err);
          errors.push(`"${file.name}" couldn't be read as an image.`);
          continue;
        } finally {
          clearTimeout(slow);
        }
        if (this.state.room !== room) { // left meanwhile
          if (stored) deleteImage(stored.key).catch(console.error);
          return;
        }
        if (!stored) {
          errors.push(noRoomFor(file.name));
          continue;
        }
        if (!stored.exact) errors.push(onlyACopyOf(file.name));
        let name = file.name.replace(/\.[^.]+$/, '');
        this.state.images = [...this.state.images, this._withUri({ id, name, visible: true, ...(this.state.turn && { side: this.state.turn }), key: stored.key, blob: stored.blob })];
        this._save(group);
      }
      if (errors.length) this.state.error = errors.join(' ');
      else if (/still isn't stored/.test(this.state.error)) this.state.error = '';
    },

    mountPicture: (el, image) => {
      if (!this.state.room) return;
      this._pictures.set(image, el);
      this._fit(el, image);
    },

    // Where an image goes on the picture, in px. Without `at`, it covers the room again. values has some of x, y, w, h.
    placeImage: async (image, values) => {
      if (values) {
        let at = { ...placeOf(await loadImage(image.uri), this._view, image.at), ...values };
        for (let k in at) at[k] = Math.round(at[k] * 10) / 10;
        if (!isPlace(at)) return;
        image.at = at;
      } else delete image.at;
      if (this.state.fitting === image.id) this.state.place = placeOf(await loadImage(image.uri), this._view, image.at);
      this._save();
    },

    // From how high up on an image is the picture of an upper floor. 0: it's for the whole room.
    setFloor: (image, from) => {
      from = clamp(Math.round(Number(from)) || 0, 0, MAX / 4);
      if (from) image.from = from;
      else delete image.from;
      this._save();
    },

    // Which side of an isometric room an image is painted from, 0 to 3. All but 0 only show in 3D, turned to that side.
    setSide: (image, side) => {
      if ([1, 2, 3].includes(Number(side))) image.side = Number(side);
      else delete image.side;
      this._save();
    },

    // Opens or closes what's under an image's name on the list. Its place is only known once it's loaded.
    fitImage: async image => {
      if (this.state.fitting === image.id) return void (this.state.fitting = 0);
      this.state.place = placeOf(await loadImage(image.uri), this._view, image.at);
      this.state.fitting = image.id;
    },

    // Everything has its lines already, in colors that are only there while this is on.
    toggleLines: () => {
      let on = (this.state.lines = !this.state.lines), { style } = document.documentElement, line = way => `linear-gradient(${way}, ${LINE} 0 0.6px, transparent 0.6px calc(100% - 0.6px), ${LINE} calc(100% - 0.6px))`;
      style.setProperty('--tile-line', on ? LINE : 'transparent');
      style.setProperty('--tile-lines', on ? `${line('to right')}, ${line('to bottom')}` : 'none');
    },

    // A flat rectangle of the floor
    mountTiles: (el, { x, y, w, h }) => {
      if (!this.state.room) return; // closed meanwhile, as in the others
      let { tile } = this.state.room;
      el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;background-image:var(--tile-lines, none);background-size:${tile}px ${tile}px;background-position:${-x % tile}px ${-y % tile}px`;
    },

    // Where there are several floors, moves the selected character to the next one up (1) or down (-1) at the same spot.
    changeFloor: by => {
      let sprite = this._sprite, to = sprite && this.state.floorFrom(sprite, by);
      if (to === undefined || to === null) return;
      this.actions.setSprite({ up: to });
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
      if (this.state.effects.some(e => e.image === image.id)) this.state.effects = this.state.effects.filter(e => e.image !== image.id);
      let without = r => ({ ...r, states: r.states.map(s => this._without(s, image.id)) });
      this._replace(new Map(this.state.layers.flatMap(l => l.rects).filter(r => r.states?.some(s => this._without(s, image.id) !== s)).map(r => [r, without(r)])));
      // Its characters go on the one under it.
      for (let x of this.state.spritesOn(null)) if (x.above === image.id) x.above = (images[i - 1] || images[i + 1])?.id ?? null;
      if (!this.state.images.length) this.state.hideTiles = false;
      this._save();
    },

    // Shows the part of an image that a state does, in place on an element with a canvas.
    mountPart: (el, part) => {
      if (!this.state.room) return;
      let { rect, frames } = part, view = this._view, canvas = el.querySelector('canvas');
      let shape = this._shapeOf(part), { x, y, w, h } = bounds(shape);
      Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', zIndex: this._depth(part) });
      if (view.iso) {
        if (!part.cover) el.style.clipPath = `polygon(${shape.map(p => `${p[0] - x}px ${p[1] - y}px`).join(', ')})`;
        this._placed.set(part, el);
        this._arrange();
      }
      let draw = (img, at) => {
        // The canvas has as many pixels as that part of the image.
        let place = placeOf(img, view, at), byX = place.w / img.naturalWidth, byY = place.h / img.naturalHeight;
        let left = (x - place.x) / byX, top = (y - place.y) / byY;
        // Whole pixels, so none are blended: it can reach a bit past the rectangle, where the element cuts it off.
        let x1 = Math.floor(left), y1 = Math.floor(top);
        canvas.width = Math.ceil(left + w / byX) - x1;
        canvas.height = Math.ceil(top + h / byY) - y1;
        let ctx = canvas.getContext('2d');
        // A room can have many covers, so they're cut out here once, not by the browser each time that it draws them.
        if (part.cover) trace(ctx, shape.map(p => [(p[0] - place.x) / byX - x1, (p[1] - place.y) / byY - y1])), ctx.clip();
        ctx.drawImage(img, -x1, -y1);
        Object.assign(canvas.style, { left: (x1 - left) * byX + 'px', top: (y1 - top) * byY + 'px', width: canvas.width * byX + 'px', height: canvas.height * byY + 'px' });
      };
      let shown = -1;
      let show = t => {
        let i = this._frameAt(part, t), { uri, at } = frames[i], img = this._loaded.get(uri);
        if (i === shown) return;
        if (img) draw(img, at);
        else if (shown >= 0) return; // until it's loaded, the one before stays
        else this._ahead.get(uri)?.then(img => draw(img, at), () => {});
        shown = i;
      };
      show(0);
      if (frames.length > 1) this._moving.add({ el, show });
    },

    // Lays an element flat on the floor, so that what's in it can go by the floor's pixels.
    mountFloor: el => {
      if (!this.state.room) return;
      let { iso, floor, matrix, css } = el.querySelector('[data-cursor]') ? this._seen : this._view;
      if (iso) Object.assign(el.style, { inset: 'auto', left: 0, top: 0, width: floor.width + 'px', height: floor.height + 'px', transformOrigin: '0 0', transform: css || `matrix(${matrix})` });
      if (iso && !el.querySelector('[data-cursor]')) Object.assign(el.style, { overflow: 'hidden', borderRadius: this._view.radius + 'px', clipPath: this._view.corners ? `polygon(${this._view.corners.map(p => p.map(n => n + 'px').join(' ')).join()})` : '' }), el.setAttribute('data-floor', ''); // autotiled shapes go on past the room's edges
      // Rectangles go on for half a px, or there'd be thin lines where they meet. A transparent border has the background's color.
      if (iso && el.hasAttribute('data-floor')) el.classList.add('[&>div>div]:box-content', '[&>div>div]:border', '[&>div>div]:border-transparent', '[&>div>div]:-m-px', '[&>div>div]:[clip-path:inset(0.5px)]');
    },

    // Draws a tall rectangle as a box, or what's around a selected one.
    mountBox: (el, rect) => {
      if (!this.state.room) return;
      let shape = outline(this._view, rect), { x, y, w, h } = bounds(shape), at = points => points.map(p => `${p[0] - x},${p[1] - y}`).join(' ');
      Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      el.innerHTML = `<svg class="absolute inset-0 size-full overflow-visible">${sides(this._view, rect).map(s => `<polygon points="${at(s.points)}" class="fill-${rect.color}"/><polygon points="${at(s.points)}" fill="black" opacity="${s.dark}"/>`).join('')}<path d="${this._linesOf(rect).map(points => `M${at(points)}Z`).join('')}" fill="none" stroke-width="1.2" stroke-linejoin="round" style="stroke:var(--tile-line, transparent)"/></svg>`;
      this._placed.set(rect, el);
      this._arrange();
    },

    mountSelected: (el, rect) => {
      if (!this.state.room) return;
      this._outlined.set(el, rect);
      let shape = outline(this._seen, rect), { x, y, w, h } = bounds(shape);
      Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      if (!this._view.iso) return;
      let points = shape.map(p => `${p[0] - x},${p[1] - y}`).join(' ');
      el.innerHTML = `<svg class="absolute inset-0 size-full overflow-visible animate-pulse fill-none"><polygon points="${points}" class="stroke-amber-900" stroke-width="5" stroke-linejoin="round"/><polygon points="${points}" class="stroke-amber-400" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
    },

    // px that new rectangles, or the selected ones, stand up from the floor
    setTall: n => {
      n = clamp(Math.round(Number(n)) || 0, 0, MAX / 4);
      if (this.state.selected.length) this._raise({ tall: n });
      else this.state.tall = n;
    },

    // Where ramps start from, below how high they go
    setLow: n => {
      n = clamp(Math.round(Number(n)) || 0, 0, MAX / 4);
      if (this.state.selected.length) this._raise({ low: Math.min(n, ...this.state.selected.map(r => Math.max(0, (r.tall || 0) - 1))) });
      else this.state.low = n;
    },

    // Makes bridges, open from the ground up to that many px, or closed again with 0
    setUnder: n => {
      n = clamp(Math.round(Number(n)) || 0, 0, MAX / 4);
      let below = r => Math.max(0, (r.rises ? r.low || 0 : r.tall || 0) - 1); // the deck has to be over it
      if (this.state.selected.length) this._raise({ under: Math.min(n, ...this.state.selected.map(below)) });
      else this.state.under = Math.min(n, below(this.state));
    },

    // Has the selected boxes show as a 3D model, or as themselves with ''. facing: quarters it's turned. Boxes get the states
    // that the model has, unless they have some, and then they block characters as far as they're wide.
    setModel: async (model, facing) => {
      let list = this.state.selected.filter(r => r.tall), names = model ? await loadModel(model).then(looksOfModel, () => []) : [];
      this._replace(new Map(list.map(r => {
        let { model: was, facing: way, spin, states, state, values, ...rest } = r, now = (facing ?? way ?? 0) % 4;
        return [r, { ...rest, ...statesFor(r, model || undefined, names), ...(model && { model, ...(now && { facing: now }), ...(spin && { spin }), ...(was === model && values && { values }) }) }];
      })));
      this._save();
    },

    // Turns the selected models by any angle, in degrees, on top of their quarters
    setSpin: spin => { let n = ((Math.round(Number(spin)) || 0) % 360 + 360) % 360; this._replace(new Map(this.state.selected.filter(r => r.model).map(r => { let { spin: _, ...rest } = r; return [r, n ? { ...rest, spin: n } : rest]; }))); this._save(); },

    // The list of models beside a selected box
    mountModels: el => { this._modelPicker = el; this._showModels(); },

    // Opens the selected box's model in the model editor, or a new one of its size, with the paintings around it to work from
    toZones: async () => {
      await this._written;
      goTo('zone_editor');
    },
    editModel: async () => {
      let rect = this.state.stateful, id = rect?.model;
      if (!rect?.tall || !this.state.iso) return;
      if (!id) {
        let name = `${this.state.room.name} part`.slice(0, 60), box = this._boxes().find(b => sameBox(b, rect)) || rect, bottom = box.under || box.bottom || 0, size = [rect.w, rect.h, Math.max(1, Math.round((rect.tall - bottom) / RISE))];
        id = await newModelId(name);
        let pictures = await this._picturesAround(box).catch(err => (console.error(err), {}));
        await saveModel(id, { name, size, parts: [] });
        await savePictures(id, pictures);
        await this.actions.setModel(id, 0);
      }
      await this.actions.openModel(id);
      return id;
    },
    // Without an id, it's the list of all models
    openModel: async id => {
      await this._written;
      goTo('model_editor', { file: id ? modelPath(id) : '' });
    },

    // Makes ramps, toward one of RISES (helpers/view.js), or flat tops again with ''
    setRises: rises => {
      if (this.state.selected.length) this._raise({ rises: rises || undefined });
      else this.state.rises = rises;
    },

    // How round an isometric floor's corners are, in px
    setRadius: n => {
      n = clamp(Math.round(Number(n)) || 0, 0, MAX);
      if (!this.state.iso || n === this.state.room.radius) return;
      this.state.room = { ...this.state.room, radius: n };
      this._showFloor();
      this._save();
    },

    mountAmbience: el => {
      if (!this.state.room) return;
      let { width, height } = this._view;
      Object.assign(el, { width: width * SCALE, height: height * SCALE });
      this._ambience = el;
      this._animate();
    },

    // An effect on an image, or on a part of one
    mountLight: (el, effect, part) => {
      if (!this.state.room) return;
      let box = part && bounds(this._shapeOf(part)), was, show;
      this._moving.add({ el, fresh: true, show: t => {
        let living = this._livingOf(effect);
        if (!living || (part && this._placed.get(part)?.style.opacity === '0')) return; // it hasn't loaded, or its floor is off
        if (living !== was) show = mountLiving(el, (was = living), box, part && this._shapeOf(part));
        show(t);
      } });
    },

    mountRising: (el, effect) => {
      if (!this.state.room) return;
      let show = mountRising(el, effect);
      this._rising.set(effect, el);
      this._placeRising();
      this._moving.add({ el, show: t => { if (el.style.opacity !== '0') show(t); } });
    },

    // Shows on the map where the effect is that's open on the list.
    mountEffect: (el, { x, y, w, h }) => { el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; },

    // Around what's selected, on the picture that shows there, or in the middle of the room
    addEffect: () => {
      let place = this._selectedPlace(), { width, height } = this._view, image = place?.image ?? this.state.images[0]?.id;
      let effect = { kind: image ? 'pulse' : 'glow', color: '#facc15', strength: 0.6, ...(place?.area || { x: Math.round(width / 2) - 60, y: Math.round(height / 2) - 60, w: 120, h: 120 }), ...(image && { image }) };
      if (this.state.effects.length >= 100) return void (this.state.error = 'A room can have up to 100 effects.');
      this.state.effects = [...this.state.effects, effect];
      this.state.lighting = effect;
      this._save();
    },

    toggleMotion: () => { this.state.paused = !this.state.paused; },

    openEffect: effect => { this.state.lighting = this.state.lighting === effect ? null : effect; },

    // values has some of its fields. What can't be is left as it was.
    setEffect: (effect, values) => {
      let next = { ...effect, ...values }, { width, height } = this._view;
      if (LIVING.includes(next.kind) && !next.image) next.image = this.state.images[0]?.id;
      if (!next.image) delete next.image;
      for (let k of ['x', 'y', 'w', 'h']) next[k] = Math.round(next[k]) || 0;
      next.x = clamp(next.x, 0, width - 1);
      next.y = clamp(next.y, 0, height - 1);
      next.w = clamp(next.w, 1, width - next.x);
      next.h = clamp(next.h, 1, height - next.y);
      next = cleanEffect(next, width, height) || { ...effect };
      this.state.effects = this.state.effects.map(e => (e === effect ? next : e));
      if (this.state.lighting === effect) this.state.lighting = next;
      this._save();
    },

    // Moves it to what's selected.
    placeEffect: effect => {
      let place = this._selectedPlace();
      if (place) this.actions.setEffect(effect, { ...place.area, ...(effect.image && place.image && { image: place.image }) });
    },

    removeEffect: effect => {
      this.state.effects = this.state.effects.filter(e => e !== effect);
      if (this.state.lighting === effect) this.state.lighting = null;
      this._save();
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

    // Drawing needs the tiles, so they show with it. Hiding them goes on to selecting.
    pickTool: tool => {
      if (tool === 'draw' && this.state.hideTiles) this.actions.toggleTiles();
      this._select([]);
      this._showCursor(null);
      this._stopWalk();
      this.state.tool = tool;
      let { sprites, sheets } = this.state;
      this.state.placing = tool === 'sprite' && !sprites.length ? sheets[0] : '';
      if (tool === 'sprite' && !this._sprite) this.state.sprite = sprites[0]?.id || 0;
      this._openUp();
    },

    mountSprite: async (el, sprite) => {
      this._elements.set(sprite.id, el);
      this._showSprite(sprite);
    },

    mountSheet: async (el, name) => {
      showCharacter(el, await loadCharacter(name), { height: HEIGHT, dir: 'down' }, false);
    },

    pickSheet: name => {
      this.state.placing = this.state.placing === name ? '' : name;
      this.state.sprite = 0;
      this._showFigures();
      this._openUp();
    },

    // The lists of 3D models. own: for the selected character, and not for placing a new one
    mountFigures: (el, own) => { this._figurePickers.set(el, own); this._showFigures(); },

    // Has the selected character be another one, where it is: a sheet, or `model:` and a 3D model's id
    dressSprite: name => this.actions.setSprite(name.startsWith('model:') ? { model: name.slice(6) } : { sheet: name }),

    // Sets a variable of the selected sprite's model, or of the selected boxes' (helpers/variables.js)
    setSpriteValue: async (name, value, sprite = this._sprite) => { let values = unusual(await loadModel(sprite.model), { ...sprite.values, [name]: value }); this.actions.setSprite({ values }, sprite); },
    setBoxValue: async (name, value) => {
      let list = this.state.selected.filter(r => r.model), models = new Map(await Promise.all([...new Set(list.map(r => r.model))].map(async id => [id, await loadModel(id)])));
      this._replace(new Map(list.map(r => { let { values, ...rest } = r, now = unusual(models.get(r.model), { ...values, [name]: value }); return [r, now ? { ...rest, values: now } : rest]; })));
      this._save();
    },

    // values: { above, height, sheet or model, walk, stand, values: of its variables, ... }
    setSprite: (values, sprite = this._sprite) => {
      this._stopWalk();
      Object.assign(sprite, values);
      if (values.model) delete sprite.sheet;
      else if (values.sheet) delete sprite.model, this._untie(sprite); // drawn ones have no hands
      if (('model' in values || 'sheet' in values) && !('values' in values)) delete sprite.values; // another one has others
      for (let key of ['walk', 'stand', 'values']) if (key in values && !values[key]) delete sprite[key];
      if ('x' in values || 'y' in values || 'up' in values) this._putSprite(sprite, { x: sprite.x, y: sprite.y, up: values.up });
      this._showSprite(sprite);
      this._save();
    },

    // Ties a sprite's hand to another's: { to: that one's id, or 0 for no string, hand, toHand, length }, each only if it changes
    setString: (values, sprite = this._sprite) => {
      let { to, ...rest } = { ...USUAL_STRING, ...sprite.string, ...values }, [least, most] = LENGTHS;
      if (sprite.string || to) sprite.string = to ? { to, ...rest, length: Math.min(most, Math.max(least, Math.round(rest.length) || USUAL_STRING.length)) } : undefined;
      if (this._stringing?.sprite !== sprite || Object.keys(values).join() !== 'length') this._stringing = { sprite };
      this._save(this._stringing); // dragging the slider is one step
    },

    removeSprite: (sprite = this._sprite) => {
      this._stopWalk();
      this._untie(sprite);
      this.state.sprites = this.state.sprites.filter(x => x !== sprite);
      if (this.state.sprite === sprite.id) this.state.sprite = 0;
      this._openUp();
      this._save();
    },

    toggleTiles: () => {
      if (this.state.selected.length) document.activeElement?.blur(); // so that Enter goes on to their next state, not here
      this.state.hideTiles = !this.state.hideTiles;
      if (this.state.hideTiles && this.state.tool === 'draw') this.actions.pickTool('select');
      this._drawPortals();
      this._store();
    },

    // From the side that it's seen from
    exportPng: async () => this._download(await this._tilesCanvas({ lines: this.state.lines, turn: this.state.turn }), this.state.room.name + (this.state.turn ? ` side ${this.state.turn}` : '')),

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

    toggleSnap: () => { this.state.snap = !this.state.snap; },

    toggleZoom: () => {
      this.state.zoom = this.state.zoom === 1 ? 2 : 1;
      this._showCursor(null);
      this._camera.zoom(this.state.zoom, this._followed);
      this._store();
    },

    // Shows an isometric room in 3D, or as the flat picture again.
    toggleSpace: () => {
      this.state.space = !this.state.space && this.state.iso;
      this._eye = this._eyeTo;
      if (this.state.menu === 'camera') this.state.menu = '';
      this._showCamera();
      this._store();
    },

    // Turns the 3D view to the next quarter: 1 is clockwise, -1 is back.
    turnBy: by => {
      if (!this.state.space) return;
      let at = this._eyeTo.yaw / 90;
      this._aim({ yaw: (by > 0 ? Math.floor(at + 0.001) + 1 : Math.ceil(at - 0.001) - 1) * 90 });
    },

    turnTo: turn => { this._aim({ yaw: turn * 90 }); },

    // values: some of yaw, pitch, fov, scale and at, as in helpers/lens.js
    aimCamera: (values, now) => { if (this.state.space) this._aim(values, now); },
    // The same from the fields, which are text
    aimField: (key, value) => {
      let { x, y, up } = this.state.aim, n = Number(value);
      if (String(value).trim() === '' || !Number.isFinite(n)) return void this._showCamera();
      // 360 is 0, where the slider would jump to
      this.actions.aimCamera(key in LIMITS ? { [key]: key === 'yaw' && n === 360 ? 359 : n } : { at: Object.values({ x, y, up, [key]: n }).map(Number) }, key in LIMITS);
    },
    // Has the room open like this from now on
    keepCamera: () => { this.state.homeCamera = this.state.camera; this._store(); },
    homeCamera: () => { this.actions.aimCamera({ at: null, ...this.state.homeCamera }); },
    usualCamera: () => { this.actions.aimCamera({ ...USUAL, at: null, yaw: Math.round(this._eyeTo.yaw / 90) * 90 }); },

    ...mazeActions(this),
    ...portalActions(this),
    ...footstepActions(this),
    ...musicActions(this),
    ...actionActions(this),

    mountSpace: async el => {
      this._space?.close();
      this._space = this._spaceFrom = null;
      try {
        this._space = spaceIn(el, () => this.actions.mountSpace(el));
        await this._loadSpace();
      } catch (err) {
        console.error(err);
        this._space = null;
        Object.assign(this.state, { space: false, turn: 0, error: `The 3D view didn't work: ${err.message}` });
        d.update();
      }
    },

    unmountSpace: el => {
      if (this._space && !el.contains(this._space.canvas)) return; // another one is there already
      this._space?.close();
      this._space = this._spaceFrom = null;
    },

    mountRoom: async () => {
      if (!this.state.room) return;
      this._showFloor();
      let { room, zoom } = this.state, { width, height } = this._view;
      this._camera.layout({ x: width, y: height }, zoom);
      // The stage only scrolls once Tailwind has built its classes, which it starts after this.
      await new Promise(resolve => setTimeout(resolve));
      await window.wfTailwindIdle?.();
      if (this.state.room !== room) return;
      this._camera.center();
      if (this._followed) this._camera.follow(this._followed, true);
      this._sizes?.disconnect(); // panels beside it open and close
      (this._sizes = new ResizeObserver(() => this.state.room && document.querySelector('[data-stage]') && this._camera.resized())).observe(document.querySelector('[data-stage]'));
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

Object.defineProperties(RoomBuilder.prototype, Object.getOwnPropertyDescriptors(mazeParts));
Object.defineProperties(RoomBuilder.prototype, Object.getOwnPropertyDescriptors(portalParts));
Object.defineProperties(RoomBuilder.prototype, Object.getOwnPropertyDescriptors(footstepParts));
Object.defineProperties(RoomBuilder.prototype, Object.getOwnPropertyDescriptors(musicParts));
Object.defineProperties(RoomBuilder.prototype, Object.getOwnPropertyDescriptors(actionParts));
