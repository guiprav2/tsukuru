// Makes 3D models (helpers/model.js) by hand. Everything the page does is an action here, and helpers/model-harness.js offers
// the same to outside programs.
import { startBridge, stopBridge } from '../helpers/bridge.js';
import { DIRS, loadCharacter } from '../helpers/characters.js';
import { RISE, cleanModel, frameOf, inState, jointsOf, posed, statesOf, sliderOf } from '../helpers/model.js';
import * as edit from '../helpers/model-edit.js';
import { modelHarness } from '../helpers/model-harness.js';
import { SWATCH, deleteModel, deleteSwatch, listModels, loadModel, newModelId, loadPictures, loadSwatches, saveModel, savePictures, saveSwatch } from '../helpers/models.js';
import { BEAT } from '../helpers/ambience.js';
import { hear } from '../helpers/db.js';
import { Space, spaceIn } from '../helpers/space.js';
import { viewOf } from '../helpers/view.js';

let TILE = 48, AXES = ['x', 'y', 'z'], COLORS = { x: '#ef4444', y: '#22c55e', z: '#3b82f6' };
let clamp = (n, a, b) => Math.max(a, Math.min(b, n)), round = n => Math.round(n * 100) / 100;
let put = (x, [key, ...rest], value) => { let out = Array.isArray(x) ? [...x] : { ...x }; out[key] = rest.length ? put(x?.[key] ?? (typeof rest[0] === 'number' ? [] : {}), rest, value) : value; return out; };
let isTyping = ev => ev.target.closest?.('input, textarea, select');

export default class ModelEditor {
  state = {
    models: [], // { id, own, project }
    id: '', // the open one's
    model: null,
    selected: [], // paths, see helpers/model-edit.js
    rows: [], // the list of parts
    sections: [], // what can be set on what's selected: { title, fields: [{ label, value, path, step }], repeat }
    section: 0, // of a skin, whose points show
    points: null, // of the outline or path that's selected: { names, x, y: which numbers are across and up }
    point: 0,
    plane: 'top', // from where a path is drawn: top, front or side
    turn: 0, // quarters
    zoom: 3,
    snap: 1, // px, or 0.1
    mode: 'move', // or 'size'
    shown: '', // the state that the model shows in, if it has any
    pose: {}, // how its joints are now, only while looking at it: { [name]: degrees or px }
    joints: [], // for the sliders of that: { name, least, most, value, unit }
    guide: true, // whether the box that it should fit in shows
    person: false, // whether someone stands beside it, for scale
    swatches: [], // { name, url, own }
    brush: '', // the swatch that clicks paint with
    onlyFace: false,
    pictures: {}, // paintings to work from, by side: { url, x, y, w, h }
    opacity: 0.5,
    cutting: null, // while swatches are cut from a picture: { url, w, h, names, across, down, even, tile, at: { x, y, size }, result }
    prompt: '',
    setup: { name: '', w: 48, d: 48, h: 48 },
    name: '', partName: '', placing: { x: 0, y: 0, w: 0, h: 0 }, // what's in the fields for those
    canUndo: 0,
    canRedo: 0,
    saving: false,
    error: '',
    label: part => part.name || edit.LABELS[part.type],
    isSelected: path => this.state.selected.some(p => edit.same(p, path)),
    // The one selected part, or undefined
    part: () => (this.state.selected.length === 1 ? edit.partAt(this.state.model, this.state.selected[0]) : undefined),
    states: () => (this.state.model ? statesOf(this.state.model) : []),
    picture: () => this.state.pictures[this.state.turn],
    missing: () => this._missing(),
    canUngroup: () => this.state.selected.length === 1 && !!edit.ungroup(this.state.model, this.state.selected[0]),
  };

  _undo = [];
  _redo = [];
  _group = null; // the last change's: changes in a row with the same one make one step
  _closed = new Set(); // names of groups whose parts don't show on the list
  _yaw = 0;
  _yawTo = 0;
  _space = null;
  _dirty = true;

  // Every change goes through here. group: anything that's the same for changes that are one step, such as while dragging
  _change(model, { selected = this.state.selected, group } = {}) {
    group = this._opGroup || group; // an operation from the bridge is one step
    if (!group || group !== this._group) {
      this._undo.push({ model: this.state.model, selected: this.state.selected, by: this._byHarness ? 'harness' : 'user' });
      if (this._undo.length > 300) this._undo.shift();
    }
    this._group = group || null;
    this._redo = [];
    Object.assign(this.state, { model, selected });
    this._save();
    this._refresh();
  }

  _save() {
    clearTimeout(this._timer);
    this.state.saving = true;
    this._timer = setTimeout(() => this._saveNow(), 300);
  }

  async _saveNow() {
    clearTimeout(this._timer);
    let { id, model } = this.state;
    if (!model || !this.state.saving) return;
    try {
      await saveModel(id, model);
      if (this.state.model === model) this.state.saving = false;
      if (!this.state.models.find(m => m.id === id)?.own) this.state.models = await listModels();
    } catch (err) {
      this.state.error = `It couldn't be saved: ${err.message}`;
    }
    d.update();
  }

  // Changes the selected part, or each of them
  _set(fn, options) {
    let { model, selected } = this.state;
    if (selected.length) this._change(selected.reduce((m, path) => edit.changePart(m, path, fn), model), options);
  }

  // Something changed in another tab. If it's the open model, this one takes it over, or it would undo that when it saves.
  async _elsewhere(key) {
    if (key === 'swatches') await this._readSwatches();
    else this.state.models = await listModels();
    let { id, saving } = this.state;
    if (id && key === `model.${id}` && !saving) {
      let model = await loadModel(id).catch(() => null);
      if (this.state.id !== id || this.state.saving) return;
      if (!model) return void this.actions.closeModel();
      Object.assign(this, { _undo: [], _redo: [], _group: null });
      Object.assign(this.state, { model, selected: [] });
    }
    this._refresh();
    d.update();
  }

