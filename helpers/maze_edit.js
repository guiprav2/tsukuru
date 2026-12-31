// What only mazes have in the room builder (controllers/room_builder.js): the subrooms, the plan with all rooms, and walking through them.
// The builder's own layers, images, characters and effects are always those of one subroom, `subroom`, as the room `mazeRoom` has them,
// so all its tools work on that one. _syncMaze puts them back into `maze` (helpers/maze.js), and _enterMaze takes out another's.
import * as g from './maze.js';
import { MazeView } from './maze_view.js';
import { drawMaze, fitMaze, spotOn } from './maze_plan.js';
import { loadModel, loadSwatches } from './models.js';
import { isPainting } from './model.js';
import { sizeOf } from './room_format.js';

let { OPEN, CLOSED } = g, EYE = 112, clamp = (n, a, b) => Math.max(a, Math.min(b, n)), wrap = (n, by) => ((n % by) + by) % by, near = n => wrap(n + 180, 360) - 180;
let KEYS = { KeyW: 'ahead', KeyS: 'back', KeyA: 'left', KeyD: 'right', ArrowUp: 'ahead', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right', KeyQ: 'left', KeyE: 'right' };
let NAMES = { 4: 'N E S W', 6: 'N NE SE S SW NW', 8: 'N NE E SE S SW W NW' };
let isTyping = ev => ev.target.closest?.('input:not([type=range]):not([type=checkbox]), textarea, select');
let bare = ({ blob, uri, ...image }) => image;

export let mazeState = {
  maze: null, // the open room's, if it's one
  subroom: '', // the id of the one that's being edited
  mazeRoom: 0, // the room that it's seen in, whose walls and states show
  walking: false, // whether one is seeing it from inside
  ground: '', // the painting on the subroom's floor
  tone: { hue: 0, color: 100, light: 100 }, // its colors, and those of the ground around the rooms
  mazeTone: { hue: 0, color: 100, light: 100 },
  mazeTool: 'select',
  mazeTools: [['select', 'Pick a room, and open or close its walls', 'nf-fa-mouse_pointer'], ['add', 'Place rooms of the subroom that shows: click or drag', 'nf-fa-plus'], ['door', 'Open and close walls: click or drag', 'nf-fa-unlock_alt'], ['erase', 'Remove rooms', 'nf-fa-eraser']],
  mazeWall: 0, // the wall whose models show, counted on the subroom, or 'all'
  mazeLoops: 10, // percent
  // For the page. Always the same objects, or it would draw them again and again
  mazeSides: [], // { side, name, open, loose, own: which of the subroom's walls it is } of the room
  subrooms: [], // { id, name, color, rooms: how many }
  mazeInfo: { rooms: 0, loose: 0, unreached: 0, room: 0, turn: 0 },
};

export let mazeParts = {
  // --- Between the maze and the room that's being edited
  _insideOf(maze, subroom, room) {
    let { layers, layer, images, sprites, effects } = g.typeOf(maze, subroom), states = maze.rooms.find(r => r.id === room)?.states || {};
    let own = r => { let i = r.states && r.key ? r.states.findIndex(s => s.name === states[r.key]) : -1; return i > 0 ? { ...r, state: i } : r; };
    return { layers: layers.map(l => ({ ...l, autotile: !!l.autotile, rects: l.rects.some(r => own(r) !== r) ? l.rects.map(own) : l.rects })), layer, images: images.map(x => ({ ...x })), sprites: sprites.map(x => ({ ...x })), effects };
  },
  _syncMaze() {
    let { maze, subroom, mazeRoom, layers, layer, images, sprites, effects } = this.state;
    let from = [maze, subroom, mazeRoom, layer, effects, JSON.stringify([sprites, images.map(bare)]), ...layers.flatMap(l => [l.id, l.name, l.visible, l.autotile, l.rects])];
    if (this._mazeSynced?.length === from.length && from.every((x, i) => x === this._mazeSynced[i])) return maze;
    let states = {}, rest = r => { if (!r.states || !r.key || !r.state) return r; states[r.key] = r.states[r.state].name; return { ...r, state: 0 }; }; // each room has its own, so the subroom has the first
    let content = { layers: layers.map(l => ({ ...l, rects: l.rects.some(r => r.states && r.state) ? l.rects.map(rest) : l.rects })), layer, images: images.map(x => ({ ...x })), sprites: sprites.map(x => ({ ...x })), effects };
    maze = { ...maze, types: maze.types.map(t => (t.id === subroom ? { ...t, ...content } : t)), rooms: maze.rooms.map(r => (r.id === mazeRoom ? { ...r, states } : r)) };
    this.state.maze = maze;
    this._mazeSynced = [maze, ...from.slice(1)];
    return maze;
  },
  // Rooms keep the states of their things by a number of each. Copies that come from cutting one in two share theirs.
  _keyStates() {
    let bare = this.state.layers.flatMap(l => l.rects).filter(r => r.states && !r.key);
    if (!bare.length) return;
    let next = 1 + Math.max(0, ...[...this.state.maze.types, this.state].flatMap(t => t.layers.flatMap(l => l.rects.map(r => r.key || 0))));
    this._replace(new Map(bare.map((r, i) => [r, { ...r, key: next + i }])));
  },
  // Shows another room, or subroom, for editing. That's no step to undo.
  _enterMaze(subroom, mazeRoom) {
    Object.assign(this.state, { subroom, mazeRoom, sprite: 0, fitting: 0, lighting: null, ...this._insideOf(this.state.maze, subroom, mazeRoom) });
    this._select([]);
    this._lastId = Math.max(...this.state.layers.map(x => x.id)), this._lastSpriteId = Math.max(0, ...this.state.sprites.map(x => x.id));
    for (let known of [this._elements, this._placed, this._rising, this._shaken, this._outlined]) known.clear();
    this._mazeSynced = null, this._nudges = null;
  },
  _goMaze(subroom, mazeRoom) {
    if (this._byHarness) this._record(this._opGroup); else this._save();
    this._syncMaze();
    this._stopWalk();
    if (subroom !== this.state.subroom || mazeRoom !== this.state.mazeRoom) this._enterMaze(subroom, mazeRoom), (this._now = this._copy());
    this._refreshMaze();
  },
  // Every change to the maze itself goes through here. fn(maze) changes a copy, with the functions of helpers/maze.js. more: it's the same step as the last
  _changeMaze(fn, { group, to } = {}) {
    this._save();
    this._syncMaze();
    let maze = g.copyMaze(this.state.maze), out = fn(maze), { subroom, mazeRoom } = this.state, next = to?.(out, maze) || {};
    mazeRoom = next.room ?? mazeRoom;
    let room = maze.rooms.find(r => r.id === mazeRoom);
    subroom = next.subroom ?? room?.type ?? subroom;
    if (!maze.types.some(t => t.id === subroom)) subroom = maze.types[0].id;
    if (!room || room.type !== subroom) room = maze.rooms.find(r => r.type === subroom);
    this.state.maze = maze, this._mazeStep = (this._mazeStep || 0) + 1, this._mazeSynced = null;
    if (subroom !== this.state.subroom || (room?.id || 0) !== this.state.mazeRoom) this._enterMaze(subroom, room?.id || 0);
    this._save(group);
    this._refreshMaze();
    return out;
  },
  _refreshMaze() {
    let { state } = this, { maze, subroom, mazeRoom } = state;
    if (!maze) return;
    let room = maze.rooms.find(r => r.id === mazeRoom), type = g.typeOf(maze, subroom), into = (key, list) => { if (state[key].length === list.length) list.forEach((x, i) => Object.assign(state[key][i], x)); else state[key] = list; };
    into('mazeSides', room ? room.doors.map((s, side) => ({ side, open: s === OPEN, name: NAMES[maze.sides].split(' ')[side], loose: g.leadsNowhere(maze, room, side), own: wrap(side - room.turn, maze.sides) })) : []);
    into('subrooms', maze.types.map(t => ({ id: t.id, name: t.name, color: t.color, rooms: maze.rooms.filter(r => r.type === t.id).length })));
    Object.assign(state.mazeInfo, { rooms: maze.rooms.length, loose: maze.rooms.reduce((n, r) => n + r.doors.filter((_, i) => g.leadsNowhere(maze, r, i)).length, 0), unreached: maze.rooms.length - g.reach(maze).size, room: mazeRoom, turn: room?.turn || 0 });
    state.ground = type.ground;
    for (let [now, tone] of [[state.tone, type.tone], [state.mazeTone, maze.tone]]) for (let [k, [, , or]] of Object.entries(g.TONES)) now[k] = tone?.[k] ?? or;
    if (state.mazeWall !== 'all' && state.mazeWall >= maze.sides) state.mazeWall = 0;
    this._mazePlanned = false;
    this._refreshPortals();
    this._refreshFootsteps();
    for (let el of this._mazePickers || []) this._showPicker(el);
    if (state.walking) this._loadWalk().catch(this._walkFailed);
  },

  // --- Saving. Images that several subrooms share are kept once, by their key.
  _mazeSaved() {
    let { sides, radius, ...maze } = this._syncMaze(), all = new Map(maze.types.flatMap(t => t.images.map(i => [i.key, bare(i)]))), { subroom, mazeRoom } = this.state;
    return { maze: { ...maze, types: maze.types.map(t => ({ ...t, images: t.images.map(bare) })) }, subroom, mazeRoom, layers: [], layer: 0, sprites: [], effects: [], images: [...all.values()] };
  },

  // --- For the 3D view of the subroom
  _mazeLook() {
    let { maze, subroom, mazeRoom, ground, hideTiles } = this.state, room = maze?.rooms.find(r => r.id === mazeRoom);
    return maze ? [ground, hideTiles, JSON.stringify([g.typeOf(maze, subroom).walls, g.typeOf(maze, subroom).tone, room?.doors, room?.turn])] : [];
  },
  // Its walls, as boxes that show a model. They turn with the room, so here they're as the subroom has them.
  async _wallBoxes() {
    let { maze, subroom, mazeRoom, room: frame } = this.state;
    if (!maze) return [];
    let { width, height } = sizeOf(frame), room = maze.rooms.find(r => r.id === mazeRoom), long = g.longOf(maze), out = [];
    for (let [k, wall] of g.typeOf(maze, subroom).walls.entries()) {
      let id = wall[room?.doors[wrap(k + room.turn, maze.sides)] || OPEN], model = id && (await loadModel(id).catch(err => void (this.state.error = err.message)));
      if (!model?.parts?.length) continue;
      let spin = g.angleOf(maze, k), a = (spin * Math.PI) / 180, by = long / model.size[0], w = long, h = model.size[1] * by;
      out.push({ rect: { x: width / 2 + Math.sin(a) * maze.radius - w / 2, y: height / 2 - Math.cos(a) * maze.radius - h / 2, w, h, spin, tall: 1, bare: true }, rgb: [0, 0, 0], start: 0, model, picture: null });
    }
    return out;
  },
  async _groundCanvas(flats, swatches) {
    let img = await swatches.painting(this.state.ground), out = Object.assign(document.createElement('canvas'), { width: flats.width, height: flats.height }), ctx = out.getContext('2d');
    if (img) { let fill = ctx.createPattern(img, 'repeat'); fill.setTransform(new DOMMatrix([400 / img.naturalWidth, 0, 0, 400 / img.naturalWidth, 0, 0])), (ctx.fillStyle = fill); let { hue, color, light } = this.state.tone; ctx.filter = `hue-rotate(${hue}deg) saturate(${color}%) brightness(${light}%)`, ctx.fillRect(0, 0, out.width, out.height), (ctx.filter = 'none'); }
    if (!this.state.hideTiles) ctx.globalAlpha = 0.35, ctx.drawImage(flats, 0, 0), (ctx.globalAlpha = 1);
    ctx.globalCompositeOperation = 'destination-in', ctx.drawImage(this._floorShape(), 0, 0);
    return out;
  },

  // --- Seeing it from inside
  _walkFailed: err => { console.error(err); },
  async _walkLook() {
    let maze = this._syncMaze(), { room, hideTiles } = this.state, { width, height } = sizeOf(room), swatches = await loadSwatches(), models = new Map();
    let ids = new Set(maze.types.flatMap(t => [...t.walls.flatMap(w => [w.open, w.closed]), ...t.layers.filter(l => l.visible).flatMap(l => l.rects.map(r => r.model))]).filter(Boolean));
    await Promise.all([...[...ids].map(async id => models.set(id, await loadModel(id).catch(err => void (this.state.error = err.message)))), ...new Set([maze.ground, ...maze.types.map(t => t.ground)].filter(Boolean))].map(x => (typeof x === 'string' ? swatches.painting(x) : x)));
    await swatches.ready([...models.values()].filter(Boolean));
    let floors = new Map();
    for (let t of maze.types) { if (!t.ground) floors.set(t.id, await this._flatCanvas(t.layers)); for (let s of t.sprites) await this._loadSheet(s).catch(console.error); }
    return { swatches, models, maze, look: { size: [width, height], tiles: !hideTiles, colorOf: c => this._hex(c), floors, sheets: this._sheets } };
  },
  async _loadWalk() {
    if (!this.state.maze) return; // it was left meanwhile
    let turn = (this._walkTurn = {}), { swatches, models, maze, look } = await this._walkLook();
    if (turn !== this._walkTurn || !this._walkHost || !this.state.maze) return;
    if (this._walkView && this._walkView.from !== swatches) this._walkView.close(), (this._walkView = null); // there are other paintings now
    if (!this._walkView) {
      let canvas = Object.assign(document.createElement('canvas'), { className: 'block' });
      canvas.addEventListener('webglcontextlost', () => { if (this._walkView?.canvas === canvas) this._walkView = null, setTimeout(() => this._walkHost && this._loadWalk().catch(this._walkFailed), 500); });
      this._walkHost.replaceChildren(canvas);
      this._walkView = new MazeView(canvas, { swatches });
    }
    this._walkView.setModels(models), this._walkView.load(maze, look), (this._walkDirty = true);
  },
  _walkTo(id, yaw = this._mazeEye?.yaw || 0) {
    let { maze } = this.state, [x, y] = g.centerOf(maze, g.roomOf(maze, id));
    this._mazeEye = { x, y, z: EYE, yaw: (g.sideOf(maze, yaw) * 360) / maze.sides, pitch: 0, fov: 64 }, this._mazeGlide = this._mazeNext = null, this._walkDirty = true, this._mazePlanned = false;
  },
  // Always in the middle of a room, facing one of its walls
  _mazeGo(key) {
    let { maze } = this.state, c = this._mazeEye;
    if (this._mazeGlide) { this._mazeNext = key; return; } // the last key during a step counts after it
    let room = g.roomAt(maze, ...g.spotAt(maze, c.x, c.y)) || g.roomOf(maze, maze.start.room), side = g.sideOf(maze, c.yaw), step = 360 / maze.sides, [x, y] = g.centerOf(maze, room), from = { x: c.x, y: c.y, yaw: c.yaw, pitch: c.pitch };
    if (key === 'left' || key === 'right') return void (this._mazeGlide = { from, to: { x, y, yaw: c.yaw + near((side + (key === 'left' ? -1 : 1)) * step - c.yaw), pitch: 0 }, long: 0.3, at: 0 });
    let way = key === 'ahead' ? side : (side + maze.sides / 2) % maze.sides, portal = room.doors[way] === OPEN && room.portals?.[way], next = !portal && g.through(maze, room, way), yaw = c.yaw + near(side * step - c.yaw), a = (g.angleOf(maze, way) * Math.PI) / 180;
    if (this._passing) return;
    // Only a bit over half the way to the wall, or one would see past what stands there, such as a gate that's deep
    if (portal) this._mazeGlide = { from, to: { x: x + Math.sin(a) * maze.radius * 0.55, y: y - Math.cos(a) * maze.radius * 0.55, yaw, pitch: 0 }, long: 0.35, at: 0, portal };
    else if (next) { let [nx, ny] = g.centerOf(maze, next); this._mazeGlide = { from, to: { x: nx, y: ny, yaw, pitch: 0 }, long: 0.55, at: 0 }; }
    else this._mazeGlide = { from, to: { x, y, yaw, pitch: 0 }, long: 0.22, at: 0, bump: [Math.sin(a) * 26, -Math.cos(a) * 26] };
  },
  _mazeMove(dt) {
    let s = this._mazeGlide, c = this._mazeEye;
    if (!s) return false;
    let before = s.at;
    s.at = Math.min(1, s.at + dt / s.long);
    let k = s.at * s.at * (3 - 2 * s.at), hop = Math.sin(s.at * Math.PI), far = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y);
    for (let key of ['x', 'y', 'yaw', 'pitch']) c[key] = s.from[key] + (s.to[key] - s.from[key]) * k;
    if (s.bump) c.x += s.bump[0] * hop, c.y += s.bump[1] * hop;
    c.z = EYE + (far > 100 ? Math.abs(Math.sin(s.at * Math.PI * 2)) * -5 : 0), c.yaw = wrap(c.yaw, 360);
    if (far > 100 && [0.25, 0.75].some(low => before < low && s.at >= low)) this._mazeStepSound(); // where that's lowest
    if (s.at === 1 && s.portal) { this._mazeGlide = this._mazeNext = null; this._leaveMaze(s.portal); }
    else if (s.at === 1) { this._mazeGlide = null; let next = this._mazeNext; this._mazeNext = null; if (next) this._mazeGo(next); }
    return true;
  },
  _mazeTick(now) {
    if (!this.state.maze || (!this._planEl && !this._walkHost)) return void (this._mazeLoop = 0);
    this._mazeLoop = requestAnimationFrame(now => this._mazeTick(now));
    let dt = Math.min(0.1, (now - (this._mazeAt ?? now)) / 1000);
    this._mazeAt = now;
    if (this.state.walking && this._mazeEye && this._mazeMove(dt)) this._walkDirty = true, this._mazePlanned = false;
    if (!this._mazePlanned) this._drawMazePlan();
    let view = this._walkView, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!view || !view.maze || (!this._walkDirty && (still || now - (this._walkDrawn || 0) < 50))) return;
    let { canvas } = view, box = { width: Math.min(4000, this._walkHost.clientWidth), height: Math.min(3000, this._walkHost.clientHeight) }, k = Math.min(window.devicePixelRatio || 1, 1100 / Math.max(1, box.width)), w = Math.max(1, Math.round(box.width * k)), h = Math.max(1, Math.round(box.height * k)); // softer when large, which is quicker
    if (getComputedStyle(this._walkHost).position === 'static') return; // the page's styles aren't there yet
    if (canvas.width !== w || canvas.height !== h) canvas.width = w, canvas.height = h;
    Object.assign(canvas.style, { width: `${box.width}px`, height: `${box.height}px` });
    this._walkTime = (this._walkTime || 0) + (still ? 0 : Math.min(0.1, (now - (this._walkDrawn || now)) / 1000)), this._walkDrawn = now, this._walkDirty = false;
    view.draw({ camera: this._mazeEye, t: this._walkTime });
  },
  // Whether the page's own canvas fills its place and was drawn: { canvas, place, drawn: ms ago, colors: how many differ among some of its pixels }
  async _checkWalk() {
    for (let n = 0; n < 100 && !this._walkDrawn; n++) await new Promise(done => setTimeout(done, 100));
    let view = this._walkView, host = this._walkHost, ago = Math.round(performance.now() - this._walkDrawn);
    if (!view || !host || !this._walkDrawn) return { drawn: null };
    let { gl, canvas } = view, colors = new Set(), p = new Uint8Array(4), box = canvas.getBoundingClientRect();
    view.draw({ camera: this._mazeEye, t: this._walkTime });
    for (let y = 1; y < 12; y++) for (let x = 1; x < 12; x++) gl.readPixels(Math.floor((canvas.width * x) / 12), Math.floor((canvas.height * y) / 12), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p), colors.add(p.join());
    return { canvas: [canvas.width, canvas.height], shown: [Math.round(box.width), Math.round(box.height)], place: [host.clientWidth, host.clientHeight], drawn: ago, colors: colors.size };
  },
  _runMaze() { this._mazeLoop ||= requestAnimationFrame(now => this._mazeTick(now)); },
  // What a camera sees, also while the page is in the background
  async _walkPicture({ camera, w = 1280, h = 720, t = 4 }) {
    let { swatches, models, maze, look } = await this._walkLook(), canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), out = Object.assign(document.createElement('canvas'), { width: w, height: h }), view = new MazeView(canvas, { swatches });
    try { view.setModels(models), view.load(maze, look), view.draw({ camera, t }), out.getContext('2d').drawImage(canvas, 0, 0); let from = performance.now(); for (let i = 0; i < 3; i++) view.draw({ camera, t }), out.getContext('2d').drawImage(canvas, 0, 0), out.getContext('2d').getImageData(0, 0, 1, 1); return { canvas: out, ...view.last, ms: Math.round((performance.now() - from) / 3) }; } finally { view.close(); }
  },

  // Gives whether the key was for the maze
  _mazeKey(ev) {
    if (!this.state.walking || isTyping(ev) || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
    if (ev.code === 'Escape') this.actions.toggleWalking(), d.update();
    else if (KEYS[ev.code]) { document.activeElement?.blur?.(); if (!ev.repeat || !this._mazeNext) this._mazeGo(KEYS[ev.code]); }
    else return !['Tab', 'Enter', 'Space'].includes(ev.code) && !/^F\d/.test(ev.code); // nothing that can't be seen should change
    ev.preventDefault();
    return true;
  },

  // --- The plan
  _drawMazePlan() {
    let el = this._planEl, { state } = this;
    if (!el?.isConnected) return;
    // By the box around it, never by its own size, which would then grow with each drawing
    let around = el.parentElement, box = [Math.min(2000, around.clientWidth), Math.min(2000, around.clientHeight)], k = Math.min(2, window.devicePixelRatio || 1), [w, h] = box.map(n => Math.round(n * k));
    if (!w || !h || getComputedStyle(el).position !== 'absolute') return; // the page's styles aren't there yet
    this._mazePlanned = true;
    if (el.width !== w || el.height !== h) el.width = w, el.height = h;
    Object.assign(el.style, { width: `${box[0]}px`, height: `${box[1]}px` });
    let ctx = el.getContext('2d'), { width, height } = sizeOf(state.room), maze = this._mazeSynced ? state.maze : this._syncMaze();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (!this._planDrag) this._planFit = fitMaze(maze, box);
    drawMaze(ctx, maze, { fit: this._planFit, size: box, floor: [width, height], room: state.mazeRoom, tool: state.mazeTool, type: g.typeOf(maze, state.subroom), camera: state.walking ? this._mazeEye : null, over: this._planOver });
  },
  // What's on the plan there: { q, r, room, door: the side of it that's near, plus: the picked room's side that's empty there }
  _planFound([x, y]) {
    let { maze, mazeRoom, mazeTool } = this.state, current = maze.rooms.find(r => r.id === mazeRoom), [q, r] = g.spotAt(maze, x, y), room = g.roomAt(maze, q, r), out = { q, r, room };
    if (room) {
      let [cx, cy] = g.centerOf(maze, room), best = null;
      for (let i = 0; i < maze.sides; i++) { let a = (g.angleOf(maze, i) * Math.PI) / 180, far = Math.hypot(x - cx - Math.sin(a) * maze.radius, y - cy + Math.cos(a) * maze.radius); if (!best || far < best.far) best = { i, far }; }
      if (best.far < maze.radius * (mazeTool === 'door' ? 0.75 : 0.4)) out.door = best.i;
    } else if (current) for (let i = 0; i < maze.sides; i++) { let [a, b] = g.stepOf(maze, i); if (current.q + a === q && current.r + b === r) out.plus = i; }
    return out;
  },
  _planSpot(ev) { let box = this._planEl.getBoundingClientRect(); return spotOn(this._planFit, [ev.clientX - box.left, ev.clientY - box.top]); },
  _planDown(ev) {
    let { state, actions } = this;
    if (!state.maze || !this._planFit || ev.button) return;
    document.activeElement?.blur?.(), ev.target.setPointerCapture?.(ev.pointerId);
    let found = this._planFound(this._planSpot(ev));
    if (state.mazeTool !== 'select') { this._planDrag = { tool: state.mazeTool, seen: new Set(), group: {} }; this._planBrush(found); return d.update(); }
    if (found.plus !== undefined) actions.replicateRoom(found.plus);
    else if (found.door !== undefined && found.room.id === state.mazeRoom) actions.toggleDoor(found.door);
    else if (found.room) actions.pickMazeRoom(found.room.id);
    d.update();
  },
  _planMove(ev) {
    if (!this.state.maze || !this._planFit) return;
    this._planOver = this._planFound(this._planSpot(ev)), this._mazePlanned = false;
    if (this._planDrag) this._planBrush(this._planOver), d.update();
  },
  // One stroke of a tool is one step to undo, and does each spot once
  _planBrush({ room, q, r, door }) {
    let { state } = this, drag = this._planDrag, id = drag.tool === 'door' ? `${room?.id} ${door}` : `${q} ${r}`, { group } = drag;
    if (drag.seen.has(id)) return;
    if (drag.tool === 'add' && !room) { let type = state.subroom; this._changeMaze(m => g.addRoom(m, { type, q, r }), { group, to: made => ({ room: made.id }) }); }
    else if (drag.tool === 'erase' && room && state.maze.rooms.length > 1) this._changeMaze(m => g.removeRoom(m, room.id), { group });
    else if (drag.tool === 'door' && room && door !== undefined) {
      drag.to ??= room.doors[door] === OPEN ? CLOSED : OPEN;
      this._changeMaze(m => g.setDoor(m, room.id, door, drag.to), { group });
      let to = g.nextTo(state.maze, room, door); if (to && !g.isCorner(state.maze, door)) drag.seen.add(`${to.id} ${g.opposite(state.maze, door)}`);
    } else return;
    drag.seen.add(id);
  },

  // Lists to choose from: el.dataset.what is ground, mazeGround, look, open or closed
  _showPicker(el) {
    if (!el.isConnected) return void this._mazePickers.delete(el);
    let { maze, subroom, mazeWall, models } = this.state, { what } = el.dataset;
    if (!maze) return;
    let type = g.typeOf(maze, subroom), walls = mazeWall === 'all' ? type.walls : [type.walls[mazeWall]], now = { ground: type.ground, mazeGround: maze.ground, look: maze.look }[what] ?? (walls.every(w => w[what] === walls[0][what]) ? walls[0][what] : '?');
    let list = what === 'look' ? Object.entries(g.LOOKS) : what.endsWith('round') ? [['', what === 'ground' ? 'Its own colors' : 'Plain'], ...(this._grounds || []).map(n => [n, n])] : [['', 'Nothing'], ...models.map(m => [m.id, m.id])];
    if (now === '?') list = [['?', 'Several'], ...list]; else if (!list.some(([id]) => id === now)) list = [...list, [now, now]];
    let key = JSON.stringify(list);
    if (el.dataset.list !== key) el.dataset.list = key, el.replaceChildren(...list.map(([id, name]) => new Option(name, id)));
    el.value = now;
  },
};

