// Shows what's in downloads/ (bin/assets.mjs) on pages/assets.html, from the same ZIPs that people download. Nothing here reads a
// project. All cards are drawn by the same few canvases that nobody sees, and copied from there, because browsers only allow about
// 16 WebGL views at once.
//   eye     how a card is seen: { yaw, pitch, scale, at }, as in helpers/lens.js. home is the one that it starts with
import { autotile } from './autotile.js';
import { libraryBlob, libraryYaml } from './library.js';
import { lensOf } from './lens.js';
import { angleOf, longOf, typeOf, wallOf } from './maze.js';
import { dress } from './mannequin.js';
import { cleanModel, effectsOf, isPainting, know, measure, modelsIn, inLook, namesOf, RISE, stepsOf } from './model.js';
import { cleanRoom } from './room_file.js';
import { stateFor } from './room_extras.js';
import { isIso, sizeOf } from './room_format.js';
import { Space } from './space.js';
import { pictureOf, placeOf, settle, startOf, traceFloor, viewOf } from './view.js';
import { load } from './yaml.js';
import { facingOf, unpackZone } from './zone.js';
import { ZoneView } from './zone_view.js';
import { loadGround } from './zones.js';

let ART = 'media/models/', SIZE = 64, BIG = Math.SQRT2;
let textOf = bytes => new TextDecoder().decode(bytes), yamlIn = (files, path) => (files.has(path) ? load(textOf(files.get(path))) : null);
let imageOf = async (bytes, type) => { let img = new Image(), url = URL.createObjectURL(new Blob([bytes], { type })); img.src = url; try { await img.decode(); return img; } finally { URL.revokeObjectURL(url); } };
let canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });

// The swatches and paintings of all that shows, as loadSwatches in helpers/models.js gives them. More only ever go at the end, so
// that models that were made already stay right.
class Shades {
  paintings = new Map(); users = new Map();
  ready() {
    return (this.loading ||= (async () => {
      let about = await libraryYaml(`${ART}swatches.yaml`), img = await imageOf(await (await libraryBlob(`${ART}swatches.png`)).arrayBuffer(), 'image/png'), ctx = canvasOf(SIZE, SIZE * about.names.length), names = [''];
      ctx.drawImage(img, 0, 0);
      names.high = {};
      this.now = { size: SIZE, names, pixels: new Uint8Array(SIZE * SIZE * 4).fill(128), paintings: this.paintings };
      this._more(about.names.map((n, i) => [n, this._shine(ctx.getImageData(0, i * SIZE, SIZE, SIZE).data, about.glow.includes(n))]));
    })().catch(err => { this.loading = null; throw err; }));
  }
  _shine(pixels, on) { if (on) for (let i = 3; i < pixels.length; i += 4) pixels[i] = 0; return pixels; } // no opacity means that it shines by itself
  _more(list, high = {}) {
    let { names, pixels } = this.now;
    list = list.filter(([n]) => !names.includes(n));
    if (!list.length) return;
    let all = [...names, ...list.map(([n]) => n)], more = new Uint8Array(all.length * SIZE * SIZE * 4);
    more.set(pixels), list.forEach(([, p], i) => more.set(p, pixels.length + i * SIZE * SIZE * 4));
    measure(all, more).high = { ...names.high, ...high };
    this.now = { ...this.now, names: all, pixels: more };
  }
  // What a ZIP brings. who: the card that uses it, until drop(who)
  async add(files, who) {
    await this.ready();
    let painted = yamlIn(files, `${ART}paintings.yaml`) || {}, glow = yamlIn(files, `${ART}swatches.yaml`)?.glow || [], list = [];
    for (let [path, bytes] of files) if (path.startsWith(`${ART}swatches/`) && path.endsWith('.png')) {
      let name = path.slice(ART.length + 9, -4), ctx = canvasOf(SIZE, SIZE);
      ctx.drawImage(await imageOf(bytes, 'image/png'), 0, 0, SIZE, SIZE), list.push([name, this._shine(ctx.getImageData(0, 0, SIZE, SIZE).data, glow.includes(name))]);
    }
    for (let [name, [color]] of Object.entries(painted)) { let p = new Uint8Array(SIZE * SIZE * 4), rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)); for (let i = 0; i < p.length; i++) p[i] = rgb[i % 4] ?? 255; list.push([name, p]); }
    await Promise.all(Object.keys(painted).map(async name => {
      if (!this.users.has(name)) this.users.set(name, new Set());
      this.users.get(name).add(who);
      let bytes = files.get(`${ART}${name}.webp`), img = !this.paintings.has(name) && bytes && (await imageOf(bytes, 'image/webp'));
      if (img && !this.paintings.has(name) && this.users.get(name)?.size) this.paintings.set(name, img);
    }));
    this._more(list, Object.fromEntries(Object.entries(painted).map(([n, [, high]]) => [n, high])));
  }
  // Gives the paintings that nothing uses any more
  drop(who) { let gone = []; for (let [name, users] of this.users) if (users.delete(who) && !users.size) { let img = this.paintings.get(name); if (img) gone.push(img); this.paintings.delete(name), this.users.delete(name); } return gone; }
}