  // What the page shows about the model and the selection
  _refresh() {
    let { model, state = this.state } = this.state;
    if (!model) return;
    let states = statesOf(model), joints = jointsOf(model).map(({ joint: j }) => ({ ...sliderOf(j), value: this.state.pose[j.name] || 0 }));
    if (JSON.stringify(joints.map(({ value, ...j }) => j)) === JSON.stringify(state.joints.map(({ value, ...j }) => j))) joints.forEach((j, i) => Object.assign(state.joints[i], j)); else state.joints = joints;
    if (!states.includes(state.shown)) state.shown = states[0] || '';
    state.canUndo = this._undo.length;
    state.name = model.name;
    state.partName = state.part()?.name || '';
    this._placing();
    state.canRedo = this._redo.length;
    state.selected = state.selected.filter(p => edit.partAt(model, p));
    state.rows = edit.rowsOf(model.parts, p => !this._closed.has(p.name || '')).map(r => ({ ...r, open: !this._closed.has(r.part.name || '') }));
    let part = state.part(), points = edit.pointsOf(part, this.state.section);
    if (points?.section !== undefined) state.section = points.section;
    let [x, y] = part?.type === 'turned' || part?.type === 'cut' ? [0, 1] : { top: [0, 1], front: [0, 2], side: [1, 2] }[state.plane];
    state.points = points && { ...points, x, y };
    state.point = clamp(state.point, 0, Math.max(0, (points?.places.length || 1) - 1));
    // What stays keeps its object, and so its inputs on the page, or whoever is typing would lose their place.
    let keyOf = s => JSON.stringify([s.title.replace(/\d+/g, ''), s.repeat, s.fields.map(f => f.path)]), were = new Map(state.sections.map(s => [keyOf(s), s]));
    state.sections = this._sectionsOf(part, points).map(s => {
      let was = were.get(keyOf(s));
      if (!was) return s;
      s.fields.forEach((f, i) => Object.assign(was.fields[i], f));
      return Object.assign(was, s, { fields: was.fields });
    });
    this._dirty = this._drawn = true;
    if (!this._drag?.points) this._fit = null;
    this._drawPoints();
  }

  _sectionsOf(part, points) {
    let { model, selected, point } = this.state;
    let field = (label, path, value, more = {}) => ({ label, path, value: typeof value === 'number' ? round(value) : value, step: this.state.snap, ...more });
    let three = (key, value = [0, 0, 0], names = AXES, more) => names.map((n, i) => field(n, [key, i], value[i], more));
    if (!selected.length) return [
      { title: 'Size it fits in', fields: three('size', model.size, ['Wide', 'Deep', 'High']) },
      { title: 'Look', fields: [field('Outline', ['outline'], model.outline ?? 1.1, { step: 0.1 }), field('Light', ['light'], model.light ?? 1, { step: 0.05 }), field('Soft', ['soft'], model.soft ?? 0, { step: 0.1 }), field('Cutaway', ['cutaway'], model.cutaway ?? 0, { step: 1 })] },
    ];
    if (!part) return [];
    let list = [{ title: 'Place', fields: three('at', part.at) }, { title: 'Turned, in degrees', fields: three('rotate', part.rotate, AXES, { step: 5 }), turns: true }];
    if (part.type === 'box') list.push({ title: 'Size', fields: [...three('size', part.size, ['Wide', 'Deep', 'High']), field('Edge', ['bevel'], part.bevel ?? 0, { step: 0.2 })] });
    if (part.type === 'beam') list.push({ title: 'Size', fields: [field('Wide', ['size', 0], part.size[0]), field('High', ['size', 1], part.size[1]), field('Edge', ['bevel'], part.bevel ?? 0, { step: 0.2 })] });
    if (part.type === 'tube') list.push({ title: 'Tube', closes: true, fields: [field('Radius', ['radius'], part.radius), field('Bend', ['bend'], part.bend ?? part.radius * 1.5), field('Sides', ['sides'], part.sides ?? 12, { step: 1 })] });
    if (part.type === 'turned') list.push({ title: 'Around', axis: true, fields: [field('Sides', ['sides'], part.sides ?? 20, { step: 1 })] });
    if (part.type === 'cut') list.push({ title: 'Through', axis: true, fields: [field('Thick', ['thick'], part.thick)] });
    if (part.type === 'skin') list.push({ title: `Section ${points.section + 1} of ${part.sections.length}`, fields: [field('Which', ['section'], points.section + 1, { step: 1 }), field('How many', ['howMany'], part.sections.length, { step: 1 }), field('Crease', ['crease'], part.crease ?? 35, { step: 5 })] });
    if (part.type === 'glow') list.push({ title: 'Light', color: part.color || '#ffd98a', fields: [field('Radius', ['radius'], part.radius), field('Height', ['height'], part.height ?? part.radius), field('Strength', ['strength'], part.strength ?? 0.6, { step: 0.05 }), field('Flames', ['flames'], part.flames ?? 0, { step: 0.1 }), field('Smoke', ['smoke'], part.smoke ?? 0, { step: 0.1 }), field('Flicker', ['flicker'], part.flicker ?? 0, { step: 0.05 }), field('Lies flat', ['lying'], part.lying ?? 0, { step: 1 })] });
    if (points) list.push({ title: `Point ${point + 1} of ${points.places.length}`, drawn: true, fields: points.names.map((n, i) => field(n, ['point', i], points.places[point][i])) });
    (part.repeat || []).forEach((r, i) => {
      if (r.row) list.push({ title: 'Row', repeat: i, fields: [field('Copies', ['repeat', i, 'row', 0], r.row[0], { step: 1 }), ...AXES.map((n, j) => field(n, ['repeat', i, 'row', 1, j], r.row[1][j]))] });
      else if (r.ring) list.push({ title: 'Ring', repeat: i, fields: [field('Copies', ['repeat', i, 'ring'], r.ring, { step: 1 }), field('Radius', ['repeat', i, 'radius'], r.radius || 0)] });
      else list.push({ title: `Mirrored across ${r.mirror}`, repeat: i, fields: [] });
    });
    list.push({ title: 'Blinks: seconds, from, to', fields: [field('Every', ['blink', 0], part.blink?.[0] ?? 0, { step: 0.1 }), field('From', ['blink', 1], part.blink?.[1] ?? 0, { step: 0.1 }), field('To', ['blink', 2], part.blink?.[2] ?? 0.5, { step: 0.1 })] });
    if (part.joint) {
      let j = part.joint;
      list.push({ title: 'Moves by itself', joint: true, name: j.name, fields: [field('Least', ['joint', 'range', 0], j.range?.[0] ?? '', { step: 5 }), field('Most', ['joint', 'range', 1], j.range?.[1] ?? '', { step: 5 }), field('Speed', ['joint', 'speed'], j.speed ?? 60, { step: 5 }), ...(j.idle === 'sweep' ? [field('Seconds', ['joint', 'every'], j.every ?? 12, { step: 1 })] : [])] });
    } else if (part.type === 'group' && !part.repeat?.length && !part.rotate?.some(Boolean) && selected[0].slice(0, -1).every((_, i) => edit.partAt(model, selected[0].slice(0, i + 1)).joint)) list.push({ title: 'Moves by itself', still: true, fields: [] });
    list.push({ title: 'Only in state', states: true, when: part.when || '', alone: !!part.alone, canBeAlone: !!part.when && selected[0].length === 1, fields: [] });
    if (!['group', 'glow'].includes(part.type)) list.push({ title: 'Swatch', swatch: true, fields: [field('Scale', ['scale'], part.scale ?? 1, { step: 0.1 }), field('Right', ['shift', 0], part.shift?.[0] ?? 0), field('Down', ['shift', 1], part.shift?.[1] ?? 0)] });
    return list;
  }

