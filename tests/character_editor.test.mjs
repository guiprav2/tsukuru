// The model editor with a character, without a browser: node --test tests/character_editor.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { install } from './fake_idb.mjs'; install();
Object.assign(globalThis, { window: globalThis, innerHeight: 900, d: { update() {} }, location: { search: '', pathname: '/editor.html' }, document: { activeElement: null }, addEventListener() {}, removeEventListener() {} });
let { default: ModelEditor } = await import('../controllers/model_editor.js'), { modelHarness } = await import('../helpers/model_harness.js'), { cleanModel } = await import('../helpers/model.js'), body = await import('../helpers/mannequin.js'), edit = await import('../helpers/model_edit.js'), { load } = await import('../helpers/yaml.js');
export function setup(model = cleanModel(load(fs.readFileSync('library/models/mannequins/mannequin_female.yaml', 'utf8')))) {
  let app = new ModelEditor(), { state } = app; app._save = () => {}; Object.assign(state, { model, id: 'ana', swatches: [{ name: 'velvet' }], models: [] }); app._refresh();
  return { app, state, run: modelHarness(app) };
}
test('sliders are one step to undo each, and what the page shows keeps its objects', () => {
  let { app, state } = setup(), slider = state.who.groups[0].list[0], was = state.model;
  assert.equal(slider.value, 95); for (let n of [100, 104, 108]) app.actions.setBody('height', String(n)); assert.equal(state.canUndo, 1); assert.equal(slider.value, 108); assert.equal(state.who.groups[0].list[0], slider); app.actions.undo(); assert.equal(state.model, was); assert.equal(slider.value, 95);
});
test('something new to wear is worn and worked on, and new parts belong to it', () => {
  let { app, state } = setup(); app.actions.openItem(); app.actions.pickSlot('Torso'); app.actions.toggleCover('Arms'); state.making.name = 'Tunic'; app.actions.makeItem();
  assert.equal(state.making, null); assert.deepEqual(state.editing, { slot: 'Torso', name: 'Tunic' }); assert.deepEqual(state.model.worn, { Torso: 'Tunic' }); assert.ok(state.rows.every(r => body.isWorn(state.model, r.path)));
  app.actions.addPart('box'); let part = state.part(); assert.deepEqual([part.slot, part.item], ['Torso', 'Tunic']); assert.equal(body.boneAt(state.model, state.selected[0]), 'torso'); assert.equal(state.who.part.item, 'Tunic');
  app.actions.renameItem('Torso', 'Tunic', 'Red tunic'); assert.deepEqual(state.editing, { slot: 'Torso', name: 'Red tunic' }); app.actions.cycleHides('Neck'); assert.equal(state.model.wardrobe[0].hides.Neck, 'body');
  app.actions.wear('Torso', null); assert.equal(state.editing, null); assert.ok(!state.rows.some(r => r.part.item)); assert.equal(state.error, '');
});
test('what would break a body is refused, and said', async () => {
  let { app, state, run } = setup(), was = state.model; app.actions.select([body.pathOfBone(was, 'thigh')]); app.actions.turnPart('x'); assert.equal(state.model, was); assert.match(state.error, /Turn it in a pose/); state.error = '';
  app.actions.duplicate(); assert.equal(state.model, was); assert.match(state.error, /only have one thigh/); state.error = ''; await assert.rejects(run('part.turn', { part: 'Thigh', axis: 'x' }), /./); assert.equal(state.model, was);
});
test('its walk and its poses are its own, from the page and from the bridge', async () => {
  let { app, state, run } = setup(), other = setup(); app.actions.setGait('swing', '45'); assert.equal(state.model.gait.swing, 45); assert.notEqual(other.state.model.gait.swing, 45);
  await run('pose.add', { name: 'Wave' }); assert.equal(state.shown, 'Wave'); app.actions.pickJoint('right_upper_arm'); app.actions.turnJoint(1, '140'); assert.equal(state.model.poses.at(-1).turns.right_upper_arm[1], 140); assert.equal(state.who.pose.turns[1].value, 140);
  app.actions.renamePose('Wave', 'Greet'); assert.equal(state.shown, 'Greet'); await run('pose.swap', { pose: 'Greet' }); assert.equal(state.model.poses.at(-1).turns.left_upper_arm[1], 140); cleanModel(state.model);
  await run('batch', { ops: [['body.set', { hips: 120 }], ['item.add', { slot: 'Feet', name: 'Boots' }], ['walk.set', { lean: 10 }]] }); assert.equal(state.model.body.hips, 120); assert.deepEqual((await run('body.get', {})).worn, { Feet: 'Boots' }); await assert.rejects(run('item.wear', { slot: 'Feet', name: 'Clogs' }), /no "Clogs"/); await assert.rejects(run('body.set', { tail: 1 }), /no proportion/);
});
test('any model can get a body', () => {
  let { app, state } = setup(cleanModel({ name: 'x', size: [40, 30, 110], parts: [] })); assert.equal(state.who, null); app.actions.startBody(); assert.ok(state.who.pose); app.actions.select([body.pathOfBone(state.model, 'head')]); app.actions.addPart('turned'); app.actions.setSlot('Head'); assert.equal(state.part().slot, 'Head'); app.actions.setGait(); assert.equal(state.playing, 'Walking'); assert.equal(state.model.poses.length, 9); assert.equal(state.error, ''); cleanModel(state.model); assert.ok(edit.find(state.model, 'Upper arm'));
});
test('the cup size is a choice', () => {
  let { app, state } = setup(), row = state.who.groups.flatMap(g => g.list).find(s => s.key === 'breasts'); assert.equal(row.value, 'C'); assert.deepEqual(row.choices.map(c => c.name), body.CUPS); assert.equal(state.who.groups[0].list[0].choices, null);
  app.actions.setBody('breasts', 'E'); assert.equal(state.model.body.breasts, 'E'); assert.equal(row.value, 'E'); app.actions.setBody('breasts', 'None'); assert.equal(state.model.body.breasts, undefined); assert.equal(row.value, 'None'); let shape = state.who.groups.flatMap(g => g.list).find(s => s.key === 'breast_shape'); assert.equal(shape.value, 'Standard'); assert.deepEqual(shape.choices.map(c => c.name), Object.keys(body.CUP_SHAPES)); app.actions.setBody('breast_shape', 'Perky'); assert.equal(shape.value, 'Perky'); assert.equal(state.error, '');
});
test('underwear from a pattern, and its edges, by hand and from the bridge', async () => {
  let { app, state, run } = setup(); app.actions.openItem(); app.actions.pickPattern('Crop top'); assert.equal(state.making.slot, 'Torso'); app.actions.makeItem(); assert.deepEqual(state.editing, { slot: 'Torso', name: 'Crop top' });
  let coat = i => state.model.wardrobe[0].coats[i]; app.actions.setCoat('swatch', 'velvet'); app.actions.setCoat('top', '70'); assert.deepEqual(coat(0).top, [70, 86, 78, 86]); app.actions.setCoat('top.1', '50'); assert.deepEqual(coat(0).top, [70, 50, 78, 50]); app.actions.pickCoat(1); app.actions.setCoat('across.0', '30'); assert.deepEqual(coat(1).across, [30, 100]); assert.equal(state.who.coat.groups[2].list[0].value, 30);
  app.actions.addCoat(); assert.equal(state.coat, 2); app.actions.removeCoat(); assert.equal(state.model.wardrobe[0].coats.length, 2); assert.equal(state.error, '');
  await run('item.add', { pattern: 'Thigh-highs', swatch: 'velvet' }); await run('item.cloth', { slot: 'Stockings', name: 'Thigh-highs', area: 0, top: [70, 70, 70, 70] }); assert.equal(state.model.wardrobe[1].coats[0].top[0], 70); await assert.rejects(run('item.cloth', { slot: 'Stockings', name: 'Thigh-highs', bone: 'tail' }), /./);
  await run('item.add', { slot: 'Feet', name: 'Heels', covers: [] }); await run('item.set', { slot: 'Feet', name: 'Heels', heel: 4 }); assert.equal(state.who.item.shoes[0].value, 4);
});
test('colors by hand and from the bridge, and back', async () => {
  let { app, state, run } = setup(); state.swatches = [{ name: 'velvet', color: '#111111' }]; await run('item.add', { pattern: 'Briefs', swatch: 'velvet' }); let row = state.who.item.dyes[0]; assert.deepEqual({ ...row }, { swatch: 'velvet', name: 'velvet', changed: false, color: '#111111' });
  app.actions.dyeItem('velvet', '#ff0088'); assert.equal(state.who.item.dyes[0], row); assert.equal(row.color, '#ff0088'); assert.ok(row.changed); assert.deepEqual(state.model.wardrobe[0].colors, { velvet: '#ff0088' }); app.actions.undo(); assert.equal(state.model.wardrobe[0].colors, undefined); await run('item.color', { slot: 'Underwear bottom', name: 'Briefs', swatch: 'velvet', color: '#00ff00' }); app.actions.dyeItem('velvet', null); assert.equal(state.model.wardrobe[0].colors, undefined);
  await (await import('../helpers/projects.js')).createProject('Wardrobe'); state.models = [{ id: 'wardrobes/underwear' }]; globalThis.fetch = async url => { let path = String(url).replace(/^.*?(library|media)\//, '$1/').split('?')[0]; return fs.existsSync(path) ? new Response(fs.readFileSync(path)) : new Response('', { status: 404 }); }; let ready = await run('item.list', { from: 'wardrobes/underwear' }); assert.ok(ready.length >= 40 && ready[0].colors); await run('item.bring', { from: 'wardrobes/underwear', slot: 'Underwear top', name: 'Sports bra' }); assert.equal(state.model.worn['Underwear top'], 'Sports bra'); app.actions.undo();
  let [skin] = state.who.dyes; app.actions.dye(undefined, undefined, skin.swatch, '#cc9977'); assert.equal(state.model.colors[skin.swatch], '#cc9977'); app.actions.setCoat('scale', '0.4'); assert.equal(state.model.wardrobe[0].coats[0].scale, 0.4); assert.equal(state.who.coat.scale, 0.4);
  app.actions.addPart('box'); app.actions.setColor('#123456'); assert.equal(state.part().tint, '#123456'); let its = () => state.sections.find(s => s.swatch); assert.equal(its().color, '#123456'); assert.ok(its().tinted); app.actions.setColor(null); assert.equal(state.part().tint, undefined); assert.ok(!its().tinted); assert.equal(state.error, '');
});
test('outfits are kept, put on at once, and follow their things', async () => {
  let { app, state, run } = setup(); for (let [slot, name] of [['Feet', 'Boots'], ['Hat', 'Cap'], ['Hair', 'Bob'], ['Face', 'Smile']]) await run('item.add', { slot, name, covers: [] });
  app.actions.saveOutfit(); assert.deepEqual(state.model.outfits, [{ name: 'Outfit', worn: { Feet: 'Boots', Hat: 'Cap', Hair: 'Bob' } }]); assert.deepEqual(state.who.outfits, [{ name: 'Outfit' }]); await run('item.add', { slot: 'Belt', name: 'Sash', covers: [] }); app.actions.wear('Hat', null);
  let steps = state.canUndo; app.actions.wearOutfit('Outfit'); assert.deepEqual(state.model.worn, { Hair: 'Bob', Face: 'Smile', Feet: 'Boots', Hat: 'Cap' }); app.actions.undo(); assert.equal(state.model.worn.Belt, 'Sash'); assert.equal(state.model.worn.Hat, undefined);
  app.actions.renameItem('Feet', 'Boots', 'Clogs'); app.actions.removeItem('Hat', 'Cap'); assert.deepEqual(cleanModel(state.model).outfits[0].worn, { Feet: 'Clogs', Hair: 'Bob' }); await assert.rejects(run('outfit.wear', { name: 'Gown' }), /no outfit/); state.error = '';
  state.models = [{ id: 'wardrobes/gyaru' }]; await app.actions.openLending(); await app.actions.pickLender('wardrobes/gyaru'); assert.ok(state.lending.outfits.length >= 5); await app.actions.bringOutfit('wardrobes/gyaru', state.lending.outfits[0].name); assert.equal(state.model.worn.Legs, 'Denim mini skirt'); assert.equal(state.model.worn.Belt, 'Gold chain belt'); assert.equal(state.model.worn.Face, 'Smile'); assert.equal(state.error, '');
  await run('outfit.delete', { name: 'Outfit' }); assert.equal(state.model.outfits, undefined); assert.ok((await run('outfit.list', { from: 'wardrobes/gyaru' })).length >= 5);
});
