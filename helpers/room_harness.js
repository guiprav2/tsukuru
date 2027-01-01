import { editorFileOps } from './files_harness.js';
import { actionOps } from './action_edit.js';
import { footstepOps } from './footstep_edit.js';
import { musicOps } from './music_edit.js';
import { portalOps } from './portal_edit.js';
import { KINDS, LIVING, cleanEffect } from './ambience.js';
import { HEIGHT } from './characters.js';
import { WAYS, isWay } from './ways.js';
import { keys, remove } from './db.js';
import { setLoop } from './ambience.js';
import { listRooms, readRoom } from './room_store.js';
import { HEADROOM, MAX, RADIUS, TILE, TILES, VERSION, frameOf, sizeOf, wrongFrame } from './room_format.js';
import { LIMITS, cleanCamera } from './lens.js';
import { RISES, groundAt, heightsOf, viewOf } from './view.js';
import { loadModel } from './models.js';
import * as tips from './tips.js';
import { unusual } from './variables.js';
import { mazeOps } from './maze_harness.js';
import { HANDS, LENGTHS, USUAL as USUAL_STRING } from './strings.js';

// Operations for an outside program, through the bridge: everything a user can do in the room builder (controllers/
// room_builder.js). Each is [help, function(args)]. When you add a feature for users, add its operation here too.
// Positions and sizes are whole pixels, or the room's tiles with `tiles: true`. Layers and images go by id or name.

let fail = text => { throw new Error(text); };
let same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
let flag = (x, what) => (typeof x === 'boolean' ? x : fail(`${what} should be true or false`));
let text = (x, what) => (typeof x === 'string' && x.trim() ? x.trim() : fail(`${what} should be some text`));

function pick(list, x, what) {
  let found = list.filter(i => i.id === x);
  if (!found.length) found = list.filter(i => same(i.name, x));
  if (found.length === 1) return found[0];
  let all = list.map(i => `"${i.name}" (${JSON.stringify(i.id)})`).join(', ') || 'none';
  fail(found.length ? `Several are named "${x}", so use an id: ${all}` : `There's no ${what} ${JSON.stringify(x)}. There's: ${all}`);
}

async function toBase64(blob) {
  let uri = await new Promise(done => {
    let reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.readAsDataURL(blob);
  });
  return uri.slice(uri.indexOf(',') + 1);
}