// A sprite with a body, as in its file, with only what one of its animations needs, or the first one: getting all its poses ready takes long
export function onlyIn(raw, name) {
  let all = new Set((raw.poses || []).map(p => p.name)), shown = raw.animations?.find(a => a.name === name) || raw.animations?.[0], there = new Set(shown?.states);
  if (!all.size || !shown) return raw;
  let keep = parts => parts.filter(p => !all.has(p.when) || there.has(p.when)).map(p => (p.parts ? { ...p, parts: keep(p.parts) } : p));
  return { ...raw, poses: raw.poses.filter(p => there.has(p.name)), animations: [shown], parts: keep(raw.parts) };
}
// The models of a ZIP, by id. Those inside others come first. animation: the one that they're in
function modelsOf(files, animation) {
  let raw = new Map(), made = new Map();
  for (let path of files.keys()) if (/^models\/.+\.yaml$/.test(path)) raw.set(path.slice(7, -5), onlyIn(yamlIn(files, path), animation));
  let visit = (id, chain) => { if (made.has(id) || !raw.has(id)) return; for (let x of modelsIn(raw.get(id))) if (!chain.includes(x)) visit(x, [...chain, id]); let model = dress(cleanModel(raw.get(id))); made.set(id, model), know(id, model); };
  for (let id of raw.keys()) visit(id, [id]);
  return made;
}

// How big something can be drawn so that it fits, whichever way it's turned. across: from its middle to its farthest corner, and high,
// both in px of the floor
let fitting = ({ across, high }, w, h) => 0.92 * Math.min(w / 2 / (BIG * across), h / 2 / (BIG * (across * 0.5 + (high / RISE / 2) * 0.87)));
// The middle of where most things of a zone stand
function busiest(objects, within = 2500) {
  let best = [];
  for (let o of objects) { let by = objects.filter(x => Math.hypot(x.x - o.x, x.y - o.y) < within); if (by.length > best.length) best = by; }
  return [...['x', 'y'].map(k => best.reduce((n, o) => n + o[k], 0) / Math.max(1, best.length)), 0];
}
let RAD = Math.PI / 180;
// Where the middle of what's seen goes when it's dragged by some px
export function panned({ yaw, pitch, scale, at: [x, y, z] }, dx, dy) {
  let [c, s] = [Math.cos(yaw * RAD), Math.sin(yaw * RAD)], [up, flat] = [Math.sin(pitch * RAD), Math.cos(pitch * RAD)], half = Math.SQRT1_2, by = 1 / (BIG * scale);
  return [x - by * half * (dx * (c - s) + dy * up * (c + s)), y - by * half * (-dx * (c + s) + dy * up * (c - s)), z + by * dy * flat * RISE];
}

// One model at a time, out of any number that are ready
class Models extends Space {
  constructor() { super(document.createElement('canvas')); Object.assign(this, { middle: [0, 0, 0, 0], size: [1, 1, 1], groups: [], side: 0 }); }
  make(model, swatches) { let [w, h, tall] = model.size, rect = { x: 0, y: 0, w, h, tall: tall * RISE }; this._paints(swatches); return { ...this._made(model, rect, swatches), rect, start: 0, alpha: 1, key: '' }; }
  free(thing) { this._free([thing]); }
  show({ made, size: [w, d] }, eye, width, height, t) {
    this.view = { width, height, floor: { width: w, height: d }, to: () => [width / 2, height / 2] };
    this.models = [made];
    this.draw({ camera: eye, frame: { x: 0, y: 0, w: width, h: height }, whole: true, now: Infinity, t });
  }
}

