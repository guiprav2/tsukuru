// Makes 3D models (helpers/model.js) by hand. Everything the page does is an action here, and helpers/model_harness.js offers
// the same to outside programs.
import { slug } from '../helpers/tips.js';
import { startBridge, stopBridge } from '../helpers/bridge.js';
import { DIRS, loadCharacter } from '../helpers/characters.js';
import { Beats, cleanEffect, cleanStep } from '../helpers/footsteps.js';
import { effectNames, footstepNames, hearEffect, hearFootstep, readyEffects } from '../helpers/footstep_edit.js';
import { RISE, animationOf, cleanModel, firstOf, frameOf, inAnimation, inState, effectsOf, isPainting, jointsOf, posed, statesOf, stepsOf, sliderOf, bare, insideOf, looksOf, variablesOf } from '../helpers/model.js';
import * as vars from '../helpers/variables.js';
import * as body from '../helpers/mannequin.js';
import * as edit from '../helpers/model_edit.js';
import { modelHarness } from '../helpers/model_harness.js';
import { SWATCH, deleteModel, deleteSwatch, listBodies, listModels, loadModel, newModelId, loadPictures, loadSwatches, savePainting, saveModel, savePictures, saveSwatch, hasInside, loadInside, modelIdOf, modelPath, touchModels } from '../helpers/models.js';
import * as sheets from '../helpers/model_sheet.js';
import { BEAT } from '../helpers/ambience.js';
import { hearFiles } from '../helpers/projects.js';
import { guard } from '../helpers/license.js';
import { goTo, isFront, listenToShell, paneFile, paneFolder, sayOpen } from '../helpers/pane.js';
import { dump, load } from '../helpers/yaml.js';
import { Space, spaceIn } from '../helpers/space.js';
import { viewOf } from '../helpers/view.js';

let TILE = 48, AXES = ['x', 'y', 'z'], COLORS = { x: '#ef4444', y: '#22c55e', z: '#3b82f6' };
let clamp = (n, a, b) => Math.max(a, Math.min(b, n)), round = n => Math.round(n * 100) / 100;
let put = (x, [key, ...rest], value) => { let out = Array.isArray(x) ? [...x] : { ...x }; out[key] = rest.length ? put(x?.[key] ?? (typeof rest[0] === 'number' ? [] : {}), rest, value) : value; return out; };
// Has what the page already shows take over new values, and so keep its objects, or whoever drags a slider would lose it
let settle = (was, now) => {
  if (Array.isArray(now) ? !Array.isArray(was) || was.length !== now.length : !now || !was || typeof now !== 'object' || typeof was !== 'object' || Array.isArray(was)) return now;
  if (!Array.isArray(now)) for (let k of Object.keys(was)) if (!(k in now)) delete was[k];
  for (let k of Object.keys(now)) was[k] = settle(was[k], now[k]);
  return was;
};
let isTyping = ev => ev.target.closest?.('input, textarea, select');

