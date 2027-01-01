// Operations for an outside program, through the bridge: everything a user can do in the model editor (controllers/
// model_editor.js). Each is [help, function(args)]. When you add a feature for users, add its operation here too.
import { editorFileOps } from './files_harness.js';
import { effectNames, effectsHeard, hearEffect } from './footstep_edit.js';
import { dump } from './yaml.js';
import { bare, cleanModel, jointsOf } from './model.js';
import { hasInside, loadModel } from './models.js';
import * as body from './mannequin.js';
import * as edit from './model_edit.js';
import * as tips from './tips.js';
import { setVariable, valuesOf } from './variables.js';

let fail = text => { throw new Error(text); };
let text = (x, what) => (typeof x === 'string' && x.trim() ? x.trim() : fail(`${what} should be some text`));
let flag = (x, what) => (typeof x === 'boolean' ? x : fail(`${what} should be true or false`));
let one = (x, list, what) => (list.includes(x) ? x : fail(`${what} is one of ${list.join(', ')}`));

async function toBase64(blob) {
  let bytes = new Uint8Array(await blob.arrayBuffer()), out = '';
  for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(out);
}

// Returns run(op, args), for the bridge.
export function modelHarness(app) {
  let { state, actions } = app;
  let model = () => state.model || fail('No model is open. See models.list, then model.open or model.new');
  // A part goes by its name, or by its path, such as "0.2" for the third part of the first one, a group.
  let path = x => {
    let list = edit.rowsOf(model().parts, () => true), found = list.filter(r => r.key === String(x));
    if (!found.length) found = list.filter(r => r.part.name === x);
    if (found.length === 1) return found[0].path;
    fail(found.length ? `Several parts are named "${x}": ${found.map(r => r.key).join(', ')}` : `There's no part ${JSON.stringify(x)}. There's: ${list.map(r => `${r.key} ${state.label(r.part)}`).join(', ') || 'none'}`);
  };
  let paths = a => (a.parts ? a.parts.map(path) : a.part !== undefined ? [path(a.part)] : state.selected.length ? state.selected : fail('Say which part, or select some'));
  let choose = a => actions.select(paths(a));
  let about = p => { let part = edit.partAt(state.model, p); return { part: p.join('.'), ...part, ...(part.parts && { parts: part.parts.length }) }; };
  let chosen = () => state.selected.map(about);
  let whole = () => ({ id: state.id, ...model(), parts: edit.rowsOf(model().parts, () => true).map(r => ({ path: r.key, name: r.part.name, type: r.part.type, ...(r.part.hidden && { hidden: true }), ...(r.part.locked && { locked: true }) })) });
  let file = (a, type) => (a.base64 ? new File([Uint8Array.from(atob(a.base64), c => c.charCodeAt(0))], a.name || 'file', { type: a.mime || type }) : fail('Give a file, with --file'));
  let ok = () => { if (state.error) { let { error } = state; state.error = ''; fail(error); } };
  let swatch = x => (state.swatches.some(s => s.name === x) ? x : fail(`There's no swatch "${x}". There's: ${state.swatches.map(s => s.name).join(', ')}`));
  let known = list => (Array.isArray(list) ? list.map(s => one(s, state.states(), 'A state')) : fail('states should be a list'));
  let animation = name => (model().animations || []).findIndex(x => x.name === one(name, (model().animations || []).map(x => x.name), 'animation'));
  let list = (x, what) => (Array.isArray(x) && x.length ? x.map(v => text(v, what)) : fail(`${what} should be a list of names`));
  let variable = name => one(name, (model().variables || []).map(v => v.name), 'variable');
  let travel = (way, { steps = 1 }) => { let by = []; while (by.length < steps) { let who = actions[way](); if (!who) break; by.push(who); } return { [way === 'undo' ? 'undone' : 'redone']: by, canUndo: state.canUndo, canRedo: state.canRedo }; };

  let person = () => body.isPerson(model()) || fail('This model has no body. body.start gives it one'), worn = () => ({ wardrobe: state.model.wardrobe || [], worn: state.model.worn || {}, editing: state.editing });

  let ops = {
    'state.get': ['() the open model, its parts, what is selected, and how it is seen', () => ({ page: 'model editor', ...(state.model ? { model: whole(), selected: chosen(), turn: state.turn, zoom: state.zoom, snap: state.snap, plane: state.plane, point: state.point, pictures: Object.keys(state.pictures).map(Number), missingSwatches: state.missing(), saving: state.saving } : { model: null, models: state.models }), touched: tips.lastTouched() || undefined })],
    'models.list': ['() own: whether it was made or changed on this computer. project: whether it has a file in media/models/', () => state.models],
    'model.new': ['{name, size: [w, d, h]} makes an empty model and opens it. size is the box that it should fit in, in px', async a => {
      Object.assign(state.setup, { name: text(a.name, 'name') }, Object.fromEntries(['w', 'd', 'h'].map((k, i) => [k, a.size?.[i] ?? 48])));
      await actions.create();
      return whole();
    }],
    'body.start': ["() gives the model a body: a group for each part of it (hips, torso, neck, head, upper_arm, forearm, hand, thigh, shin, foot), in each other, to put parts in. Limbs are made once, for the left side (x+), and the right one is their mirror image. To start with a finished one: file.create {path, model: {from: 'mannequins/mannequin_female'}}", () => { model(); actions.startBody(); ok(); return whole(); }],
    'body.get': ['() proportions in %, with their least, most and usual, what it can wear, by slot, what it wears, its walk and its poses', () => { person(); let m = state.model; return { proportions: Object.fromEntries(Object.values(body.PROPORTIONS).flat().map(([k, , least, most, usual, choices]) => [k, { now: m.body?.[k] ?? usual, ...(choices ? { choices } : { least, most }), usual }])), slots: body.slotsOf(m), wardrobe: m.wardrobe || [], worn: m.worn || {}, gait: Object.fromEntries(body.GAIT.map(([k, , least, most, usual]) => [k, { now: m.gait?.[k] ?? usual, least, most, usual }])), poses: m.poses || [] }; }],
    'body.set': ['{[proportion]: %} such as {head: 110, shoulders: 120, breasts: "C", waist: 85, hips: 110, thighs: 115, feet: 95, height: 105}. breasts is a cup size, None or A to F, and breast_shape is Standard, Perky, Round, Teardrop, Heavy, Shallow, Wide-set or Close-set. null is as usual. Clothes change along. body.get has them all', a => { person(); let next = body.setBody(state.model, a); app._change(next); return state.model.body || {}; }],
    'item.patterns': ['() cloth to start with: its slot, how thick it is and its areas (coats)', () => body.PATTERNS],
    'item.list': ['{from} what another character, or a wardrobe such as wardrobes/underwear, has to wear, for item.bring', async a => (body.asMade(await loadModel(one(a.from, state.models.map(m => m.id), 'from'))).wardrobe || []).map(({ slot, name, colors }) => ({ slot, name, colors }))],
    'outfit.list': ['{from?} the outfits of this character, or of another one or a wardrobe', async a => { person(); return (a.from ? body.asMade(await loadModel(one(a.from, state.models.map(m => m.id), 'from'))) : state.model).outfits || []; }],
    'outfit.wear': ['{name, from?} puts on a whole outfit, and takes off what is not in it, but for the face, hair and underwear. from: a wardrobe, such as wardrobes/gyaru, or another character, whose things are copied', async a => { person(); let name = text(a.name, 'name'); if (a.from) await loadModel(one(a.from, state.models.map(m => m.id), 'from')), await actions.bringOutfit(a.from, name); else actions.wearOutfit(name); ok(); return state.model.worn; }],
    'outfit.save': ['{name} keeps what is worn now as an outfit, in place of any of that name', a => { person(); actions.saveOutfit(text(a.name, 'name')); ok(); return state.model.outfits; }],
    'outfit.delete': ['{name} the outfit, not its things', a => { person(); actions.removeOutfit(text(a.name, 'name')); ok(); return state.model.outfits || []; }],
    'item.color': ["{slot?, name?, swatch?, color?} colors all of a thing that has one swatch: '#rrggbb', or null for the swatch's own. The pattern of the swatch stays. Without slot and name, the body's own, such as its skin. Without swatch, it only says which swatches there are. For a single part: part.set {set: {tint}}", a => { person(); let slot = a.name ? text(a.slot, 'slot') : undefined; if (a.swatch) app._change(body.setColor(state.model, slot, a.name, a.swatch, a.color ?? null)); return { swatches: body.materialsOf(state.model, slot, a.name), colors: app._colorsOf({ slot, item: a.name }) || {} }; }],
    'item.set': ['{slot, name, heel?, sole?} for footwear: how many px the heels are higher than the toes, and how thick the sole is. The foot slopes along', a => { person(); app._change(body.setItem(state.model, text(a.slot, 'slot'), text(a.name, 'name'), a)); return worn(); }],
    'item.cloth': ["{slot, name, area?, bone?, swatch?, thick?, top?, bottom?, across?, only?, delete?} cloth on the body itself, as an area of one of its parts, which replaces the skin there. Without area, a new one, else the one of that number. bone: " + Object.keys(body.BONES).join(', ') + ". top and bottom: the edges, in % up that part, as [front, side, back, inside]. across: [from, to] in % off the middle, such as for straps. thick: px off the skin, 0 is painted on. scale: of the swatch on it, 0.1 to 10, 1 is usual. only: left or right", a => { person(); let { slot, name, area, delete: gone, ...values } = a; if (values.swatch) swatch(values.swatch); if (area === undefined) one(values.bone, Object.keys(body.BONES), 'bone'); app._change(body.setCoat(state.model, text(slot, 'slot'), text(name, 'name'), area, gone ? null : values)); return worn(); }],
    'item.add': ["{slot, name, pattern?, covers?: [slots], loose = 0.8, swatch?, color?} makes something to wear and puts it on. It starts with a copy of the body's own parts of the slots that it covers (its own, if not given, or [] for none), `loose` px larger, and hides those. pattern is one of item.patterns, such as Briefs or Thigh-highs: cloth on the body itself, and then slot and name can be left out, and thick is how far it stands off. part.add puts more on it while it's the edited one", a => { person(); if (!a.pattern) text(a.slot, 'slot'), text(a.name, 'name'); if (a.swatch) swatch(a.swatch); actions.addItem(a); ok(); return worn(); }],
    'item.edit': ['{slot, name} has new parts belong to it. {} for none', a => { person(); if (!a.name) { if (state.editing) actions.editItem(state.editing.slot, state.editing.name); } else if (state.editing?.slot !== a.slot || state.editing?.name !== a.name) actions.editItem(a.slot, a.name); ok(); return { editing: state.editing }; }],
    'item.wear': ['{slot, name} puts it on. name: null takes off what is there', a => { person(); actions.wear(text(a.slot, 'slot'), a.name ?? null); ok(); return worn(); }],
    'item.hides': ["{slot, name, other, how} while it's worn, what's in the other slot is gone: how is null for nothing, \"body\" for the body's own parts, or \"all\" for what's worn there too, as with hair under a helmet", a => { person(); actions.setHides(a.slot, a.name, text(a.other, 'other'), a.how ?? null); ok(); return worn(); }],
    'item.rename': ['{slot, name, to}', a => { person(); actions.renameItem(a.slot, a.name, text(a.to, 'to')); ok(); return worn(); }],
    'item.delete': ['{slot, name} with all its parts', a => { person(); actions.removeItem(a.slot, a.name); ok(); return worn(); }],
    'item.bring': ['{from: the id of another character, slot, name} copies something that they can wear, and puts it on. wardrobes/underwear has bras, briefs, stockings and more: item.list', async a => { person(); await loadModel(one(a.from, state.models.map(m => m.id), 'from')); await actions.bringItem(a.from, a.slot, a.name); ok(); return worn(); }],
    'walk.set': ['{[trait]: number} makes this character\'s own walk: the poses "Walk 1" to "Walk 8" and the animation "Walking". It makes those anew, so whatever was changed in them by hand is gone. body.get has the traits, under gait', a => { person(); app._change(body.makeWalk(state.model, a)); return state.model.gait || {}; }],
    'pose.add': ['{name, from?: a pose to copy, the one that shows if not given} for this character alone. It is also a state, for animation.add', a => { person(); if (a.from) actions.showState(one(a.from, (state.model.poses || []).map(p => p.name), 'from')); actions.addPose(text(a.name, 'name')); ok(); return state.model.poses; }],
    'pose.set': [`{pose, turns?: {[joint]: [forward, out, twist] in degrees, or null}, up?: px above the ground} changes one. Joints: ${body.JOINTS.map(j => j.id).join(', ')}. The feet find the ground by themselves`, a => { person(); let next = body.setPose(state.model, a.pose, { turns: a.turns, up: a.up }); app._change(cleanModel(next)); return state.model.poses.find(p => p.name === a.pose); }],
    'pose.swap': ['{pose} has left do what right does, and the other way around', a => { person(); actions.swapSides(one(a.pose, (state.model.poses || []).map(p => p.name), 'pose')); return state.model.poses.find(p => p.name === a.pose); }],
    'pose.rename': ['{pose, to}', a => { person(); actions.renamePose(one(a.pose, (state.model.poses || []).map(p => p.name), 'pose'), text(a.to, 'to')); ok(); return state.model.poses; }],
    'pose.delete': ['{pose}', a => { person(); actions.removePose(one(a.pose, (state.model.poses || []).map(p => p.name), 'pose')); return state.model.poses || []; }],
    'model.open': ['{model}', async a => { one(a.model, state.models.map(m => m.id), 'model'); await actions.openModel(a.model); ok(); return whole(); }],
    'model.close': ['() back to the list', async () => { await actions.closeModel(); return state.models; }],
    'model.rename': ['{name}', a => { model(); actions.renameModel(text(a.name, 'name')); return { name: state.model.name }; }],
    'model.set': ['{size?, outline?, light?, soft?, cutaway?: 0 | 1, ownSteps?: 0 | 1} of the open model. soft, 0 to 1, lights up its dark sides and its shadow, for clean and cozy places. With cutaway, a room only shows it while its front (y+) faces the viewer: for walls, so that they never hide the room. With ownSteps, its footsteps sound the same on any ground (heavy boots), and the ground\'s own sound is only for steps that have none', a => {
      let next = { ...model() };
      for (let k of ['size', 'outline', 'light', 'soft', 'cutaway', 'ownSteps']) if (a[k] !== undefined) next[k] = a[k];
      app._change(cleanModel(next));
      return whole();
    }],
    'model.delete': ["{model, sure: true} deletes one that was made here for good. One of the project's goes back to how its file is", async a => {
      let m = state.models.find(x => x.id === a.model) || fail(`There's no model "${a.model}"`);
      if (!m.own) fail(`"${a.model}" is the project's own, and wasn't changed`);
      if (state.id === a.model) fail('It is open. Use model.close first');
      if (!a.sure) fail("This can't be undone. If that's what the user wants, pass sure: true");
      await actions.removeModel(a.model, true);
      return state.models;
    }],
    'model.export': ['() its file (use --out x.yaml). In library/models/, with its name in library/models.yaml, it comes with Tsukuru, for all projects', async () => ({ name: `${state.id.split('/').at(-1)}.yaml`, mime: 'text/yaml', base64: await toBase64(new Blob([dump(bare(model()))])) })],
    'model.import': ['(with --file x.yaml) adds a model and opens it', async a => { await actions.importModel(file(a, 'text/yaml')); ok(); return whole(); }],
    'room.back': ['() back to the page that this was opened from, or the room builder, which then answers the bridge', async () => { await actions.toRoom(); return {}; }],

    'select.set': ['{parts: [...]} by name or path. [] selects nothing', a => { model(); actions.select((a.parts || []).map(path)); return chosen(); }],
    'part.get': ['{part?} all about it, or about what is selected', a => paths(a).map(about)],
    'part.add': [`{type: ${edit.TYPES.join(' | ')}, into?: a group, ...} adds a part. Without more, it's a plain one to start from. helpers/model.js describes what each type has: size, outline, path, at, rotate, repeat, swatch, ... when: "On" makes any part only be there in that state, and glow is for light. {type: "model", model: its id, state?, size?: 1 as large as it is} puts in another model, which stays that one: changes to it show here too`, async ({ type, into, ...more }) => {
      model();
      if (type === 'model') { one(more.model, state.models.map(m => m.id), 'model'); await loadModel(more.model); if (hasInside(more.model, state.id)) fail(`"${more.model}" has this model in it`); }
      one(type, edit.TYPES, 'type');
      actions.select(into === undefined ? [] : [path(into)]);
      if (into !== undefined && edit.partAt(state.model, path(into)).type !== 'group') fail(`"${into}" isn't a group`);
      cleanModel({ ...state.model, parts: [{ ...edit.NEW[type], ...more }] });
      actions.addPart(type, more);
      return chosen();
    }],
    'part.set': ['{part?, set: {...}} changes some of what it has, such as at, size, rotate, outline, path, sections, crease, repeat, scale, shift, quarter, bright, add (1: a cutout or arc with a painting adds its colors as light, so that black is nothing), tint (#rrggbb in place of the swatch’s own color), faces, when, alone, bone (which part of the body a group is), slot, item, only (left | right), blink, color, radius, strength, flicker, flames, smoke. null takes one away. For a model in this one, also model, state and values: {[variable]: value}. if: {[variable]: [values]} has it only be there with those (variable.add)', async a => {
      if (a.set?.model) { await loadModel(one(a.set.model, state.models.map(m => m.id), 'model')); if (hasInside(a.set.model, state.id)) fail(`"${a.set.model}" has this model in it`); }
      let next = paths(a).reduce((m, p) => edit.changePart(m, p, was => Object.fromEntries(Object.entries({ ...was, ...a.set, type: was.type }).filter(([, v]) => v !== null))), model());
      app._change(cleanModel(next), { selected: paths(a) });
      return chosen();
    }],
    'part.move': ['{part?, by: [x, y, z]} in px: x down to the right, y down to the left, z up', a => { choose(a); if (!Array.isArray(a.by) || a.by.length !== 3 || !a.by.every(Number.isFinite)) fail('by should be three numbers'); actions.nudge(a.by); return chosen(); }],
    'part.turn': ['{part?, axis: x | y | z} by 90 degrees', a => { choose(a); actions.turnPart(one(a.axis, ['x', 'y', 'z'], 'axis')); return chosen(); }],
    'part.name': ['{part, name}', a => { let p = path(a.part); actions.renamePart(p, text(a.name, 'name')); return about(p); }],
    'part.show': ['{part, visible}', a => { let p = path(a.part); if (!edit.partAt(state.model, p).hidden !== flag(a.visible, 'visible')) actions.toggle(p, 'hidden'); return about(p); }],
    'part.lock': ["{part, locked} keeps clicks from picking it", a => { let p = path(a.part); if (!!edit.partAt(state.model, p).locked !== flag(a.locked, 'locked')) actions.toggle(p, 'locked'); return about(p); }],
    'part.copy': ['{part?} puts a copy in the same place, and selects it', a => { choose(a); if (state.selected.length !== 1) fail('One at a time'); actions.duplicate(); return chosen(); }],
    'part.order': ['{part?, by} up (-1) or down (1) on the list', a => { choose(a); actions.shift(a.by); return chosen(); }],
    'part.delete': ['{part? | parts?}', a => { choose(a); actions.removeSelected(); return whole(); }],
    'part.group': ['{parts?} puts parts that are beside each other on the list into a group', a => { choose(a); actions.group(); ok(); return chosen(); }],
    'part.ungroup': ["{part?} not for one that's turned or repeated", a => { choose(a); if (!state.canUngroup()) fail("That can't be ungrouped: only groups that aren't turned or repeated"); actions.ungroup(); return chosen(); }],
    'part.joint': ['{part?, name?, axis?: x | y | z, slide?: 1, stretch?: 1, range?: [least, most], speed?, idle?: spin | sweep, every?, aim?: turn | tilt, fires?: 1} has a group move by itself, around its own at. helpers/model.js says what each is. null takes one away, and joint: null all of it', a => { let { part, joint, ...values } = a; choose({ ...(part !== undefined && { part }) }); if (state.selected.length !== 1 || edit.partAt(state.model, state.selected[0]).type !== 'group') fail('Choose one group'); if (joint === null) actions.removeJoint(); else actions.setJoint(values); ok(); return chosen(); }],
    'view.pose': ['{[joint]: degrees or px} tries how it moves, without changing the model. {} puts it back', a => { model(); let names = jointsOf(state.model).map(j => j.joint.name); actions.resetPose(); for (let [name, n] of Object.entries(a)) actions.setPose(one(name, names, 'joint'), n); return state.pose; }],
    'part.repeat': ['{part?, kind: row | ring | scatter | x | y | z, ...} adds a row, a ring, copies scattered unevenly, or a mirror image across an axis. part.set {repeat} has the numbers. For scatter, they can come along here: scatter (how many), size [w, d, h], ball: 1 or 2 for a dome, scale [from, to], turn, tilt, lean, apart, seed. See helpers/model.js', a => { choose(a); if (state.selected.length !== 1) fail('One at a time'); actions.addRepeat(one(a.kind, ['row', 'ring', 'scatter', 'x', 'y', 'z'], 'kind')); let { part, parts, kind, ...more } = a; if (kind === 'scatter' && Object.keys(more).length) actions.setScatter(state.part().repeat.length - 1, more), cleanModel(state.model); return chosen(); }],

    'variable.add': ['{name, values: [...], value?} such as {name: "Right Hand", values: ["Empty", "Iron Sword"]}: what the model can have in several ways at once, whatever its state. value is the usual one, the first if not given. part.set {if: {"Right Hand": ["Iron Sword"]}} has a part only be there with some. Sprites and boxes in rooms, and models in models, each have values of their own', a => { model(); actions.addVariable({ name: text(a.name, 'name'), values: list(a.values, 'values'), ...(a.value !== undefined && { value: text(a.value, 'value') }) }); ok(); return state.model.variables; }],
    'variable.set': ['{variable, name?, values?, value?} changes one. rename: {from, to} gives one of its values another name, also in the parts that are there with it', a => {
      let name = variable(a.variable);
      if (a.values !== undefined || a.value !== undefined) app._vary(m => setVariable(m, name, { ...(a.values !== undefined && { values: list(a.values, 'values') }), ...(a.value !== undefined && { value: text(a.value, 'value') }) })), ok();
      if (a.rename) actions.renameValue(name, text(a.rename.from, 'from'), text(a.rename.to, 'to')), ok();
      if (a.name !== undefined) actions.renameVariable(name, text(a.name, 'name')), ok();
      return state.model.variables;
    }],
    'variable.delete': ['{variable} what was only there with some of its values is always there then', a => { actions.removeVariable(variable(a.variable)); ok(); return state.model.variables || []; }],
    'variable.show': ['{[variable]: value} how the model shows while editing, without changing it', a => { model(); for (let [name, value] of Object.entries(a)) actions.showValue(variable(name), one(value, state.model.variables.find(v => v.name === name).values, 'value')); return valuesOf(state.model, state.values); }],

    'animation.add': ['{name, states: [...], fps = 6, footsteps?: [...], effects?: [...], holds?: [...]} a list of the model\'s states that show one after the other, over and over, fps (up to 12) of them a second. A state can be in it several times. footsteps has one for each of them, such as "heavy_boots", or "" for no sound: what steps in that frame of a sprite that walks (helpers/footsteps.js). effects has the sound effect of each, such as "sword_swing", or "" for none: media/sound/effect/<name>.ogg, which plays whenever that frame does, or up to 4 at once: "sword_swing, shout". holds has how many ms longer each frame stays, such as [0, 0, 120], to stress the one in which a blow lands. In isometric rooms, boxes with this model get its animations as states, seen in 3D', a => { let states = known(a.states); actions.addAnimation(states, { name: text(a.name, 'name'), ...(a.fps !== undefined && { fps: a.fps }), ...(a.footsteps && { footsteps: a.footsteps }), ...(a.effects && { effects: a.effects }), ...(a.holds && { holds: a.holds }) }); ok(); return state.model.animations; }],
    'animation.set': ['{animation, name?, states?, fps?, footsteps?: [one for each state], effects?: [one for each state], holds?: [ms more for each state, or 0], first?: true} changes one, by its name. first: it plays first on its card in the asset library, in place of the one that did (bin/assets.mjs)', a => { let i = animation(a.animation); actions.setAnimation(i, { ...(a.name !== undefined && { name: text(a.name, 'name') }), ...(a.states && { states: known(a.states) }), ...(a.fps !== undefined && { fps: a.fps }), ...(a.footsteps !== undefined && { footsteps: a.footsteps || [] }), ...(a.effects !== undefined && { effects: a.effects || [] }), ...(a.holds !== undefined && { holds: a.holds || [] }) }); if (a.first) ok(), actions.setFirst(i); ok(); return state.model.animations; }],
    'animation.delete': ['{animation} the states stay', a => { actions.removeAnimation(animation(a.animation)); ok(); return state.model.animations || []; }],
    'effect.list': ['() the project\'s sound effects, media/sound/effect/<name>.ogg, for animation.set, and which were heard last', async () => ({ effects: await effectNames(), heard: effectsHeard() })],
    'effect.play': ['{effect: a name, or several with commas between them} plays it, and says which of those there are', async a => ({ played: await hearEffect(a.effect) })],
    'animation.play': ['{animation} plays it on the page, or stops with null', async a => { model(); if (a.animation) animation(a.animation); actions.play(''); if (a.animation) await actions.play(a.animation); return { playing: state.playing || null }; }],

    'swatches.list': ['() own: whether it was added on this computer', () => ({ swatches: state.swatches.map(({ name, own }) => ({ name, own })), missing: state.missing() })],
    'swatch.paint': ["{part? | parts?, swatch, face?: x+ | x- | y+ | y- | z+ | z- | 2.5 | start | end} a group's parts all get it. face is for one side of a box or beam, or one piece of a skin: its section and point, both from 0", a => { let list = paths(a); if (a.face && !/^(\d+\.\d+|start|end)$/.test(a.face)) one(a.face, ['x+', 'x-', 'y+', 'y-', 'z+', 'z-'], 'face'); actions.paint(list, swatch(a.swatch), a.face); return list.map(about); }],
    'swatch.add': ['{names: [...], across = 1, down = 1, at?: {x, y, w, h}, even = true, tile = true, glow = false} cuts swatches from a picture (--file), or from the painting on the side that shows (without a file). at is the area in its pixels, all of it if not given. even takes light and shadow out, tile hides the seams, glow makes them shine by themselves', async a => {
      if (!Array.isArray(a.names) || !a.names.length) fail('names should be a list');
      if (!a.base64 && !state.picture?.()) fail('Give a file, or turn to a side with a painting');
      await actions.startCutting(a.base64 ? file(a, 'image/png') : 'picture');
      let c = state.cutting, at = a.at || { x: 0, y: 0, w: c.w, h: c.h };
      if (!['x', 'y', 'w', 'h'].every(k => Number.isFinite(at[k])) || at.w < 1 || at.h < 1) { actions.stopCutting(); fail('at should have x, y, w and h'); }
      actions.changeCutting({ names: a.names.join('\n'), across: a.across ?? 1, down: a.down ?? 1, even: a.even ?? true, tile: a.tile ?? true, glow: a.glow ?? false, at });
      await actions.saveCutting();
      ok();
      return state.swatches.map(s => s.name);
    }],
    'sheet.export': ["{colored = true} all sides of the model that show on one picture, each in a color of its own, to paint over (--out x.png). With colored: false, the painting that's on it. sheet.prompt has the text to give along", async a => { model(); await actions.openSheet(a.colored ?? true); ok(); let res = await fetch(state.sheet.url); return { name: `${state.id} sheet.png`, mime: 'image/png', base64: await toBase64(await res.blob()) }; }],
    'sheet.prompt': ['() text for an image generator, that asks for the sheet to be painted. The first picture for it is the sheet, the second the model (view.picture)', async () => { model(); if (!state.sheet) await actions.openSheet(true); ok(); return state.sheet.prompt; }],
    'sheet.paint': ['(--file x.png) puts a painted sheet on the model. Gives where each area was asked for and where it was found, in px', async a => { model(); let out = await actions.addSheet(file(a, 'image/png')); ok(); return out; }],
    'sheet.areas': ['() of the painting on the model, in px', async () => { model(); if (!state.sheet?.painting) await actions.openSheet(); ok(); return app._areas().map((x, area) => ({ area, name: x.name, sides: x.uses.length, x: Math.round(x.at[0] * 1536), y: Math.round(x.at[1] * 1152), w: Math.round(x.at[2] * 1536), h: Math.round(x.at[3] * 1152) })); }],
    'sheet.place': ['{area, x?, y?, w?, h?} moves one, or changes its size', async a => { let { area, ...at } = a; if (!state.sheet?.painting) await actions.openSheet(); if (!app._areas()[area]) fail("There's no such area. See sheet.areas"); actions.pickArea(area), actions.placeArea(at); return { ...state.sheet.area }; }],
    'sheet.clear': ["() takes the painting off the model. It stays among the swatches", async () => { model(); if (!state.sheet?.painting) await actions.openSheet(); actions.clearSheet(); return whole(); }],
    'sheet.close': ['() closes the dialog', () => { actions.closeSheet(); return {}; }],
    'swatch.delete': ['{swatch, sure: true} deletes one that was added on this computer', async a => { let s = state.swatches.find(x => x.name === swatch(a.swatch)); if (!s.own) fail("That's the project's own"); if (!a.sure) fail("This can't be undone. If that's what the user wants, pass sure: true"); await actions.removeSwatch(s.name, true); return state.swatches.map(x => x.name); }],
    'swatch.prompt': ['() text for an image generator, that asks for a sheet of the swatches that are missing, or of all', async () => { await actions.copyPrompt(); let { prompt } = state; state.prompt = ''; return prompt; }],

    'picture.add': ['(with --file) a painting to work from, over the side that shows now', async a => { model(); await actions.addPicture(file(a, 'image/png')); let { x, y, w, h } = state.picture(); return { x, y, w, h }; }],
    'picture.place': ['{x?, y?, w?, h?} lines it up. In px on the picture, from the middle of the floor under the model', async ({ x, y, w, h }) => { if (!state.model || !state.picture()) fail('This side has no painting'); await actions.placePicture(Object.fromEntries(Object.entries({ x, y, w, h }).filter(([, v]) => v !== undefined))); let p = state.picture(); return { x: p.x, y: p.y, w: p.w, h: p.h }; }],
    'picture.delete': ["{sure: true} the painting on the side that shows", async a => { if (!state.model || !state.picture()) fail('This side has no painting'); if (!a.sure) fail("This can't be undone. Pass sure: true"); await actions.removePicture(); return {}; }],
    'view.set': ['{turn?: 0-3, zoom?: 0.25-8, guide?, person?, opacity?: 0-1 of the painting, snap?: 1 | 0.1, mode?: move | size, plane?: top | front | side, state?: which of its states shows} changes what the user sees, not the model', a => {
      model();
      if (a.turn !== undefined) { let by = (one(a.turn, [0, 1, 2, 3], 'turn') - state.turn + 4) % 4; if (by) actions.turnBy(by === 3 ? -1 : by); }
      if (a.zoom !== undefined) actions.zoomTo(a.zoom);
      if (a.guide !== undefined && state.guide !== flag(a.guide, 'guide')) actions.toggleGuide();
      if (a.person !== undefined && state.person !== flag(a.person, 'person')) actions.togglePerson();
      if (a.opacity !== undefined) actions.setOpacity(a.opacity);
      if (a.snap !== undefined && state.snap !== one(a.snap, [1, 0.1], 'snap')) actions.toggleSnap();
      if (a.mode !== undefined) actions.setMode(one(a.mode, ['move', 'size'], 'mode'));
      if (a.plane !== undefined) actions.setPlane(one(a.plane, ['top', 'front', 'side'], 'plane'));
      if (a.state !== undefined) actions.showState(one(a.state, state.states(), 'state'));
      return { turn: state.turn, zoom: state.zoom, ...(state.shown && { state: state.shown }), ...(state.playing && { playing: state.playing }) };
    }],
    'view.picture': ['{turn?: 0-3, painting = false, at = 0, animation?} a PNG of the model (use --out). animation: as it is at that time while this one plays. painting: with that side\'s painting over it, as strongly as it shows on the page. at is a time in seconds, for what blinks or flickers', async a => { model(); if (a.animation) animation(a.animation); let canvas = await app._canvas(a.turn, a.painting, a.at, a.animation), blob = await new Promise(done => canvas.toBlob(done, 'image/png')); return { name: `${state.id}.png`, mime: 'image/png', width: canvas.width, height: canvas.height, base64: await toBase64(blob) }; }],
    'ui.tip': ['{target, title?, text?, side?, duration?, wait?, id?} points at a part of the page with a box of text', a => tips.tip(a)],
    'ui.untip': ['{id?}', a => tips.untip(a.id)],
    'ui.targets': ['{prefix?} the semantic classes on the page now', a => tips.targets(a.prefix || '')],

    'history.undo': ['{steps = 1} gives who made each step undone, last first', a => { model(); return travel('undo', a); }],
    'history.redo': ['{steps = 1}', a => { model(); return travel('redo', a); }],
    batch: ['{ops: [[op, args], ...]} runs several part.*, select.*, pose.*, item.* (not item.bring), body.set, walk.set, animation.add, animation.set, animation.delete, swatch.paint and model.set as one undo step, all or nothing', async a => {
      let was = { model: model(), selected: state.selected }, undo = [...app._undo], redo = [...app._redo], results = [];
      for (let [i, [op, args = {}]] of (Array.isArray(a.ops) ? a.ops : fail('ops should be a list of [op, args]')).entries()) {
        try {
          if (!/^(part|select|pose)\.|^(body|walk)\.set$|^item\.(add|edit|wear|hides|rename|delete)$|^animation\.(add|set|delete)$|^(swatch\.paint|model\.set)$/.test(op) || !ops[op]) fail("it can't be in a batch");
          results.push(await ops[op][1](args));
        } catch (err) {
          Object.assign(app, { _undo: undo, _redo: redo });
          Object.assign(state, was);
          app._save();
          app._refresh();
          fail(`Nothing was changed, because operation ${i + 1} (${op}) failed: ${err.message}`);
        }
      }
      return results;
    }],
  };

  Object.assign(ops, editorFileOps(async () => { if (state.model) await actions.closeModel(); }));
  return async (op, args) => {
    if (op === 'ops') return Object.entries(ops).map(([name, [help]]) => `${name} ${help}`).join('\n');
    if (!Object.hasOwn(ops, op)) fail(`There's no operation "${op}" in the model editor. "ops" lists them`);
    app._byHarness = true;
    app._opGroup = {};
    try {
      return await ops[op][1](args);
    } finally {
      app._byHarness = false;
      app._opGroup = app._group = null;
      d.update();
    }
  };
}