// Something that can fail with a reason to show
let trying = (app, fn) => { try { return fn(); } catch (err) { if (app._byHarness) throw err; app.state.error = `${err.message}.`; } };

export let mazeActions = app => {
  let { state } = app, change = (fn, more) => trying(app, () => app._changeMaze(fn, more)), room = () => state.maze.rooms.find(r => r.id === state.mazeRoom);
  return {
    pickMazeRoom: id => { let r = g.roomOf(state.maze, id); app._goMaze(r.type, id); if (state.walking) app._walkTo(id); },
    // Shows a subroom, in the first room that has it
    pickSubroom: id => { let r = room()?.type === id ? room() : state.maze.rooms.find(r => r.type === id); app._goMaze(id, r?.id || 0); if (state.walking && r) app._walkTo(r.id); },
    // A linked room beside the picked one
    replicateRoom: side => { let from = state.mazeRoom; return change(m => g.replicate(m, from, side), { to: made => ({ room: made.id }) }); },
    addMazeRoom: spot => { let type = state.subroom; return change(m => g.addRoom(m, { type, ...spot }), { to: made => ({ room: made.id }) }); },
    removeMazeRoom: () => { let id = state.mazeRoom; if (id) change(m => g.removeRoom(m, id)); },
    turnMazeRoom: by => { let id = state.mazeRoom; if (id) change(m => g.turnRoom(m, id, by)); },
    setDoor: (id, side, to) => { change(m => g.setDoor(m, id, side, to)); },
    toggleDoor: side => { let r = room(); if (r) change(m => g.setDoor(m, r.id, side, r.doors[side] === OPEN ? CLOSED : OPEN)); },
    // Closes the walls that lead nowhere, of all rooms or the picked one
    closeLoose: all => { let id = state.mazeRoom, ids = all ? undefined : [id]; return change(m => g.closeLoose(m, ids)); },
    weaveMaze: (seed = Math.floor(Math.random() * 1e6)) => { change(m => g.weave(m, { seed, loops: clamp(Number(state.mazeLoops) || 0, 0, 100) / 100 })); },
    // "Make new subroom": the picked room no longer changes with the others
    makeSubroom: () => { let id = state.mazeRoom; if (id) return change(m => g.makeType(m, id), { to: made => ({ room: id, subroom: made.id }) }); },
    assignSubroom: type => { let id = state.mazeRoom; if (id && type) change(m => g.setType(m, id, type)); },
    removeSubroom: id => { change(m => g.removeType(m, id)); },
    setSubroom: values => { let id = state.subroom; change(m => { Object.assign(g.typeOf(m, id), values); }); },
    nameSubroom: name => { if (String(name).trim()) app.actions.setSubroom({ name: String(name).trim().slice(0, 60) }); },
    // which: tone, of the subroom's floor, or mazeTone
    setTone: (which, values) => { let id = state.subroom; change(m => { let it = which === 'tone' ? g.typeOf(m, id) : m; it.tone = g.cleanTone({ ...it.tone, ...values }); }); },
    setMaze: values => { change(m => { Object.assign(m, values); }); },
    pickWall: wall => { state.mazeWall = wall; app._refreshMaze(); },
    // which: open or closed. The model that stands there then, or '' for none
    setWall: (which, model) => { let { subroom, mazeWall } = state; if (model !== '?') change(m => { g.typeOf(m, subroom).walls.forEach((w, i) => { if (mazeWall === 'all' || mazeWall === i) w[which] = model; }); }); },
    editWall: async which => { let w = g.typeOf(state.maze, state.subroom).walls[state.mazeWall === 'all' ? 0 : state.mazeWall]; if (w[which]) await app.actions.openModel(w[which]); else state.error = 'Choose a model for it first, or make one in the model editor.'; },
    // Where someone begins: in the picked room, looking the way they do now
    startHere: () => { let id = state.walking ? g.roomAt(state.maze, ...g.spotAt(state.maze, app._mazeEye.x, app._mazeEye.y))?.id : state.mazeRoom, yaw = state.walking ? app._mazeEye.yaw : 0; if (id) change(m => { m.start = { room: id, yaw: Math.round(yaw) }; }); },
    pickMazeTool: tool => { state.mazeTool = tool; app._mazePlanned = false; },

    // Walking begins in the picked room, and picks the one where it ends
    toggleWalking: () => {
      let { maze, walking } = state;
      if (!maze) return;
      app._stopWalk();
      if (!walking) { app._syncMaze(), app._walkTo(state.mazeRoom || maze.start.room, app._mazeEye?.yaw ?? maze.start.yaw), Object.assign(state, { walking: true, menu: '' }), app._modeMusic(true); return; }
      state.walking = false, app._modeMusic(false);
      let at = g.roomAt(state.maze, ...g.spotAt(state.maze, app._mazeEye.x, app._mazeEye.y));
      if (at) app.actions.pickMazeRoom(at.id);
    },
    walkHome: () => { let { start } = state.maze; app._walkTo(start.room, start.yaw); },
    mountWalk: async el => {
      app._walkHost = el;
      let from = null;
      el.addEventListener('pointerdown', ev => { document.activeElement?.blur?.(); from = [ev.clientX, ev.clientY], el.setPointerCapture?.(ev.pointerId); });
      el.addEventListener('pointermove', ev => { let c = app._mazeEye; if (!from || app._mazeGlide) return; c.yaw = wrap(c.yaw - (ev.clientX - from[0]) * 0.16, 360), c.pitch = clamp(c.pitch + (ev.clientY - from[1]) * 0.16, -60, 60); from = [ev.clientX, ev.clientY], (app._walkDirty = true), (app._mazePlanned = false); });
      for (let on of ['pointerup', 'pointercancel']) el.addEventListener(on, () => (from = null));
      app._runMaze();
      try { await app._loadWalk(); } catch (err) { console.error(err), Object.assign(state, { walking: false, error: `It couldn't be shown: ${err.message}` }), app._modeMusic(false), d.update(); }
    },
    unmountWalk: el => { if (app._walkHost !== el) return; let view = app._walkView; app._walkHost = app._walkView = null, app._walkDrawn = 0, app._walkTurn = {}, view?.close(); },
    mountPlan: el => {
      app._planEl = el, app._mazePlanned = false;
      el.addEventListener('pointerdown', ev => app._planDown(ev)), el.addEventListener('pointermove', ev => app._planMove(ev));
      for (let on of ['pointerup', 'pointercancel']) el.addEventListener(on, () => { app._planDrag = null, app._mazePlanned = false; });
      el.addEventListener('pointerleave', () => { app._planOver = null, app._mazePlanned = false; });
      app._planSizes?.disconnect(), (app._planSizes = new ResizeObserver(() => (app._mazePlanned = false))), app._planSizes.observe(el.parentElement);
      app._runMaze();
    },
    unmountPlan: el => { if (app._planEl === el) app._planSizes?.disconnect(), (app._planEl = null); },
    mountPicker: async el => {
      (app._mazePickers ||= new Set()).add(el), app._showPicker(el);
      app._grounds ||= (await loadSwatches().catch(() => ({ names: [] }))).names.filter(isPainting);
      app._showPicker(el);
    },
  };
};