let palette = null, asked = new Set(); // Tailwind only has the colors that are in a class somewhere
async function colorsIn(names) {
  if (!palette?.isConnected) palette = document.body.appendChild(Object.assign(document.createElement('div'), { hidden: true }));
  for (let n of names) asked.add(`bg-${n}`);
  palette.className = [...asked].join(' ');
  await new Promise(done => setTimeout(done)), await window.wfTailwindIdle?.();
  let ctx = canvasOf(1, 1), style = getComputedStyle(document.documentElement), out = new Map();
  for (let n of names) { ctx.fillStyle = '#777', (ctx.fillStyle = style.getPropertyValue(`--color-${n}`).trim()), ctx.fillRect(0, 0, 1, 1), out.set(n, [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]); }
  return out;
}

// A room, or one of a maze's, as the room builder shows it in 3D with its tiles hidden (_inSpace in controllers/room_builder.js)
async function roomOf(files, path, models) {
  let raw = yamlIn(files, path), names = [...new Set(JSON.stringify(raw).match(/"color":"[a-z]+-\d+"/g)?.map(x => x.slice(9, -1)) || [])];
  let room = await cleanRoom(raw, names, async file => files.has(file) && new File([files.get(file)], file)), { maze } = room, mine = maze ? maze.rooms.find(r => r.id === raw.mazeRoom) || maze.rooms[0] : null, type = maze && typeOf(maze, mine.type);
  let { layers, images } = type || room, view = viewOf(room), { width, height } = sizeOf(room), shown = layers.filter(l => l.visible), colors = await colorsIn(names), loaded = new Map(), walls = [];
  for (let i of images) loaded.set(i, await imageOf(files.get(i.path), i.path.endsWith('.webp') ? 'image/webp' : 'image/png'));
  if (maze) for (let k = 0; k < maze.sides; k++) {
    let side = (k + mine.turn) % maze.sides, model = models.get(wallOf(maze, mine, side)?.[mine.doors[side]]);
    if (!model?.parts.length) continue;
    let spin = angleOf(maze, k), long = longOf(maze), h = (model.size[1] * long) / model.size[0];
    walls.push({ rect: { x: width / 2 + Math.sin(spin * RAD) * maze.radius - long / 2, y: height / 2 - Math.cos(spin * RAD) * maze.radius - h / 2, w: long, h, spin, tall: 1, bare: true }, rgb: [0, 0, 0], start: 0, model, picture: null });
  }
  let flat = canvasOf(width, height), rgbOf = c => `rgb(${colors.get(c)})`;
  for (let l of shown) { let rects = l.rects.filter(r => !r.tall); if (l.autotile) for (let { color, d } of autotile(rects, width, height, room.tile)) flat.fillStyle = rgbOf(color), flat.fill(new Path2D(d)); else for (let r of rects) flat.fillStyle = rgbOf(r.color), flat.fillRect(r.x, r.y, r.w, r.h); }
  return { room, layers: shown, images: images.filter(i => i.visible), loaded, view, walls, flat, colors, models, ground: type?.ground || maze?.ground || '', tone: type?.tone || maze?.tone };
}
// What Space.load wants to know, from one of the four sides. Those without paintings borrow the usual side's floors.
function sceneOf({ room, layers, images, loaded, view, walls, flat, colors, models, ground, tone }, side, swatches) {
  let inState = new Set(layers.flatMap(l => l.rects).flatMap(r => r.states || []).flatMap(s => [s.image, ...(s.frames || [])])), list = settle(layers.flatMap(l => l.rects));
  let on = s => images.filter(i => (i.side || 0) === s), all = on(side), usual = side ? on(0) : [];
  let pictureOn = (i, more) => ({ key: i.id, source: loaded.get(i), from: i.from, at: placeOf(loaded.get(i), view, i.at), ...more });
  let base = (from, more) => {
    from = from.filter(i => !i.from && !inState.has(i.id));
    if (from.length < 2) return from.length ? pictureOn(from[0], more) : null;
    let ctx = canvasOf(view.width, view.height);
    for (let i of from) { let { x, y, w, h } = placeOf(loaded.get(i), view, i.at); ctx.drawImage(loaded.get(i), x, y, w, h); }
    return { key: `under ${side}`, source: ctx.canvas, at: { x: 0, y: 0, w: view.width, h: view.height }, ...more };
  };
  let under = base(all), borrowed = base(usual, { side: 0 }), big = room.tile * 2, isFloor = r => !r.rises && !r.states && !r.model && (r.under || (r.w >= big && r.h >= big));
  let boxes = list.map(rect => {
    let now = !side && rect.states?.[rect.state], own = now ? images.find(i => i.id === now.image) : pictureOf(all.filter(i => i.from), rect), model = models.get(rect.model);
    let above = side && !own && pictureOf(images.filter(i => i.from && !i.side), rect), picture = own ? pictureOn(own) : now || above ? null : under; // an upper floor never shows the ground's
    let floor = !side || picture || !isFloor(rect) ? null : above ? pictureOn(above, { side: 0 }) : borrowed;
    return { rect, floor, rgb: colors.get(rect.color).map(n => n / 255), start: startOf(rect), model: model?.parts.length ? inLook(model, stateFor(rect, namesOf(model))) : null, picture };
  });
  let flats = flat.canvas, img = ground && isPainting(ground) && swatches.paintings.get(ground);
  if (img) {
    let ctx = canvasOf(flats.width, flats.height), fill = ctx.createPattern(img, 'repeat'), { hue = 0, color = 100, light = 100 } = tone || {}, by = 400 / img.naturalWidth;
    fill.setTransform(new DOMMatrix([by, 0, 0, by, 0, 0])), Object.assign(ctx, { fillStyle: fill, filter: `hue-rotate(${hue}deg) saturate(${color}%) brightness(${light}%)` }), ctx.fillRect(0, 0, flats.width, flats.height);
    flats = ctx.canvas;
  }
  if (view.corners) { let ctx = canvasOf(flats.width, flats.height); ctx.beginPath(), traceFloor(ctx, view), ctx.fill(), (ctx.globalCompositeOperation = 'source-in'), ctx.drawImage(flats, 0, 0), (flats = ctx.canvas); }
  return { swatches, view, side, tile: room.tile, flats, rects: [], boxes: [...boxes, ...walls], floorPicture: under || borrowed, slab: room.footroom || 0 };
}