  _missing() {
    let { model, swatches } = this.state, there = new Set(swatches.map(s => s.name)), out = new Set();
    for (let { part } of model ? edit.rowsOf(model.parts, () => true) : []) for (let name of [part.swatch, ...Object.values(part.faces || {})]) if (name && !there.has(name)) out.add(name);
    return [...out];
  }

  // Where things are: the floor's size, and its picture's
  get _view() {
    let [w, d, h] = this.state.model.size, side = Math.max(4, Math.ceil((Math.max(w, d) * 1.1 + 60) / TILE)) + (Math.max(4, Math.ceil((Math.max(w, d) * 1.1 + 60) / TILE)) % 2);
    let headroom = Math.ceil(h * 1.3 + 70), key = `${side} ${headroom}`;
    if (this._viewKey !== key) this._viewKey = key, this._viewIs = viewOf({ cols: side, rows: side, tile: TILE, view: 'isometric', headroom, footroom: 24, radius: 0 });
    return this._viewIs;
  }
  // The middle of the floor, on the picture
  get _middle() { let { floor, to } = this._view; return to(floor.width / 2, floor.height / 2); }

  _load(space) {
    let { model } = this.state, view = this._view, { width, height } = view.floor, [w, d] = model.size;
    if (space.view !== view) {
      let flats = Object.assign(document.createElement('canvas'), { width, height }), c = flats.getContext('2d');
      for (let x = 0; x < width; x += TILE) for (let y = 0; y < height; y += TILE) c.fillStyle = (x + y) / TILE % 2 ? '#78736e' : '#807b75', c.fillRect(x, y, TILE, TILE);
      space.load({ view, tile: TILE, flats, rects: [], boxes: [], floorPicture: null, slab: 0 });
    }
    space.shape([{ rect: { x: (width - w) / 2, y: (height - d) / 2, w, h: d, tall: model.size[2] * RISE }, start: 0, model: posed(inState(model, this.state.shown || undefined), this.state.pose) }], this._swatches);
  }

  _look(yaw) {
    let { person, model } = this.state, { width, height } = this._view.floor, turn = ((Math.round(yaw) % 4) + 4) % 4;
    let figures = person && this._person ? [{ x: width / 2, y: Math.min(height - 12, height / 2 + model.size[1] / 2 + 26), up: 0, height: 112, sheet: this._person.img, column: 2, row: DIRS.indexOf(DIRS[(4 - turn) % 4]) }] : [];
    return { yaw, whole: true, painted: false, lines: false, figures, now: Infinity };
  }

  _draw(now) {
    let { model } = this.state;
    if (!this._space || !model || !this._swatches) return;
    let left = this._yawTo - this._yaw;
    if (left) {
      this._yaw = Math.abs(left) < 0.002 ? this._yawTo : this._yaw + left * (1 - Math.exp(-Math.min(50, now - (this._yawAt ?? now)) / 90));
      this._dirty = true;
    }
    this._yawAt = now;
    // What blinks or flickers does here too, without touching the handles over it
    let t = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.floor((now / 1000) * BEAT) / BEAT, phase = this._space.view && this._space.phase(t), moved = phase !== this._phase;
    this._phase = phase;
    if (!this._dirty) return void (moved && this._space.view && this._space.draw({ ...this._look(this._yaw), t }));
    this._dirty = false;
    try {
      if (this._drawn || this._space.view !== this._view) this._load(this._space), this._drawn = false;
      this._space.draw({ ...this._look(this._yaw), t });
    } catch (err) {
      console.error(err);
      this.state.error = `It couldn't be drawn: ${err.message}`;
      d.update();
    }
    this._drawOverlay();
  }

  // As a picture, also while the page is in the background
  async _canvas(turn = this.state.turn, painting = false, t = 0) {
    let space = new Space(document.createElement('canvas')), { width, height } = this._view, out = Object.assign(document.createElement('canvas'), { width, height });
    try {
      this._load(space);
      space.draw({ ...this._look(turn), t });
      let ctx = out.getContext('2d'), over = painting && this.state.pictures[turn], [mx, my] = this._middle;
      ctx.drawImage(space.canvas, 0, 0); // right away, before the browser clears it
      ctx.globalAlpha = this.state.opacity;
      if (over) ctx.drawImage(await createImageBitmap(over.blob), mx + over.x, my + over.y, over.w, over.h);
    } finally {
      space.close();
    }
    return out;
  }

  // A place in the model, on the picture as it's shown now
  _at(place) { let [x, y] = edit.onPicture(place, this._yaw), [mx, my] = this._middle; return [mx + x, my + y]; }

