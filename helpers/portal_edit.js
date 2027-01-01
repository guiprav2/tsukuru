// Portals in the room builder (helpers/portals.js): going through them, the dialog that says where one leads (components/portal_dialog.html), and their
// marks in the room. The dialog is the same for rectangles, a room's edges, and the sides of a maze's rooms.
import { untied } from './strings.js';
import { DIRS, stepOf } from './characters.js';
import * as g from './maze.js';
import { drawMaze, fitMaze, spotOn } from './maze_plan.js';
import { openFile } from './pane.js';
import { EDGES, cleanPortal, cleanPortals, edgeAt, edgeName, portalsAt } from './portals.js';
import { readFile, writeYaml } from './projects.js';
import { isPath, plain } from './room_extras.js';
import { dump, load } from './yaml.js';
import { frameOf, sizeOf, upgradeRoom } from './room_format.js';
import { readRoom, roomPath } from './room_store.js';
import { groundAt, groundOf, outline, viewOf } from './view.js';

let NAMES = { 4: 'N E S W', 6: 'N NE SE S SW NW', 8: 'N NE E SE S SW W NW' }, sidesOf = n => NAMES[n].split(' ');
let clamp = (n, a, b) => Math.max(a, Math.min(b, n)), fail = text => { throw new Error(text); };
let same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let lookName = (dir, iso) => (iso ? { down: 'Lower left', right: 'Lower right', up: 'Upper right', left: 'Upper left' } : { down: 'Down', right: 'Right', up: 'Up', left: 'Left' })[dir];

export let portalState = {
  portals: null, // the open room's, by edge
  portalRows: [], // for the page: { key, label, text, on, to }. Always the same objects while there are as many
  portaling: null, // what the dialog shows
};