// A room that's seen from above, as one picture. It lies there like a board, and turns with the camera
function flatOf({ layers, images, loaded, flat }) {
  let ctx = flat, inState = new Set(layers.flatMap(l => l.rects).flatMap(r => r.states || []).flatMap(s => [s.image, ...(s.frames || [])])), room = { width: flat.canvas.width, height: flat.canvas.height };
  let put = i => { let { x, y, w, h } = placeOf(loaded.get(i), room, i.at); ctx.drawImage(loaded.get(i), x, y, w, h); };
  for (let i of images) if (!inState.has(i.id)) put(i);
  for (let r of layers.flatMap(l => l.rects)) { let i = r.states && images.find(i => i.id === r.states[r.state].image); if (i) ctx.save(), ctx.beginPath(), ctx.rect(r.x, r.y, r.w, r.h), ctx.clip(), put(i), ctx.restore(); }
  return ctx.canvas;
}

// What WebGL reads, as a 2D canvas wants it: from the top down, and with colors that aren't multiplied by their opacity
export function upright(from, to, width, height) {
  let a = new Uint32Array(from.buffer, from.byteOffset, width * height), b = new Uint32Array(to.buffer, to.byteOffset, width * height);
  for (let y = 0; y < height; y++) b.set(a.subarray((height - 1 - y) * width, (height - y) * width), y * width);
  for (let i = 3; i < to.length; i += 4) { let n = to[i]; if (n && n < 255) for (let k = i - 3; k < i; k++) to[k] = Math.min(255, Math.round((to[k] * 255) / n)); }
  return to;
}