  // The lines and handles over the model
  _drawOverlay() {
    let el = this._stage?.querySelector('[data-overlay]'), { model, selected, guide, mode, zoom, brush, opacity } = this.state, picture = this.state.picture();
    if (!el || !model) return;
    let { width, height } = this._view, out = [], [mx, my] = this._middle, px = n => n / zoom, line = (a, b, more) => { let [[x1, y1], [x2, y2]] = [this._at(a), this._at(b)]; out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${more}/>`); };
    let cage = (corner, more) => { for (let a of [0, 1]) for (let b of [0, 1]) line(corner(0, a, b), corner(1, a, b), more), line(corner(a, 0, b), corner(a, 1, b), more), line(corner(a, b, 0), corner(a, b, 1), more); };
    if (guide) { let [w, d, h] = model.size; cage((a, b, c) => [(a - 0.5) * w, (b - 0.5) * d, c * h], `stroke="white" stroke-opacity="0.55" stroke-width="${px(1)}" stroke-dasharray="${px(4)} ${px(4)}"`); }
    if (picture && this._yaw === this._yawTo) out.push(`<image href="${picture.url}" x="${mx + picture.x}" y="${my + picture.y}" width="${picture.w}" height="${picture.h}" opacity="${opacity}" preserveAspectRatio="none" style="image-rendering: pixelated; pointer-events: none"/>`);
    this._handles = [];
    for (let path of selected) {
      let part = edit.partAt(model, path), frame = frameOf(posed(model, this.state.pose), path), [from, to] = edit.boundsOf(part);
      cage((a, b, c) => frame.place([a, b, c].map((n, i) => (n ? to[i] : from[i]))), `stroke="#fbbf24" stroke-width="${px(1.5)}"`);
      if (selected.length > 1 || brush) continue;
      let middle = frame.place(from.map((n, i) => (n + to[i]) / 2));
      if (mode === 'move') for (let axis of AXES) {
        let way = frame.parent.way(AXES.map(a => +(a === axis))), [x, y] = this._at(middle), [ax, ay] = edit.onPicture(way, this._yaw), long = Math.hypot(ax, ay) || 1, [ex, ey] = [x + (ax / long) * px(64), y + (ay / long) * px(64)];
        this._handle({ x: ex, y: ey, color: COLORS[axis], from: [x, y], axis, drag: delta => { let by = edit.along(way, this._yaw, delta), i = AXES.indexOf(axis); return p => ({ ...p, at: (part.at || [0, 0, 0]).map((n, j) => (i === j ? this._snap(n + by) : n)) }); } }, out, px);
      }
      else edit.sizers(part).forEach((s, i) => {
        let way = frame.way(s.way), [x, y] = this._at(frame.place(s.at)), [ax, ay] = edit.onPicture(way, this._yaw), long = Math.hypot(ax, ay) || 1, [ex, ey] = [x + (ax / long) * px(26), y + (ay / long) * px(26)];
        this._handle({ x: ex, y: ey, square: true, color: COLORS[AXES[s.way.findIndex(Boolean)]], from: [x, y], drag: delta => () => s.pull(edit.along(way, this._yaw, delta), this._snap) }, out, px);
      });
    }
    Object.assign(this._stage.style, { width: `${width * zoom}px`, height: `${height * zoom}px` });
    el.innerHTML = `<svg class="block size-full" viewBox="0 0 ${width} ${height}">${out.join('')}</svg>`;
  }

  _handle(h, out, px) {
    let i = this._handles.push(h) - 1;
    out.push(`<line x1="${h.from[0]}" y1="${h.from[1]}" x2="${h.x}" y2="${h.y}" stroke="${h.color}" stroke-width="${px(3)}"/>`);
    let more = `data-handle="${i}" fill="${h.color}" stroke="white" stroke-width="${px(1.5)}" style="cursor: grab; pointer-events: all"`;
    out.push(h.square ? `<rect x="${h.x - px(7)}" y="${h.y - px(7)}" width="${px(14)}" height="${px(14)}" ${more}/>` : `<circle cx="${h.x}" cy="${h.y}" r="${px(8)}" ${more}/>`);
  }

  _fine = false; // while Shift is held: tenths of a px
  _snap = n => { let by = this._fine ? 0.1 : this.state.snap; return round(Math.round(n / by) * by); };

  // Follows the mouse until it's let go. move(dx, dy) is in px of the screen.
  _follow(ev, move, done) {
    let start = [ev.clientX, ev.clientY], on = e => { this._fine = e.shiftKey; move(e.clientX - start[0], e.clientY - start[1], e); d.update(); };
    let end = () => { window.removeEventListener('pointermove', on); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); this._drag = null; this._group = null; this._fine = false; done?.(); this._refresh(); d.update(); };
    window.addEventListener('pointermove', on);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  _press(ev) {
    if (ev.button || !this.state.model) return;
    document.activeElement?.blur?.();
    let { model, zoom, brush } = this.state, handle = this._handles?.[ev.target.dataset?.handle], group = {};
    if (handle) {
      this._drag = { group };
      let path = this.state.selected[0];
      return void this._follow(ev, (dx, dy) => this._change(edit.changePart(this.state.model, path, handle.drag([dx / zoom, dy / zoom])), { group }));
    }
    let box = this._stage.getBoundingClientRect(), [mx, my] = this._middle, hit = edit.pick(posed(model, this.state.pose), this._yaw, [(ev.clientX - box.left) / zoom - mx, (ev.clientY - box.top) / zoom - my], this.state.shown);
    if (brush) return void (hit && this.actions.paint(hit.path, brush, this.state.onlyFace ? hit.face : undefined));
    if (!hit) return void (ev.shiftKey || this.actions.select([]));
    // At the level that's selected now, or a part of the model itself
    let now = this.state.selected[0], deep = now && edit.same(now.slice(0, -1), hit.path.slice(0, now.length - 1)) ? Math.min(now.length, hit.path.length) : 1, path = hit.path.slice(0, deep);
    if (ev.detail === 2) path = hit.path.slice(0, Math.min(hit.path.length, deep + 1));
    if (ev.shiftKey) return this.actions.select(this.state.isSelected(path) ? this.state.selected.filter(p => !edit.same(p, path)) : [...this.state.selected, path]);
    if (!this.state.isSelected(path)) this.actions.select([path]);
    // Dragging the thing itself moves it over the floor.
    let was = this.state.selected.map(p => [p, edit.partAt(this.state.model, p).at || [0, 0, 0], frameOf(this.state.model, p).parent.way]), moving = false;
    this._follow(ev, (dx, dy) => {
      if (!moving && Math.hypot(dx, dy) < 4) return;
      moving = true;
      let a = (-this._yaw * Math.PI) / 2, [px, py] = [dx / zoom, dy / zoom], u = py + px / 2, v = py - px / 2, floor = [this._snap(Math.cos(a) * u - Math.sin(a) * v), this._snap(Math.sin(a) * u + Math.cos(a) * v), 0];
      this._change(was.reduce((m, [p, at, way]) => { let by = AXES.map((_, i) => way(AXES.map((_, j) => +(i === j))).reduce((n, k, j) => n + k * floor[j], 0)); return edit.changePart(m, p, x => ({ ...x, at: at.map((n, i) => round(n + by[i])) })); }, this.state.model), { group });
    });
  }

  // The drawing of an outline or path
  _drawPoints() {
    let el = this._sheet, { points, point } = this.state;
    if (!el || !points) return;
    let { places, x, y, closed } = points, xs = places.map(p => p[x]), ys = places.map(p => p[y]), turned = this.state.part()?.type === 'turned', W = 256, H = 220;
    if (turned) xs.push(0);
    if (!this._fit) {
      let [a, b, c, e] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], by = Math.min((W - 44) / Math.max(8, b - a), (H - 44) / Math.max(8, e - c));
      this._fit = { by, x: (W - (a + b) * by) / 2, y: (H + (c + e) * by) / 2 };
    }
    let f = this._fit, on = p => [f.x + p[x] * f.by, f.y - p[y] * f.by], out = [], step = [1, 2, 5, 10, 20, 50, 100].find(n => n * f.by >= 9) || 200;
    for (let n = Math.ceil(-f.x / f.by / step) * step; f.x + n * f.by < W; n += step) out.push(`<line x1="${f.x + n * f.by}" y1="0" x2="${f.x + n * f.by}" y2="${H}" stroke="${n ? '#e7e5e4' : '#a8a29e'}"/>`);
    for (let n = Math.ceil((f.y - H) / f.by / step) * step; f.y - n * f.by > 0; n += step) out.push(`<line x1="0" y1="${f.y - n * f.by}" x2="${W}" y2="${f.y - n * f.by}" stroke="${n ? '#e7e5e4' : '#a8a29e'}"/>`);
    let line = places.map(p => on(p).join()).join(' ');
    out.push(closed ? `<polygon points="${line}" fill="#fbbf2433" stroke="#1c1917" stroke-width="2"/>` : `<polyline points="${line}" fill="none" stroke="#1c1917" stroke-width="2"/>`);
    if (turned) out.push(`<polyline points="${places.map(p => on([-p[0], p[1]]).join()).join(' ')}" fill="none" stroke="#a8a29e" stroke-width="1.5" stroke-dasharray="3 3"/>`);
    places.forEach((p, i) => { let [cx, cy] = on(p); out.push(`<circle data-point="${i}" cx="${cx}" cy="${cy}" r="${i === point ? 6 : 5}" fill="${i === point ? '#f59e0b' : 'white'}" stroke="#1c1917" stroke-width="2" style="cursor: grab"/>`); });
    el.innerHTML = `<svg class="block w-full" viewBox="0 0 ${W} ${H}">${out.join('')}</svg>`;
  }

  _pressPoint(ev) {
    let { points } = this.state, i = ev.target.dataset?.point, box = this._sheet.getBoundingClientRect(), k = 256 / box.width, f = this._fit;
    if (!points || ev.button) return;
    if (i === undefined) {
      // A double click adds one, on the nearest line.
      if (ev.detail !== 2 || points.fixed) return;
      let place = [((ev.clientX - box.left) * k - f.x) / f.by, (f.y - (ev.clientY - box.top) * k) / f.by], far = ([ax, ay], [bx, by]) => { let [dx, dy] = [bx - ax, by - ay], t = clamp(((place[0] - ax) * dx + (place[1] - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(place[0] - ax - t * dx, place[1] - ay - t * dy); };
      let flat = points.places.map(p => [p[points.x], p[points.y]]), ends = points.closed ? flat.length : flat.length - 1, best = Array.from({ length: ends }, (_, n) => far(flat[n], flat[(n + 1) % flat.length])), after = best.indexOf(Math.min(...best));
      return this.actions.addPoint(after, place.map(this._snap));
    }
    let group = {}, was = points.places[(this.state.point = +i)], kept = (this._fit = f);
    this._drag = { points: true };
    this._refresh();
    this._fit = kept;
    this._follow(ev, (dx, dy) => {
      let next = [...was];
      next[points.x] = this._snap(was[points.x] + (dx * k) / f.by);
      next[points.y] = this._snap(was[points.y] - (dy * k) / f.by);
      this._setPoint(next, group);
    });
  }

  _setPoint(place, group) {
    let { point } = this.state;
    this._set(p => { if (p.type === 'turned') place[0] = Math.max(0, place[0]); let { section } = this.state; return edit.withPoints(p, edit.pointsOf(p, section).places.with(point, place), section); }, { group });
  }

  async _readSwatches() {
    this._swatches = await loadSwatches();
    let { names, own, pixels, size } = this._swatches, one = size * size * 4;
    this.state.swatches = names.map((name, i) => {
      let canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), data = new Uint8ClampedArray(pixels.slice(i * one, (i + 1) * one));
      for (let j = 3; j < one; j += 4) data[j] = 255;
      canvas.getContext('2d').putImageData(new ImageData(data, size), 0, 0);
      return { name, url: canvas.toDataURL(), own: own.includes(name) };
    }).slice(1);
    this._dirty = this._drawn = true;
  }

  async _open(id, model) {
    await this._saveNow();
    model ||= await loadModel(id);
    this._closeSpaceView();
    Object.assign(this, { _undo: [], _redo: [], _group: null, _closed: new Set(), _yaw: 0, _yawTo: 0 });
    Object.assign(this.state, { pose: {}, id, model, selected: [], point: 0, turn: 0, brush: '', error: '', prompt: '' });
    this.state.zoom = clamp(Math.round((innerHeight - 110) / this._view.height), 1, 5);
    await this._showPictures(await loadPictures(id));
    this._refresh();
    history.replaceState(null, '', `${location.pathname}?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(location.search)), model: id })}`);
  }

  _placing() { let { x = 0, y = 0, w = 0, h = 0 } = this.state.picture() || {}; this.state.placing = { x, y, w, h }; }

  _closeSpaceView() { if (this._space) this._space.view = null; }

  async _showPictures(pictures) {
    for (let p of Object.values(this.state.pictures)) URL.revokeObjectURL(p.url);
    this.state.pictures = Object.fromEntries(Object.entries(pictures).map(([side, p]) => [side, { ...p, url: URL.createObjectURL(p.blob) }]));
    this._placing();
    this._dirty = true;
  }

  async _keepPictures(pictures) {
    await savePictures(this.state.id, Object.fromEntries(Object.entries(pictures).map(([side, { url, ...p }]) => [side, p])));
    await this._showPictures(pictures);
  }

  async _pickFile(accept) {
    return new Promise(resolve => {
      let input = Object.assign(document.createElement('input'), { type: 'file', accept });
      input.onchange = () => resolve(input.files[0]);
      input.oncancel = () => resolve(null);
      input.click();
    });
  }

  _give(blob, name) {
    let link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  _keys = ev => {
    if (isTyping(ev) || !this.state.model || this.state.cutting) return;
    let key = ev.key.toLowerCase(), { actions } = this, by = ev.shiftKey ? 5 : this.state.snap, did = true, ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && key === 'z') actions[ev.shiftKey ? 'redo' : 'undo']();
    else if (ctrl && key === 'y') actions.redo();
    else if (ctrl && key === 'd') actions.duplicate();
    else if (ctrl && key === 'g') actions[ev.shiftKey ? 'ungroup' : 'group']();
    else if (ctrl || ev.altKey) did = false;
    else if (key === 'delete' || key === 'backspace') actions.removeSelected();
    else if (key === 'escape') this.state.brush ? actions.pickBrush('') : actions.select([]);
    else if (key === 'q' || key === 'e') actions.turnBy(key === 'q' ? 1 : -1);
    else if (key === 'g') actions.setMode('move');
    else if (key === 's') actions.setMode('size');
    else if (key === '+' || key === '=' || key === '-') actions.zoomBy(key === '-' ? -1 : 1);
    else if (key.startsWith('arrow') || key.startsWith('page')) {
      let [i, s] = { arrowleft: [0, -1], arrowright: [0, 1], arrowup: [1, -1], arrowdown: [1, 1], pageup: [2, 1], pagedown: [2, -1] }[key];
      actions.nudge(AXES.map((_, j) => (i === j ? s * by : 0)));
    } else did = false;
    if (did) ev.preventDefault(), d.update();
  };

  actions = {
    init: async () => {
      window.addEventListener('keydown', this._keys);
      this._deaf ||= hear(what => what.model && this._elsewhere(what.model).catch(console.error));
      startBridge((this._bridge = modelHarness(this)));
      let step = now => { this._loop = requestAnimationFrame(step); this._draw(now); };
      this._loop = requestAnimationFrame(step);
      try {
        [this.state.models] = await Promise.all([listModels(), this._readSwatches(), loadCharacter('siona_iso').then(x => (this._person = x)).catch(console.error)]);
        let id = new URLSearchParams(location.search).get('model');
        if (id && id !== this.state.id) await this._open(id);
      } catch (err) {
        console.error(err);
        this.state.error = err.message;
      }
    },

    destroy: () => {
      window.removeEventListener('keydown', this._keys);
      cancelAnimationFrame(this._loop);
      stopBridge(this._bridge);
      this._deaf?.();
      this._deaf = null;
      this._saveNow();
    },

    mountSpace: el => {
      try {
        this._space?.close();
        this._space = spaceIn(el, () => this.actions.mountSpace(el));
        this._dirty = this._drawn = true;
      } catch (err) {
        this.state.error = err.message;
      }
    },
    unmountSpace: () => { if (this._space?.canvas.isConnected) return; this._space?.close(); this._space = null; }, // not if another one is there already
    // The canvas and what's over it, with its size on the page
    mountStage: el => { this._stage = el; el.onpointerdown = ev => { this._press(ev); d.update(); }; this._dirty = true; },
    mountPoints: el => { this._sheet = el; el.onpointerdown = ev => { ev.preventDefault(); this._pressPoint(ev); d.update(); }; this._drawPoints(); },

    dismissError: () => { this.state.error = ''; },

    create: async () => {
      let { name, w, d: deep, h } = this.state.setup, size = [w, deep, h].map(n => clamp(Math.round(Number(n)) || 48, 1, 800));
      await this._make({ name: name.trim() || 'Model', size, pictures: {} });
      this.state.setup.name = '';
    },
    openModel: id => this._open(id).catch(err => { this.state.error = err.message; }),
    closeModel: async () => {
      await this._saveNow();
      Object.assign(this.state, { model: null, id: '', selected: [], models: await listModels() });
      history.replaceState(null, '', location.pathname);
    },
    // For one of the project's that was changed, this brings the project's back.
    removeModel: async (id, sure) => {
      let own = this.state.models.find(m => m.id === id);
      if (!own?.own || !(sure || confirm(own.project ? `Undo all changes to "${id}", and go back to the project's?` : `Delete "${id}"? This can't be undone.`))) return;
      await deleteModel(id);
      this.state.models = await listModels();
    },
    // The room builder still has its room open, if it was left for this.
    toRoom: () => {
      let port = new URLSearchParams(location.search).get('bridgePort'), folder = location.pathname.slice(0, location.pathname.lastIndexOf('/') + 1);
      let zone = new URLSearchParams(location.search).get('zone'), q = new URLSearchParams({ ...(zone && { zone }), ...(port && { bridgePort: port }) });
      history.pushState(null, '', `${folder}${zone ? 'zone-editor' : 'room-builder'}.html${`${q}` && `?${q}`}`);
    },
    renameModel: name => name.trim() && this._change({ ...this.state.model, name: name.trim().slice(0, 60) }),

    // Also shows the state that the part is only there in
    select: paths => { Object.assign(this.state, { selected: paths, point: 0 }); if (paths.length === 1) this.state.shown = edit.whenOf(this.state.model, paths[0]) || this.state.shown; if (!this._opGroup) this._group = null; this._refresh(); },
    pickRow: (row, more) => this.actions.select(more ? (this.state.isSelected(row.path) ? this.state.selected.filter(p => !edit.same(p, row.path)) : [...this.state.selected, row.path]) : [row.path]),
    toggleOpen: row => { let name = row.part.name || ''; this._closed.has(name) ? this._closed.delete(name) : this._closed.add(name); this._refresh(); },

    // In the selected group, or beside the selected part
    addPart: (type, more = {}) => {
      let { model, selected } = this.state, at = selected[0], into = at && edit.partAt(model, at).type === 'group' ? at : at?.slice(0, -1) || [], part = { ...edit.NEW[type], ...(type !== 'glow' && { swatch: this.state.brush || this.state.swatches[0]?.name || '' }), ...more };
      let next = edit.addPart(model, into, part);
      this._change(next, { selected: [[...into, edit.partAt(next, into).parts.length - 1]] });
    },
    duplicate: () => {
      let { model, selected } = this.state;
      if (selected.length !== 1) return;
      this._change(edit.insertAfter(model, selected[0], { ...edit.partAt(model, selected[0]) }), { selected: [[...selected[0].slice(0, -1), selected[0].at(-1) + 1]] });
    },
    removeSelected: () => { let { model, selected } = this.state; if (selected.length) this._change(edit.removeParts(model, selected), { selected: [] }); },
    group: () => { let { model, selected } = this.state, g = selected.length && edit.group(model, selected); if (g) this._change(g.model, { selected: [g.path] }); else if (selected.length) this.state.error = 'Only parts beside each other on the list can be grouped.'; },
    ungroup: () => { let { model, selected } = this.state, u = selected.length === 1 && edit.ungroup(model, selected[0]); if (u) this._change(u.model, { selected: u.paths }); },
    shift: by => { let { model, selected } = this.state; if (selected.length !== 1) return; let s = edit.shiftPart(model, selected[0], by); this._change(s.model, { selected: [s.path] }); },
    renamePart: (path, name) => this._change(edit.changePart(this.state.model, path, ({ name: _, ...p }) => (name.trim() ? { name: name.trim().slice(0, 60), ...p } : p))),
    toggle: (path, key) => this._change(edit.changePart(this.state.model, path, ({ [key]: was, ...p }) => (was ? p : { ...p, [key]: true }))),

    setMode: mode => { this.state.mode = mode; this._dirty = true; },
    toggleSnap: () => { this.state.snap = this.state.snap === 1 ? 0.1 : 1; this._refresh(); },
    nudge: by => this._set(p => ({ ...p, at: (p.at || [0, 0, 0]).map((n, i) => round(n + by[i])) }), { group: 'nudge' }),

    // One number of what's selected. path is where it is in the part, or in the model if nothing is selected.
    setField: ({ path, value }) => {
      let n = String(value).trim() === '' ? NaN : Number(value), { model, selected } = this.state;
      if (!Number.isFinite(n)) return this._refresh();
      if (path[1] === 'range') { let { range } = this.state.part().joint; return this.actions.setJoint({ range: (range || [path[2] ? -90 : n, path[2] ? n : 90]).with(path[2], n) }); }
      if (path[0] === 'point') return this._setPoint(this.state.points.places[this.state.point].with(path[1], n));
      if (path[0] === 'section') { this.state.section = clamp(Math.round(n) - 1, 0, this.state.part().sections.length - 1); this._fit = null; return this._refresh(); }
      if (path[0] === 'howMany') { // more go after the section that shows, and fewer take that one away
        let { section } = this.state, more = Math.round(n) - this.state.part().sections.length;
        return this._set(p => { for (let i = 0; i < Math.min(60, Math.abs(more)); i++) if (more > 0 && p.sections.length < 60) p = edit.addSection(p, section); else if (more < 0 && p.sections.length > 2) p = edit.removeSection(p, Math.min(section, p.sections.length - 1)); return p; });
      }
      let next = p => { let whole = { at: [0, 0, 0], rotate: [0, 0, 0], shift: [0, 0], blink: [1, 0, 0.5] }[path[0]]; if (path[0] === 'blink' && path[1] === 0 && n <= 0) { let { blink, ...rest } = p; return rest; } return put(whole ? { ...p, [path[0]]: p[path[0]] || whole } : p, path, ['sides', 'ring'].includes(path.at(-1)) || (path[2] === 'row' && path[3] === 0) ? Math.round(n) : n); };
      try {
        let changed = selected.length ? edit.changePart(model, selected[0], next) : next(model);
        cleanModel(changed);
        this._change(changed);
      } catch (err) {
        this.state.error = `${err.message}.`;
        this._refresh();
      }
    },
    // What a group does by itself: see joint in helpers/model.js. values: some of what it has. null takes one away
    setJoint: values => {
      let { selected, model } = this.state, next = p => ({ ...p, joint: Object.fromEntries(Object.entries({ name: p.name || 'Joint', axis: 'z', speed: 60, ...p.joint, ...values }).filter(([, v]) => v !== null && v !== '')) });
      try { let changed = edit.changePart(model, selected[0], next); cleanModel(changed); this._change(changed); } catch (err) { this.state.error = `${err.message}.`; this._refresh(); }
    },
    removeJoint: () => { this._set(({ joint, ...p }) => p); },
    setPose: (name, value) => { this.state.pose = { ...this.state.pose, [name]: Number(value) || 0 }; this._refresh(); },
    resetPose: () => { this.state.pose = {}; this._refresh(); },
    mountJoint: (el, j) => { Object.assign(el, { min: j.least, max: j.most, value: j.value }); },
    setColor: color => this._set(p => ({ ...p, color })),
    // The state that a part is only there in, or '' for all
    setWhen: when => { when = String(when).trim().slice(0, 60); this._set(({ when: _, ...p }) => (when ? { ...p, when } : p)); this.state.shown = when || this.state.shown; this._refresh(); },
    // Whether all else is gone in that state, as with wreckage
    toggleAlone: () => this._set(({ alone, ...p }) => (alone ? p : { ...p, alone: 1 })),
    showState: state => { this.state.shown = state; this._refresh(); },
    setAxis: axis => this._set(p => ({ ...p, axis })),
    toggleClosed: () => this._set(({ closed, ...p }) => (closed ? p : { ...p, closed: true })),
    turnPart: axis => this._set(p => ({ ...p, rotate: (p.rotate || [0, 0, 0]).map((n, i) => (AXES[i] === axis ? (n + 90) % 360 : n)) })),

    addRepeat: kind => {
      let part = this.state.part();
      if (!part) return;
      let [from, to] = edit.boundsOf(part), wide = Math.ceil(to[0] - from[0]) + 2, repeat = { row: { row: [2, [wide, 0, 0]] }, ring: { ring: 6, radius: wide }, x: { mirror: 'x' }, y: { mirror: 'y' }, z: { mirror: 'z' } }[kind];
      this._set(p => ({ ...p, repeat: [...(p.repeat || []), repeat] }));
    },
    removeRepeat: i => this._set(({ repeat, ...p }) => { let left = repeat.toSpliced(i, 1); return left.length ? { ...p, repeat: left } : p; }),

    setPlane: plane => { this.state.plane = plane; this._refresh(); },
    addPoint: (after = this.state.point, place) => {
      let { points, plane } = this.state;
      if (!points || points.fixed) return;
      let a = points.places[after], b = points.places[(after + 1) % points.places.length] || a, last = !points.closed && after === points.places.length - 1;
      let next = last ? a.map((n, i) => (i === points.x ? n + 8 : n)) : a.map((n, i) => this._snap((n + b[i]) / 2));
      if (place) next = next.with(points.x, place[0]).with(points.y, place[1]);
      this._set(p => edit.addPointTo(p, { after, place: next, section: this.state.section }));
      this.state.point = after + 1;
      this._refresh();
    },
    removePoint: () => { let { points, point } = this.state; if (points && !points.fixed && points.places.length > points.least) this._set(p => edit.removePointFrom(p, point)); },

    // Paints what's selected, or whatever gets clicked from now on. '' stops.
    pickBrush: name => {
      this.state.brush = this.state.brush === name ? '' : name;
      if (name && this.state.selected.length) { this.actions.paint(this.state.selected, name); this.state.brush = ''; }
      this._dirty = true;
    },
    toggleFace: () => { this.state.onlyFace = !this.state.onlyFace; },
    // path: of a part, or several. A group's parts all get it. face: of a box or beam, like 'z+', or a piece of a skin, like '2.5', for only that one
    paint: (paths, swatch, face) => {
      let all = p => { if (p.type === 'glow') return p; if (p.type === 'group') return { ...p, parts: p.parts.map(all) }; if (face && ['box', 'beam', 'skin'].includes(p.type)) return { ...p, faces: { ...p.faces, [face]: swatch } }; let { faces, ...rest } = p; return { ...rest, swatch }; };
      this._change((Array.isArray(paths[0]) ? paths : [paths]).reduce((m, path) => edit.changePart(m, path, all), this.state.model));
    },
    quarter: () => this._set(p => ({ ...p, quarter: ((p.quarter || 0) + 1) % 4 })),
    removeSwatch: async (name, sure) => {
      if (!(sure || confirm(`Delete the swatch "${name}"? Parts painted with it turn gray, or get the project's if it has one.`))) return;
      await deleteSwatch(name);
      await this._readSwatches();
      this._refresh();
    },

    turnBy: by => { this._yawTo += by; this.state.turn = ((this._yawTo % 4) + 4) % 4; this._placing(); this._dirty = true; },
    zoomBy: by => { this.state.zoom = clamp(this.state.zoom + by, 1, 8); this._dirty = true; },
    setOpacity: n => { this.state.opacity = clamp(Number(n) || 0, 0, 1); this._dirty = true; },
    toggleGuide: () => { this.state.guide = !this.state.guide; this._dirty = true; },
    togglePerson: () => { this.state.person = !this.state.person; this._dirty = true; },
    undo: () => this._back(this._undo, this._redo),
    redo: () => this._back(this._redo, this._undo),

    // A painting to work from, for the side that shows now
    addPicture: async file => {
      file ||= await this._pickFile('image/*');
      if (!file) return;
      let img = await createImageBitmap(file), h = this.state.model.size[2] * 1.2247 + (this.state.model.size[0] + this.state.model.size[1]) / 2, w = (h * img.width) / img.height;
      await this._keepPictures({ ...this.state.pictures, [this.state.turn]: { blob: file, x: round(-w / 2), y: round((this.state.model.size[0] + this.state.model.size[1]) / 4 - h), w: round(w), h: round(h) } });
    },
    placePicture: async at => {
      let now = this.state.picture(), next = { ...now, ...at };
      if (now && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(next[k])) && next.w >= 1 && next.h >= 1) await this._keepPictures({ ...this.state.pictures, [this.state.turn]: next });
    },
    removePicture: async () => { let { [this.state.turn]: gone, ...rest } = this.state.pictures; await this._keepPictures(rest); },

    // Cutting swatches from a picture: the painting that shows, or a file
    startCutting: async file => {
      if (file === 'picture') file = this.state.picture()?.blob;
      else file ||= await this._pickFile('image/*');
      if (!file) return;
      let img = await createImageBitmap(file), size = Math.min(img.width, img.height);
      this._cutFrom = img;
      this.state.cutting = { url: URL.createObjectURL(file), w: img.width, h: img.height, names: this._missing().join('\n'), across: 1, down: 1, even: true, tile: true, glow: false, at: { x: 0, y: 0, w: size, h: size }, results: [] };
      this._cut();
    },
    changeCutting: change => { Object.assign(this.state.cutting, change); this._cut(); },
    // Marks an area by dragging. Alone it's a square; for a sheet of several, any shape.
    mountCutting: el => {
      el.onpointerdown = ev => {
        ev.preventDefault();
        let box = el.getBoundingClientRect(), { w, h, across, down } = this.state.cutting, k = w / box.width, x = (ev.clientX - box.left) * k, y = (ev.clientY - box.top) * k;
        this._follow(ev, (dx, dy) => {
          let [aw, ah] = [Math.abs(dx * k), Math.abs(dy * k)];
          if (across * down === 1) aw = ah = Math.min(Math.max(aw, ah), dx < 0 ? x : w - x, dy < 0 ? y : h - y);
          if (aw >= 4 && ah >= 4) this.actions.changeCutting({ at: { x: Math.round(clamp(dx < 0 ? x - aw : x, 0, w - 4)), y: Math.round(clamp(dy < 0 ? y - ah : y, 0, h - 4)), w: Math.round(Math.min(aw, w)), h: Math.round(Math.min(ah, h)) } });
        });
      };
    },
    mountCuttingArea: el => { this._cutArea = el; this._cut(); },
    stopCutting: () => { URL.revokeObjectURL(this.state.cutting?.url); this.state.cutting = this._cutFrom = null; },
    saveCutting: async () => {
      let list = this.state.cutting.results.filter(r => r.name);
      if (!list.length) return void (this.state.error = 'Give the swatch a name first.');
      for (let r of list) await saveSwatch(r.name, r.pixels);
      this.actions.stopCutting();
      await this._readSwatches();
      this._refresh();
    },
    copyPrompt: async () => {
      let names = this._missing();
      this.state.prompt = edit.swatchPrompt(names.length ? names : this.state.swatches.map(s => s.name));
      await navigator.clipboard?.writeText(this.state.prompt).catch(() => {});
    },
    closePrompt: () => { this.state.prompt = ''; },

    exportModel: () => this._give(new Blob([JSON.stringify(this.state.model, null, 1)], { type: 'application/json' }), `${this.state.id}.json`),
    importModel: async file => {
      file ||= await this._pickFile('.json,application/json');
      if (!file) return;
      try {
        let model = cleanModel(JSON.parse(await file.text()));
        await this._make({ ...model, pictures: {}, model });
      } catch (err) {
        this.state.error = `That can't be imported: ${err instanceof SyntaxError ? "it isn't a model" : err.message}.`;
      }
    },
  };

  // A new model: { name, size, pictures, model: what's in it already }
  async _make({ name, size, pictures = {}, model }) {
    let id = await newModelId(name);
    model = cleanModel(model || { name, size, parts: [] });
    await saveModel(id, model);
    await savePictures(id, pictures);
    this.state.models = await listModels();
    await this._open(id, model);
    return id;
  }

  _back(from, to) {
    let was = from.pop();
    if (!was) return null;
    to.push({ model: this.state.model, selected: this.state.selected, by: was.by });
    Object.assign(this.state, { model: was.model, selected: was.selected });
    this._group = null;
    this._save();
    this._refresh();
    return was.by;
  }

  _cut() {
    let { cutting: c } = this.state, names = c.names.split('\n').map(n => n.trim().slice(0, 60)), across = clamp(Math.round(c.across) || 1, 1, 12), down = clamp(Math.round(c.down) || 1, 1, 12), w = c.at.w / across, h = c.at.h / down;
    c.results = Array.from({ length: across * down }, (_, i) => {
      let canvas = Object.assign(document.createElement('canvas'), { width: SWATCH, height: SWATCH }), ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this._cutFrom, c.at.x + (i % across) * w, c.at.y + Math.floor(i / across) * h, w, h, 0, 0, SWATCH, SWATCH);
      let pixels = edit.toSwatch(ctx.getImageData(0, 0, SWATCH, SWATCH).data, SWATCH, c);
      ctx.putImageData(new ImageData(pixels, SWATCH), 0, 0);
      if (c.glow) for (let j = 3; j < pixels.length; j += 4) pixels[j] = 0; // it shines by itself (see loadSwatches)
      return { name: names[i] || '', pixels: new Uint8Array(pixels), url: canvas.toDataURL() };
    });
    let box = { left: c.at.x / c.w, top: c.at.y / c.h, width: c.at.w / c.w, height: c.at.h / c.h };
    if (this._cutArea) for (let [k, n] of Object.entries(box)) this._cutArea.style[k] = `${n * 100}%`;
  }
}