// Returns run(op, args), for the bridge.
export function harness(app) {
  let { state, actions } = app;
  let room = () => state.room || fail('No room is open. See rooms.list, then room.open or room.create');
  let tilesShown = () => { room(); if (state.hideTiles) fail('The tiles are hidden, so they can\'t be drawn on. Use tiles.show first'); };
  let layer = x => { room(); return x === undefined ? app._layer : pick(state.layers, x, 'layer'); };
  let image = x => { room(); return pick(state.images, x, 'image'); };
  let color = x => (state.palette.some(hue => hue.colors.includes(x)) ? x : fail(`"${x}" isn't a color here. Use a Tailwind one, like green-500, or black or white`));
  let size = () => sizeOf(room());
  let picture = () => viewOf(room());
  let height = (x, what = 'tall') => {
    if (x && !state.iso) fail('Only rectangles in isometric rooms can be tall');
    return Number.isInteger(x) && x >= 0 && x <= MAX / 4 ? x : fail(`${what} should be whole pixels, from 0 to ${MAX / 4}`);
  };

  // { tall, low, rises, under } from what's given, or else from before
  let heights = (a, was = {}) => {
    let { tall = 0, low = 0, rises, under = 0 } = { ...was, ...Object.fromEntries(['tall', 'low', 'rises', 'under'].filter(k => a[k] !== undefined).map(k => [k, a[k]])) };
    height(tall);
    height(low, 'low');
    if (rises && !RISES.includes(rises)) fail(`rises is one of ${RISES.join(', ')}, or "" for a flat top`);
    if (rises && tall && low >= tall) fail('low should be less than tall');
    height(under, 'under');
    if (under && under >= (rises ? low : tall)) fail(rises ? 'under should be less than low, where the ramp starts' : 'under should be less than tall');
    return { tall, low, rises: rises || undefined, under };
  };

  // A position or size in pixels, from those or from tiles
  let length = (x, what, tiles) => (Number.isInteger(x) ? (tiles ? x * room().tile : x) : fail(`${what} should be a whole number of ${tiles ? 'tiles' : 'pixels'}`));
  let area = ({ x, y, w, h, tiles }, all = {}) => {
    tiles ??= all.tiles;
    let a = { x: length(x, 'x', tiles), y: length(y, 'y', tiles), w: length(w, 'w', tiles), h: length(h, 'h', tiles) };
    let { width, height } = size();
    if (a.w <= 0 || a.h <= 0) fail('w and h should be more than 0');
    if (a.x < 0 || a.y < 0 || a.x + a.w > width || a.y + a.h > height) fail(`${JSON.stringify({ x, y, w, h })} goes outside the room, which is ${width}×${height} px`);
    return a;
  };
  let areas = a => (a.rects === undefined ? [a] : Array.isArray(a.rects) && a.rects.length ? a.rects : fail('rects should be a list'));

  let named = id => state.images.find(i => i.id === id)?.name ?? null;
  let rect = r => ({
    x: r.x, y: r.y, w: r.w, h: r.h, color: r.color, ...heightsOf(r),
    ...(r.states && { state: r.states[r.state].name, states: r.states.map(s => ({ ...s, image: named(s.image), ...(s.frames && { frames: s.frames.map(named) }) })) }),
  });
  let selection = () => state.selected.map(r => ({ layer: state.layers.find(l => l.rects.includes(r))?.name, ...rect(r) }));
  let picked = () => { room(); if (!state.selected.length) fail('Nothing is selected. Use select.set first'); };
  let about = l => ({ id: l.id, name: l.name, visible: l.visible, autotile: l.autotile, current: l.id === state.layer, rects: l.rects.length });
  let aboutImage = i => ({ id: i.id, name: i.name, visible: state.isSeen(i), ...(i.at && { at: i.at }), ...(i.side && { side: i.side }), ...(i.from ? { from: i.from } : state.inStates(i) && { onlyForStates: true }) });
  let aboutRoom = () => ({ id: room().id, name: room().name, ...size(), ...frameOf(room()), ...(state.iso && { picture: { width: picture().width, height: picture().height } }) });
  let file = async (canvas, name) => {
    let blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    return blob ? { name: `${name}.png`, mime: 'image/png', width: canvas.width, height: canvas.height, base64: await toBase64(blob) } : fail("The PNG couldn't be made");
  };
  // Moves a layer or image `by` places, or to a place counted from the bottom, one step at a time as the buttons do.
  let shift = (list, item, { by, to }, step) => {
    let from = list().indexOf(item), end = to ?? from + by;
    if (!Number.isInteger(end)) fail('Give by (1 is forward, -1 is back) or to (0 is the bottom)');
    if (!(end in list())) fail(`There are ${list().length}, so that's out of range`);
    while (list().indexOf(item) !== end) step(item, Math.sign(end - list().indexOf(item)));
    return list().map(x => x.name);
  };
  // What a picture has that the room doesn't, checked, or undefined
  let shotOf = ({ camera, poses, w, h }) => {
    if (!camera && !poses && !w && !h) return;
    if (state.room?.view !== 'isometric') fail('camera, poses, w and h are only for isometric rooms');
    let px = (n, key) => (n === undefined || (Number.isInteger(n) && n >= 16 && n <= 2000) ? n : fail(`${key} should be whole px, from 16 to 2000`));
    if ((w === undefined) !== (h === undefined)) fail('Give both w and h');
    let to = cleanCamera(camera || state.camera, state.room);
    if (poses && !Array.isArray(poses)) fail('poses should be a list');
    return { camera: to, w: px(w, 'w'), h: px(h, 'h'), poses: (poses || []).map(p => ({ ...looks(p), sprite: sprite(p.sprite).id, ...(p.step !== undefined && { step: (Number.isInteger(p.step) && p.step >= 0 && p.step < (sprite(p.sprite).model ? 1000 : 4)) ? p.step : fail('step is from 0 to 3, or for 3D models, a frame of what they play while walking') }) })) };
  };
  let leave = async sure => {
    if (!state.room) return;
    app._save();
    await app._written;
    if (app._unsaved && !sure) fail(`${state.error} Leaving the room would lose them. Pass sure: true to do it anyway`);
    await actions.closeRoom(true);
    // The next room needs a stage of its own, with its size, so this one has to be off the page before that opens.
    for (let start = Date.now(); Date.now() - start < 8000 && document.querySelector('[data-stage]'); ) { // busy computers take a while
      d.update();
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    if (document.querySelector('[data-stage]')) fail("The room is closed, but the page still shows it. Try again");
  };

  let travel = (way, { steps = 1 }) => {
    room();
    if (!Number.isInteger(steps) || steps < 1) fail('steps should be a whole number from 1');
    let list = () => (way === 'undo' ? app._undo : app._redo), by = [];
    if (list().length < steps) fail(`Steps there are to ${way}: ${list().length}`);
    while (by.length < steps) {
      let who = (way === 'undo' ? app._now : list().at(-1)).by;
      if (!actions[way]()) fail(`${by.length} of ${steps} done. ${state.error}`);
      by.push(who);
    }
    return { [way === 'undo' ? 'undone' : 'redone']: by, canUndo: app._undo.length, canRedo: app._redo.length };
  };

  let sprite = x => {
    room();
    let list = state.sprites.map(s => ({ id: s.id, name: s.model || s.sheet }));
    let found = x === undefined ? app._sprite || (list.length === 1 ? list[0] : fail('No sprite is selected, so say which: { sprite }')) : pick(list, x, 'sprite');
    return state.sprites.find(s => s.id === found.id);
  };
  let aboutSprite = s => ({ id: s.id, ...(s.model ? { model: s.model } : { sheet: s.sheet }), x: s.x, y: s.y, ...(app._heights().ground && { up: Math.round(app._groundAt(s.x, s.y, s.up)) }), dir: s.dir, height: s.height, ...(s.local && { local: true }), ...(s.walk && { walk: s.walk }), ...(s.stand && { stand: s.stand }), ...(s.string && { string: s.string }), ...(s.values && { values: s.values }), above: state.images.find(i => i.id === s.above)?.name ?? null, selected: s.id === state.sprite });
  // Who it is, if that's given
  let figure = ({ sheet, model }) => {
    if (sheet !== undefined && model !== undefined) fail('Give a sheet or a model, not both');
    if (model !== undefined) return state.models.some(m => m.id === model) ? { model } : fail(`There's no model "${model}"`);
    if (sheet !== undefined) return state.sheets.includes(sheet) ? { sheet } : fail(`sheet is one of ${state.sheets.join(', ')}`);
  };
  // The values of a model's variables after changing some, without the usual ones
  let variedWith = async (id, was, change) => {
    let model = id ? await loadModel(id).catch(err => fail(err.message)) : fail('Only 3D models have variables');
    for (let [name, value] of Object.entries(change)) { let v = (model.variables || []).find(v => v.name === name) || fail(`${id} has no variable "${name}", only: ${(model.variables || []).map(v => v.name).join(', ') || 'none'}`); if (!v.values.includes(value)) fail(`${name} is one of ${v.values.join(', ')}`); }
    return unusual(model, { ...was, ...change });
  };
  // The checked values among those given
  let looks = a => {
    let out = {}, room = size();
    for (let [k, max] of [['x', room.width], ['y', room.height]]) if (a[k] !== undefined) out[k] = Number.isInteger(a[k]) && a[k] >= 0 && a[k] <= max ? a[k] : fail(`${k} should be whole pixels in the room, from 0 to ${max}`);
    if (a.up !== undefined) out.up = height(a.up, 'up');
    if (a.dir !== undefined) out.dir = isWay(a.dir) ? a.dir : fail(`dir is one of ${WAYS.join(', ')}, or whole degrees from down through right, 0 to 359`);
    if (a.height !== undefined) out.height = Number.isInteger(a.height) && a.height >= 24 && a.height <= 160 ? a.height : fail('height should be from 24 to 160');
    if (a.above !== undefined) out.above = a.above === null ? null : image(a.above).id;
    return out;
  };

  let ops = {
    'state.get': ['() the open room, its layers and images (bottom to top), selection, color, tool, and any message shown', () => ({
      ...(state.room
        ? { room: aboutRoom(), layers: state.layers.map(about), images: state.images.map(aboutImage), sprites: state.sprites.map(aboutSprite), selected: selection(), zoom: state.zoom, tool: state.tool, snap: state.snap, ...(state.iso && { tall: state.tall, low: state.low, rises: state.rises, space: state.space, camera: state.camera, defaultCamera: state.homeCamera }), color: state.color, solid: state.solid, effects: state.effects, tilesHidden: state.hideTiles, canUndo: app._undo.length, canRedo: app._redo.length }
        : { room: null, rooms: ops['rooms.list'][1]() }),
      touched: tips.lastTouched() || undefined,
    })],
    'storage.get': ['() how much space this site uses in the browser, and may use, in MB, and the names of rooms that are still saved the old way, in tiles', async () => {
      let { usage, quota } = await navigator.storage.estimate(), roomsInTiles = [];
      for (let { id, name } of await listRooms()) if ((await readRoom(id))?.version !== VERSION) roomsInTiles.push(name);
      return { usedMB: Math.round(usage / 1e5) / 10, limitMB: Math.round(quota / 1e6), roomsInTiles };
    }],
    'storage.keys': ['() what is kept besides rooms: the keys of saved games (save.<game>.<slot>) and settings (settings.<game>), and whatever is left there from before there were projects', async () => {
      return { keys: await keys() };
    }],
    'storage.delete': ['{keys: [...], sure: true} deletes saved games or settings for good, by their keys. Rooms have room.delete', async a => {
      let there = (await ops['storage.keys'][1]()).keys, list = Array.isArray(a.keys) && a.keys.length ? a.keys : fail('keys should be a list');
      for (let k of list) if (!there.includes(k)) fail(`There's no "${k}" that can be deleted. See storage.keys`);
      if (!a.sure) fail("This deletes them for good. If that's what the user wants, pass sure: true");
      for (let k of list) await remove(k);
      return { deleted: list };
    }],
    'ui.tip': ['{target, title?, text?, side = "auto" | "top" | "bottom" | "left" | "right", duration?, wait?, id?, font?} points at a part of the page with a box of text, until ui.untip or for some seconds (wait: answers once it is gone). font is a family as in Google Fonts. target is a semantic class from ui.targets, or a CSS selector. state.get has what the user last pressed, as touched', a => tips.tip(a)],
    'ui.untip': ['{id?} hides a tip, or all of them', a => tips.untip(a.id)],
    'ui.targets': ['{prefix?} the semantic classes on the page now', a => tips.targets(a.prefix || '')],
    'message.dismiss': ['() closes the red message', () => { actions.dismissError(); return {}; }],

    'zones.open': ['() goes to the flight zones, whose page then answers the bridge', async () => { await actions.toZones(); return {}; }],
    'models.open': ['{model?} goes to the model editor, with its list of models or that one open. Its page then answers the bridge', async a => { if (a.model !== undefined) await loadModel(text(a.model, 'model')).catch(err => fail(err.message)); await actions.openModel(a.model); return {}; }],
    'rooms.list': ['() the saved rooms', () => state.rooms.map(r => ({ id: r.id, name: r.name, ...frameOf(r) }))],
    'room.create': [`{name?, cols = 20, rows = 15, tile = ${TILE}, view = "top-down" | "isometric" | "maze", walls = 6, headroom = ${HEADROOM}, footroom = 0, radius = ${RADIUS}} makes a room and opens it. tile is the size of its tiles in px, from ${TILES[0]} to ${TILES[1]}. headroom is the px over the floor's far corner in an isometric one, for walls and tall things (800 for a maze if not given), footroom the same under its near corner, for the sides of a slab, and radius how round its corners are. A maze has rooms with 4, 6 or 8 walls that are rows tiles wide (35 if not given), and cols comes from that. Only the name and radius can be changed later`, async ({ name = '', cols = 20, view = '', rows = view === 'maze' ? 35 : 15, tile = TILE, walls = 6, headroom = view === 'maze' ? 800 : HEADROOM, footroom = 0, radius = RADIUS }) => {
      if (view === 'top-down') view = '';
      let wrong = wrongFrame(frameOf({ cols, rows, tile, view: view || undefined, walls, headroom, footroom, radius }));
      if (wrong) fail(wrong);
      await leave();
      Object.assign(state.setup, { name: String(name), cols, rows, tile, view, walls, headroom, footroom, radius });
      await actions.create();
      Object.assign(state.setup, { cols: 20, rows: 15, tile: TILE, view: '', headroom: HEADROOM, footroom: 0, radius: RADIUS });
      return aboutRoom();
    }],
    'room.open': ['{room} opens a saved room', async a => {
      let entry = pick(state.rooms, a.room, 'room');
      if (state.room?.id !== entry.id) {
        await leave();
        await actions.openRoom(entry);
        if (state.room?.id !== entry.id) fail(state.error || 'Another room was opened meanwhile');
      }
      return ops['state.get'][1]();
    }],
    'room.close': ['{sure?} saves it and goes back to the list. sure: true leaves even if saving failed', async a => { room(); await leave(a.sure); return {}; }],
    'room.rename': ['{name} renames the open room', a => { room().name = text(a.name, 'name'); app._save(); return aboutRoom(); }],
    'room.corners': ['{radius} rounds the corners of an isometric room\'s floor by that many px. 0 is sharp', a => {
      room();
      if (!state.iso) fail('Only isometric rooms have round corners');
      if (!Number.isInteger(a.radius) || a.radius < 0 || a.radius > MAX) fail(`radius should be whole pixels, from 0 to ${MAX}`);
      actions.setRadius(a.radius);
      return aboutRoom();
    }],
    'room.export': ['{room?} a saved room, or else the open one, as a ZIP with everything in it (use --out)', async a => {
      let entry = a.room === undefined ? room() : pick(state.rooms, a.room, 'room');
      if (state.room?.id === entry.id) app._save(); // _pack waits for it
      let blob = await app._pack(entry);
      return blob ? { name: `${entry.name}.zip`, mime: blob.type, base64: await toBase64(blob) } : fail(state.error);
    }],
    'room.import': ['{name, base64} adds the room in a ZIP that room.export made, and opens it (with the command: room.import --file x.zip)', async a => {
      if (!a.base64) fail('Give a file: room.import --file x.zip');
      await leave();
      await actions.importRoom(new File([Uint8Array.from(atob(a.base64), c => c.charCodeAt(0))], `${a.name || 'room'}.zip`));
      return state.room ? { ...aboutRoom(), notes: state.error || undefined } : fail(state.error);
    }],
    'room.delete': ['{room, sure: true} deletes a saved room for good, with its images', async a => {
      let entry = pick(state.rooms, a.room, 'room');
      if (state.room?.id === entry.id) fail('That room is open. Use room.close first');
      if (!a.sure) fail(`This deletes "${entry.name}" for good. If that's what the user wants, pass sure: true`);
      await actions.removeRoom(entry, true);
      return { deleted: entry.name };
    }],

    'color.list': ['() the colors there are', () => state.palette.flatMap(hue => hue.colors).join(' ')],
    'color.set': ['{color} picks the color to draw with', a => { room(); actions.pickColor(color(a.color)); return { color: state.color }; }],
    'color.solid': ['{colors: [...], solid: true | false} makes characters unable, or able, to walk on them. The topmost visible color counts', a => {
      room();
      if (!Array.isArray(a.colors)) fail('colors should be a list');
      flag(a.solid, 'solid');
      for (let c of a.colors.map(color)) if (state.solid.includes(c) !== a.solid) actions.toggleSolid(c);
      return { solid: state.solid };
    }],
    'tool.set': ['{tool: "draw" | "select" | "sprite"} switches the tool, and clears the selection. draw shows the tiles, if they were hidden', a => {
      room();
      actions.pickTool(['draw', 'select', 'sprite'].includes(a.tool) ? a.tool : fail('tool is draw, select or sprite'));
      return { tool: state.tool };
    }],

    'tool.snap': ['{on} makes what the user draws keep to the tile grid, or not. Operations always go by the pixel', a => { room(); if (state.snap !== flag(a.on, 'on')) actions.toggleSnap(); return { snap: state.snap }; }],

    'tiles.list': ['{layer?} the rectangles on a layer, or on all of them', a => {
      room();
      return (a.layer === undefined ? state.layers : [layer(a.layer)]).map(l => ({ id: l.id, name: l.name, visible: l.visible, autotile: l.autotile, rects: l.rects.map(rect) }));
    }],
    'tiles.fill': ['{x, y, w, h, color?, tall?, low?, rises?, under?, layer?, tiles?} or {rects: [{x, y, w, h, color?, tall?, low?, rises?, under?}], ...} draws rectangles, replacing what they cover on that layer. In isometric rooms, tall makes them stand up from the floor as boxes, that many px high, for characters to walk on (they step up or down 12 px at once). rises makes it a ramp, from low (0 if not given) up to tall, toward x+ (down to the right on the picture), x-, y+ (down to the left) or y-. under makes it a bridge, open from the ground up to that many px, to walk below as well as over. Put it on a layer above what it crosses', a => {
      tilesShown();
      let l = layer(a.layer), list = areas(a).map(r => ({ ...area(r, a), color: color(r.color ?? a.color ?? state.color), up: heights(r, a) }));
      app._select([]);
      for (let { color, up, ...r } of list) app._draw(r, color, l, up);
      return about(l);
    }],
    'tiles.erase': ['{x, y, w, h, layer?, tiles?} or {rects: [...], ...} erases areas of a layer', a => {
      tilesShown();
      let l = layer(a.layer), list = areas(a).map(r => area(r, a));
      app._select([]);
      for (let r of list) app._draw(r, null, l);
      return about(l);
    }],
    'view.zoom': ['{scale: 1 | 2} makes the map that big on the page, around the selected sprite if there is one', a => {
      room();
      if (![1, 2].includes(a.scale)) fail('scale is 1 or 2');
      if (state.zoom !== a.scale) actions.toggleZoom();
      return { zoom: state.zoom };
    }],
    'tiles.show': ['{visible} shows all tiles, or hides them to see only the images', a => {
      room();
      if (!flag(a.visible, 'visible') && !state.images.length) fail('The tiles can only be hidden when there are images');
      if (state.hideTiles === a.visible) actions.toggleTiles();
      return { tilesHidden: state.hideTiles };
    }],

    'select.set': ['{at: {x, y}} the frontmost rectangle there, or every one that matches all of {layer?, color?, in: {x, y, w, h}?, rects: [{x, y, w, h}]?} on visible layers. mode: "set" (default), "add" or "remove". tiles?', a => {
      room();
      let mode = ['set', 'add', 'remove'].includes(a.mode ?? 'set') ? a.mode ?? 'set' : fail('mode is set, add or remove');
      let hits, front = state.layers.filter(l => l.visible).toReversed();
      if (a.at) {
        let { x, y } = area({ ...a.at, w: 1, h: 1 }, a);
        hits = front.flatMap(l => l.rects).filter(r => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h).slice(0, 1);
      } else {
        if (['layer', 'color', 'in', 'rects'].every(k => a[k] === undefined)) fail('Give at, layer, color, in or rects. select.clear selects nothing');
        if (a.layer !== undefined) front = [layer(a.layer).visible ? layer(a.layer) : fail(`"${layer(a.layer).name}" is hidden. Use layer.show first`)];
        let box = a.in && area(a.in, a), exact = a.rects && areas(a).map(r => area(r, a));
        let equal = (r, e) => ['x', 'y', 'w', 'h'].every(k => r[k] === e[k]);
        hits = front.flatMap(l => l.rects).filter(r =>
          (a.color === undefined || r.color === a.color) &&
          (!box || (r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h)) &&
          (!exact || exact.some(e => equal(r, e))));
        let lost = exact?.find(e => !hits.some(r => equal(r, e)));
        if (lost) fail(`There's no such rectangle: ${JSON.stringify(rect(lost))}. See tiles.list`);
      }
      if (!hits.length) fail('No rectangle matches');
      let chosen = mode === 'set' ? hits : mode === 'add' ? [...new Set([...state.selected, ...hits])] : state.selected.filter(r => !hits.includes(r));
      if (state.tool !== 'select') actions.pickTool('select');
      app._select(chosen);
      let on = state.layers.find(l => l.rects.includes(hits[0]));
      state.layer = on.id;
      return selection();
    }],
    'select.clear': ['() selects nothing', () => { room(); app._select([]); return []; }],
    'select.move': ['{dx = 0, dy = 0, tiles?} moves the selected rectangles together. They stop at the room\'s edge', ({ dx = 0, dy = 0, tiles }) => {
      picked();
      app._nudge(length(dx, 'dx', tiles), length(dy, 'dy', tiles));
      return selection();
    }],
    'select.raise': ['{tall?, low?, rises?, under?} makes the selected rectangles stand up from the floor of an isometric room, that many px high, or lie flat with 0. rises and low make ramps of them, and under bridges, as in tiles.fill. rises: "" and under: 0 undo that. A state shows what its image has over all of that box', a => { picked(); for (let r of state.selected) heights(a, r); let given = Object.fromEntries(['tall', 'low', 'rises', 'under'].filter(k => a[k] !== undefined).map(k => [k, a[k] || (k === 'rises' ? undefined : 0)])); app._raise(given); return selection(); }],
    'variables.list': ['{model} what can be chosen for a 3D model, as values in sprite.set and select.model: its variables, with their values and the usual ones', async a => { let found = await loadModel(text(a.model, 'model')).catch(err => fail(err.message)); return (found?.variables || []).map(v => ({ ...v, value: v.value ?? v.values[0] })); }],
    'select.model': ['{model, facing?: 0-3, spin?: 0-359, values?: {[variable]: value}} makes the selected boxes of an isometric room show as a 3D model, in 3D: one that was made in the model editor, or from media/models/. facing turns it by quarters, and spin by any angle on top of that, in degrees clockwise from above. model: null shows their own shape again. They still block characters as boxes. If the model has states, such as On and Off, the boxes get them (its animations count as states, in place of the ones in them), and states.set, states.next or Enter switch', async a => {
      picked();
      let list = state.selected.filter(r => r.tall);
      if (!list.length || !state.iso) fail('Only boxes in isometric rooms can have models');
      if (a.model !== null) await loadModel(a.model).catch(err => fail(err.message));
      if (![undefined, 0, 1, 2, 3].includes(a.facing)) fail('facing is from 0 to 3');
      await actions.setModel(a.model || '', a.facing ?? 0);
      if (a.spin !== undefined) { if (!Number.isFinite(a.spin)) fail('spin should be a number of degrees'); actions.setSpin(a.spin); }
      if (a.values) { await variedWith(a.model, undefined, a.values); for (let [name, value] of Object.entries(a.values)) await actions.setBoxValue(name, value); }
      return { changed: list.length };
    }],
    'select.editModel': ['() opens the selected box\'s 3D model in the model editor, or makes a new one of its size, with the paintings around it to work from. The model editor then answers the bridge, with operations of its own: see ops. room.back there comes back', async () => {
      picked();
      return { model: (await actions.editModel()) || fail('Select one box, in an isometric room') };
    }],
    'select.delete': ['() deletes the selected rectangles, closing the gaps', () => { picked(); let n = state.selected.length; app._deleteSelected(); return { deleted: n }; }],
    'select.toLayer': ['{name?} moves them to a new layer, right above theirs', a => {
      picked();
      if (a.name !== undefined) text(a.name, 'name');
      actions.selectionToLayer();
      if (a.name !== undefined) { app._layer.name = a.name.trim(); app._save(); }
      return about(app._layer);
    }],

    'states.set': ['{states: [{name, image?, solid?, frames?, fps?}, ...], state?} gives the selected rectangles these states, or none with []. A state shows the part of its image that\'s under the rectangle. solid is how many px from its bottom can\'t be walked on (0: none), or by its color if not given. In an isometric room it\'s the side of a square in the middle of the rectangle instead. frames is a list of more images that follow the first in a loop, fps (6 if not given, up to 30) of them a second. state is the name of the current one, or else the first', a => {
      picked();
      let states = (Array.isArray(a.states) ? a.states : fail('states should be a list')).map(s => ({
        name: text(s.name, 'name'),
        image: (s.image ?? null) === null ? null : image(s.image).id,
        solid: (s.solid ?? null) === null ? null : Number.isInteger(s.solid) && s.solid >= 0 && s.solid <= MAX ? s.solid : fail('solid should be whole pixels, from 0'),
        ...(s.frames?.length && { frames: (Array.isArray(s.frames) && (s.image ?? null) !== null ? s.frames : fail('frames should be a list, after an image')).map(x => image(x).id), fps: s.fps === undefined ? 6 : s.fps > 0 && s.fps <= 30 ? s.fps : fail('fps should be from 1 to 30') }),
      }));
      let now = a.state === undefined ? 0 : states.findIndex(s => same(s.name, a.state));
      if (now < 0) fail(`There's no state "${a.state}"`);
      for (let r of [...state.selected]) app._setStates(r, states, now);
      return selection();
    }],
    'states.next': ['() goes on to the next state of the selected rectangles, as Enter does', () => { picked(); if (!app._nextState()) fail('None of them has several states'); return selection(); }],

    'effects.set': ['{effects: [{kind, x, y, w, h, color, strength?, when?, image?, slope?}, ...]} puts these moving things over the room, in place of those there were, or none with []. With image, one belongs to that picture: it is hidden by what is in front of it and fades with its floor. These need one, and change the painting itself: ripple (light on water), glint (reflections on a floor), pulse (a machine\'s light that breathes) and blink (small lamps, each on its own) only touch pixels with the hue of color; text, bars, radar and graph fill a screen (slope: how many px it goes down per px to the right, such as -0.5); shake trembles the boxes that are all in the area. The others: glow (flickers, like a fire\'s light), mist (drifts), fireflies, embers (sparks that rise from the bottom of the area), smoke (from the middle of the bottom), leaves (blow across), eyes (one pair, that blinks) or glimmer (glints on water). color is like "#ffa040", strength from 0 to 1. Positions are on the picture, in isometric rooms too (see spot.get). when is the name of a state, to show it only while a rectangle is in it. state.get lists them', a => {
      let { width, height } = picture();
      let all = (Array.isArray(a.effects) && a.effects.length <= 100 ? a.effects : fail('effects should be a list, of up to 100')).map((e, i) => {
        let own = e?.image === undefined || e.image === null ? undefined : image(e.image).id;
        return cleanEffect({ ...e, image: own }, width, height) || fail(`Effect ${i + 1} can't be right: kind should be one of ${[...KINDS, ...LIVING].join(', ')}, positions whole px inside the room, color like "#ffa040" and strength from 0 to 1. ${LIVING.join(', ')} need an image`);
      });
      state.effects = all;
      state.lighting = null;
      app._save();
      return all;
    }],

    'layer.add': ['{name?} adds a layer on top, and draws on it from now on', a => {
      room();
      if (a.name !== undefined) text(a.name, 'name');
      actions.addLayer();
      if (a.name !== undefined) { app._layer.name = a.name.trim(); app._save(); }
      return about(app._layer);
    }],
    'layer.select': ['{layer} makes it the one to draw on', a => { let l = layer(a.layer); actions.selectLayer(l.id); return about(l); }],
    'layer.rename': ['{layer, name}', a => { let l = layer(a.layer); l.name = text(a.name, 'name'); app._save(); return about(l); }],
    'layer.show': ['{layer, visible}', a => { let l = layer(a.layer); if (l.visible !== flag(a.visible, 'visible')) actions.toggleLayer(l); return about(l); }],
    'layer.autotile': ['{layer?, on} draws its tiles as rounded shapes that connect, even at corners, or as plain rectangles', a => {
      let l = layer(a.layer);
      if (l.autotile !== flag(a.on, 'on')) actions.toggleAutotile(l);
      return about(l);
    }],
    'layer.move': ['{layer, by | to} by: 1 is forward, -1 is back. to: 0 is the bottom. Gives the new order, bottom to top', a => shift(() => state.layers, layer(a.layer), a, actions.moveLayer)],
    'layer.delete': ['{layer, sure?} needs sure: true if it has tiles', a => {
      let l = pick((room(), state.layers), a.layer, 'layer');
      if (state.layers.length < 2) fail("A room's last layer can't be deleted");
      if (l.rects.length && !a.sure) fail(`"${l.name}" has tiles, so pass sure: true to delete it with them`);
      actions.removeLayer(l, true);
      return { deleted: l.name };
    }],

    'image.add': ['{name, base64, mime?} adds an image on top of the others (with the command: image.add --file x.png). In a turned 3D view it is for that side: see image.side', async a => {
      room();
      if (!a.base64) fail('Give a file: image.add --file x.png');
      let bytes = Uint8Array.from(atob(a.base64), c => c.charCodeAt(0)), before = state.images;
      await actions.addImages([new File([bytes], text(a.name, 'name') + '.png', { type: a.mime || 'image/png' })]);
      let added = state.images.find(x => !before.includes(x)) || fail(state.error || "It couldn't be added");
      return aboutImage(added);
    }],
    'image.get': ['{image} gives an image\'s file, as stored (use --out)', async a => {
      let { name, blob } = image(a.image);
      return { name, mime: blob.type, base64: await toBase64(blob) };
    }],
    'image.rename': ['{image, name}', a => { let i = image(a.image); i.name = text(a.name, 'name'); app._save(); return aboutImage(i); }],
    'image.show': ['{image, visible}', a => { let i = image(a.image); if (!state.canHide(i)) fail(`"${i.name}" is for states, so it only shows through them`); if (i.visible !== flag(a.visible, 'visible')) actions.toggleImage(i); return aboutImage(i); }],
    'image.floor': ['{image, from} makes it the picture of an upper floor of an isometric room: it only shows on the boxes that begin `from` px high or more (their under, or what they stand on), and all of it fades out while it hides the character who is selected. The picture has the whole room\'s size, with only that floor on it. The room\'s own picture, below it on the list, has the ground. from: 0 undoes it', a => {
      let i = image(a.image), from = height(a.from, 'from');
      if (from && !state.iso) fail('Only isometric rooms have floors');
      actions.setFloor(i, from);
      return aboutImage(i);
    }],
    'image.place': ['{image, x?, y?, w?, h?} moves or resizes an image on the room\'s picture, in px, to line it up. {image, cover: true} makes it cover the room again, centered, as at first', async a => {
      let i = image(a.image), values = Object.fromEntries(['x', 'y', 'w', 'h'].filter(k => a[k] !== undefined).map(k => [k, Number.isFinite(a[k]) ? a[k] : fail(`${k} should be a number of px`)]));
      if (!a.cover && !Object.keys(values).length) fail('Give some of x, y, w and h, or cover: true');
      if (values.w < 1 || values.h < 1) fail('w and h should be 1 or more');
      await actions.placeImage(i, a.cover ? null : values);
      return aboutImage(i);
    }],
    'image.move': ['{image, by | to} like layer.move', a => shift(() => state.images, image(a.image), a, actions.moveImage)],
    'image.delete': ['{image, sure: true} deletes it from the room', a => {
      let i = image(a.image);
      if (!a.sure) fail(`To delete the image "${i.name}", pass sure: true. It can be undone only until the room is closed or the page reloads`);
      actions.removeImage(i, true);
      return { deleted: i.name };
    }],

    'sprite.sheets': ['() the sprite sheets there are', () => state.sheets],
    'sprite.add': [`{sheet | model, x, y, up?, above?, dir = "down", height = ${HEIGHT}, walk?, stand?} places a sprite with its feet at x, y, right on top of the image \`above\` (the bottom one if not given). Where there's a bridge it stands on that, or under it with up: 0. model is the id of a 3D model, which turns to where it goes, and plays its animation Walking while it moves and Standing while it doesn't (or walk / stand by those names, e.g. Crawling / All fours), or its first one for what it lacks`, a => {
      room();
      let who = figure(a);
      if (!who) fail('Give a sheet or a model');
      if (a.x === undefined || a.y === undefined) fail('Give x and y');
      let values = looks(a);
      if (state.tool !== 'sprite') actions.pickTool('sprite');
      return aboutSprite(app._addSprite({ ...who, ...values }));
    }],
    'sprite.set': ['{sprite?, sheet? | model?, x?, y?, up?, dir?, height?, above?, local?: true | false, walk?, stand?, values?} changes one without walking. values: {[variable]: value} sets variables of its 3D model, such as {"Right Hand": "Iron Sword"}, and leaves the others as they are (variables.list). local: true keeps it in this room: portals do nothing to it. With sheet or model, it becomes that one, where it is. above: null puts it under all images. walk / stand: animation names to play instead of Walking / Standing (null clears). up is as in sprite.add', async a => {
      let s = sprite(a.sprite), gait = {}, now = a.values && (await variedWith(a.model ?? s.model, a.model ? undefined : s.values, a.values));
      for (let key of ['walk', 'stand']) if (a[key] !== undefined) gait[key] = a[key] === null || a[key] === '' ? undefined : (typeof a[key] === 'string' && a[key].trim() ? a[key].trim().slice(0, 60) : fail(`${key} is an animation name, or null to clear`));
      actions.setSprite({ ...figure(a), ...looks(a), ...(a.local !== undefined && { local: flag(a.local, 'local') || undefined }), ...gait, ...(a.values && { values: now }) }, s);
      for (let key of ['walk', 'stand']) if (a[key] === null || a[key] === '') delete s[key];
      return aboutSprite(s);
    }],
    'sprite.string': [`{sprite?, to: another sprite or null, hand = "${USUAL_STRING.hand}", toHand = "${USUAL_STRING.toHand}", length = ${USUAL_STRING.length}} ties a black string from its hand or neck to another's, both 3D models: it hangs while they're near, and is straight once they're \`length\` px apart (${LENGTHS.join(' to ')}) or more. hand / toHand: left, right or neck (collar). What isn't given stays as it was. Each sprite can have one of its own, and hold others'. null takes it off`, a => {
      let s = sprite(a.sprite), values = {};
      if (a.to === undefined && !s.string) fail('Say who to tie it to: { to }');
      if (a.to === null) values.to = 0;
      else {
        if (a.to !== undefined) values.to = sprite(a.to).id;
        if (values.to === s.id) fail('A string goes to another sprite');
        if (!s.model || !state.sprites.find(x => x.id === (values.to ?? s.string.to))?.model) fail('Only sprites that are 3D models have hands or a neck');
      }
      for (let key of ['hand', 'toHand']) if (a[key] !== undefined) {
        let end = a[key] === 'collar' ? 'neck' : a[key];
        values[key] = HANDS.includes(end) ? end : fail(`${key} is one of: ${HANDS.join(', ')}`);
      }
      if (a.length !== undefined) values.length = Number.isInteger(a.length) && a.length >= LENGTHS[0] && a.length <= LENGTHS[1] ? a.length : fail(`length is a whole number from ${LENGTHS.join(' to ')}`);
      actions.setString(values, s);
      return aboutSprite(s);
    }],
    'sprite.select': ['{sprite} makes it the one that the arrow keys walk', a => {
      let s = sprite(a.sprite);
      if (state.tool !== 'sprite') actions.pickTool('sprite');
      state.sprite = s.id;
      state.placing = '';
      app._openUp();
      app._followSprite();
      return aboutSprite(s);
    }],
    'sprite.walk': ['{sprite?, dx = 0, dy = 0} or {sprite?, dir, far} walks it that many pixels across, then up or down, or `far` in one way: down, right, up, left, down-right, up-right, up-left, down-left, or any whole degrees from down through right, as with a gamepad. They go as directions on the screen (or along the tiles, for _iso sheets and 3D models in isometric rooms; a turned 3D view changes nothing about it) and pixels of the floor, sliding along solid colors, and answers where it got to', async ({ dx = 0, dy = 0, dir, far, ...a }) => {
      let s = sprite(a.sprite);
      if (!Number.isInteger(dx) || !Number.isInteger(dy)) fail('dx and dy should be whole pixels');
      if (dir !== undefined && (dx || dy || !Number.isInteger(far) || far < 1)) fail('With dir, give far in whole pixels, and no dx or dy');
      if (dir !== undefined) { looks({ dir }); if (state.maze && !['down', 'right', 'up', 'left'].includes(dir)) fail('In mazes, characters only go down, right, up or left'); }
      if (document.hidden) fail('The page is in the background, where nothing moves. Use sprite.set');
      let legs = dir !== undefined ? [[dir, far]] : [[dx > 0 ? 'right' : 'left', Math.abs(dx)], [dy > 0 ? 'down' : 'up', Math.abs(dy)]].filter(leg => leg[1]);
      let from = state.room.id;
      await new Promise(done => app._startWalk(s, { legs, done }));
      if (state.walking) return { maze: state.room.id }; // it's seen from inside now, see view.walk
      return { ...(state.room.id !== from && { room: state.room.id }), ...aboutSprite(state.sprites.includes(s) ? s : sprite()) }; // it can have gone through a portal
    }],
    'sprite.delete': ['{sprite} takes it out of the room', a => { let s = sprite(a.sprite); actions.removeSprite(s); return { deleted: s.id }; }],

    'image.side': ['{image, side: 0-3} says which side of an isometric room it is painted from, in quarter turns as in view.space. All but side 0 only show in 3D, turned to that side, and the room shows its colors from sides without any. Each can have its own picture per floor (image.floor). Paint over export.png with the same turn', a => {
      let i = image(a.image);
      if (![0, 1, 2, 3].includes(a.side)) fail('side is from 0 to 3');
      if (a.side && !state.iso) fail('Only isometric rooms have sides');
      actions.setSide(i, a.side);
      return aboutImage(i);
    }],
    'export.png': ['{lines?, turn?} the visible tiles as a PNG, as Export PNG saves (use --out). lines: true draws lines around every tile and box, for a painter to follow, and is twice as big. Hide the layers of other floors to get only one. turn: 0-3 is the side of an isometric room to see it from, or the one that it is turned to if not given', async ({ lines = false, turn = state.turn }) => {
      if (![0, 1, 2, 3].includes(turn) || (turn && !room().view)) fail('turn is from 0 to 3, in isometric rooms');
      return file(await app._tilesCanvas({ lines: !!lines, turn }), room().name);
    }],
    'export.cutout': ['() the visible images under the selected rectangles, as Export image cutout saves (use --out)', async () => {
      picked();
      return file((await app._cutoutCanvas()) || fail('No image is visible'), room().name + ' cutout');
    }],
    'export.json': ['() the visible tiles as JSON, as Copy JSON copies', async () => { room(); return app._json(); }],
    'spot.get': ['{x, y, up?} or {pictureX, pictureY} a place on the floor, how high the ground is there, and where that is on the picture, given either. They only differ in isometric rooms. Where there is a bridge, x and y mean its top, or with up: 0 the ground under it. surfaces has the heights of both', a => {
      let view = picture(), given = [a.x, a.y].every(Number.isFinite), back = [a.pictureX, a.pictureY].every(Number.isFinite);
      if (given === back) fail('Give x and y, or pictureX and pictureY');
      let { ground } = app._heights(), [x, y, up] = given ? [a.x, a.y, a.up === undefined ? undefined : height(a.up, 'up')] : groundAt(view, ground, a.pictureX, a.pictureY), [pictureX, pictureY] = app._standsAt({ x, y, up });
      return { x, y, height: app._groundAt(x, y, up), pictureX, pictureY, ...(ground?.bridges && { surfaces: ground.surfaces(x, y).map(s => s.up) }) };
    }],
    'view.picture': ['{at = 0, loop?, camera?: {yaw, pitch, fov, scale, at}, poses?: [{sprite, x?, y?, up?, dir?, step?: 0-3}], w?, h?} a PNG of the room as it looks now, images and tiles, without the selection (use --out). at is a time in seconds, for what moves. loop: has all of that repeat every so many seconds, for recordings without a seam. The others are for isometric rooms in 3D, and only for this picture: camera as in view.camera, poses to have characters elsewhere and in the middle of a step, and w and h for that much around the place that the camera looks at', async ({ at = 0, loop = 0, ...a }) => {
      let shot = shotOf(a);
      if (!(at >= 0) || !(loop >= 0 && loop <= 60)) fail('at should be 0 or more, and loop from 0 to 60');
      setLoop(loop);
      try { return await file(await app._pictureCanvas(at, shot), room().name + ' view'); } finally { setLoop(0); }
    }],
    'view.lines': ['{visible} shows lines around every tile and box, on the page and in the PNGs that Export PNG saves there', a => { if (state.lines !== flag(a.visible, 'visible')) actions.toggleLines(); return { lines: state.lines }; }],
    'view.camera': ['{yaw?, pitch?, fov?, scale?, at?: [x, y, up] | null, now?: true, go?: "default" | "usual", save?: true} moves the camera of the 3D view, anywhere. yaw: degrees around the room, 90 for each turn. pitch: over the floor, 30 usually, 90 straight down, less than 0 from below. fov: 0 to 120 degrees, 0 is without perspective. scale: 0.25 to 4. at: the place that it looks at, null for the middle of the floor. now: without moving there smoothly. go is done first. save has the room open like this from then on', a => {
      if (!room().view) fail('Only isometric rooms can be shown in 3D');
      if (!state.space) fail('This is for the 3D view: use view.space with on: true');
      let values = {};
      for (let [key, [least, most]] of Object.entries(LIMITS)) if (a[key] !== undefined) values[key] = Number.isFinite(a[key]) && (key === 'yaw' || (a[key] >= least && a[key] <= most)) ? a[key] : fail(`${key} should be a number${key === 'yaw' ? '' : ` from ${least} to ${most}`}`);
      if (a.at !== undefined) values.at = a.at === null || (Array.isArray(a.at) && a.at.length === 3 && a.at.every(n => Number.isFinite(n) && Math.abs(n) <= MAX)) ? a.at : fail('at should be [x, y, up], in px');
      if (a.go) (a.go === 'default' ? actions.homeCamera : a.go === 'usual' ? actions.usualCamera : fail('go is default or usual'))();
      if (Object.keys(values).length) actions.aimCamera(values, a.now === true);
      if (a.save) actions.keepCamera();
      return { camera: state.camera, default: state.homeCamera };
    }],
    'view.space': ['{on?, turn?: 0-3, check?: true} shows an isometric room in 3D, or as the flat picture again. turn is how many quarters it is turned clockwise from the side that it is painted from. What no painting reaches shows its color. view.picture gives what is seen, in a canvas of its own; check tells whether the page itself shows it: covered is the share of its canvas that has something, frame the ms since it last drew', a => {
      if (!room().view) fail('Only isometric rooms can be shown in 3D');
      if (a.on !== undefined && state.space !== flag(a.on, 'on')) actions.toggleSpace();
      if (a.turn !== undefined) {
        if (!state.space) fail('Rooms only turn in 3D: use on: true');
        if (![0, 1, 2, 3].includes(a.turn)) fail('turn is from 0 to 3');
        actions.turnTo(a.turn);
      }
      return { space: state.space, turn: state.turn, ...(a.check && { check: app._checkSpace() }) };
    }],
    'view.motion': ['{on} plays or pauses everything that moves by itself, on the page', ({ on }) => { room(); state.paused = !on; return { playing: !state.paused }; }],
    'view.scroll': ['{x, y, tiles?} scrolls so that this spot is in the middle, as far as it can, until the selected sprite walks', a => {
      room();
      let [left, top] = picture().to(length(a.x, 'x', a.tiles), length(a.y, 'y', a.tiles));
      app._camera.center({ x: left, y: top });
      let { x: across, y: down } = app._camera.middle, [x, y] = picture().from(across, down);
      return { x: Math.round(x), y: Math.round(y) };
    }],

    'history.undo': ['{steps = 1} undoes. Each operation or batch is one step, and so is each thing the user did. Gives who made each step undone, last first', a => travel('undo', a)],
    'history.redo': ['{steps = 1}', a => travel('redo', a)],

    batch: ['{ops: [[op, args], ...]} runs several in the open room as one undo step, all or nothing: if one fails, those before it are undone. Not for room.*, image.add, image.delete, history.* or exports', async a => {
      room();
      let list = Array.isArray(a.ops) ? a.ops : fail('ops should be a list of [op, args]');
      for (let [op] of list) if (!/^(tiles|select|states|effects|layer|color|tool)\.|^image\.(rename|show|move)$|^sprite\.(add|set|select|delete)$/.test(op) || !ops[op]) fail(`"${op}" can't be in a batch`);
      let { tool, color, hideTiles, layer } = state, undo = [...app._undo], redo = [...app._redo], now = { ...app._now, layer }, results = [];
      for (let [i, [op, args = {}]] of list.entries()) {
        try {
          results.push(await ops[op][1](args));
        } catch (err) {
          Object.assign(state, { tool, color, hideTiles });
          Object.assign(app, { _undo: undo, _redo: redo });
          app._restore(now);
          fail(`Nothing was changed, because operation ${i + 1} (${op}) failed: ${err.message}`);
        }
      }
      return results;
    }],
  };
  Object.assign(ops, editorFileOps(async () => { if (state.room) await actions.closeRoom(); }), mazeOps(app, { fail, pick, flag, text, file }), portalOps(app, { fail, pick }), actionOps(app, { fail }), footstepOps(app, { fail }), musicOps(app, { fail }));

  return async (op, args) => {
    if (op === 'ops') return Object.entries(ops).map(([name, [help]]) => `${name} ${help}`).join('\n');
    if (!Object.hasOwn(ops, op)) fail(`There's no operation "${op}". "ops" lists them`);
    let result;
    if (state.room) app._save(); // a name the user is typing is a step of its own
    app._byHarness = true;
    app._opGroup = {};
    try {
      result = await ops[op][1](args);
    } finally {
      app._byHarness = false;
      app._opGroup = null;
      d.update();
    }
    // Things that went wrong without stopping it, like full storage
    return state.error && typeof result === 'object' && !Array.isArray(result) ? { ...result, message: state.error } : result;
  };
}