// sure: copies pictures as plain pixels. Phones may put off copying one canvas to another until the next card is drawn on it already, so
// that cards flash each other's pictures. Slower, so it's only for those.
export class Stage {
  constructor({ sure = false } = {}) { this.sure = sure; }
  shades = new Shades(); lost = null; // called if the browser took the graphics away
  _made(kind, make) {
    let key = `_${kind}`;
    if (!this[key]) { let x = (this[key] = make()); x.canvas.addEventListener('webglcontextlost', () => { if (this[key] !== x) return; this[key] = null; this.lost?.(kind); }); }
    return this[key];
  }
  get models() { return this._made('model', () => new Models()); }
  get rooms() { return this._made('room', () => new Space(document.createElement('canvas'))); }

  // What a card shows, from its ZIP's files
  async open(asset, files) {
    await this.shades.add(files, asset.id);
    if (asset.kind === 'model') return this._model3d(asset, files);
    let models = modelsOf(files);
    if (asset.kind === 'zone') {
      let [zone, ground] = await Promise.all([unpackZone(yamlIn(files, asset.file)), (this.ground ||= loadGround())]);
      return { kind: 'zone', zone, ground, models, names: this.shades.now.names.length, span: { across: 4950, high: 0 }, home: { yaw: 0, pitch: 30, at: busiest(zone.objects) }, moves: false };
    }
    let room = await roomOf(files, asset.file, models), { width, height } = room.view.floor, thing = { kind: 'room', room, scenes: [], moves: false };
    if (!isIso(room.room.view)) {
      let across = Math.hypot(width, height) / 2;
      return { kind: 'flat', picture: flatOf(room), whole: [width * BIG, height * BIG], span: { across, high: across * 1.15 * RISE }, home: { yaw: -45, pitch: 90, at: [width / 2, height / 2, 0] }, moves: false };
    }
    this._enter(thing, 0);
    if (asset.fixed) { let { view } = room; return Object.assign(thing, { whole: [view.width, view.height], home: { yaw: 0, pitch: 30, at: [width / 2, height / 2, view.to(width / 2, height / 2)[1] - view.height / 2] } }); }
    let high = Math.min(2000, Math.max(20, ...room.layers.flatMap(l => l.rects.map(r => r.tall || 0)), ...this.rooms.models.map(m => m.reach?.[1][2] || 0)));
    return Object.assign(thing, { span: { across: room.room.maze ? room.room.maze.radius / Math.cos(Math.PI / room.room.maze.sides) : Math.hypot(width, height) / 2, high }, home: { yaw: 0, pitch: 30, at: [width / 2, height / 2, high / 2] } });
  }
  // In its animation that was picked, if any (asset.animation)
  _model3d(asset, files) {
    let model = modelsOf(files, asset.animation).get(asset.file.slice(7, -5)), look = model.animations?.some(a => a.name === asset.animation) ? asset.animation : undefined, made = this.models.make(inLook(model, look), this.shades.now), [w, d, h] = model.size, [a, b] = made.reach || [[0, 0, 0], [w, d, h * RISE]];
    return { kind: 'model', made, files, ...(a => ({ steps: stepsOf(model, a), effects: effectsOf(model, a) }))(model.animations?.find(a => a.name === look) || model.animations?.[0]), size: [w, d], span: { across: Math.max(8, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2), high: b[2] - a[2] }, home: { yaw: 0, pitch: 30, at: a.map((n, i) => (n + b[i]) / 2) }, moves: made.pieces.some(p => p.blink) || made.glows.some(g => g.flicker || g.blink) };
  }
  // What a card shows once another animation is picked, in place of what it showed. It only gets smaller if it wouldn't fit
  animate(asset, thing) {
    let next = this._model3d(asset, thing.files), { across, high } = thing.span;
    this.models.free(thing.made);
    return { ...next, span: { across: Math.max(across, next.span.across), high: Math.max(high, next.span.high) } };
  }
  // Has a room ready to be seen from one of its sides
  _enter(thing, side) {
    if (this.inRoom === thing && this.side === side) return;
    this.rooms.load({ ...(thing.scenes[side] ||= sceneOf(thing.room, side, this.shades.now)), swatches: this.shades.now }), Object.assign(this, { inRoom: thing, side });
  }
  // Those that never turn (whole: their size on the picture) can fill the card
  fit({ whole, span }, w, h) { return whole ? 0.95 * Math.min(w / whole[0], h / whole[1]) : fitting(span, w, h); }