export default class ModelEditor {
  state = {
    models: [], // { id, own, project }
    who: null, // for the page, all about the model's body and clothes, or null while it has none: see _about
    tab: 'body', // what of that shows: 'body', 'clothes' or 'moves'
    coat: 0, // which area of cloth of it is chosen
    patterns: ['', ...Object.keys(body.PATTERNS)].map(id => ({ id, name: id || 'My own, from the body' })),
    editing: null, // the thing to wear that new parts belong to: { slot, name }
    making: null, // while a new one is being made: { slot, name, covers: [{ slot, on }], loose }
    outfit: '', // the name for the next one that's kept
    lending: null, // while one is being taken from another character: { id, list: [{ id, name }], items: [{ slot, name }], slots: [{ name }], slot: '' for all, shown: those of items there }
    bodyParts: Object.entries(body.BONE_NAMES).map(([id, name]) => ({ id, name })), bodyJoints: body.JOINTS, bodySlots: body.SLOTS.map(name => ({ name })),
    joint: 'left_upper_arm', // what the pose's sliders turn
    id: '', // the open one's
    model: null,
    selected: [], // paths, see helpers/model_edit.js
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
    playing: '', // the name of the animation that plays, if one does
    footsteps: [], // the names that there are sounds for
    effects: [], // the same for sound effects
    ownSteps: false, // whether the model's own footsteps come before the ground's, for the page
    animations: [], // for the page: { index, name, fps, first: whether it plays first in the asset library, frames: [{ at, state, footstep, effect, hold, gone: whether the model has no such state }] }
    values: {}, // of its variables, as it shows now: { [name]: value } (helpers/variables.js). Those that aren't there are as usual
    variables: [], // for the page: { name, was, list: [{ of: the variable's name, name, was, on, usual, only }] }. was: the name that it has, while another is typed into `name`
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
    sheet: null, // while the model's sides show on one sheet, to be painted: { url, painting: its name once there's one, count, prompt, picked, name, area: { x, y, w, h } in px }
    setup: { name: '', w: 48, d: 48, h: 48 },
    name: '', partName: '', placing: { x: 0, y: 0, w: 0, h: 0 }, // what's in the fields for those
    canUndo: 0,
    canRedo: 0,
    saving: false,
    error: '',
    label: part => part.name || (part.type === 'model' ? part.model + (part.parts?.length ? '' : ' (missing)') : edit.LABELS[part.type]),
    choosing: null, // while a model to put in is being picked: { find, list }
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
    let wrong = body.isPerson(model) && body.wrongBody(model);
    if (wrong && this._byHarness) throw new Error(wrong);
    if (wrong) return this.state.error = `${wrong}.`, this._refresh();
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

  // Gives the model these animations, and says whether they were right. The parts stay the same objects.
  _animate(list) {
    let { model } = this.state, { animations: _, parts, ...rest } = model;
    try {
      let { animations } = cleanModel({ ...model, animations: list });
      this._change({ ...rest, ...(animations && { animations }), parts });
      return true;
    } catch (err) {
      this.state.error = `${err.message}.`;
      this._refresh();
      return false;
    }
  }

  // Changes its variables, and says whether that was right
  _vary(fn) {
    try {
      let next = fn(this.state.model), { variables } = cleanModel({ ...next, parts: [] }), { variables: _, parts, ...rest } = next;
      this._change({ ...rest, ...(variables && { variables }), parts });
      return true;
    } catch (err) { this.state.error = `${err.message}.`; this._refresh(); return false; }
  }
  // Has the variables show a part, if it isn't there with those that show now
  _showWith(path) {
    let { model } = this.state, now = vars.valuesOf(model, this.state.values);
    for (let i = 1; i <= path.length; i++) for (let [name, list] of Object.entries(edit.partAt(model, path.slice(0, i)).if || {})) if (name in now && !list.includes(now[name])) now[name] = list[0];
    this.state.values = now;
  }

  // Something changed in another tab. If it's the open model, this one takes it over, or it would undo that when it saves.
  async _elsewhere(files) {
    if (!touchModels(files)) return;
    if (files.some(p => !modelIdOf(p))) await this._readSwatches();
    this.state.models = await listModels();
    let { id, saving } = this.state;
    if (id && files.includes(modelPath(id)) && !saving) {
      let model = await loadModel(id).then(body.asMade, () => null);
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
    if (!animationOf(model, state.playing)) state.playing = '';
    let now = vars.valuesOf(model, state.values), usual = vars.valuesOf(model);
    state.variables = settle(state.variables, (model.variables || []).map(({ name, values }) => ({ name, was: name, list: values.map(x => ({ of: name, name: x, was: x, on: now[name] === x, usual: usual[name] === x, only: values.length < 2 })) })));
    // As with the fields below, whatever stays the same keeps its object
    state.ownSteps = !!model.ownSteps;
    let first = firstOf(model);
    state.animations = (model.animations || []).map((a, index) => {
      let { name, fps, states: list, footsteps = [], effects = [], holds = [] } = a;
      let was = state.animations[index], frames = list.map((s, at) => ({ at, state: s, footstep: footsteps[at] || '', effect: effects[at] || '', hold: holds[at] || '', gone: !states.includes(s) }));
      return Object.assign(was || {}, { index, name, fps, first: a === first, frames: was && JSON.stringify(was.frames) === JSON.stringify(frames) ? was.frames : frames });
    });
    state.canUndo = this._undo.length;
    state.name = model.name;
    state.partName = state.part()?.name || '';
    this._placing();
    state.canRedo = this._redo.length;
    state.selected = state.selected.filter(p => edit.partAt(model, p));
    state.rows = edit.rowsOf(model.parts, p => !this._closed.has(p.name || '')).filter(r => !body.isPerson(model) || body.isWorn(model, r.path)).map(r => ({ ...r, open: !this._closed.has(r.part.name || '') }));
    let part = state.part(), points = edit.pointsOf(part, this.state.section);
    if (points?.section !== undefined) state.section = points.section;
    let [x, y] = part?.type === 'turned' || part?.type === 'cut' ? [0, 1] : { top: [0, 1], front: [0, 2], side: [1, 2] }[state.plane];
    state.points = points && { ...points, x, y };
    state.point = clamp(state.point, 0, Math.max(0, (points?.places.length || 1) - 1));
    // What stays keeps its object, and so its inputs on the page, or whoever is typing would lose their place.
    let keyOf = s => JSON.stringify([s.title.replace(/\d+/g, ''), s.repeat, s.fields.map(f => f.path)]), were = new Map(state.sections.map(s => [keyOf(s), s]));
    state.sections = this._sectionsOf(part, points).map(s => {
      s.key = slug(s.title.replace(/\d+/g, '')), s.fields.forEach(f => (f.key = `${s.key}--${slug(f.label)}`)); // for the semantic classes
      let was = were.get(keyOf(s));
      if (!was) return s;
      s.fields.forEach((f, i) => Object.assign(was.fields[i], f));
      return Object.assign(was, s, { fields: was.fields });
    });
    state.who = settle(state.who, this._about());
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
    if (part.type === 'tube') list.push({ title: 'Shape', fields: [field('End', ['taper'], part.taper ?? 1, { step: 0.1 }), field('Uneven', ['uneven'], part.uneven ?? 0, { step: 0.02 })] });
    if (part.type === 'card') list.push({ title: 'Cutout', fields: [field('Wide', ['size', 0], part.size[0]), field('High', ['size', 1], part.size[1]), field('How many', ['count'], part.count ?? 3, { step: 1 }), field('Sways', ['sway'], part.sway ?? 0, { step: 1 }), field('Hangs', ['hang'], part.hang ?? 0, { step: 1 }), field('Lies flat', ['lying'], part.lying ?? 0, { step: 1 })] });
    if (part.type === 'arc') list.push({ title: 'Arc', fields: [field('Radius', ['radius'], part.radius), field('Wide', ['wide'], part.wide), field('Rises', ['rise'], part.rise ?? 0), field('From', ['from'], part.from ?? -90, { step: 5 }), field('To', ['to'], part.to ?? 90, { step: 5 })] });
    if (['card', 'arc'].includes(part.type)) list.push({ title: 'As light', fields: [field('Adds light', ['add'], part.add ?? 0, { step: 1 }), field('Strength', ['bright'], part.bright ?? 1, { step: 0.1 })] });
    if (part.type === 'turned') list.push({ title: 'Around', axis: true, fields: [field('Sides', ['sides'], part.sides ?? 20, { step: 1 }), field('Uneven', ['uneven'], part.uneven ?? 0, { step: 0.02 })] });
    if (part.type === 'cut') list.push({ title: 'Through', axis: true, fields: [field('Thick', ['thick'], part.thick)] });
    if (part.type === 'skin') list.push({ title: `Section ${points.section + 1} of ${part.sections.length}`, fields: [field('Which', ['section'], points.section + 1, { step: 1 }), field('How many', ['howMany'], part.sections.length, { step: 1 }), field('Crease', ['crease'], part.crease ?? 35, { step: 5 }), field('Open', ['open'], part.open ?? 0, { step: 1 })] });
    if (part.type === 'model') { let looks = looksOf(part.model); list.push({ title: 'Model', inner: part.model, vars: this._innerVariables(part), looks: looks.length > 1 ? looks.map(name => ({ name, on: name === (looks.includes(part.state) ? part.state : looks[0]) })) : null, fields: [field('Size', ['size'], part.size ?? 1, { step: 0.1 })] }); }
    if (part.type === 'glow') list.push({ title: 'Light', color: part.color || '#ffd98a', fields: [field('Radius', ['radius'], part.radius), field('Height', ['height'], part.height ?? part.radius), field('Strength', ['strength'], part.strength ?? 0.6, { step: 0.05 }), field('Flames', ['flames'], part.flames ?? 0, { step: 0.1 }), field('Smoke', ['smoke'], part.smoke ?? 0, { step: 0.1 }), field('Flicker', ['flicker'], part.flicker ?? 0, { step: 0.05 }), field('Lies flat', ['lying'], part.lying ?? 0, { step: 1 }), field('Falls', ['beam'], part.beam ?? 0, { step: 1 })] });
    if (points) list.push({ title: `Point ${point + 1} of ${points.places.length}`, drawn: true, fields: points.names.map((n, i) => field(n, ['point', i], points.places[point][i])) });
    (part.repeat || []).forEach((r, i) => {
      if (r.row) list.push({ title: 'Row', repeat: i, fields: [field('Copies', ['repeat', i, 'row', 0], r.row[0], { step: 1 }), ...AXES.map((n, j) => field(n, ['repeat', i, 'row', 1, j], r.row[1][j]))] });
      else if (r.ring) list.push({ title: 'Ring', repeat: i, fields: [field('Copies', ['repeat', i, 'ring'], r.ring, { step: 1 }), field('Radius', ['repeat', i, 'radius'], r.radius || 0)] });
      else if (r.scatter) list.push({ title: 'Scattered', repeat: i, scatter: r.ball || 0, fields: [field('Copies', ['repeat', i, 'scatter'], r.scatter, { step: 1 }), ...['Width', 'Depth', 'Height'].map((n, j) => field(n, ['repeat', i, 'size', j], r.size[j])), field('Smallest', ['repeat', i, 'scale', 0], (r.scale || [0.8, 1.2])[0], { step: 0.1 }), field('Largest', ['repeat', i, 'scale', 1], (r.scale || [0.8, 1.2])[1], { step: 0.1 }), field('Turn, °', ['repeat', i, 'turn'], r.turn ?? 360, { step: 15 }), field('Tilt, °', ['repeat', i, 'tilt'], r.tilt ?? 0, { step: 5 }), field('Lean out', ['repeat', i, 'lean'], r.lean ?? 0, { step: 0.1 }), field('Apart', ['repeat', i, 'apart'], r.apart ?? 0)] });
      else list.push({ title: `Mirrored across ${r.mirror}`, repeat: i, fields: [] });
    });
    list.push({ title: 'Blinks: seconds, from, to', fields: [field('Every', ['blink', 0], part.blink?.[0] ?? 0, { step: 0.1 }), field('From', ['blink', 1], part.blink?.[1] ?? 0, { step: 0.1 }), field('To', ['blink', 2], part.blink?.[2] ?? 0.5, { step: 0.1 })] });
    if (part.joint) {
      let j = part.joint;
      list.push({ title: 'Moves by itself', joint: true, name: j.name, fields: [field('Least', ['joint', 'range', 0], j.range?.[0] ?? '', { step: 5 }), field('Most', ['joint', 'range', 1], j.range?.[1] ?? '', { step: 5 }), field('Speed', ['joint', 'speed'], j.speed ?? 60, { step: 5 }), ...(j.idle === 'sweep' ? [field('Seconds', ['joint', 'every'], j.every ?? 12, { step: 1 })] : [])] });
    } else if (part.type === 'group' && !body.isPerson(model) && !part.repeat?.length && !part.rotate?.some(Boolean) && selected[0].slice(0, -1).every((_, i) => edit.partAt(model, selected[0].slice(0, i + 1)).joint)) list.push({ title: 'Moves by itself', still: true, fields: [] });
    list.push({ title: 'Only in state', states: true, when: part.when || '', alone: !!part.alone, canBeAlone: !!part.when && selected[0].length === 1, fields: [] });
    if (model.variables) list.push({ title: 'Only with', only: model.variables.map(({ name, values }) => ({ name, list: [...new Set([...values, ...(part.if?.[name] || [])])].map(x => ({ of: name, name: x, on: !!part.if?.[name]?.includes(x) })) })), fields: [] });
    if (!['group', 'glow', 'model'].includes(part.type)) list.push({ title: 'Swatch', swatch: true, tinted: !!part.tint, color: part.tint || this._colorsOf(part)?.[part.swatch] || this._usual(part.swatch), fields: [field('Scale', ['scale'], part.scale ?? 1, { step: 0.1 }), field('Right', ['shift', 0], part.shift?.[0] ?? 0), field('Down', ['shift', 1], part.shift?.[1] ?? 0), field('Bright', ['bright'], part.bright ?? 1, { step: 0.1 })] });
    return list;
  }

  // The variables of a model in this one, or null
  _innerVariables({ model: id, values }) { let list = variablesOf(id), now = vars.valuesOf({ variables: list }, values); return list.length ? list.map(v => ({ name: v.name, value: now[v.name], values: v.values })) : null; }

  _usual(swatch) { return this.state.swatches.find(s => s.name === swatch)?.color || '#808080'; }
  _colorsOf({ slot, item }) { let { model } = this.state; return item ? model.wardrobe?.find(w => w.slot === slot && w.name === item)?.colors : model.colors; }
  // The colors of a thing to wear, or of the body itself, for the panel
  _dyes(slot, name) {
    let { model } = this.state, colors = this._colorsOf({ slot, item: name }), rows = body.materialsOf(model, slot, name).map(swatch => ({ swatch, name: swatch.split('/').at(-1), changed: !!colors?.[swatch], color: colors?.[swatch] || this._usual(swatch) }));
    // Friendly Pussy / Pubes rows for anatomy coats; hide the raw blush / faux-fur duplicates
    if (!name) {
      let anatomy = body.anatomyDyes(model).map(d => ({ ...d, color: d.color || this._usual(d.swatch) }));
      if (anatomy.length) rows = [...rows.filter(r => !anatomy.some(a => a.swatch === r.swatch)), ...anatomy];
    }
    return rows;
  }

  // For the character panel: see helpers/mannequin.js
  _about() {
    let { model, shown, joint, editing } = this.state, path = this.state.selected.length === 1 ? this.state.selected[0] : null, part = this.state.part();
    if (!model || !body.isPerson(model)) return null;
    let slots = body.slotsOf(model), pose = model.poses?.find(p => p.name === shown), about = body.JOINTS.find(j => j.id === joint), thing = editing && model.wardrobe?.find(w => w.slot === editing.slot && w.name === editing.name);
    if (editing && (!thing || model.worn?.[editing.slot] !== editing.name)) this.state.editing = thing = null;
    let slider = ([key, name, least, most, usual, choices], now) => ({ key, name, least, most, usual, choices: choices?.map(name => ({ name })) || null, value: now?.[key] ?? usual });
    return {
      dyes: this._dyes(), outfits: (model.outfits || []).map(({ name }) => ({ name })),
      groups: Object.entries(body.PROPORTIONS).map(([title, list]) => ({ title, list: list.map(x => slider(x, model.body)) })),
      slots: slots.map(({ slot, items }) => ({ slot, bare: !model.worn?.[slot], items: items.map(name => ({ slot, name, on: model.worn?.[slot] === name, edited: !!thing && thing.slot === slot && thing.name === name })) })),
      item: thing ? { slot: thing.slot, name: thing.name, dyes: this._dyes(thing.slot, thing.name), hides: slots.map(({ slot }) => ({ slot, how: thing.hides?.[slot] || '' })), shoes: thing.slot === 'Feet' ? [['heel', 'Heel'], ['sole', 'Sole']].map(([key, name]) => ({ key, name, least: 0, most: body.SHOES[key], usual: 0, value: thing[key] || 0 })) : [], coats: (thing.coats || []).map((c, i) => ({ i, name: `${body.BONE_NAMES[c.bone]}${c.only ? `, ${c.only}` : ''}`, on: i === this.state.coat })) } : null,
      coat: thing?.coats?.[this.state.coat] ? this._coat(thing.coats[this.state.coat]) : null,
      gait: body.GAIT.map(x => slider(x, model.gait)), walks: !!model.gait,
      poses: (model.poses || []).map(p => ({ name: p.name, on: p.name === shown })),
      pose: pose ? { name: pose.name, up: pose.up || 0, both: !!about.side, turns: ['Forward', 'Out', 'Twist'].map((name, i) => ({ i, name: i === 1 && !about.side ? 'Sideways' : name, value: pose.turns[joint]?.[i] || 0 })) } : null,
      part: part && { group: part.type === 'group', bone: part.bone || '', slot: part.slot || '', item: part.item || '', only: part.only || '', side: !!body.BONES[body.boneAt(model, path)]?.[1], items: slots.find(s => s.slot === part.slot)?.items.map(name => ({ name })) || [] },
    };
  }
  _thing() { let { model, editing } = this.state; return editing && model.wardrobe?.find(w => w.slot === editing.slot && w.name === editing.name); }
  // One area of cloth, for the panel
  _coat(c) {
    let sided = body.SIDED(c.bone), four = [['Front', 0], [sided ? 'Outside' : 'Sides', 1], ['Back', 2], ...(sided ? [['Inside', 3]] : [])], row = (key, name, value, most = 100) => ({ key, name, least: 0, most, usual: null, value });
    return { bone: c.bone, swatch: c.swatch, only: c.only || '', sided, thick: c.thick, scale: c.scale ?? 1, groups: [
      { title: 'Upper edge', list: [row('top', 'All around', c.top[0]), ...four.map(([name, i]) => row(`top.${i}`, name, c.top[i]))] },
      { title: 'Lower edge', list: [row('bottom', 'All around', c.bottom[0]), ...four.map(([name, i]) => row(`bottom.${i}`, name, c.bottom[i]))] },
      { title: 'Off the middle', list: [row('across.0', 'From', c.across[0]), row('across.1', 'To', c.across[1])] },
    ] };
  }
  // Changes someone with a body. Mistakes are said on the page
  _body(fn, options) {
    try { this._change(fn(this.state.model), options); return true; } catch (err) { this.state.error = `${err.message}.`; this._refresh(); return false; }
  }
  // Where a part is, as it's drawn now
  _frame(path) { let { model, shown, pose } = this.state; return body.isPerson(model) ? body.frameOn(model, path, shown) : frameOf(posed(model, pose), path); }
  // A box around a part. For a part of the body, only around what's on it itself, and shows
  _bounds(path) {
    let { model } = this.state, part = edit.partAt(model, path), shows = body.wears(model);
    return edit.boundsOf(part.bone ? { type: 'group', parts: part.parts.filter(p => !p.bone && shows(p)) } : part);
  }

  _missing() {
    let { model, swatches } = this.state, there = new Set(swatches.map(s => s.name)), out = new Set();
    for (let { part } of model ? edit.rowsOf(model.parts, () => true) : []) for (let name of [part.swatch, ...Object.values(part.faces || {})]) if (name && !there.has(name)) out.add(name);
    for (let w of model?.wardrobe || []) for (let c of w.coats || []) if (c.swatch && !there.has(c.swatch)) out.add(c.swatch);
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

  _load(space, playing = this.state.playing) {
    let { model, values } = this.state, animation = animationOf(model, playing), view = this._view, { width, height } = view.floor, [w, d] = model.size;
    if (!space.still) { let loading = this._swatches.ready([model]); if (loading) loading.then(() => (this._dirty = this._drawn = true)); } // paintings show once they're there
    if (space.view !== view) {
      let flats = Object.assign(document.createElement('canvas'), { width, height }), c = flats.getContext('2d');
      for (let x = 0; x < width; x += TILE) for (let y = 0; y < height; y += TILE) c.fillStyle = (x + y) / TILE % 2 ? '#78736e' : '#807b75', c.fillRect(x, y, TILE, TILE);
      space.load({ view, tile: TILE, flats, rects: [], boxes: [], floorPicture: null, slab: 0 });
    }
    space.shape([{ rect: { x: (width - w) / 2, y: (height - d) / 2, w, h: d, tall: model.size[2] * RISE }, start: 0, model: body.isPerson(model) ? (animation ? inAnimation(vars.withValues(body.dress(model), values), animation) : vars.withValues(body.dressed(model, this.state.shown).model, values)) : posed(animation ? inAnimation(vars.withValues(model, values), animation) : inState(vars.withValues(model, values), this.state.shown || undefined), this.state.pose) }], this._swatches);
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
    // An animation that someone plays starts with its first state, and plays even with less motion
    let { playing } = this.state, exact = animationOf(model, playing)?.holds ? 60 : BEAT, t = playing ? Math.floor(((now - (this._playedAt ??= now)) / 1000) * exact) / exact : // held frames can end at any time
       matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.floor((now / 1000) * BEAT) / BEAT, phase = this._space.view && this._space.phase(t), moved = phase !== this._phase;
    if (playing) { let step = this._beats?.at(stepsOf(model, animationOf(model, playing)), (now - this._playedAt) / 1000); if (step) hearFootstep([step]).catch(console.error); }
    if (playing && isFront('model_editor')) { let effect = this._effectBeats?.at(effectsOf(model, animationOf(model, playing)), (now - this._playedAt) / 1000); if (effect) hearEffect(effect).catch(console.error); }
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
  async _canvas(turn = this.state.turn, painting = false, t = 0, playing = undefined) {
    await this._swatches.ready([this.state.model]);
    let space = Object.assign(new Space(document.createElement('canvas')), { still: true }), { width, height } = this._view, out = Object.assign(document.createElement('canvas'), { width, height });
    try {
      this._load(space, playing);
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
      let part = edit.partAt(model, path), frame = this._frame(path), [from, to] = this._bounds(path);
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
    let box = this._stage.getBoundingClientRect(), [mx, my] = this._middle, person = body.isPerson(model), at = [(ev.clientX - box.left) / zoom - mx, (ev.clientY - box.top) / zoom - my], hit = person ? edit.pick(model, this._yaw, at, this.state.shown, body.dressed(model, this.state.shown).model, vars.valuesOf(model, this.state.values)) : edit.pick(posed(model, this.state.pose), this._yaw, at, this.state.shown, undefined, vars.valuesOf(model, this.state.values));
    if (brush) return void (hit && this.actions.paint(hit.path, brush, this.state.onlyFace ? hit.face : undefined));
    if (!hit) return void (ev.shiftKey || this.actions.select([]));
    // At the level that's selected now, or a part of the model itself
    let now = this.state.selected[0], deep = now && edit.same(now.slice(0, -1), hit.path.slice(0, now.length - 1)) ? Math.min(now.length, hit.path.length) : 1;
    if (person) deep = Math.max(deep, body.pickedAt(model, hit.path)); // not all that hangs on the hips
    let path = hit.path.slice(0, deep);
    if (ev.detail === 2) path = hit.path.slice(0, Math.min(hit.path.length, deep + 1));
    if (ev.shiftKey) return this.actions.select(this.state.isSelected(path) ? this.state.selected.filter(p => !edit.same(p, path)) : [...this.state.selected, path]);
    if (!this.state.isSelected(path)) this.actions.select([path]);
    // Dragging the thing itself moves it over the floor.
    let was = this.state.selected.map(p => [p, edit.partAt(this.state.model, p).at || [0, 0, 0], this._frame(p).parent.way]), moving = false;
    this._follow(ev, (dx, dy) => {
      if (!moving && Math.hypot(dx, dy) < 4) return;
      moving = true;
      let a = (-this._yaw * Math.PI) / 2, [px, py] = [dx / zoom, dy / zoom], u = py + px / 2, v = py - px / 2, floor = [this._snap(Math.cos(a) * u - Math.sin(a) * v), this._snap(Math.sin(a) * u + Math.cos(a) * v), 0];
      this._change(was.reduce((m, [p, at, way]) => { let by = AXES.map((_, i) => { let to = way(AXES.map((_, j) => +(i === j))), long = to.reduce((n, k) => n + k * k, 0) || 1; return to.reduce((n, k, j) => n + k * floor[j], 0) / long; }); return edit.changePart(m, p, x => ({ ...x, at: at.map((n, i) => round(n + by[i])) })); }, this.state.model), { group });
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
    let { names, own, pixels, size, urlOf } = this._swatches, urls = new Map(await Promise.all(names.filter(isPainting).map(async n => [n, await urlOf(n)]))), one = size * size * 4;
    // Their usual colors, for the color pickers
    let colorOf = i => { let sum = [0, 0, 0]; for (let j = i * one; j < (i + 1) * one; j++) if (j % 4 < 3) sum[j % 4] += pixels[j]; return '#' + sum.map(n => Math.round((n * 4) / one).toString(16).padStart(2, '0')).join(''); };
    this.state.swatches = names.map((name, i) => {
      if (urls.has(name)) return { name, url: urls.get(name), color: colorOf(i), own: own.includes(name) };
      let canvas = Object.assign(document.createElement('canvas'), { width: size, height: size }), data = new Uint8ClampedArray(pixels.slice(i * one, (i + 1) * one));
      for (let j = 3; j < one; j += 4) data[j] = 255;
      canvas.getContext('2d').putImageData(new ImageData(data, size), 0, 0);
      return { name, url: canvas.toDataURL(), color: colorOf(i), own: own.includes(name) };
    }).slice(1);
    this._dirty = this._drawn = true;
  }

  async _open(id, model) {
    await this._saveNow();
    model ||= body.asMade(await loadModel(id));
    this._closeSpaceView();
    Object.assign(this, { _undo: [], _redo: [], _group: null, _closed: new Set(), _yaw: 0, _yawTo: 0 });
    Object.assign(this.state, { pose: {}, values: {}, playing: '', id, model, selected: [], editing: null, making: null, lending: null, point: 0, turn: 0, brush: '', error: '', prompt: '', sheet: null });
    let fits = (innerHeight - 110) / this._view.height;
    this.state.zoom = fits < 0.85 ? (fits < 0.4 ? 0.25 : 0.5) : clamp(Math.round(fits), 1, 5);
    await this._showPictures(await loadPictures(id));
    this._refresh();
    sayOpen('model_editor', modelPath(id));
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
    if (this.state.sheet && ev.key === 'Escape') { this.actions.closeSheet(); return d.update(); }
    if (this.state.sheet && ev.key.startsWith('Arrow') && this.state.sheet.picked >= 0) { ev.preventDefault(); let { x, y } = this.state.sheet.area, by = ev.shiftKey ? 10 : 1; this.actions.placeArea({ x: x + ({ ArrowLeft: -by, ArrowRight: by }[ev.key] || 0), y: y + ({ ArrowUp: -by, ArrowDown: by }[ev.key] || 0) }, 'area'); return d.update(); }
    if (this.state.sheet && !(ev.ctrlKey || ev.metaKey)) return;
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
    // A body, and what it wears: helpers/mannequin.js
    showTab: tab => { this.state.tab = tab; },
    startBody: () => this._body(m => body.startBody(m), { selected: [] }),
    mountSlider: (el, s) => { Object.assign(el, { min: s.least, max: s.most, value: s.value }); },
    setBody: (key, value) => this._body(m => body.setBody(m, { [key]: value }), { group: `body.${key}` }),
    resetBody: () => this._body(body.resetBody),
    wear: (slot, name) => { this.state.playing = ''; return this._body(m => body.wear(m, slot, name), { selected: [] }); },
    // The form for a new thing to wear. Its name can stay empty
    openItem: () => { let slots = body.slotsOf(this.state.model).map(s => s.slot); this.state.lending = null, this.state.making = this.state.making ? null : { pattern: '', slot: 'Torso', name: '', loose: 0.8, covers: slots.map(slot => ({ slot, on: slot === 'Torso' })) }; },
    // It starts with a copy of the body there, unless one chose otherwise
    pickSlot: slot => { for (let c of this.state.making.covers) c.on = c.slot === slot; },
    pickPattern: name => { let { making } = this.state, p = body.PATTERNS[name]; making.pattern = name; if (p) making.slot = p.slot, making.loose = p.thick; else making.loose = 0.8, this.actions.pickSlot(making.slot); },
    toggleCover: slot => { let c = this.state.making.covers.find(c => c.slot === slot); c.on = !c.on; },
    makeItem: () => { let { pattern, slot, name, covers, loose } = this.state.making; name = name.trim() || body.freeName((this.state.model.wardrobe || []).map(w => w.name), pattern || slot); if (pattern ? this.actions.addItem({ pattern, slot, name, thick: Number(loose) || 0 }) : this.actions.addItem({ slot, name, covers: covers.filter(c => c.on).map(c => c.slot), loose: Number(loose) || 0 })) this.state.making = null; },
    addItem: about => { let done = this._body(m => body.addItem(m, { swatch: this.state.brush || undefined, ...about }), { selected: [] }); if (done) { let { slot, name } = this.state.model.wardrobe.at(-1); this.state.editing = { slot, name }, this.state.coat = 0, this._refresh(); } return done; },
    // From now on, new parts are a part of it. Again: no more
    editItem: (slot, name) => { let { editing } = this.state, same = editing?.slot === slot && editing.name === name; if (!same && this.state.model.worn?.[slot] !== name) this.actions.wear(slot, name); this.state.editing = same ? null : { slot, name }, this.state.coat = 0; this._refresh(); },
    // color: null for the swatch's own. Without a slot and a name, the body's
    dye: (slot, name, swatch, color) => this._body(m => body.setColor(m, slot, name, swatch, color), { group: `dye.${slot}.${name}.${swatch}` }),
    dyeItem: (swatch, color) => { let { slot, name } = this.state.editing; return this.actions.dye(slot, name, swatch, color); },
    setShoe: (key, value) => { let { slot, name } = this.state.editing; return this._body(m => body.setItem(m, slot, name, { [key]: value }), { group: `shoe.${key}` }); },
    // Its cloth on the body itself: see COAT in helpers/mannequin.js
    pickCoat: i => { this.state.coat = i; this._refresh(); },
    addCoat: () => { let { slot, name } = this.state.editing, was = this._thing()?.coats?.at(-1), picked = this.state.selected.length === 1 && body.boneAt(this.state.model, this.state.selected[0]); if (this._body(m => body.setCoat(m, slot, name, null, { bone: picked || 'torso', swatch: this.state.brush || was?.swatch || '', thick: was?.thick ?? 0.4 }))) this.state.coat = this._thing().coats.length - 1, this._refresh(); },
    removeCoat: () => { let { slot, name } = this.state.editing, { coat } = this.state; if (this._body(m => body.setCoat(m, slot, name, coat, null))) this.state.coat = Math.max(0, coat - 1), this._refresh(); },
    // key: bone, swatch, thick, only, or an edge: top and bottom move all of it, top.0 only its front, and so on
    setCoat: (key, value) => {
      let { slot, name } = this.state.editing, { coat } = this.state, c = this._thing()?.coats?.[coat], [edge, i] = key.split('.');
      if (!c) return;
      if (['top', 'bottom', 'across'].includes(edge)) { let by = Number(value) - c[edge][0]; value = c[edge].map((n, j) => (i === undefined ? Math.max(0, Math.min(100, n + by)) : j === Number(i) || (Number(i) === 1 && j === 3 && !body.SIDED(c.bone)) ? Number(value) : n)); }
      return this._body(m => body.setCoat(m, slot, name, coat, { [edge]: value === '' && edge === 'only' ? null : value }), { group: `coat.${coat}.${key}` });
    },
    renameItem: (slot, name, to) => { if (this._body(m => body.renameItem(m, slot, name, to)) && this.state.model.worn?.[slot] !== name && to.trim()) this.state.editing = { slot, name: to.trim().slice(0, 60) }; this._refresh(); },
    removeItem: (slot, name) => this._body(m => body.removeItem(m, slot, name), { selected: [] }),
    // What else is gone while it's worn: nothing, the body there, all that's worn there
    cycleHides: other => { let { slot, name } = this.state.editing, now = this.state.who.item.hides.find(h => h.slot === other)?.how || ''; this.actions.setHides(slot, name, other, { '': 'body', body: 'all', all: null }[now]); },
    setHides: (slot, name, other, how) => this._body(m => body.setHides(m, slot, name, other, how)),
    // Things from other characters
    openLending: async () => { this.state.making = null; if (this.state.lending) return void (this.state.lending = null); let list = (await listBodies({ wardrobes: true })).filter(b => b.id !== this.state.id); this.state.lending = { id: '', list, items: [], outfits: [], slots: [], slot: '', shown: [] }; if (list.length) await this.actions.pickLender(list[0].id); },
    pickLender: async id => { try { let from = body.asMade(await loadModel(id)); Object.assign(this.state.lending, { id, outfits: (from.outfits || []).map(({ name }) => ({ name })), items: (from.wardrobe || []).map(({ slot, name }) => ({ slot, name })) }), this.state.lending.slots = [...new Set(this.state.lending.items.map(x => x.slot))].map(name => ({ name })), this.actions.pickLent(''); } catch (err) { this.state.error = `${err.message}.`; } },
    bringOutfit: async (id, name) => { let from = body.asMade(await loadModel(id)); return this._body(m => body.bringOutfit(m, from, name), { selected: [] }); },
    wearOutfit: name => { this.state.playing = ''; return this._body(m => body.wearOutfit(m, name), { selected: [] }); },
    saveOutfit: name => { if (this._body(m => body.saveOutfit(m, name?.trim() || body.freeName((m.outfits || []).map(o => o.name), 'Outfit')))) this.state.outfit = ''; },
    removeOutfit: name => this._body(m => body.removeOutfit(m, name)),
    pickLent: slot => { let { lending } = this.state; lending.slot = slot, lending.shown = lending.items.filter(x => !slot || x.slot === slot); },
    bringItem: async (id, slot, name) => { let from = body.asMade(await loadModel(id)); return this._body(m => body.bringItem(m, from, slot, name), { selected: [] }); },

    // Its own poses and its own walk
    setGait: (key, value) => { let fresh = !this.state.model.gait, done = this._body(m => body.makeWalk(m, key ? { [key]: value } : {}), { group: key ? `gait.${key}` : undefined }); if (done && (fresh || !key)) this.state.playing = '', this.actions.play(this.state.model.animations.find(a => a.name.toLowerCase() === 'walking').name); return done; },
    addPose: name => { let made = body.addPose(this.state.model, name, this.state.shown); if (this._body(() => made.model)) this.actions.showState(made.name); return made.name; },
    renamePose: (name, to) => { if (this._body(m => body.renamePose(m, name, to)) && !this.state.states().includes(name)) this.actions.showState(to.trim().slice(0, 60)); },
    removePose: name => this._body(m => body.removePose(m, name)),
    swapSides: name => this._body(m => body.swapSides(m, name)),
    pickJoint: id => { this.state.joint = id; this._refresh(); },
    // values: of one joint, or of several, [forward, out, twist] in degrees
    turnJoint: (i, value) => { let { joint, who, playing } = this.state, now = who.pose.turns.map(t => t.value); if (playing) this.state.playing = ''; return this._body(m => body.setPose(m, who.pose.name, { turns: { [joint]: now.with(i, clamp(Math.round(Number(value)) || 0, -180, 180)) } }), { group: `turn.${joint}.${i}` }); },
    liftPose: value => { this.state.playing = ''; return this._body(m => body.setPose(m, this.state.who.pose.name, { up: clamp(Number(value) || 0, -200, 200) }), { group: 'lift' }); },

    // Which part of the body a group is, and where on it something is worn. '' for none
    setBone: bone => this._set(({ bone: _, ...p }) => (bone ? { ...p, bone } : p)),
    setSlot: slot => { slot = String(slot).trim().slice(0, 60); this._set(({ slot: _, item, ...p }) => (slot ? { ...p, slot } : p)); },
    setItem: item => this._set(({ item: _, ...p }) => (item ? { ...p, item } : p)),
    setOnly: only => this._set(({ only: _, ...p }) => (only ? { ...p, only } : p)),

    init: async () => {
      let here = (this._here = {});
      if (!(await guard()) || this._here !== here) return; // or it was left meanwhile
      window.addEventListener('keydown', this._keys);
      this._deaf ||= hearFiles(what => what.files && this._elsewhere(what.files).catch(console.error));
      // Swatches and paintings that the bridge or another editor in this tab wrote
      this._deafToPaint ||= hearFiles(({ files = [] }) => { if (files.some(p => touchModels([p]) && !modelIdOf(p))) this._readSwatches().then(() => { this._dirty = this._drawn = true; d.update(); }).catch(console.error); }, { own: true });
      startBridge((this._bridge = modelHarness(this)));
      this._shell?.();
      this._begun = null;
      this._shell = listenToShell('model_editor', { open: async file => { await this._begun; await this._goTo(file); }, flush: async () => { await this._saveNow(); if (this.state.model && this.state.saving) throw new Error(this.state.error); } });
      let step = now => { this._loop = requestAnimationFrame(step); this._draw(now); };
      this._loop = requestAnimationFrame(step);
      try {
        [this.state.models] = await (this._begun = Promise.all([listModels(), this._readSwatches(), loadCharacter('siona_iso').then(x => (this._person = x)).catch(console.error)]));
      } catch (err) {
        console.error(err);
        this.state.error = err.message;
      }
    },

    destroy: () => {
      this._here = null;
      window.removeEventListener('keydown', this._keys);
      cancelAnimationFrame(this._loop);
      stopBridge(this._bridge);
      this._deaf?.();
      this._deaf = null;
      this._shell?.(), (this._shell = null);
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
      let { name, w, d: deep, h } = this.state.setup, size = [w, deep, h].map(n => clamp(Math.round(Number(n)) || 48, 1, Infinity));
      await this._make({ name: name.trim() || 'Model', size, pictures: {} });
      this.state.setup.name = '';
    },
    openModel: id => this._open(id).catch(err => { this.state.error = err.message; }),
    closeModel: async () => {
      await this._saveNow();
      Object.assign(this.state, { model: null, id: '', selected: [], models: await listModels() });
      sayOpen('model_editor', '');
    },
    // For one of the project's that was changed, this brings the project's back.
    removeModel: async (id, sure) => {
      let own = this.state.models.find(m => m.id === id);
      if (!own?.own || !(sure || confirm(own.project ? `Undo all changes to "${id}", and go back to the project's?` : `Delete "${id}"? This can't be undone.`))) return;
      await deleteModel(id);
      this.state.models = await listModels();
    },
    // Back to the file that was open before, such as the room that this was opened from
    toRoom: async () => { await this._saveNow(); goTo('room_builder', { back: true }); },
    renameModel: name => name.trim() && this._change({ ...this.state.model, name: name.trim().slice(0, 60) }),

    // Also shows the state that the part is only there in, and values of the variables that it's there with
    select: paths => { Object.assign(this.state, { selected: paths, point: 0, playing: '' }); if (paths.length === 1) { this.state.shown = edit.whenOf(this.state.model, paths[0]) || this.state.shown; this._showWith(paths[0]); let bone = body.boneAt(this.state.model, paths[0]); if (bone && !this.state.joint.endsWith(bone)) this.state.joint = body.JOINTS.find(j => j.bone === bone).id; } if (!this._opGroup) this._group = null; this._refresh(); },
    pickRow: (row, more) => this.actions.select(more ? (this.state.isSelected(row.path) ? this.state.selected.filter(p => !edit.same(p, row.path)) : [...this.state.selected, row.path]) : [row.path]),
    toggleOpen: row => { let name = row.part.name || ''; this._closed.has(name) ? this._closed.delete(name) : this._closed.add(name); this._refresh(); },

    // In the selected group, or beside the selected part
    // Another model as a part of this one. It stays that model: changes to it show here too
    chooseModel: () => { this.state.choosing = this.state.choosing ? null : { find: '', list: [] }; this.actions.findModels(); },
    findModels: () => { let { choosing, models, id } = this.state; if (choosing) { let find = choosing.find.trim().toLowerCase().replace(/[\s-]+/g, '_'); choosing.list = models.filter(m => m.id !== id && m.id.replaceAll('-', '_').includes(find)); } },
    addModel: async id => {
      try {
        await loadModel(id);
        if (hasInside(id, this.state.id)) throw new Error(`"${id}" has this model in it, so it can't go in here`);
        this.state.choosing = null;
        let part = { ...edit.NEW.model, model: id };
        cleanModel({ ...this.state.model, parts: [...this.state.model.parts, part] });
        this.actions.addPart('model', part);
      } catch (err) { this.state.error = `${err.message}.`; }
    },
    setLook: state => this._set(p => ({ ...p, state, parts: insideOf(p.model, state, p.values) })),
    // The values of the variables of a model in this one
    setInner: (name, value) => this._set(({ values, ...p }) => { let now = vars.unusual({ variables: variablesOf(p.model) }, { ...values, [name]: value }); return { ...p, ...(now && { values: now }), parts: insideOf(p.model, p.state, now) }; }),
    addPart: (type, more = {}) => {
      let { model, selected } = this.state, at = selected[0], into = at && edit.partAt(model, at).type === 'group' ? at : at?.slice(0, -1) || [], part = { ...edit.NEW[type], ...(!['glow', 'model'].includes(type) && { swatch: type === 'card' && !isPainting(this.state.brush) ? edit.NEW.card.swatch : this.state.brush || this.state.swatches[0]?.name || '' }), ...(type !== 'card' && isPainting(this.state.brush) && type !== 'model' && { scale: 5 }), ...more };
      if (type === 'model') part.parts = insideOf(part.model, part.state, part.values);
      if (body.isPerson(model)) { // on the torso if nothing is selected, and a part of what's being made
        if (!at) into = body.pathOfBone(model, 'torso') || body.pathOfBone(model, 'hips') || into;
        if (this.state.editing && !into.some((_, i) => edit.partAt(model, into.slice(0, i + 1)).item)) part = { slot: this.state.editing.slot, item: this.state.editing.name, ...part };
      }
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
        return this._set(p => { for (let i = 0; i < Math.abs(more); i++) if (more > 0) p = edit.addSection(p, section); else if (more < 0 && p.sections.length > 2) p = edit.removeSection(p, Math.min(section, p.sections.length - 1)); return p; });
      }
      let next = p => { let whole = { at: [0, 0, 0], rotate: [0, 0, 0], shift: [0, 0], blink: [1, 0, 0.5] }[path[0]]; if (path[0] === 'blink' && path[1] === 0 && n <= 0) { let { blink, ...rest } = p; return rest; } return put(whole ? { ...p, [path[0]]: p[path[0]] || whole } : p, path, ['sides', 'ring', 'scatter'].includes(path.at(-1)) || (path[2] === 'row' && path[3] === 0) ? Math.round(n) : n); };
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
    // Of a light, or in place of the swatch's own: null for that again
    setColor: color => this._set(p => { if (p.type === 'glow') return { ...p, color }; let { tint, ...rest } = p; return color ? { ...rest, tint: color } : rest; }),
    // The state that a part is only there in, or '' for all
    setWhen: when => { when = String(when).trim().slice(0, 60); this._set(({ when: _, ...p }) => (when ? { ...p, when } : p)); this.state.shown = when || this.state.shown, this.state.playing = ''; this._refresh(); },
    // Whether all else is gone in that state, as with wreckage
    toggleAlone: () => this._set(({ alone, ...p }) => (alone ? p : { ...p, alone: 1 })),
    showState: state => { Object.assign(this.state, { shown: state, playing: '' }); this._refresh(); },
    // Variables, such as what's in each hand (helpers/variables.js). showValue only changes what shows here, and setUsual what the model has by itself
    showValue: (name, value) => { this.state.values = { ...this.state.values, [name]: value }; this._refresh(); },
    addVariable: more => this._vary(m => vars.addVariable(m, more)),
    renameVariable: (name, to) => { to = String(to).trim(); if (to && to !== name && this._vary(m => vars.setVariable(m, name, { name: to })) && name in this.state.values) { let { [name]: value, ...rest } = this.state.values; this.state.values = { ...rest, [to]: value }, this._refresh(); } },
    removeVariable: name => this._vary(m => vars.removeVariable(m, name)),
    addValue: (name, value) => { if (this._vary(m => vars.addValue(m, name, value && String(value).trim()))) this.actions.showValue(name, this.state.model.variables.find(v => v.name === name).values.at(-1)); },
    renameValue: (name, from, to) => { to = String(to).trim(); let shown = vars.valuesOf(this.state.model, this.state.values)[name] === from; if (to && to !== from && this._vary(m => vars.renameValue(m, name, from, to)) && shown) this.actions.showValue(name, to); },
    removeValue: (name, value) => this._vary(m => vars.removeValue(m, name, value)),
    setUsual: (name, value) => this._vary(m => vars.setVariable(m, name, { value })),
    // Has the selected parts be there with a value of a variable, or not. With none of one's values, they are with all
    toggleIf: (name, value) => { this._set(p => vars.toggleIf(p, name, value)); if (this.state.selected.length === 1) this._showWith(this.state.selected[0]), this._refresh(); },
    // Animations: lists of states, one after the other (helpers/model.js). index: which one. Plays one, or stops it if it's playing
    play: name => {
      name = name && this.state.playing !== name && animationOf(this.state.model, name) ? name : '';
      let turn = (this._plays = (this._plays || 0) + 1);
      // Its sound effects are read first, or the first ones would come too late
      let begin = () => {
        if (turn !== this._plays || (name && !animationOf(this.state.model, name))) return;
        this.state.playing = name, this._playedAt = undefined, this._beats = new Beats(), this._effectBeats = new Beats(), this._refresh();
      }, sounds = name && animationOf(this.state.model, name).effects;
      return sounds ? Promise.race([readyEffects(sounds), new Promise(done => setTimeout(done, 1500))]).then(begin) : begin();
    },
    addAnimation: (states = [this.state.shown], more) => {
      let list = this.state.model.animations || [], name = 'Animation';
      for (let i = 2; list.some(a => a.name === name); i++) name = `Animation ${i}`;
      this._animate([...list, { name, fps: 6, states: states.filter(Boolean), ...more }]);
    },
    setAnimation: (index, change) => {
      let list = this.state.model.animations, was = list[index].name, plays = this.state.playing === was;
      if (this._animate(list.with(index, { ...list[index], ...change })) && plays) this.state.playing = this.state.model.animations[index].name, this._refresh();
    },
    // Whether its footsteps count before the ground's (`ownSteps` in helpers/model.js)
    setOwnSteps: on => { let { ownSteps, animations, parts, ...rest } = this.state.model; this._change({ ...rest, ...(on && { ownSteps: 1 }), ...(animations && { animations }), parts }); },
    // Which one plays first on its card in the asset library
    setFirst: index => { this._animate(this.state.model.animations.map(({ gallery, ...a }, i) => (i === index ? { ...a, gallery: 1 } : a))); },
    removeAnimation: index => { this._animate(this.state.model.animations.toSpliced(index, 1)); },
    addFrame: (index, state) => { if (state) this.actions.setAnimation(index, { states: [...this.state.model.animations[index].states, state] }); },
    // All states that no animation has yet, in their order
    addUnused: index => { let list = this.state.model.animations, used = new Set(list.flatMap(a => a.states)); this.actions.setAnimation(index, { states: [...list[index].states, ...this.state.states().filter(s => !used.has(s))] }); },
    moveFrame: (index, at, by) => {
      let { states, footsteps = [], effects = [], holds = [] } = this.state.model.animations[index], to = at + by, move = list => list.toSpliced(at, 1).toSpliced(to, 0, list[at]);
      if (to >= 0 && to < states.length) this.actions.setAnimation(index, { states: move(states), footsteps: move(states.map((_, i) => footsteps[i] || '')), effects: move(states.map((_, i) => effects[i] || '')), holds: move(states.map((_, i) => holds[i] || 0)) });
    },
    removeFrame: (index, at) => { let { states, footsteps = [], effects = [], holds = [] } = this.state.model.animations[index]; this.actions.setAnimation(index, { states: states.toSpliced(at, 1), footsteps: footsteps.toSpliced(at, 1), effects: effects.toSpliced(at, 1), holds: states.map((_, i) => holds[i] || 0).toSpliced(at, 1) }); },
    // How many ms longer a frame stays, such as the one in which a blow lands
    setHold: (index, at, ms) => { let { states, holds = [] } = this.state.model.animations[index]; this.actions.setAnimation(index, { holds: states.map((_, i) => (i === at ? Math.min(10000, Math.max(0, Math.round(Number(ms) || 0))) : holds[i] || 0)) }); },
    // What steps in a frame, or '' for no sound (helpers/footsteps.js)
    setFootstep: (index, at, name) => { let { states, footsteps = [] } = this.state.model.animations[index]; this.actions.setAnimation(index, { footsteps: states.map((_, i) => (i === at ? cleanStep(name) : footsteps[i] || '')) }); },
    // The sound effect of a frame, or '' for none, which is heard at once
    setEffect: (index, at, name) => { let { states, effects = [] } = this.state.model.animations[index]; this.actions.setAnimation(index, { effects: states.map((_, i) => (i === at ? cleanEffect(name) : effects[i] || '')) }); hearEffect(name).catch(console.error); },
    listEffects: async () => { let names = await effectNames(); if (names.join() !== this.state.effects.join()) this.state.effects = names; },
    listFootsteps: async () => { let { names } = await footstepNames(); if (names.join() !== this.state.footsteps.join()) this.state.footsteps = names; },
    setAxis: axis => this._set(p => ({ ...p, axis })),
    toggleClosed: () => this._set(({ closed, ...p }) => (closed ? p : { ...p, closed: true })),
    turnPart: axis => this._set(p => ({ ...p, rotate: (p.rotate || [0, 0, 0]).map((n, i) => (AXES[i] === axis ? (n + 90) % 360 : n)) })),

    addRepeat: kind => {
      let part = this.state.part();
      if (!part) return;
      let [from, to] = edit.boundsOf(part), wide = Math.ceil(to[0] - from[0]) + 2, repeat = { row: { row: [2, [wide, 0, 0]] }, ring: { ring: 6, radius: wide }, scatter: { scatter: 8, size: [wide * 3, wide * 3, 0], scale: [0.8, 1.2], turn: 360, tilt: 10, lean: 0, apart: Math.round(wide / 2), seed: 1 }, x: { mirror: 'x' }, y: { mirror: 'y' }, z: { mirror: 'z' } }[kind];
      this._set(p => ({ ...p, repeat: [...(p.repeat || []), repeat] }));
    },
    // What scattered copies cover, 0 for a flat area, 1 for a ball, or 2 for a dome, and another arrangement of them
    setScatter: (i, change) => this._set(p => ({ ...p, repeat: p.repeat.with(i, { ...p.repeat[i], ...change }) })),
    shuffle: i => this.actions.setScatter(i, { seed: 1 + Math.floor(Math.random() * 99999) }),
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
      let all = p => { if (['glow', 'model'].includes(p.type)) return p; if (p.type === 'group') return { ...p, parts: p.parts.map(all) }; if (face && ['box', 'beam', 'skin', 'cut'].includes(p.type)) { let { [face]: gone, ...on } = p.on || {}, { on: _, ...rest } = p; return { ...rest, faces: { ...p.faces, [face]: swatch }, ...(Object.keys(on).length && { on }) }; } let { faces, on, scale, ...rest } = p, big = isPainting(swatch), was = isPainting(p.swatch) || p.type === 'card'; return { ...rest, swatch, ...(big && !was ? p.type !== 'skin' || !p.open ? { scale: 5 } : {} : !big && isPainting(p.swatch) ? {} : scale !== undefined && { scale }) }; }; // paintings are much larger than swatches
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
    zoomBy: by => { let { zoom } = this.state; this.actions.zoomTo(by < 0 && zoom <= 1 ? zoom / 2 : by > 0 && zoom < 1 ? zoom * 2 : zoom + by); },
    zoomTo: zoom => { this.state.zoom = clamp(zoom, 0.25, 8); this._dirty = true; },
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
    // All sides on one sheet, to paint over: a colored one, or the painting that's on the model already
    openSheet: async colored => {
      let { model } = this.state, painting = colored ? '' : sheets.sheetsOf(model)[0] || '', canvas = Object.assign(document.createElement('canvas'), { width: sheets.SHEET.w, height: sheets.SHEET.h }), ctx = canvas.getContext('2d');
      let sides = (this._sides = sheets.layOut(sheets.sidesOf(model)));
      if (!sides.length) return void (this.state.error = 'There are no sides to paint: only boxes, beams, cut shapes and cutouts have them so far.');
      sheets.drawSheet(ctx, sides);
      let blob = await new Promise(done => canvas.toBlob(done)), prompt = sheets.sheetPrompt(model, sides), count = sides.length;
      if (painting) await this._swatches.painting(painting);
      this.actions.closeSheet();
      this._sheetBlob = blob;
      this.state.sheet = { url: painting ? await this._swatches.urlOf(painting) : URL.createObjectURL(blob), painting, count, prompt, picked: -1, name: '', area: { x: 0, y: 0, w: 0, h: 0 } };
      this._drawSheet();
    },
    closeSheet: () => { if (this.state.sheet && !this.state.sheet.painting) URL.revokeObjectURL(this.state.sheet.url); this.state.sheet = null; },
    downloadSheet: () => this._give(this._sheetBlob, `${this.state.id} sheet.png`),
    // The model as it looks, to give along with the sheet
    downloadLook: async () => { let canvas = await this._canvas(); this._give(await new Promise(done => canvas.toBlob(done)), `${this.state.id}.png`); },
    copySheetPrompt: async () => { await navigator.clipboard?.writeText(this.state.sheet.prompt).catch(() => {}); },
    // Puts a painted sheet on the model
    addSheet: async file => {
      file ||= await this._pickFile('image/*');
      if (!file) return;
      let { model, id } = this.state, { w, h } = sheets.SHEET, img = await createImageBitmap(file);
      if (Math.abs(img.width / img.height / (w / h) - 1) > 0.02) return void (this.state.error = `That picture has other proportions than the sheet, which is ${w} by ${h}.`);
      let canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high', ctx.drawImage(img, 0, 0, w, h);
      let data = ctx.getImageData(0, 0, w, h), sides = sheets.layOut(sheets.sidesOf(model)), found = sheets.findAreas(data.data, sides), sum = [0, 0, 0];
      sheets.bleed(data.data, undefined, undefined, sides.filter(s => s.cutout).map(s => s.at)), ctx.putImageData(data, 0, 0);
      for (let i = 0; i < data.data.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += data.data[i + k];
      let color = '#' + sum.map(n => Math.round((n * 4) / data.data.length).toString(16).padStart(2, '0')).join(''), name = sheets.freeSheet(model, `sheets/${id}`.slice(0, 60));
      await savePainting(name, await new Promise(done => canvas.toBlob(done, 'image/webp', 0.95)), color, h / w);
      await this._readSwatches();
      let next = model, share = ([x, y, a, b]) => [x / w, y / h, a / w, b / h].map(n => Math.round(n * 1e5) / 1e5);
      for (let [i, s] of sides.entries()) for (let { path, face } of s.uses) next = edit.changePart(next, path, p => ({ ...p, faces: { ...p.faces, [face]: name }, on: { ...p.on, [face]: share(found[i].at) } }));
      this._change(next, { group: null });
      await this.actions.openSheet();
      return found.map(({ at, found }, i) => ({ name: sides[i].name, asked: sides[i].at, at, found }));
    },
    // Takes the painting off the model again. It stays among the swatches.
    clearSheet: () => {
      let { painting } = this.state.sheet || {}, off = p => { if (p.parts) return { ...p, parts: p.parts.map(off) }; if (!p.on) return p; let { on, faces, ...rest } = p, left = Object.fromEntries(Object.entries(faces || {}).filter(([k, v]) => !(on[k] && v === painting))), still = Object.fromEntries(Object.entries(on).filter(([k]) => left[k])); return { ...rest, ...(Object.keys(left).length && { faces: left }), ...(Object.keys(still).length && { on: still }) }; };
      if (!painting) return;
      this._change({ ...this.state.model, parts: this.state.model.parts.map(off) });
      this.actions.closeSheet();
    },
    pickArea: i => { this.state.sheet.picked = i; this._drawSheet(); },
    // Moves or resizes the picked area, in px of the sheet: what its sides show changes at once
    placeArea: (at, group) => {
      let { sheet } = this.state, { w, h } = sheets.SHEET, area = this._areas()[sheet.picked], next = { ...sheet.area, ...at };
      if (!area || !['x', 'y', 'w', 'h'].every(k => Number.isFinite(next[k]))) return;
      next.w = clamp(next.w, 4, w), next.h = clamp(next.h, 4, h), next.x = clamp(next.x, 0, w - next.w), next.y = clamp(next.y, 0, h - next.h);
      let on = [next.x / w, next.y / h, next.w / w, next.h / h].map(n => Math.round(n * 1e5) / 1e5);
      this._change(area.uses.reduce((m, { path, face }) => edit.changePart(m, path, p => ({ ...p, on: { ...p.on, [face]: on } })), this.state.model), { group });
      this._drawSheet();
    },
    mountSheet: el => {
      this._sheetEl = el;
      el.onpointerdown = ev => {
        let i = ev.target.dataset?.area, corner = ev.target.dataset?.corner, k = sheets.SHEET.w / el.getBoundingClientRect().width;
        ev.preventDefault();
        if (!this.state.sheet?.painting) return;
        if (i === undefined) this.actions.pickArea(-1);
        else {
          this.actions.pickArea(+i);
          let was = { ...this.state.sheet.area }, group = {};
          this._follow(ev, (dx, dy) => { dx = Math.round(dx * k), dy = Math.round(dy * k); this.actions.placeArea(corner === undefined ? { x: was.x + dx, y: was.y + dy } : { x: +corner % 2 ? was.x : Math.min(was.x + dx, was.x + was.w - 4), y: +corner > 1 ? was.y : Math.min(was.y + dy, was.y + was.h - 4), w: was.w + (+corner % 2 ? dx : -dx), h: was.h + (+corner > 1 ? dy : -dy) }, group); });
        }
        d.update();
      };
      this._drawSheet();
    },

    copyPrompt: async () => {
      let names = this._missing();
      this.state.prompt = edit.swatchPrompt(names.length ? names : this.state.swatches.map(s => s.name));
      await navigator.clipboard?.writeText(this.state.prompt).catch(() => {});
    },
    closePrompt: () => { this.state.prompt = ''; },

    exportModel: () => this._give(new Blob([dump(bare(this.state.model))], { type: 'text/yaml' }), `${this.state.id.split('/').at(-1)}.yaml`),
    importModel: async file => {
      file ||= await this._pickFile('.yaml,.yml,.json');
      if (!file) return;
      try {
        let model = cleanModel(await loadInside(load(await file.text())));
        await this._make({ ...model, pictures: {}, model });
      } catch (err) {
        this.state.error = `That can't be imported: ${err.message}.`;
      }
    },
  };

  // To the model in a file, or the list with ''
  async _goTo(file) {
    let id = modelIdOf(file);
    if (id && id !== this.state.id) await this._open(id);
    else if (!id && this.state.model) await this.actions.closeModel();
    d.update();
  }

  // A new model: { name, size, pictures, model: what's in it already }
  async _make({ name, size, pictures = {}, model }) {
    let id = await newModelId(name, paneFolder('models'));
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
    this._drawSheet();
    return was.by;
  }

  _areas() { let { sheet, model } = this.state; return sheet?.painting ? sheets.areasOf(model, sheet.painting) : []; }
  // The frames around the areas of a painted sheet
  _drawSheet() {
    let { sheet } = this.state, el = this._sheetEl, { w, h } = sheets.SHEET;
    if (!sheet) return;
    let areas = this._areas(), now = areas[sheet.picked], frame = a => ({ x: a.at[0] * w, y: a.at[1] * h, w: a.at[2] * w, h: a.at[3] * h });
    if (!now) sheet.picked = -1;
    sheet.name = now?.name || '';
    if (now) for (let [k, n] of Object.entries(frame(now))) sheet.area[k] = Math.round(n);
    if (!el) return;
    el.innerHTML = areas.map((a, i) => { let f = frame(a), on = i === sheet.picked; return `<rect data-area="${i}" x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" fill="#0000" stroke="${on ? '#f59e0b' : '#fff'}" stroke-width="${on ? 5 : 2}" style="cursor: move; pointer-events: all"/>${on ? [0, 1, 2, 3].map(c => `<rect data-area="${i}" data-corner="${c}" x="${f.x + (c % 2 ? f.w : 0) - 11}" y="${f.y + (c > 1 ? f.h : 0) - 11}" width="22" height="22" fill="#f59e0b" stroke="white" stroke-width="3" style="cursor: ${c === 0 || c === 3 ? 'nwse' : 'nesw'}-resize; pointer-events: all"/>`).join('') : ''}`; }).join('');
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
