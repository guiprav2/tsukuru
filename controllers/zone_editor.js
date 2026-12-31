// Makes flight zones (helpers/zone.js) by hand. Everything the page does is an action here, and helpers/zone_harness.js offers the
// same to outside programs.
import { startBridge, stopBridge } from '../helpers/bridge.js';
import { hearFiles } from '../helpers/projects.js';
import { guard } from '../helpers/license.js';
import { goTo, isFront, listenToShell, paneFile, paneFolder, sayOpen } from '../helpers/pane.js';
import { dump, load } from '../helpers/yaml.js';
import { CELL, CELLS, cellAt, foldLand, layCells, newCells, raiseCorner } from '../helpers/cells.js';
import { cameraOf, fly, jetOf, takeOff } from '../helpers/flight.js';
import { DESTROYED, inState, jointsOf, sliderOf, statesOf } from '../helpers/model.js';
import { listModels, loadModel, loadSwatches, modelIdOf, modelPath, touchModels } from '../helpers/models.js';
import { musicActions, musicParts, musicState } from '../helpers/music_edit.js';
import * as z from '../helpers/zone.js';
import { ZoneView } from '../helpers/zone_view.js';
import { deleteZone, listZones, loadGround, loadZone, newZoneId, saveZone, zoneIdOf, zonePath } from '../helpers/zones.js';
import { zoneHarness } from '../helpers/zone_harness.js';

let { TILE } = z, clamp = (n, a, b) => Math.max(a, Math.min(b, n)), round = n => Math.round(n * 100) / 100;
let isTyping = ev => ev.target.closest?.('input:not([type=range]), textarea, select');
let KEYS = { KeyW: 'ahead', KeyS: 'back', KeyA: 'left', KeyD: 'right', KeyE: 'up', KeyQ: 'down', ArrowUp: 'lookUp', ArrowDown: 'lookDown', ArrowLeft: 'lookLeft', ArrowRight: 'lookRight', KeyZ: 'rollLeft', KeyC: 'rollRight', KeyJ: 'fast' };
let GROUPS = { Guns: ['sentry', 'flak_gun', 'missile_launcher'], Base: ['hangar', 'arch_hangar', 'control_tower', 'barracks', 'bunker', 'fuel_tanks', 'water_tower', 'containers', 'truck', 'windsock', 'floodlight'], Radar: ['radar_dish', 'radome', 'small_radome', 'phased_radar', 'radio_mast'], Sea: ['destroyer', 'patrol_boat', 'freighter', 'oil_rig', 'pier', 'buoy', 'lighthouse'], Land: ['house', 'tall_house', 'wind_turbine'], Planes: ['mig_31', 'nightjar'] }, inGroup = (group, id) => !!GROUPS[group]?.includes(id.split('/').at(-1)); // by their names, whatever folders they're in