export let portalParts = {
  _landed: [], // the portals that someone came out on, which do nothing until they've stepped off
  _passing: null, // a promise, while someone goes through one
  _traveler: null, // { room, sprite }: who waits in a room while a maze is walked in first person

  // After a step of a walk: goes through a portal if it's on one. Gives whether it did
  _checkPortals(walk, way, blocked) {
    let { sprite } = walk, { layers, portals } = this.state, map = this._solids(), found = portalsAt(layers, map, { x: walk.x, y: walk.y, up: walk.up, height: sprite.height }, way, blocked);
    this._landed = this._landed.filter(r => found.includes(r));
    if (sprite.local) return false;
    let hit = portals?.[edgeAt(this._size, walk, way)] || found.find(r => !this._landed.includes(r))?.portal;
    if (!hit) return false;
    let { goal } = walk;
    walk.goal = null;
    this._stopWalk();
    this._pass(() => this._takeSprite(sprite, hit)).then(() => { goal?.done(); if (!goal && this._keys.size && this._sprite && !this._walk && !this.state.walking) this._startWalk(this._sprite); });
    return true;
  },
  // Only one at a time. What goes wrong shows on the page, and nobody is lost
  _pass(fn) {
    return (this._passing ||= (async () => {
      try { await fn(); } catch (err) { console.error(err), (this.state.error = `That portal doesn't work: ${err.message}.`); } finally { this._passing = null; if (!this.state.room) this._listen(false); else if (!this.state.walking) this._modeMusic(false); d.update(); }
    })());
  },
  async _targetOf(portal) {
    let json = await readRoom(portal.to);
    if (!json) fail(`there's no room "${portal.to}" any more`);
    if ((json.view === 'maze') !== (portal.room !== undefined)) fail(`"${portal.to}" isn't the same kind of room any more. Set it again`);
    if (json.view === 'maze' && !json.maze?.rooms?.some(r => r.id === portal.room)) fail(`"${portal.to}" has no room ${portal.room} any more`);
    return upgradeRoom(json);
  },
  async _saveNow() { this._save(); await this._written; if (this._unsaved) fail("the room can't be saved now"); },
  async _openTo(id) {
    if (this.state.room?.id === id) return;
    await openFile(roomPath(id));
    if (this.state.room?.id !== id) fail(this.state.error || `"${id}" couldn't be opened`);
    for (let n = 0; n < 60 && !document.querySelector('[data-stage]'); n++) await new Promise(done => setTimeout(done, 50)); // the page puts it there after a maze
  },

  async _takeSprite(sprite, portal) {
    let here = this.state.room.id, json = await this._targetOf(portal);
    if (portal.room !== undefined) { // it waits here
      this._traveler = { room: here, sprite: sprite.id };
      await this._saveNow(), await this._openTo(portal.to);
      return this._walkIn(portal);
    }
    let there = this._arriving(sprite, portal, json);
    if (portal.to === here) { Object.assign(sprite, there), this._putSprite(sprite, { x: there.x, y: there.y, up: portal.up }), this._showSprite(sprite), this._save(); return this._land(sprite.id); }
    await this._saveNow();
    let id = await this._sendSprite(there, portal.to, json);
    this.actions.removeSprite(sprite); // only now, so that it's never in neither
    await this._saveNow(), await this._openTo(portal.to);
    this._land(id);
  },
  _arriving(sprite, portal, json) {
    let { width, height } = sizeOf(json);
    return { ...sprite, x: clamp(portal.x, 0, width), y: clamp(portal.y, 0, height), dir: portal.dir, height: portal.height ?? sprite.height };
  },
  async _sendSprite(sprite, to, json) {
    let id = Math.max(0, ...(json.sprites || []).map(s => s.id)) + 1, { up, string, ...rest } = sprite; // strings don't go through
    let next = { ...rest, id, above: json.images?.[0]?.id ?? null };
    await writeYaml(roomPath(to), { ...json, sprites: [...(json.sprites || []), next] });
    return id;
  },
  // Goes on as the character that just came out
  _land(id) {
    if (this.state.tool !== 'sprite') this.actions.pickTool('sprite');
    let sprite = this.state.sprites.find(s => s.id === id);
    if (!sprite) return;
    Object.assign(this.state, { sprite: id, placing: '' });
    this._landed = portalsAt(this.state.layers, this._solids(), { ...sprite, up: this._groundAt(sprite.x, sprite.y, sprite.up) });
    this._openUp(), this._showSprite(sprite), this._followSprite();
  },

  // --- In mazes, where nobody is seen
  _walkIn({ room, toward }) {
    let { maze } = this.state;
    if (!this.state.walking) this.actions.toggleWalking();
    this._walkTo(room, g.angleOf(maze, toward % maze.sides));
  },
  _leaveMaze(portal) {
    return this._pass(async () => {
      let json = await this._targetOf(portal), who = this._traveler;
      if (portal.room !== undefined) { await this._saveNow(), await this._openTo(portal.to); return this._walkIn(portal); }
      let from = who && (who.room === portal.to ? json : await readRoom(who.room)), sprite = from?.sprites?.find(s => s.id === who.sprite), id = 0;
      await this._saveNow();
      if (sprite) {
        let there = this._arriving(sprite, portal, json);
        if (who.room === portal.to) { let { up, ...rest } = there; id = sprite.id, await writeYaml(roomPath(portal.to), { ...json, sprites: json.sprites.map(s => (s === sprite ? rest : s)) }); }
        else { id = await this._sendSprite(there, portal.to, json); await writeYaml(roomPath(who.room), { ...from, sprites: untied(from.sprites.filter(s => s !== sprite), sprite.id) }); }
      }
      this._traveler = null;
      await this._openTo(portal.to);
      if (id) this._land(id); else this._camera.follow({ x: this._seen.to(portal.x, portal.y, portal.up || 0)[0], y: this._seen.to(portal.x, portal.y, portal.up || 0)[1] }, true);
    });
  },

  // --- Setting them
  // key: 'selected', an edge, or a side of the maze's picked room
  _portalAt(key) {
    let { selected, portals, maze, mazeRoom } = this.state;
    if (key === 'selected') return selected.find(r => r.portal)?.portal;
    return maze ? maze.rooms.find(r => r.id === mazeRoom)?.portals?.[key] : portals?.[key];
  },
  _setPortal(key, portal) {
    let { state } = this;
    let script = portal && EDGES.includes(key) && portal.ontouch ? { ontouch: portal.ontouch, ...(portal.params && { params: portal.params }) } : {};
    portal &&= cleanPortal(portal) || fail("That portal can't be right");
    if (key === 'selected') this._replace(new Map(state.selected.map(r => { let { portal: _, ...rest } = r; return [r, portal ? { ...rest, portal } : rest]; }))), this._save();
    else if (state.maze) { let id = state.mazeRoom; this._changeMaze(m => g.setPortal(m, id, Number(key), portal)); }
    else { let { [key]: _, ...rest } = state.portals || {}; state.portals = cleanPortals(portal ? { ...rest, [key]: { ...portal, ...script } } : rest) || null; this._save(); }
    this._refreshPortals();
  },
  _portalText(p) {
    let name = this.state.rooms.find(r => r.id === p.to)?.name;
    return `${name || `${p.to} (not there)`}, ${p.room !== undefined ? `room ${p.room}` : `${p.x}, ${p.y}`}`;
  },
  _refreshPortals() {
    let { state } = this, { room, maze, mazeRoom, selected, iso } = state, rows = [];
    if (room) {
      let keys = maze ? (mazeRoom ? sidesOf(maze.sides).map((name, i) => [String(i), name]) : []) : [...(selected.length ? [['selected', selected.length > 1 ? `${selected.length} rectangles` : 'Rectangle']] : []), ...EDGES.map(e => [e, edgeName(e, iso)])];
      rows = keys.map(([key, label]) => { let p = this._portalAt(key); return { key, label, text: p ? this._portalText(p) : 'None', on: !!p }; });
    }
    if (rows.length === state.portalRows.length) rows.forEach((x, i) => Object.assign(state.portalRows[i], x)); else state.portalRows = rows;
    this._drawPortals();
  },
  // Dashed blue outlines on the floor, while the tiles show
  _drawPortals() {
    let el = this._portalMarks, { room, layers, portals, hideTiles, maze } = this.state;
    if (!el?.isConnected || !room) return;
    let view = this._seen, { width, height } = this._size, far = Math.max(4, room.tile / 4), list = [];
    if (!hideTiles && !maze) {
      for (let r of layers.filter(l => l.visible).flatMap(l => l.rects)) if (r.portal) list.push(outline(view, r));
      for (let e of Object.keys(portals || {})) list.push(outline(view, { 'x-': { x: 0, y: 0, w: far, h: height }, 'x+': { x: width - far, y: 0, w: far, h: height }, 'y-': { x: 0, y: 0, w: width, h: far }, 'y+': { x: 0, y: height - far, w: width, h: far } }[e]));
    }
    let html = list.length ? `<svg class="absolute inset-0 size-full overflow-visible">${list.map(p => `<polygon points="${p.map(n => n.join()).join(' ')}" fill="rgb(56 189 248 / .18)" stroke="#38bdf8" stroke-width="2" stroke-dasharray="6 4"/>`).join('')}</svg>` : '';
    if (this._portalHtml !== html || el.innerHTML === '') this._portalHtml = html, (el.innerHTML = html);
  },

  // --- The dialog's picture of the other room
  async _loadPlace() {
    let p = this.state.portaling, turn = (this._placeTurn = {});
    p.wrong = '', p.maze = false, this._place = null;
    let json = p.to && (await readRoom(p.to));
    if (turn !== this._placeTurn || p !== this.state.portaling) return;
    if (!json) { this._drawPlace(); return void d.update(); }
    json = upgradeRoom(json);
    let frame = frameOf(json), images = [];
    if (json.view === 'maze') {
      let maze = p.to === this.state.room.id ? this._syncMaze() : g.cleanMaze(json.maze, { sides: frame.walls, radius: sizeOf(frame).height / 2 });
      p.maze = true, p.looks = sidesOf(maze.sides).map((name, i) => ({ id: i, name }));
      if (!maze.rooms.some(r => r.id === p.room)) p.room = maze.start.room, p.toward = g.sideOf(maze, maze.start.yaw);
      if (p.toward >= maze.sides) p.toward = 0;
      this._place = { maze, size: sizeOf(frame) };
    } else {
      let inStates = new Set(json.layers.flatMap(l => l.rects).flatMap(r => (r.states || []).flatMap(s => [s.image, ...(s.frames || [])])));
      for (let i of json.images || []) if (i.visible !== false && !i.side && !inStates.has(i.id)) { let blob = await readFile(i.file).catch(() => null), img = blob && (await createImageBitmap(blob).catch(() => null)); if (img) images.push({ img, at: i.at }); }
      if (turn !== this._placeTurn || p !== this.state.portaling) return;
      let view = viewOf(frame), { width, height } = sizeOf(frame);
      p.looks = DIRS.map(id => ({ id, name: lookName(id, view.iso) }));
      p.wide = width, p.deep = height;
      if (p.fresh) p.x = Math.round(width / 2), p.y = Math.round(height / 2);
      p.x = clamp(p.x, 0, width), p.y = clamp(p.y, 0, height);
      this._place = { json, view, images, ground: view.iso ? groundOf(json.layers.map(l => ({ ...l, visible: l.visible !== false }))) : null };
    }
    p.fresh = false;
    this._drawPlace(), d.update();
  },
  _drawPlace() {
    let el = this._placeEl, p = this.state.portaling, place = this._place;
    if (!el || !p) return;
    let ctx = el.getContext('2d');
    if (!place) { el.width = 640, el.height = 360; return; }
    if (place.maze) {
      el.width = 640, el.height = 400;
      let { maze, size } = place, c = g.centerOf(maze, g.roomOf(maze, p.room));
      place.fit = fitMaze(maze, [640, 400]);
      return drawMaze(ctx, maze, { fit: place.fit, size: [640, 400], floor: [size.width, size.height], room: p.room, tool: '', type: maze.types[0], camera: { x: c[0], y: c[1], yaw: g.angleOf(maze, p.toward) }, over: null });
    }
    let { json, view, images } = place, k = (place.k = Math.min(1, 1000 / view.width));
    el.width = Math.round(view.width * k), el.height = Math.round(view.height * k);
    ctx.scale(k, k), (ctx.fillStyle = '#060a0f'), ctx.fillRect(0, 0, view.width, view.height);
    if (images.length) for (let { img, at } of images) at ? ctx.drawImage(img, at.x, at.y, at.w, at.h) : ctx.drawImage(img, 0, 0, view.width, view.height);
    else for (let l of json.layers) if (l.visible !== false) for (let r of l.rects) { ctx.beginPath(), outline(view, r).forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)), ctx.closePath(), (ctx.fillStyle = this._hex(r.color)), ctx.fill(); }
    let up = place.ground ? p.up ?? place.ground.surfaces(p.x, p.y).at(-1).up : 0, [x, y] = view.to(p.x, p.y, up), [ux, uy] = stepOf(view, view.iso ? 'x_iso' : 'x', p.dir), [tx, ty] = view.to(p.x + ux * 48, p.y + uy * 48, up), a = Math.atan2(ty - y, tx - x);
    ctx.lineWidth = 4 / k, ctx.strokeStyle = '#060a0f', ctx.fillStyle = '#38bdf8';
    ctx.beginPath(), ctx.arc(x, y, 9 / k, 0, 7), ctx.stroke(), ctx.fill();
    ctx.translate(x, y), ctx.rotate(a), ctx.beginPath(), ctx.moveTo(34 / k, 0), ctx.lineTo(16 / k, -9 / k), ctx.lineTo(16 / k, 9 / k), ctx.closePath(), ctx.stroke(), ctx.fill();
  },
};

