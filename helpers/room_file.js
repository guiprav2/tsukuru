// Rooms as ZIP files: room.yaml, the images as they're stored, in images/, and its music in sound/. Those from before have a room.json, which is read too.
import { cleanEffect } from './ambience.js';
import { SHEETS } from './characters.js';
import { isWay } from './ways.js';
import { cleanCamera } from './lens.js';
import { MAX, VERSION, frameOf, sizeOf, unitOf, wrongFrame } from './room_format.js';
import { cleanMaze } from './maze.js';
import { isModelName } from './model.js';
import { RISES, heightsOf, isPlace, viewOf } from './view.js';
import { cleanPortals } from './portals.js';
import { cleanStep } from './footsteps.js';
import { cleanMusic } from './room_music.js';
import { cleanExtras } from './room_extras.js';
import { cleanString } from './strings.js';
import { unzip, zip } from './zip.js';
import { dump, load } from './yaml.js';

let TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp' };

export let fileName = name => name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim();

// room: { name, cols, rows, tile, view, headroom, layers, layer, solid, sprites, effects, look, images: [{ id, name, visible, blob }] }
// look: { zoom: 1 or 2, space: whether it opens in 3D, tilesHidden, camera (helpers/lens.js) }
// music: helpers/room_music.js, and sound: its file as a Blob
// A maze's `maze` has the same for each of its subrooms (helpers/maze.js), and then there's no more than that and `solid` outside of it.
export async function packRoom({ name, layers, layer, solid = [], sprites = [], effects = [], images, look, maze, portals, footstep, music, sound, ...room }) {
  let files = [], list = [], packed = new Map();
  if (music && sound) files.push([`sound/${music.file.split('/').at(-1)}`, new Uint8Array(await sound.arrayBuffer())]);
  if (maze) {
    let types = [];
    for (let { images, layers, layer, sprites, effects, ...t } of maze.types) {
      let its = [];
      for (let { id, name, visible, from, side, at, blob } of images) {
        if (!packed.has(blob)) { let ext = Object.keys(TYPES).find(x => TYPES[x] === blob.type) || 'png', file = `images/${packed.size + 1} ${fileName(name).slice(0, 80) || 'image'}.${ext}`; packed.set(blob, file), files.push([file, new Uint8Array(await blob.arrayBuffer())]); }
        its.push({ id, name, visible, ...(from && { from }), ...(side && { side }), ...(at && { at }), file: packed.get(blob) });
      }
      types.push({ ...t, layers, layer, sprites, effects, images: its });
    }
    let { sides, radius, ...rest } = maze, json = { format: 'tsukuru-room', version: VERSION, name, ...frameOf(room), solid, ...(music && { music }), ...(look && { look }), maze: { ...rest, types } };
    return zip([['room.yaml', dump(json)], ...files]);
  }
  for (let [i, { id, name, visible, from, side, at, blob }] of images.entries()) {
    let ext = Object.keys(TYPES).find(x => TYPES[x] === blob.type) || 'png';
    let file = `images/${i + 1} ${fileName(name).slice(0, 80) || 'image'}.${ext}`;
    files.push([file, new Uint8Array(await blob.arrayBuffer())]);
    list.push({ id, name, visible, ...(from && { from }), ...(side && { side }), ...(at && { at }), file });
  }
  let json = { format: 'tsukuru-room', version: VERSION, name, ...frameOf(room), layers, layer, solid, sprites, effects, ...(portals && { portals }), ...(footstep && { footstep }), ...(music && { music }), ...(look && { look }), images: list };
  return zip([['room.yaml', dump(json)], ...files]);
}