  // Draws it on a card's own canvas
  paint(ctx, thing, eye, t) {
    let { width: w, height: h } = ctx.canvas;
    if (thing.kind === 'flat') return this._lay(ctx, thing, eye);
    let from = this._draw(thing, eye, w, h, t);
    if (!this.sure) return ctx.clearRect(0, 0, w, h), ctx.drawImage(from, 0, 0);
    let gl = from.getContext('webgl2'), size = w * h * 4;
    if (gl.isContextLost()) return; // the last picture stays until it's back
    if (this._read?.length !== size) this._read = new Uint8Array(size);
    if (this._image?.width !== w || this._image.height !== h) this._image = new ImageData(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null), gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, this._read);
    upright(this._read, this._image.data, w, h), ctx.putImageData(this._image, 0, 0);
  }
  _lay(ctx, { picture }, eye) {
    let { width: w, height: h } = ctx.canvas, { width, height } = picture, { project } = lensOf({ width: w, height: h, floor: { width, height }, to: () => [w / 2, h / 2] }, eye), [o, x, y] = [project(0, 0), project(1, 0), project(0, 1)];
    ctx.clearRect(0, 0, w, h), ctx.save(), (ctx.imageSmoothingQuality = 'high'), ctx.setTransform(x[0] - o[0], x[1] - o[1], y[0] - o[0], y[1] - o[1], o[0], o[1]), ctx.drawImage(picture, 0, 0), ctx.restore();
  }
  // Gives the canvas that it's on, until the next one is drawn
  _draw(thing, eye, w, h, t) {
    if (thing.kind === 'model') { this.models.show(thing, eye, w, h, t); return this.models.canvas; }
    if (thing.kind === 'room') {
      let { rooms } = this, side = ((Math.round(eye.yaw / 90) % 4) + 4) % 4, { room } = thing;
      this._enter(thing, side);
      let [x, y] = room.view.to(room.view.floor.width / 2, room.view.floor.height / 2);
      rooms.draw({ camera: eye, frame: { x: x - w / 2, y: y - h / 2, w, h }, painted: room.images.length > 0, now: Infinity, t });
      return rooms.canvas;
    }
    if (this._zone && this._zone.names.length < thing.names) this._zone.close(), (this._zone = null); // it needs more swatches than that one has
    let view = this._made('zone', () => new ZoneView(document.createElement('canvas'), { ground: thing.ground, swatches: this.shades.now }));
    if (this.inZone !== thing || view.zone !== thing.zone) view.setModels(thing.models), view.load(thing.zone), (this.inZone = thing);
    if (view.canvas.width !== w || view.canvas.height !== h) Object.assign(view.canvas, { width: w, height: h });
    let way = { yaw: eye.yaw - 45, pitch: -Math.min(90, Math.max(4, eye.pitch)), roll: 0 }, { ahead } = facingOf(way), far = (1.1 * h) / (BIG * eye.scale), [x, y, z] = eye.at.map((n, i) => n - ahead[i] * far);
    view.draw({ camera: { ...way, x, y, z, fov: 50 }, t });
    return view.canvas;
  }
  close(asset, thing) {
    if (thing?.made && this._model) this._model.free(thing.made);
    let gone = this.shades.drop(asset.id);
    if (gone.length) this._model?.forget(gone), this._room?.forget(gone);
    if (thing?.room && this._room) this._room.forget([...thing.room.loaded.values(), ...thing.scenes.flatMap(s => [s.flats, ...[s.floorPicture, ...s.boxes.flatMap(b => [b.picture, b.floor])].map(p => p?.source)])]);
    if (this.inRoom === thing) this.inRoom = null;
    if (this.inZone === thing) this.inZone = null;
  }
  end() { this.lost = null; for (let key of ['_model', '_room', '_zone']) this[key]?.close(), this[key] = null; }
}