export let portalActions = app => {
  let { state } = app, trying = async fn => { try { await fn(); } catch (err) { if (app._byHarness) throw err; if (state.portaling) state.portaling.wrong = `${err.message}.`; else state.error = `${err.message}.`; } };
  return {
    editPortal: key => {
      let now = app._portalAt(key), row = state.portalRows.find(r => r.key === key);
      state.portaling = { key, title: `Portal: ${row?.label || key}`, had: !!now, fresh: !now, to: now?.to || '', x: now?.x ?? 0, y: now?.y ?? 0, up: now?.up, dir: now?.dir || 'down', height: now?.height || '', room: now?.room ?? 0, toward: now?.toward ?? 0, looks: [], maze: false, edge: EDGES.includes(key), ontouch: now?.ontouch || '', params: now?.params ? dump(now.params).trim() : '', wide: 0, deep: 0, wrong: '', rooms: state.rooms.map(({ id, name }) => ({ id, name })) };
      let mine = state.portaling, gone = showModal('PortalDialog', {}), el = [...document.querySelectorAll('dialog')].at(-1);
      el.classList.add('m-auto', 'backdrop:bg-black/70'), (app._portalDialog = el);
      gone.then(() => { if (state.portaling === mine) state.portaling = null, app._place = app._placeEl = null; d.update(); });
    },
    mountPortalRoom: el => { let p = state.portaling; if (p) el.replaceChildren(new Option('Pick a room', ''), ...p.rooms.map(r => new Option(r.name === r.id ? r.name : `${r.name} (${r.id})`, r.id))), (el.value = p.to); },
    mountPortalPlace: el => { app._placeEl = el; return app._loadPlace(); },
    pickPortalRoom: to => { Object.assign(state.portaling, { to, fresh: true, up: undefined, room: 0 }); return app._loadPlace(); },
    // A click on the picture says where one comes out
    pickPlace: ev => {
      let el = app._placeEl, place = app._place, p = state.portaling, box = el.getBoundingClientRect();
      if (!place) return;
      let x = ((ev.clientX - box.left) / box.width) * el.width, y = ((ev.clientY - box.top) / box.height) * el.height;
      if (place.maze) { let room = g.roomAt(place.maze, ...g.spotAt(place.maze, ...spotOn(place.fit, [x, y]))); if (room) p.room = room.id; }
      else { let [a, b, up] = groundAt(place.view, place.ground, x / place.k, y / place.k); Object.assign(p, { x: clamp(Math.round(a), 0, p.wide), y: clamp(Math.round(b), 0, p.deep), up: place.ground?.bridges ? Math.round(up) : undefined }); }
      app._drawPlace();
    },
    placeMoved: () => { let p = state.portaling; p.x = clamp(Math.round(Number(p.x) || 0), 0, p.wide), p.y = clamp(Math.round(Number(p.y) || 0), 0, p.deep), (p.up = undefined), app._drawPlace(); },
    pickLook: id => { let p = state.portaling; if (p.maze) p.toward = id; else p.dir = id; app._drawPlace(); },
    savePortal: () => trying(() => {
      let p = state.portaling;
      if (!p.to || !app._place) fail('Pick a room first');
      let high = p.height === '' ? undefined : Math.round(Number(p.height));
      if (high !== undefined && !(high >= 24 && high <= 160)) fail('A character can be from 24 to 160 px high');
      let script = p.edge && p.ontouch.trim() ? { ontouch: p.ontouch.trim() } : {};
      if (script.ontouch && !isPath(script.ontouch)) fail('A script is a path in the project, such as game/actions/door.js');
      if (script.ontouch && p.params.trim()) { try { script.params = load(p.params); } catch (err) { fail(`The parameters aren't right: ${err.message.split('\n')[0]}`); } if (!plain(script.params)) fail('Parameters are lines such as "to: inn"'); }
      app._setPortal(p.key, { ...(p.maze ? { to: p.to, room: p.room, toward: p.toward } : { to: p.to, x: p.x, y: p.y, up: p.up, dir: p.dir, height: high }), ...script });
      app._portalDialog?.close();
    }),
    clearPortal: () => { app._setPortal(state.portaling.key, null), app._portalDialog?.close(); },
    closePortal: () => app._portalDialog?.close(),
    // To the room that one leads to, only to look at it
    visitPortal: key => { let p = app._portalAt(key); if (p) openFile(roomPath(p.to)); },
    mountPortals: el => { app._portalMarks = el, (app._portalHtml = null), app._drawPortals(); },
  };
};