export default class ZoneEditor {
  state = {
    zones: [], // { id, name, own, project }
    id: '',
    zone: null, // helpers/zone.js
    setup: { name: '', size: 512, cells: true },
    tool: 'select', // place, cell, shape, ground, piece or plant
    tools: [['select', 'Select and move things. Drag anywhere else to look around', 'nf-fa-mouse_pointer'], ['place', 'Place buildings, guns and ships', 'nf-fa-building'], ['cell', 'Lay cells of land, and raise their corners', 'nf-fa-th_large'], ['shape', 'Shape the land', 'nf-fa-area_chart'], ['ground', 'Paint the ground', 'nf-fa-paint_brush'], ['piece', 'Lay runways, roads and concrete', 'nf-fa-road'], ['plant', 'Sow plants and rocks', 'nf-fa-leaf']].filter(([id]) => id !== 'plant' || z.PLANTS.length),
    get shownTools() { let not = this.zone?.cells ? ['shape', 'ground', 'plant'] : ['cell']; return this.tools.filter(t => !not.includes(t[0])); },
    cell: 'grass', cellKinds: CELLS,
    cellMode: 'lay', cellModes: [['lay', 'Lay', 'Drag over the cells'], ['sea', 'Sea', 'Turns cells back into sea'], ['raise', 'Raise', 'Raises the nearest corner'], ['lower', 'Lower', 'Lowers the nearest corner']],
    cellStep: 200, // px that a corner goes up or down
    selected: 0, // an object's id, or 0
    group: 'Guns',
    groups: Object.keys(GROUPS).concat('All'),
    models: [], // { id, own, project }
    get music() { return this.zone?.music || null; }, set music(m) {}, // changes go through _setMusic
    tune: structuredClone(musicState.tune), // helpers/music_edit.js
    get jet() { return this.zone?.jet || z.JET; }, set jet(id) {}, // the model that flies here. Changes go through setZone
    model: 'twin_forts/sentry',
    turn: 0, // of what's placed next
    brush: { kind: 'raise', radius: 6, much: 0.5 }, // radius in tiles
    brushes: [...z.BRUSHES, 'island'],
    land: { kind: 'hills', height: 1200 },
    lands: z.LAND,
    autoGround: true,
    ground: 'grass', grounds: z.GROUNDS,
    piece: 'concrete', pieces: z.PIECES.filter(p => !p.startsWith('road ')),
    pieceMode: 'paint', pieceModes: [['paint', 'Paint'], ['fill', 'Rectangle'], ['road', 'Road'], ['runway', 'Runway'], ['erase', 'Erase']],
    quarter: 0,
    plant: z.PLANTS[0], plants: z.PLANTS, thick: 0.4, sows: true,
    skies: z.SKIES,
    acts: [['still', 'Still', 'Stays as the sliders say'], ['idle', 'Idle', 'Looks around by itself'], ['track', 'Follow', 'Follows the camera'], ['fire', 'Fire', 'Follows the camera and shoots at it']],
    grain: 1, // canvas px are that many screen px. 'ps1': as many as make about 240 lines, as on the first PlayStation
    grid: false,
    flying: false, // a jet, with the keys as its stick: helpers/flight.js
    live: true, // whether the sea and other things move while nobody does anything
    menu: '',
    cursor: '', // what's under the mouse, in words
    stats: '',
    canUndo: 0, canRedo: 0, saving: false, error: '', loading: '',
    get object() { return this.zone?.objects.find(o => o.id === this.selected); },
    get shownModels() { return this.models.map(m => m.id).filter(id => this.group === 'All' || inGroup(this.group, id)); },
    looks: [], // the states that the selected object's model has
    get look() { return this.object?.state || this.looks[0] || ''; },
    get wrecked() { return this.object?.state === DESTROYED; },
    joints: [], // of the selected object: { name, least, most, step, value, unit }
    field: { name: '', x: 0, y: 0, up: 0, turn: 0, scale: 1 },
    at: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 60 }, // the camera, for its fields
  };

  _undo = [];
  _redo = [];
  _models = new Map();
  _held = new Set();
  _view = null;
  _drag = null;
  _dirty = true;
  _camera = null;

  // --- Changes. Every one goes through here. touch: which of the big arrays it writes to, which then gets a copy to work on.
  // more: it's the same step as the last one, such as while dragging.
  _change(fn, { touch = [], more = false, quick = false } = {}) {
    let { state } = this;
    if (!more) {
      this._undo.push({ zone: state.zone, selected: state.selected, by: this._byHarness ? 'harness' : 'user' });
      if (this._undo.length > 60) this._undo.shift();
      this._redo = [];
      state.zone = { ...state.zone };
      for (let key of touch) state.zone[key] = state.zone[key].slice();
    }
    let result = fn(state.zone);
    if (!quick && (touch.includes('heights') || touch.includes('pieces'))) z.clearPlants(state.zone);
    this._changed(quick, touch.length > 0);
    return result;
  }

  _changed(quick, land = true) {
    if (land) this._view?.load(this.state.zone, quick);
    else if (this._view) this._view.zone = this.state.zone;
    if (!quick) this._save(), land && this._drawMap();
    this._refresh();
  }

  _travel(from, to) {
    let was = from.pop(), { state } = this;
    if (!was) return null;
    to.push({ zone: state.zone, selected: state.selected, by: was.by });
    state.zone = was.zone;
    state.selected = was.selected;
    this._changed(false);
    return was.by;
  }

  _refresh() {
    let { state } = this, o = state.object;
    if (state.selected && !o) state.selected = 0;
    state.canUndo = this._undo.length, state.canRedo = this._redo.length;
    if (o) {
      let model = this._models.get(o.model);
      Object.assign(state.field, { name: o.name || '', x: Math.round(o.x), y: Math.round(o.y), up: o.up || 0, turn: o.turn, scale: o.scale || 1 });
      state.looks = model ? statesOf(model) : [];
      let list = model ? jointsOf(inState(model, o.state)).map(({ joint: j }) => ({ ...sliderOf(j), value: Math.round(o.pose?.[j.name] || 0) })) : [];
      // The same objects as long as they're for the same joints, or whoever drags a slider would lose it
      if (list.map(j => j.name).join() === state.joints.map(j => j.name).join()) list.forEach((j, i) => Object.assign(state.joints[i], j)); else state.joints = list;
    } else state.joints = [], state.looks = [];
    if (this._tuned !== state.music) this._tuned = state.music, this._refreshMusic();
    this._dirty = true;
  }

  // --- Music (helpers/music_edit.js), with what's different here
  _hasMusic() { return !!this.state.zone; }
  _setMusic(music) { this._change(zone => { if (music) zone.music = music; else delete zone.music; }); }
  _moveMusic(next) {
    let renamed = zone => (zone?.music && next(zone.music) !== zone.music ? { ...zone, music: next(zone.music) } : zone), { zone } = this.state;
    for (let step of [...this._undo, ...this._redo]) step.zone = renamed(step.zone);
    if (renamed(zone) !== zone) this.state.zone = renamed(zone), this._changed(false, false);
  }

  _save() {
    clearTimeout(this._timer);
    this.state.saving = true;
    this._timer = setTimeout(() => this._saveNow(), 800);
  }
  async _saveNow() {
    clearTimeout(this._timer);
    let { id, zone, saving } = this.state;
    if (!zone || !saving) return;
    try {
      await saveZone(id, zone);
      if (this.state.zone === zone) this.state.saving = false;
      let listed = this.state.zones.find(x => x.id === id);
      if (!listed?.own || listed.name !== zone.name) this.state.zones = await listZones();
    } catch (err) { this.state.error = `It couldn't be saved: ${err.message}`; }
    d.update();
  }

  get _jet() { return this.state.zone?.jet || z.JET; }

  // Gets the models that a zone needs, and any more
  async _need(...more) {
    let { zone } = this.state, ids = [...new Set([...zone.objects.map(o => o.model), ...z.PLANTS, ...(this._flight ? [this._jet] : []), ...more])], fresh = ids.filter(id => !this._models.has(id));
    let found = await Promise.all(fresh.map(async id => [id, await loadModel(id).catch(err => void (this.state.error = `${id}: ${err.message}`))]));
    for (let [id, model] of found) if (model) this._models.set(id, model);
    this._view?.setModels(this._models);
    this._dirty = true;
  }

  async _open(id, zone) {
    let { state } = this;
    if (id !== state.id) this._listen(false); else this._modeMusic(false);
    state.loading = 'Loading…', state.error = '';
    d.update();
    try {
      await this._saveNow();
      zone ||= await loadZone(id);
      state.grain = zone.cells ? 'ps1' : 1; // big pixels go with land made of cells
      Object.assign(this, { _flight: null, _undo: [], _redo: [], _held: new Set(), _drag: null });
      Object.assign(state, { flying: false, id, zone, selected: 0, menu: '', tool: 'select', models: await listModels() });
      this._camera = { ...zone.camera };
      [this._ground, this._swatches] = await Promise.all([this._ground || loadGround(), loadSwatches()]);
      await this._need();
      this._drawMap();
      this._refresh();
      sayOpen('zone_editor', zonePath(id));
    } catch (err) { state.error = err.message; if (!state.zone) state.id = ''; }
    state.loading = '';
  }

  // To the zone in a file, or the list with ''
  async _goToFile(file) {
    let id = zoneIdOf(file);
    if (this.state.zone && this.state.id !== id) await this.actions.close();
    if (id && !this.state.zone) await this._open(id);
    d.update();
    if (id && !this.state.zone) throw new Error(this.state.error || `${file} couldn't be opened`);
  }

  // --- Drawing
  _mount() {
    let host = this._host;
    if (!host || !this._swatches || !this.state.zone || this._view) return;
    let canvas = Object.assign(document.createElement('canvas'), { className: 'block' });
    host.style.overflow = 'hidden';
    if (this.state.grain !== 1) canvas.style.imageRendering = 'pixelated';
    canvas.addEventListener('webglcontextlost', () => { if (this._view?.canvas === canvas) this._view = null, setTimeout(() => this._mount(), 500); });
    host.replaceChildren(canvas);
    this._view = new ZoneView(canvas, { ground: this._ground, swatches: this._swatches, smooth: this.state.grain === 1 });
    this._view.setModels(this._models);
    this._view.load(this.state.zone);
    this._dirty = true;
  }
  _unmount() { let view = this._view; this._view = null; view?.close(); }

  _frame = now => { this._loop = requestAnimationFrame(this._frame); this._tick(now); };
  _tick(now) {
    let { state } = this, dt = Math.min(0.1, (now - (this._at ?? now)) / 1000);
    if (!state.zone) return;
    if (!this._view) try { this._mount(); } catch (err) { if (state.error !== err.message) state.error = err.message, console.error(err), d.update(); return; }
    if (!this._view) return;
    this._at = now;
    if (this._fly(dt)) this._dirty = true;
    let still = matchMedia('(prefers-reduced-motion: reduce)').matches || !state.live;
    if (!this._dirty && (still || now - (this._drawnAt ?? 0) < 48)) return;
    let canvas = this._view.canvas, box = this._host.getBoundingClientRect(), dense = window.devicePixelRatio || 1, pixel = state.grain === 'ps1' ? Math.max(1, Math.round((box.height * dense) / 240)) / dense : state.grain, [w, h] = [box.width, box.height].map(n => Math.max(1, Math.ceil(n / pixel - 0.01))); // whole pixels only, so the last ones can go over the edge
    if (canvas.width !== w || canvas.height !== h) canvas.width = w, canvas.height = h;
    Object.assign(canvas.style, { width: `${w * pixel}px`, height: `${h * pixel}px` });
    let since = Math.min(0.1, (now - (this._drawnAt ?? now)) / 1000);
    this._drawnAt = now, this._dirty = false;
    if (!still) this._time = (this._time || 0) + since;
    let start = performance.now();
    this._view.draw({ camera: this._camera, t: this._time || 0, dt: still ? 0 : since, lines: this._lines(), grid: state.grid || ['shape', 'piece'].includes(state.tool) ? 0.35 : 0, extra: this._flight ? jetOf(this._flight, this._jet) : this._ghost });
    this._cost = performance.now() - start;
    this._drawMark();
  }

  // Moves the camera while its keys are held. Says whether it moved.
  _fly(dt) {
    let held = k => this._held.has(k), camera = this._camera;
    if (this._flight) return dt > 0 && this._steer(Object.fromEntries([['up', 'ahead', 'lookUp'], ['down', 'back', 'lookDown'], ['left', 'left', 'lookLeft'], ['right', 'right', 'lookRight'], ['fast', 'fast']].map(([k, ...keys]) => [k, keys.some(held)])), dt);
    if (!this._held.size || !dt) return false;
    let turn = 70 * dt, high = camera.z - z.surfaceAt(this.state.zone, camera.x, camera.y), far = clamp(high * 1.3, 500, 6000) * (this._fast ? 5 : 1) * dt;
    if (held('lookLeft') || held('lookRight') || held('lookUp') || held('lookDown') || held('rollLeft') || held('rollRight')) this._look((held('lookRight') - held('lookLeft')) * turn, (held('lookUp') - held('lookDown')) * turn, (held('rollRight') - held('rollLeft')) * turn);
    let { ahead, right } = z.facingOf(camera), a = held('ahead') - held('back'), b = held('right') - held('left'), c = held('up') - held('down');
    this._move(ahead.map((n, i) => (n * a + right[i] * b + (i === 2 ? c : 0)) * far));
    return true;
  }
  // The jet goes on, and the camera with it.
  _steer(stick, dt) {
    let f = fly(this._flight, stick, dt, (x, y) => z.surfaceAt(this.state.zone, x, y));
    this._setCamera(cameraOf(f), true);
    if (!this.state.zone.repeat) f.x = this._camera.x, f.y = this._camera.y;
    return true;
  }
  // The camera's angles, by how it's turned now, so that rolling over or looking past straight up works
  _look(right, up, roll = 0) {
    let c = this._camera, turned = n => z.wrap(n + 180, 360) - 180, over = Math.abs(turned(c.pitch)) > 90 ? -1 : 1;
    this._setCamera({ yaw: c.yaw + right * over, pitch: c.pitch + up, roll: c.roll + roll });
  }
  _move(by) { let c = this._camera; this._setCamera({ x: c.x + by[0], y: c.y + by[1], z: c.z + by[2] }); }
  _setCamera(values, flying) {
    let { zone } = this.state, all = zone.size * TILE, next = { ...this._camera, ...values };
    if (!zone.repeat) next.x = clamp(next.x, -all / 4, all * 1.25), next.y = clamp(next.y, -all / 4, all * 1.25);
    next = z.cleanCamera(next, zone.size);
    next.z = Math.max(next.z, z.surfaceAt(zone, next.x, next.y) + 40);
    this._camera = next;
    if (this._flight && !flying) Object.assign(this._flight, { x: next.x, y: next.y, z: next.z, yaw: next.yaw, pitch: next.pitch, low: false, view: { yaw: next.yaw, pitch: next.pitch, roll: next.roll } }); // whoever else moves it takes the jet along
    this._dirty = true;
    clearTimeout(this._telling);
    this._telling = setTimeout(() => { this._showCamera(); d.update(); }, 120); // the fields can wait
  }
  _showCamera() { let c = this._camera, all = this.state.zone.size * TILE; for (let [k, n] of Object.entries({ ...c, x: z.wrap(c.x, all), y: z.wrap(c.y, all) })) this.state.at[k] = Math.round(n); }
  // Puts a place in the middle of the view, from so far away
  _goTo([x, y, up], far = 1600) {
    let yaw = this._camera.yaw, pitch = clamp(this._camera.pitch, -60, -18), { ahead } = z.facingOf({ yaw, pitch, roll: 0 });
    this._setCamera({ x: x - ahead[0] * far, y: y - ahead[1] * far, z: up - ahead[2] * far, yaw, pitch, roll: 0 });
  }

  _placeOfObject = o => [o.x, o.y, z.surfaceAt(this.state.zone, o.x, o.y) + (o.up || 0)];

  // What's drawn over the picture: the brush, and a box around what's selected
  _lines() {
    let { state } = this, { zone, tool, brush, object: o } = state, out = [], spot = this._spot, near = this._near;
    let on = (x, y, color) => [near(x, y), color];
    if (o) {
      let kind = this._view._kind(o.model, o.state), [x, y, up] = this._placeOfObject(o), c = Math.cos((o.turn * Math.PI) / 180), s = Math.sin((o.turn * Math.PI) / 180), k = o.scale || 1;
      if (kind) {
        [x, y] = near(x, y);
        let corner = (a, b, h) => { let u = [kind.least, kind.most][a][0] * k, v = [kind.least, kind.most][b][1] * k; return [x + c * u - s * v, y + s * u + c * v, up + [kind.least, kind.most][h][2] * k]; }, color = [1, 0.75, 0.14, 1];
        for (let h of [0, 1]) out.push({ color, points: [corner(0, 0, h), corner(1, 0, h), corner(1, 1, h), corner(0, 1, h), corner(0, 0, h)] });
        for (let [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) out.push({ color, points: [corner(a, b, 0), corner(a, b, 1)] });
        let front = v => [x - s * v, y + c * v, up + 6], tip = kind.most[1] * k + 60;
        out.push({ color: [1, 0.3, 0.2, 1], points: [front(kind.most[1] * k), front(tip)] });
      }
    }
    if (!spot || tool === 'select' || tool === 'place') return out;
    let high = (x, y) => [x, y, z.surfaceAt(zone, x, y) + 8], white = [1, 1, 1, 0.95];
    if (tool === 'piece') {
      let a = this._drag?.from || spot, [i, j] = [a[0], a[1]].map(n => Math.floor(n / TILE)), [i2, j2] = [spot[0], spot[1]].map(n => Math.floor(n / TILE)), box = this._pieceBox(i, j, i2, j2);
      let edge = [], { x, y, w, h } = box;
      for (let k = 0; k <= w; k++) edge.push(high((x + k) * TILE, y * TILE)); for (let k = 0; k <= h; k++) edge.push(high((x + w) * TILE, (y + k) * TILE));
      for (let k = w; k >= 0; k--) edge.push(high((x + k) * TILE, (y + h) * TILE)); for (let k = h; k >= 0; k--) edge.push(high(x * TILE, (y + k) * TILE));
      out.push({ color: white, points: edge });
    } else if (tool === 'cell') {
      let wide = CELL * TILE, corner = ['raise', 'lower'].includes(this.state.cellMode), [i, j] = [spot[0], spot[1]].map(n => (corner ? Math.round(n / wide) : Math.floor(n / wide))), edge = [];
      if (corner) { for (let [a, b] of [[-1, 0], [0, -1], [1, 0], [0, 1], [-1, 0]]) edge.push(high((i + a * 0.16) * wide, (j + b * 0.16) * wide)); out.push({ color: white, points: [high(i * wide, j * wide), [i * wide, j * wide, z.surfaceAt(zone, i * wide, j * wide) + 700]] }); }
      else for (let k = 0; k <= 64; k++) { let s = Math.floor(k / 16) % 4, t = (k % 16) / 16; edge.push(high(...[[i + t, j], [i + 1, j + t], [i + 1 - t, j + 1], [i, j + 1 - t]][s].map(n => n * wide))); }
      out.push({ color: white, points: edge });
    } else {
      let r = brush.radius * TILE;
      out.push({ color: white, points: Array.from({ length: 65 }, (_, i) => high(spot[0] + Math.cos((i / 32) * Math.PI) * r, spot[1] + Math.sin((i / 32) * Math.PI) * r)) });
    }
    return out;
  }
  // The copy of a place that's nearest to the camera, in a zone that repeats
  _near = (x, y) => { let { zone } = this.state, all = zone.size * TILE, c = this._camera; return zone.repeat ? [c.x + z.wrap(x - c.x + all / 2, all) - all / 2, c.y + z.wrap(y - c.y + all / 2, all) - all / 2] : [x, y]; };

  // The tiles that a drag is about: a rectangle, or for runways, 3 tiles across the way it's longest
  _pieceBox(i, j, i2, j2) {
    let { pieceMode: mode } = this.state, x = Math.min(i, i2), y = Math.min(j, j2), w = Math.abs(i2 - i) + 1, h = Math.abs(j2 - j) + 1;
    if (mode === 'runway') return w >= h ? { x, y: j - 1, w: Math.max(12, w), h: 3, along: 'x' } : { x: i - 1, y, w: 3, h: Math.max(12, h), along: 'y' };
    if (mode === 'fill' || mode === 'road') return { x, y, w, h };
    return { x: i2, y: j2, w: 1, h: 1 };
  }

  // The map of the whole zone, in a canvas of its own
  _drawMap() {
    let { zone } = this.state, { size, heights, ground, pieces, objects } = zone;
    if (!this._ground) return;
    if (!this._tones) {
      let all = z.GROUNDS.length + z.PIECES.length, c = Object.assign(document.createElement('canvas'), { width: 1, height: all }).getContext('2d', { willReadFrequently: true });
      c.imageSmoothingQuality = 'high', c.drawImage(this._ground.land, 0, 0, 1, z.GROUNDS.length), c.drawImage(this._ground.pieces, 0, z.GROUNDS.length, 1, z.PIECES.length);
      this._tones = c.getImageData(0, 0, 1, all).data;
      c = Object.assign(document.createElement('canvas'), { width: 1, height: CELLS.length + 1 }).getContext('2d'), c.imageSmoothingQuality = 'high', c.drawImage(this._ground.cells, 0, 0, 1, CELLS.length + 1), this._cellTones = c.getImageData(0, 0, 1, CELLS.length + 1).data;
    }
    let map = (this._map ||= document.createElement('canvas')), out = new ImageData(size, size), t = this._tones;
    for (let n = 0; n < size * size; n++) {
      let h = heights[n], p = pieces[n] & 63, k = (p ? z.GROUNDS.length + p - 1 : ground[n]) * 4, own = zone.cells && !p ? this._cellTones : t, at = own === t ? k : (zone.cells.kinds[Math.floor(Math.floor(n / size) / CELL) * (size / CELL) + Math.floor((n % size) / CELL)] & 63) * 4, light = clamp(0.95 + (h - heights[n - size - 1 < 0 ? n : n - size - 1]) / 200, 0.5, 1.4), down = clamp(-h / 480, 0, 1);
      let c = h > 0 ? [own[at] * light, own[at + 1] * light, own[at + 2] * light] : zone.cells ? [40, 78, 88] : [55 - 37 * down, 160 - 88 * down, 165 - 47 * down];
      out.data.set([...c, 255], n * 4);
    }
    map.width = map.height = size;
    let ctx = map.getContext('2d');
    ctx.putImageData(out, 0, 0);
    for (let o of objects) ctx.fillStyle = inGroup('Guns', o.model) ? '#ff5340' : '#ffffff', ctx.fillRect(Math.round(o.x / TILE) - 1, Math.round(o.y / TILE) - 1, 2, 2);
    this._marked = '';
  }
  _drawMark() {
    let el = this._mapEl, { zone } = this.state, c = this._camera, key = [c.x, c.y, c.yaw].map(Math.round).join();
    if (!el?.isConnected || !this._map || key === this._marked) return;
    this._marked = key;
    let ctx = el.getContext('2d'), s = el.width, all = zone.size * TILE, x = (z.wrap(c.x, all) / all) * s, y = (z.wrap(c.y, all) / all) * s, a = (c.yaw * Math.PI) / 180;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._map, 0, 0, s, s);
    ctx.fillStyle = '#ffffff55', ctx.beginPath(), ctx.moveTo(x, y), ctx.arc(x, y, s * 0.14, a - Math.PI / 2 - 0.5, a - Math.PI / 2 + 0.5), ctx.fill();
    ctx.save(), ctx.translate(x, y), ctx.rotate(a), ctx.beginPath(), ctx.moveTo(0, -9), ctx.lineTo(6, 7), ctx.lineTo(0, 3), ctx.lineTo(-6, 7), ctx.closePath();
    ctx.fillStyle = '#fbbf24', ctx.strokeStyle = '#1c1917', ctx.lineWidth = 2, ctx.stroke(), ctx.fill(), ctx.restore();
  }

  // --- The mouse
  _wayOf(ev) { let box = this._view.canvas.getBoundingClientRect(); return this._view.wayAt(this._camera, (ev.clientX - box.left) / box.width, (ev.clientY - box.top) / box.height); }
  _meet(ev) { let c = this._camera; return z.meet(this.state.zone, [c.x, c.y, c.z], this._wayOf(ev), this.state.zone.view * TILE); }

  _aimAt(ev) {
    let { state } = this;
    if (!this._view || !state.zone) return;
    this._spot = this._meet(ev);
    this._ghost = state.tool === 'place' && this._spot && !this._drag && this._models.has(state.model) ? { id: -1, model: state.model, x: this._spot[0], y: this._spot[1], turn: state.turn } : null;
    this._dirty = true;
  }

  _down = ev => {
    if (!this._view || !this.state.zone || !ev.target.closest?.('[data-zone]')) return;
    document.activeElement?.blur?.();
    let { state } = this, { tool } = state;
    this._spot = this._meet(ev);
    let look = () => (this._drag = { look: true, x: ev.clientX, y: ev.clientY });
    if (ev.button || ev.altKey) { ev.preventDefault(); return void look(); }
    if (state.menu) state.menu = '', d.update();
    let c = this._camera, hit = tool === 'select' && this._view.pick(c, this._wayOf(ev));
    if (tool === 'select') {
      let there = this._spot, blocked = hit && there && hit.far > Math.hypot(there[0] - c.x, there[1] - c.y, there[2] - c.z) + 120;
      if (!hit || blocked) { look(); this._drag.clear = true; return; }
      state.selected = hit.id;
      this._refresh();
      let o = state.object, near = this._near(o.x, o.y);
      this._drag = { object: o.id, off: there ? [near[0] - there[0], near[1] - there[1]] : [0, 0], x: ev.clientX, y: ev.clientY, started: false };
      return void d.update();
    }
    if (!this._spot) return void look();
    if (tool === 'place') { this.actions.place({ x: this._spot[0], y: this._spot[1] }).then(() => d.update()); return; }
    this._drag = { tool, from: this._spot, started: false };
    if (tool !== 'piece' || ['paint', 'erase'].includes(state.pieceMode)) this._stroke(this._spot);
    if (tool === 'shape' && state.brush.kind === 'island') this._drag = null;
  };

  // One dab of the tool's brush
  _stroke([x, y]) {
    let { state } = this, { tool, brush } = state, radius = brush.radius * TILE, drag = this._drag, more = !!drag?.started;
    if (drag) drag.started = true, (drag.box ||= [x, y, x, y]), (drag.box = [Math.min(drag.box[0], x), Math.min(drag.box[1], y), Math.max(drag.box[2], x), Math.max(drag.box[3], y)]);
    if (tool === 'shape' && brush.kind === 'island') return this.actions.island({ x, y });
    if (tool === 'shape') this._change(zone => z.sculpt(zone, { kind: brush.kind, x, y, radius, much: brush.much, to: drag?.from[2] ?? 0, seed: 3 }), { touch: ['heights', 'ground'], more, quick: true });
    if (tool === 'cell') {
      let mode = state.cellMode, wide = CELL * TILE, corner = ['raise', 'lower'].includes(mode), [i, j] = [x, y].map(n => (corner ? Math.round(n / wide) : Math.floor(n / wide))), key = `${i} ${j}`;
      if (drag?.cell === key) return; // once for each that the mouse gets to
      if (drag) drag.cell = key;
      this._change(zone => (corner ? raiseCorner(zone, { x: i, y: j, by: mode === 'raise' ? state.cellStep : -state.cellStep }) : layCells(zone, { x: i, y: j, kind: mode === 'sea' ? null : state.cell, quarter: state.quarter })), { touch: ['heights'], more, quick: true });
    }
    if (tool === 'ground') this._change(zone => z.paintGround(zone, { x, y, radius, ground: state.ground }), { touch: ['ground'], more, quick: true });
    if (tool === 'plant') this._change(zone => (state.sows ? z.sowPlants(zone, { kind: state.plant, x, y, radius, thick: state.thick * 0.25, seed: Math.floor(Math.random() * 1e6) }) : z.pullPlants(zone, { x, y, radius })), { more });
    if (tool === 'piece') { let [i, j] = [x, y].map(n => Math.floor(n / TILE)); this._change(zone => z.layPieces(zone, { x: i, y: j, piece: state.pieceMode === 'erase' ? null : state.piece, quarter: state.quarter }), { touch: ['pieces'], more, quick: true }); }
  }

  _moveOn = ev => {
    let drag = this._drag, { state } = this;
    if (!drag) { if (ev.target.closest?.('[data-zone]')) this._aimAt(ev); else if (this._ghost || this._spot) this._ghost = this._spot = null, this._dirty = true; return; }
    if (drag.look) {
      let k = (this._camera.fov / this._host.clientHeight) * 1.2;
      if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 2) drag.clear = false;
      this._look((drag.x - ev.clientX) * k, (ev.clientY - drag.y) * k);
      drag.x = ev.clientX, drag.y = ev.clientY;
      return;
    }
    if (drag.object) {
      if (!drag.started && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
      let spot = this._meet(ev);
      if (!spot) return;
      this._setObject(drag.object, { x: spot[0] + drag.off[0], y: spot[1] + drag.off[1] }, drag.started);
      drag.started = true;
      return void d.update();
    }
    this._aimAt(ev);
    if (this._spot && (drag.tool !== 'piece' || ['paint', 'erase'].includes(state.pieceMode))) this._stroke(this._spot);
  };

  _up = () => {
    let drag = this._drag, { state } = this;
    this._drag = null;
    if (!drag) return;
    if (drag.look) { if (drag.clear && state.selected) state.selected = 0, this._refresh(), d.update(); return; }
    if (drag.tool === 'piece' && this._spot && !['paint', 'erase'].includes(state.pieceMode)) {
      let [i, j] = [drag.from[0], drag.from[1]].map(n => Math.floor(n / TILE)), [i2, j2] = [this._spot[0], this._spot[1]].map(n => Math.floor(n / TILE)), box = this._pieceBox(i, j, i2, j2), mode = state.pieceMode;
      if (mode === 'fill') this.actions.lay({ ...box, piece: state.piece, quarter: state.quarter });
      if (mode === 'road') this.actions.road({ x: i, y: j, x2: i2, y2: j2 });
      if (mode === 'runway') this.actions.runway({ x: box.x, y: box.y, long: box.along === 'x' ? box.w : box.h, along: box.along });
    } else if (drag.started && drag.tool) {
      if (drag.tool === 'shape' && state.autoGround) this._grow(state.zone, drag.box, state.brush.radius);
      if (['shape', 'piece'].includes(drag.tool)) z.clearPlants(state.zone);
      this._changed(false);
    } else if (drag.started) this._changed(false, false);
    d.update();
  };

  // What the land looks like by itself, around where it was shaped
  _grow(zone, [x, y, x2, y2], radius) { let i = Math.floor(x / TILE - radius) - 1, j = Math.floor(y / TILE - radius) - 1; z.growGround(zone, { x: i, y: j, w: Math.min(zone.size, Math.ceil(x2 / TILE + radius) + 2 - i), h: Math.min(zone.size, Math.ceil(y2 / TILE + radius) + 2 - j) }); }

  _wheel = ev => {
    if (!this._view || !ev.target.closest?.('[data-zone]')) return;
    ev.preventDefault();
    let c = this._camera, way = this._wayOf(ev), spot = this._meet(ev), far = spot ? Math.hypot(spot[0] - c.x, spot[1] - c.y, spot[2] - c.z) : Math.max(1500, c.z);
    this._move(way.map(n => n * clamp(-ev.deltaY / 500, -0.5, 0.5) * Math.max(far, 300)));
  };

  _key = ev => {
    let { state } = this, { actions } = this;
    if (!state.zone || isTyping(ev) || !isFront('zone_editor')) return;
    this._fast = ev.shiftKey;
    let go = () => { ev.preventDefault(); d.update(); };
    if (ev.ctrlKey || ev.metaKey) {
      if (ev.code === 'KeyZ') actions[ev.shiftKey ? 'redo' : 'undo'](), go();
      else if (ev.code === 'KeyY') actions.redo(), go();
      else if (ev.code === 'KeyD' && state.object) actions.duplicate(), go();
      return;
    }
    if (ev.code === 'Space') { document.activeElement?.blur?.(); if (!ev.repeat) actions.toggleFlight(); return go(); }
    if (KEYS[ev.code]) { this._held.add(KEYS[ev.code]); ev.preventDefault(); return; }
    if (ev.code === 'Escape') { if (state.menu) state.menu = ''; else if (state.tool !== 'select') actions.setTool('select'); else state.selected = 0; this._refresh(); return go(); }
    if (ev.code === 'Delete' || ev.code === 'Backspace') { if (state.object) actions.remove(), go(); return; }
    if (ev.code === 'BracketLeft' || ev.code === 'BracketRight') { actions.spin(ev.code === 'BracketLeft' ? -1 : 1, ev.shiftKey); return go(); }
    if (ev.code === 'KeyG') { state.grid = !state.grid; this._dirty = true; return go(); }
    if (ev.code === 'KeyB' && state.object) { actions[state.wrecked ? 'repair' : 'blowUp'](); return go(); }
    if (ev.code === 'KeyF' && state.object) { actions.goToObject(); return go(); }
    let n = Number(ev.key);
    if (n >= 1 && n <= state.tools.length) actions.setTool(state.tools[n - 1][0]), go();
  };
  _keyUp = ev => { this._held.delete(KEYS[ev.code]); this._fast = ev.shiftKey; };
  _blur = () => { this._held.clear(); this._drag = null; };

  _setObject(id, values, more) {
    let all = this.state.zone.size * TILE, next = { ...values };
    for (let k of ['x', 'y']) if (next[k] !== undefined) next[k] = this.state.zone.repeat ? Math.round(z.wrap(next[k], all)) : clamp(Math.round(next[k]), 0, all);
    if (next.turn !== undefined) next.turn = round(z.wrap(next.turn + 180, 360) - 180);
    this._change(zone => { zone.objects = zone.objects.map(o => (o.id === id ? Object.fromEntries(Object.entries({ ...o, ...next }).filter(([, v]) => v !== undefined && v !== null)) : o)); }, { more, quick: !!this._drag });
  }

  // A picture of what a camera sees, also while the page is in the background
  async _picture({ camera, w = 1280, h = 720, t = 4, settle = 6, blast, extra = this._flight && jetOf(this._flight, this._jet) }) {
    let canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), view = new ZoneView(canvas, { ground: this._ground, swatches: this._swatches, smooth: this.state.grain === 1 }), out = Object.assign(document.createElement('canvas'), { width: w, height: h });
    try {
      view.setModels(this._models), view.load(blast ? { ...this.state.zone, objects: this.state.zone.objects.map(o => (blast.ids.includes(o.id) ? { ...o, state: DESTROYED } : o)) } : this.state.zone);
      if (blast) for (let id of blast.ids) view.blasts.set(id, t - blast.age);
      view.settle(camera, t, settle);
      view.draw({ camera, t, extra });
      out.getContext('2d').drawImage(canvas, 0, 0);
      return { canvas: out, ...view.last };
    } finally { view.close(); }
  }

  actions = {
    ...musicActions(this),
    init: async () => {
      let here = (this._here = {});
      if (!(await guard()) || this._here !== here) return; // or it was left meanwhile
      this._models.clear(); // the model editor may have changed some since
      this._stops = [hearFiles(async ({ files = [] }) => {
        if (files.some(p => p.startsWith('zones/'))) this.state.zones = await listZones();
        if (this.state.zone && files.includes(zonePath(this.state.id)) && !this.state.saving) await this._open(this.state.id);
        d.update();
      }), hearFiles(async ({ files = [] }) => { if (!touchModels(files)) return; for (let p of files) this._models.delete(modelIdOf(p)); if (this.state.zone) this._swatches = await loadSwatches(), await this._need(); d.update(); }, { own: true }), listenToShell('zone_editor', { open: file => this._goToFile(file), flush: async () => { await this._saveNow(); if (this.state.saving) throw new Error(this.state.error); } })];
      for (let [on, fn, more] of [['pointermove', this._moveOn], ['pointerup', this._up], ['pointercancel', this._up], ['keydown', this._key], ['keyup', this._keyUp], ['blur', this._blur], ['wheel', this._wheel, { passive: false }]]) window.addEventListener(on, fn, more), this._stops.push(() => window.removeEventListener(on, fn, more));
      this._stops.push(this._hearMusicFiles());
      this._harness = zoneHarness(this);
      startBridge(this._harness);
      this._loop = requestAnimationFrame(this._frame);
      this.state.zones = await listZones().catch(err => ((this.state.error = err.message), []));
    },
    destroy: () => {
      this._here = null;
      stopBridge(this._harness);
      cancelAnimationFrame(this._loop);
      this._listen(false);
      this._stops?.forEach(stop => stop());
      this._saveNow();
      this._unmount();
      this._host = this._mapEl = null;
      Object.assign(this.state, { zone: null, id: '' });
    },
    mount: el => { this._host = el; el.addEventListener('pointerdown', this._down); el.addEventListener('contextmenu', ev => ev.preventDefault()); this._sizes = new ResizeObserver(() => (this._dirty = true)); this._sizes.observe(el); },
    unmount: el => { if (this._host !== el) return; el.removeEventListener('pointerdown', this._down); this._sizes?.disconnect(); this._unmount(); this._host = null; },
    mountMap: el => { this._mapEl = el; this._marked = ''; this._dirty = true; },
    mountJoint: (el, j) => { Object.assign(el, { min: j.least, max: j.most, value: j.value }); },
    // kind: ground or piece
    mountSwatch: (el, kind, name) => { let list = { ground: z.GROUNDS, piece: z.PIECES, cell: [...CELLS, 'sea'] }[kind], n = list.indexOf(name), all = list.length; Object.assign(el.style, { backgroundImage: `url("${this._ground?.[{ ground: 'land', piece: 'pieces', cell: 'cells' }[kind]].src}")`, backgroundSize: `100% ${all * 100}%`, backgroundPosition: `0 ${(n / (all - 1)) * 100}%`, imageRendering: 'pixelated' }); },

    create: async () => {
      let { setup } = this.state, size = clamp(Math.round(Number(setup.size)) || 500, 32, z.MOST), name = setup.name.trim() || 'Flight zone', id = await newZoneId(name, paneFolder('zones')), zone = z.newZone({ name, size: setup.cells ? Math.max(2, Math.round(size / CELL)) * CELL : size, ...(setup.cells && { sky: 'sea air' }) });
      if (setup.cells) zone.cells = newCells(zone.size), foldLand(zone);
      this.state.zones = [...this.state.zones, { id, name, own: true }];
      await this._open(id, z.cleanZone(zone));
      setup.name = '';
      this._save();
    },
    open: id => this._open(id),
    close: async () => { this._listen(false); await this._saveNow(); this._unmount(); this._flight = null; Object.assign(this.state, { zone: null, id: '', selected: 0, menu: '', flying: false }); this.state.zones = await listZones(); sayOpen('zone_editor', ''); },
    toRooms: async () => { await this._saveNow(); goTo('room_builder', { back: true }); },
    editModel: async id => { await this._saveNow(); goTo('model_editor', { file: modelPath(id) }); },
    // Gone for good, or back to how the project's file is
    removeZone: async (zone, sure) => { if (!sure && !confirm(zone.project ? `Undo all your changes to "${zone.name}"?` : `Delete "${zone.name}"? This can't be undone.`)) return; await deleteZone(zone.id); this.state.zones = await listZones(); },
    exportZone: async () => { let { id, zone } = this.state, blob = new Blob([dump(await z.packZone(zone))], { type: 'text/yaml' }), a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${id.split('/').at(-1)}.yaml` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
    importZone: async file => {
      if (!file) return;
      try { let zone = await z.unpackZone(load(await file.text())), id = await newZoneId(zone.name, paneFolder('zones')); await this._open(id, zone); this._save(); } catch (err) { this.state.error = err.message; }
    },
    clearError: () => { this.state.error = ''; },

    setTool: tool => { Object.assign(this.state, { tool, menu: '' }); this._ghost = null; if (tool !== 'select') this.state.selected = 0; this._refresh(); },
    toggleMenu: name => { this.state.menu = this.state.menu === name ? '' : name; if (name === 'camera') this._showCamera(); },
    // Any plain value of the page's, such as which ground to paint with
    pick: (key, value) => { this.state[key] = value; this._dirty = true; },
    setBrush: (key, value) => { this.state.brush[key] = key === 'kind' ? value : Number(value); this._dirty = true; },
    setLand: (key, value) => { this.state.land[key] = key === 'kind' ? value : clamp(Number(value) || 0, 50, 5000); },
    pickModel: async id => { this.state.model = id; await this._need(id); },
    toggleCells: () => { this.state.setup.cells = !this.state.setup.cells; },
    setGrain: n => { let was = this.state.grain; this.state.grain = n; if ((was === 1) !== (n === 1)) this._unmount(); this._dirty = true; },

    place: async ({ model = this.state.model, x, y, turn = this.state.turn, ...more }) => {
      await this._need(model);
      let known = this._models.get(model), id = this.state.zone.objects.reduce((n, o) => Math.max(n, o.id), 0) + 1, all = this.state.zone.size * TILE, inside = n => (this.state.zone.repeat ? Math.round(z.wrap(n, all)) : clamp(Math.round(n), 0, all));
      if (!known) return null;
      let o = { id, model, x: inside(x), y: inside(y), turn, ...(jointsOf(known).some(j => j.joint.idle || j.joint.aim) && { act: 'idle' }), ...more };
      this._change(zone => { zone.objects = [...zone.objects, o]; });
      this._drawMap();
      return o;
    },
    select: id => { this.state.selected = id; this._refresh(); },
    set: (values, more) => { if (this.state.object) this._setObject(this.state.selected, values, more); },
    setField: (key, value) => {
      let n = Number(value), limits = { x: [-1e7, 1e7], y: [-1e7, 1e7], up: [-5000, 12000], turn: [-3600, 3600], scale: [0.1, 10] };
      if (key === 'name') return this.actions.set({ name: String(value).trim().slice(0, 80) || null });
      if (String(value).trim() === '' || !Number.isFinite(n)) return this._refresh();
      this.actions.set({ [key]: clamp(n, ...limits[key]) });
    },
    act: act => { let o = this.state.object; if (o) this.actions.set({ act: act === 'still' ? null : act }); },
    // A joint's number. It only shows while the object stands still, so it does from then on.
    pose: (name, value) => { let o = this.state.object, group = `${o?.id} ${name}`; if (!o || !Number.isFinite(Number(value))) return; this.actions.set({ pose: { ...o.pose, [name]: Number(value) }, act: null }, this._posing === group); this._posing = group; clearTimeout(this._posed); this._posed = setTimeout(() => (this._posing = null), 700); },
    spin: (by, fine) => { let step = by * (fine ? 1 : 15), o = this.state.object; if (o) this.actions.set({ turn: o.turn + step }); else if (['piece', 'cell'].includes(this.state.tool)) this.state.quarter = z.wrap(this.state.quarter + by, 4); else { this.state.turn = z.wrap(this.state.turn + step, 360); if (this._ghost) this._ghost.turn = this.state.turn; this._dirty = true; } },
    setLook: look => { if (this.state.object) this.actions.set({ state: look === this.state.looks[0] ? null : look }); },
    // Blows things up, for all to see, or puts them back in one piece. ids: the selected one, if not given, or 'all'
    blowUp: ids => {
      let { zone } = this.state, there = o => statesOf(this._models.get(o.model) || { parts: [] }).includes(DESTROYED), picked = zone.objects.filter(o => ids === 'all' || (ids || [this.state.selected]).includes(o.id)), able = picked.filter(o => there(o) && o.state !== DESTROYED), set = new Set(able.map(o => o.id));
      if (ids !== 'all' && picked.some(o => !there(o))) this.state.error = `${picked.find(o => !there(o)).model} has no wreckage yet. Give its model a group that's only in the state "${DESTROYED}", in place of all else.`;
      if (!able.length) return [];
      this._change(now => { now.objects = now.objects.map(o => (set.has(o.id) ? { ...o, state: DESTROYED } : o)); });
      if (this._view && this.state.live && !matchMedia('(prefers-reduced-motion: reduce)').matches) able.forEach((o, i) => this._view.blasts.set(o.id, (this._time || 0) + (able.length > 1 ? 0.0001 : 0)));
      return [...set];
    },
    repair: ids => {
      let set = new Set(this.state.zone.objects.filter(o => o.state === DESTROYED && (ids === 'all' || (ids || [this.state.selected]).includes(o.id))).map(o => o.id));
      if (set.size) this._change(now => { now.objects = now.objects.map(o => { if (!set.has(o.id)) return o; let { state, ...rest } = o; return rest; }); });
      return [...set];
    },
    remove: () => { let { selected } = this.state; if (!selected) return; this._change(zone => { zone.objects = zone.objects.filter(o => o.id !== selected); }); this._drawMap(); },
    duplicate: () => { let { id, ...o } = this.state.object || {}; if (id) return this.actions.place({ ...o, x: o.x + 200, y: o.y + 200 }).then(made => { this.actions.select(made.id); return made; }); },
    goToObject: (id = this.state.selected) => { let o = this.state.zone.objects.find(x => x.id === id); if (!o) return; let kind = this._view?._kind(o.model); this._goTo(this._placeOfObject(o).map((n, i) => n + (i === 2 ? 60 : 0)), Math.max(420, (kind?.radius || 200) * 3)); },

    // The land. Places are in px.
    sculpt: ({ kind, x, y, radius, much, to }) => { this._change(zone => { z.sculpt(zone, { kind, x, y, radius, much, to }); if (this.state.autoGround) this._grow(zone, [x, y, x, y], radius / TILE); }, { touch: ['heights', 'ground'] }); },
    island: ({ x, y, radius = this.state.brush.radius * TILE, height = this.state.land.height, kind = this.state.land.kind, seed = Math.floor(Math.random() * 1e5) }) => { this._change(zone => { z.raiseLand(zone, { x, y, radius, height, kind, seed }); if (this.state.autoGround) this._grow(zone, [x, y, x, y], (radius / TILE) * 1.4); }, { touch: ['heights', 'ground'] }); },
    level: area => this._change(zone => { let to = z.levelArea(zone, area), e = area.edge ?? 5; if (this.state.autoGround) z.growGround(zone, { x: area.x - e, y: area.y - e, w: area.w + e * 2, h: area.h + e * 2 }); return to; }, { touch: ['heights', 'ground'] }),
    paint: ({ x, y, radius, ground }) => { this._change(zone => z.paintGround(zone, { x, y, radius, ground }), { touch: ['ground'] }); },
    // Pieces go by tiles.
    lay: area => { this._change(zone => z.layPieces(zone, area), { touch: ['pieces'] }); },
    road: line => { this._change(zone => z.layRoad(zone, line), { touch: ['pieces'] }); },
    // A runway needs level ground, so it gets some.
    runway: line => { this._change(zone => { let box = line.along === 'y' ? { x: line.x, y: line.y, w: 3, h: line.long } : { x: line.x, y: line.y, w: line.long, h: 3 }; if (!zone.cells) z.levelArea(zone, { ...box, edge: 4 }); if (this.state.autoGround && !zone.cells) z.growGround(zone, { x: box.x - 4, y: box.y - 4, w: box.w + 8, h: box.h + 8 }); z.layRunway(zone, line); }, { touch: ['heights', 'ground', 'pieces'] }); },
    // In cells, not tiles
    layCells: area => { this._change(zone => layCells(zone, area), { touch: ['heights'] }); },
    raiseCorner: spot => this._change(zone => raiseCorner(zone, spot), { touch: ['heights'] }),
    sow: area => this._change(zone => z.sowPlants(zone, area)),
    pull: area => this._change(zone => z.pullPlants(zone, area)),

    // The zone itself: name, repeat, sky, view
    setZone: values => { this._change(zone => { Object.assign(zone, values); }); this._view?.load(this.state.zone); if (values.jet) return this._need(values.jet); },
    toggleRepeat: () => { this.actions.setZone({ repeat: !this.state.zone.repeat }); },
    aim: values => { this._setCamera(values); this._showCamera(); },
    aimField: (key, value) => { let n = Number(value); if (String(value).trim() !== '' && Number.isFinite(n)) this._setCamera({ [key]: n }); this._showCamera(); },
    goOnMap: ev => { let box = ev.currentTarget?.getBoundingClientRect?.() || this._mapEl.getBoundingClientRect(), all = this.state.zone.size * TILE, to = [(ev.clientX - box.left) / box.width, (ev.clientY - box.top) / box.height].map(n => clamp(n, 0, 1) * all); this._goTo([...to, z.surfaceAt(this.state.zone, ...to)], clamp(this._camera.z * 2.5, 2500, 9000)); },
    keepCamera: () => { this._change(zone => { let all = zone.size * TILE; zone.camera = z.cleanCamera({ ...this._camera, x: z.wrap(this._camera.x, all), y: z.wrap(this._camera.y, all) }, zone.size); }); },
    homeCamera: () => { this.actions.aim(this.state.zone.camera); },
    levelCamera: () => { this.actions.aim({ roll: 0, pitch: clamp(this._camera.pitch, -60, 30) }); },

    // Flies from where the camera is, the way that it looks, or stops there
    toggleFlight: () => {
      let on = (this.state.flying = !this._flight), { yaw, pitch } = this._camera;
      this._flight = on ? takeOff({ ...this._camera, yaw, pitch }) : null;
      this._ghost = null, this._dirty = true;
      this._modeMusic(on);
      if (!on) return void this._setCamera({ roll: 0 });
      this._setCamera({ roll: 0 }, true);
      return this._need();
    },

    undo: () => this._travel(this._undo, this._redo),
    redo: () => this._travel(this._redo, this._undo),
  };
}

// Those that the class doesn't have itself
for (let [key, part] of Object.entries(Object.getOwnPropertyDescriptors(musicParts))) if (!(key in ZoneEditor.prototype)) Object.defineProperty(ZoneEditor.prototype, key, part);