// Gives the same as packRoom takes, with a File for each image in place of its blob, `sound` only if it's in there, and `notes` on what was left out.
// Anyone can have made the file, so everything in it is checked. Errors are for users to read.
export async function unpackRoom(blob, colors) {
  let files = await unzip(blob);
  // Zipping it again can put it in a folder.
  let path = [...files.keys()].filter(x => /(^|\/)room\.(yaml|json)$/.test(x) && !x.startsWith('__MACOSX')).sort((a, b) => a.length - b.length)[0];
  if (!path) throw new Error("there's no room in it");
  let folder = path.slice(0, -9), text = new TextDecoder().decode(await files.get(path)()), json;
  try {
    json = load(text);
  } catch {}
  let room = await cleanRoom(json, colors, async file => { let read = files.get(folder + file), type = TYPES[String(file).split('.').at(-1).toLowerCase()]; return read && type && new File([await read()], file, { type }); });
  let name = room.music?.file.split('/').at(-1), read = name && files.get(`${folder}sound/${name}`);
  return { ...room, ...(read && { sound: new File([await read()], name, { type: 'audio/ogg' }) }) };
}

// What's in a room's file, checked. image(file) gives an image's blob, if it's there. Images come with it as `file`, and with where it was as `path`.
export async function cleanRoom(json, colors, image) {
  let notes = [];
  if (json?.format !== 'tsukuru-room') throw new Error("there's no room in it");
  if (![1, VERSION].includes(json.version)) throw new Error('a newer version of this page made it');

  let ok = (is, what) => { if (!is) throw new Error(`its ${what} can't be right`); };
  let list = (x, what) => (ok(Array.isArray(x) && x.every(i => i && typeof i === 'object'), what), x);
  let label = (x, or) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, 200) : or);
  let ids = (items, what) => ok(items.every(x => Number.isSafeInteger(x.id) && x.id >= 0) && new Set(items.map(x => x.id)).size === items.length, what);
  let frame = frameOf(json);
  ok(!wrongFrame(frame), 'size');

  let { width, height: deep } = sizeOf(frame), picture = viewOf(frame), by = unitOf(json.version), whole = Number.isInteger;
  let opened = new Map();
  // What's in a room, or in one subroom of a maze
  let contentOf = async json => {
    let layers = list(json.layers, 'layers').map((l, i) => ({
      id: l.id, name: label(l.name, `Layer ${i + 1}`), visible: l.visible !== false, autotile: l.autotile === true,
      rects: list(l.rects, 'tiles').map(({ x, y, w, h, color, tall = 0, low = 0, rises, under = 0, states, state, ...rest }) => {
        let extras = cleanExtras(rest);
        [x, y, w, h] = [x, y, w, h].map(n => (typeof n === 'number' ? n * by : NaN));
        ok(whole(tall) && tall >= 0 && tall <= MAX && whole(low) && low >= 0 && whole(under) && under >= 0 && (rises === undefined || RISES.includes(rises)), 'tiles');
        if (frame.view) Object.assign(extras, heightsOf({ tall, low, rises, under }));
        ok([x, y, w, h].every(whole) && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= deep && colors.includes(color), 'tiles');
        if (states === undefined) return { x, y, w, h, color, ...extras };
        ok(list(states, 'states').length && Number.isInteger(state) && state in states, 'states');
        return {
          x, y, w, h, color, ...extras, state,
          states: states.map(({ name, image, solid, frames, fps }, i) => {
            ok((image ?? null) === null || Number.isSafeInteger(image), 'states');
            ok((solid ?? null) === null || (Number.isInteger(solid) && solid >= 0 && solid <= MAX), 'states');
            ok(frames === undefined || (Array.isArray(frames) && frames.every(Number.isSafeInteger) && fps > 0 && fps <= 30), 'states');
            return { name: label(name, `State ${i + 1}`), image: image ?? null, solid: solid ?? null, ...(frames?.length && { frames, fps }) };
          }),
        };
      }),
    }));
    ok(layers.length, 'layers');
    ids(layers, 'layers');

    let images = [];
    for (let { id, name, visible, from, side, at, file } of list(json.images, 'images')) {
      ok(from === undefined || (Number.isSafeInteger(from) && from > 0), 'images');
      ok(side === undefined || [1, 2, 3].includes(side), 'images');
      ok(at === undefined || isPlace(at), 'images');
      let blob = typeof file === 'string' && (opened.get(file) || (await image(file)));
      if (!blob) {
        notes.push(`The image "${label(name, 'Image')}" isn't there.`);
        continue;
      }
      images.push({ id, name: label(name, 'Image'), visible: visible !== false, ...(from && { from }), ...(side && { side }), ...(at && { at: { x: at.x, y: at.y, w: at.w, h: at.h } }), path: file, file: opened.set(file, blob).get(file) });
    }
    ids(images, 'images');
    for (let s of layers.flatMap(l => l.rects).flatMap(r => r.states || [])) {
      let there = [s.image, ...(s.frames || [])].filter(id => images.some(i => i.id === id));
      s.image = there[0] ?? null;
      if (there.length > 1) s.frames = there.slice(1);
      else delete s.frames, delete s.fps;
    }

    let sprites = [];
    for (let { id, sheet, model, x, y, up, dir, height, above, string, walk, stand, ...rest } of list(json.sprites ?? [], 'characters')) {
      ok(whole(x) && whole(y) && x >= 0 && y >= 0 && x <= width && y <= deep && isWay(dir), 'characters');
      ok(Number.isInteger(height) && height >= 24 && height <= 160, 'characters');
      ok(up === undefined || (whole(up) && up >= 0 && up <= MAX), 'characters');
      if (model !== undefined) ok(isModelName(model), 'characters');
      else if (!SHEETS.includes(sheet)) {
        notes.push(`There's no character "${label(sheet, '?')}" here, so it was left out.`);
        continue;
      }
      let gait = name => (typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : undefined);
      sprites.push({ id, ...(model !== undefined ? { model } : { sheet }), x, y, ...(up !== undefined && { up }), dir, height, above: images.some(i => i.id === above) ? above : null, ...cleanExtras(rest), ...(gait(walk) && { walk: gait(walk) }), ...(gait(stand) && { stand: gait(stand) }), ...(cleanString(string) && { string: cleanString(string) }) });
    }
    ids(sprites, 'characters');
    for (let s of sprites) if (s.string && (s.string.to === s.id || !sprites.some(x => x.id === s.string.to))) delete s.string;

    let effects = list(json.effects ?? [], 'effects').map(e => cleanEffect(e, picture.width, picture.height));
    ok(effects.length <= 100 && effects.every(e => e && (e.image === undefined || images.some(i => i.id === e.image))), 'effects');
    return { layers, layer: layers.some(l => l.id === json.layer) ? json.layer : layers[0].id, sprites, effects, images };
  };
  let content, maze;
  if (frame.view === 'maze') {
    ok(json.maze && typeof json.maze === 'object', 'maze');
    let all = new Map();
    for (let t of list(json.maze.types, 'subrooms')) all.set(t, await contentOf(t));
    maze = cleanMaze(json.maze, { sides: frame.walls, radius: deep / 2 }, t => all.get(t));
    content = { layers: [], layer: 0, sprites: [], effects: [], images: [] };
  } else content = await contentOf(json);

  let { zoom, space, tilesHidden, camera } = Object(json.look); // how it opens
  return {
    look: { zoom: zoom === 2 ? 2 : 1, space: space === true, tilesHidden: tilesHidden === true, camera: cleanCamera(camera, frame) },
    name: label(json.name, 'Room'), ...frame, ...content, ...(!maze && cleanPortals(json.portals) && { portals: cleanPortals(json.portals) }), ...(!maze && cleanStep(json.footstep) && { footstep: cleanStep(json.footstep) }), ...(cleanMusic(json.music) && { music: cleanMusic(json.music) }), ...(maze && { maze, subroom: json.subroom, mazeRoom: json.mazeRoom }),
    solid: colors.filter(c => Array.isArray(json.solid) && json.solid.includes(c)), notes: [...new Set(notes)],
  };
}