// The bridge's operations for them
export function portalOps(app, { fail, pick }) {
  let { state } = app, open = () => state.room || fail('No room is open'), sides = () => sidesOf(state.maze.sides);
  let keyOf = ({ edge, side, room }) => {
    open();
    if (state.maze) { if (room !== undefined && state.mazeRoom !== room) g.roomOf(state.maze, room), app.actions.pickMazeRoom(room); let i = sides().indexOf(String(side).toUpperCase()); if (i < 0) fail(`side is one of ${sides().join(', ')}`); return state.mazeRoom ? String(i) : fail('No room of the maze is picked'); }
    if (edge !== undefined) return EDGES.includes(edge) ? edge : EDGES.find(e => [edgeName(e, false), edgeName(e, true)].some(n => n.toLowerCase() === String(edge).toLowerCase())) || fail(`edge is one of ${EDGES.join(', ')}`);
    return state.selected.length ? 'selected' : fail('Select rectangles first, or say which edge');
  };
  let all = () => { open(); let where = r => ({ x: r.x, y: r.y, w: r.w, h: r.h }); return state.maze ? app._syncMaze().rooms.flatMap(r => Object.entries(r.portals || {}).map(([i, p]) => ({ room: r.id, side: sides()[i], portal: p }))) : [...Object.entries(state.portals || {}).map(([edge, portal]) => ({ edge, portal })), ...state.layers.flatMap(l => l.rects.filter(r => r.portal).map(r => ({ layer: l.name, ...where(r), portal: r.portal })))]; };
  return {
    'portal.list': ['() where the open room has portals, and where they lead', all],
    'portal.set': [`{edge?: ${EDGES.join(' | ')}, or in a maze {side, room?}, to: a room, x, y, up?, dir = "down", height?, ontouch?, params?} has the selected rectangles, or that edge, lead to a place in a room. Characters that walk onto it, or against it, come out there, looking to dir, height px high if given. If \`to\` is a maze, it's {to, at: a room of it, toward: a side} instead of x and y. ontouch, for an edge, is a script that can keep the hero from going through, with params (rectangles have theirs in game.set)`, async ({ to, x, y, up, dir, height, at, toward, ontouch, params, ...where }) => {
      let key = keyOf(where), id = pick(state.rooms, to, 'room').id, json = await readRoom(id), portal = { to: id, x, y, up, dir: dir ?? 'down', height };
      if (dir !== undefined && !DIRS.includes(dir)) fail(`dir is one of ${DIRS.join(', ')}`);
      if (json.view === 'maze') { let names = sidesOf(json.walls), i = names.indexOf(String(toward ?? 'N').toUpperCase()); if (i < 0) fail(`toward is one of ${names.join(', ')}`); if (!json.maze.rooms.some(r => r.id === at)) fail('at should be one of its rooms'); portal = { to: id, room: at, toward: i }; }
      else { let { width, height: deep } = sizeOf(json); if (!(x >= 0 && y >= 0 && x <= width && y <= deep)) fail(`x and y should be in that room, which is ${width} x ${deep} px`); }
      if (!cleanPortal(portal) || !same(JSON.parse(JSON.stringify(portal)), cleanPortal(portal)) && Object.entries(portal).some(([k, v]) => v !== undefined && cleanPortal(portal)[k] !== v)) fail("That can't be right. See ops");
      if ((ontouch ?? null) !== null) {
        if (!EDGES.includes(key)) fail('Only edges have ontouch here. For rectangles, use game.set');
        if (!isPath(ontouch) || (params !== undefined && !plain(params))) fail('ontouch is a path like "game/actions/door.js", and params an object');
        Object.assign(portal, { ontouch, ...(params && { params }) });
      }
      app._setPortal(key, portal);
      return all();
    }],
    'portal.clear': ['{edge?, or in a maze {side, room?}} takes the portal away from the selected rectangles, or that edge', a => { app._setPortal(keyOf(a), null); return all(); }],
  };
}
