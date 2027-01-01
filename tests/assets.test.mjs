import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
globalThis.window = globalThis;
let { onlyIn, panned, upright } = await import('../helpers/asset_view.js'), { lensOf } = await import('../helpers/lens.js'), { nextAngle, sizeText, treads, tumbled } = await import('../controllers/assets.js');
let { barsOf, hearAt, roundOf, Spectrum } = await import('../helpers/spectrum.js'), { paced } = await import('../helpers/asset_sound.js'), { load } = await import('../helpers/yaml.js'), { unzip } = await import('../helpers/zip.js');
let { cleanModel, modelsIn } = await import('../helpers/model.js');
let near = (a, b, what) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) < 1e-6, `${what}: ${a} is not ${b}`));
test('what is dragged stays under the mouse', () => {
  let view = { width: 300, height: 300, floor: { width: 64, height: 40 }, to: () => [150, 150] };
  for (let yaw of [0, 33, 90, 200, 315]) for (let pitch of [-140, -40, 0, 30, 61, 90, 130]) {
    let eye = { yaw, pitch, scale: 1.7, at: [20, 9, 30] }, spot = [11, 25, 18], a = lensOf(view, eye).project(...spot), b = lensOf(view, { ...eye, at: panned(eye, 24, -13) }).project(...spot);
    near([b[0] - a[0], b[1] - a[1]], [24, -13], `yaw ${yaw}, pitch ${pitch}`);
  }
});
test('pixels from WebGL are turned upright, with their own colors', () => {
  let from = new Uint8Array([50, 0, 25, 128, 0, 0, 0, 0, 1, 2, 3, 255, 9, 8, 7, 255]);
  assert.deepEqual([...upright(from, new Uint8ClampedArray(16), 2, 2)], [1, 2, 3, 255, 9, 8, 7, 255, 100, 0, 50, 128, 0, 0, 0, 0]);
});
test('buttons turn to the next usual angle on their side', () => {
  assert.deepEqual([[0, 1], [0, -1], [33, 1], [33, -1], [-10, 1], [-10, -1], [90, 1], [359, 1]].map(x => nextAngle(...x)), [90, -90, 90, 0, 0, -90, 180, 360]);
  assert.deepEqual([400, 1500, 4.56e6].map(sizeText), ['1 KB', '2 KB', '4.6 MB']);
});
test('dragging turns all the way around, also over the top and from below', () => {
  assert.deepEqual(tumbled({ yaw: 0, pitch: 30 }, 40, -200), { yaw: -20, pitch: -50 });
  assert.deepEqual(tumbled({ yaw: 0, pitch: 80 }, 0, 50), { yaw: 0, pitch: 100 });
  assert.deepEqual(tumbled({ yaw: 0, pitch: 100 }, 40, 0), { yaw: 20, pitch: 100 }); // upside down, what's in front still follows the mouse
  assert.equal(tumbled({ yaw: 0, pitch: 170 }, 0, 50).pitch, -170);
  assert.equal(tumbled({ yaw: 0, pitch: 10 }, 0, -500, true).pitch, 4);
});
test('bars go by pitch, fall slowly and come to rest', () => {
  let bytes = new Uint8Array(2048), hz = 48000 / 2 / 2048; bytes[Math.round(1000 / hz)] = 255;
  let bars = barsOf(bytes, 48000), top = bars.indexOf(Math.max(...bars)); assert.ok(top > 10 && top < 18 && bars.filter(b => b > 0).length <= 2);
  let s = new Spectrum(); assert.equal(s.step(bars, 0.03), true); assert.ok(s.caps[top] > 0.8); let n = 0; while (s.step(null, 0.03) && n++ < 500); assert.ok(n > 20 && n < 120);
});
test('footsteps repeat at an even pace', () => {
  let ctx = { createBuffer: (n, length, sampleRate) => { let c = Array.from({ length: n }, () => new Float32Array(length)); return { length, sampleRate, getChannelData: i => c[i] }; } };
  let sound = secs => ({ numberOfChannels: 1, sampleRate: 48000, duration: secs, getChannelData: () => new Float32Array(Math.round(secs * 48000)).fill(1) });
  assert.equal(paced(ctx, sound(0.2)).length, 24000); assert.equal(paced(ctx, sound(0.7)).length, 48000); assert.equal(paced(ctx, sound(0.2)).getChannelData(0)[23999], 0);
});
test('every ZIP on the list has all that its asset needs', async () => {
  let { sections } = load(fs.readFileSync('downloads/assets.yaml', 'utf8')), ids = new Set(), shared = new Set(load(fs.readFileSync('media/models/swatches.yaml', 'utf8')).names);
  for (let a of sections.flatMap(s => s.assets)) {
    assert.ok(!ids.has(a.id), a.id), ids.add(a.id);
    let bytes = fs.readFileSync(`downloads/${a.zip}`); assert.equal(bytes.length, a.size, a.zip);
    let files = await unzip(new Blob([bytes])), text = async p => load(new TextDecoder().decode(await files.get(p)()));
    assert.ok(files.has('LICENSE.txt')), assert.ok(files.has(a.file), a.id);
    let paint = files.has('media/models/paintings.yaml') ? await text('media/models/paintings.yaml') : {};
    for (let p of files.keys()) if (/^models\//.test(p)) {
      let raw = await text(p); cleanModel(raw); for (let m of modelsIn(raw)) assert.ok(files.has(`models/${m}.yaml`), `${a.id} has no ${m}`);
      let look = x => { for (let n of [x.swatch, ...Object.values(x.faces || {})]) if (n) assert.ok(shared.has(n) || files.has(`media/models/swatches/${n}.png`) || (paint[n] && files.has(`media/models/${n}.webp`)), `${a.id} has no ${n}`); x.parts?.forEach(look); }; raw.parts.forEach(look);
    }
  }
});
test('sprites say what animations they have, each can be shown alone, and they only bring what they wear', async () => {
  let { sections } = load(fs.readFileSync('downloads/assets.yaml', 'utf8')), { dress, isPerson } = await import('../helpers/mannequin.js'), { firstOf, inLook, statesOf } = await import('../helpers/model.js'), persons = 0;
  assert.equal(sections[0].name, 'Sprites'); assert.ok(!sections[0].assets.some(a => /lady/.test(a.id)));
  for (let a of sections[0].assets) {
    let raw = load(new TextDecoder().decode(await (await unzip(new Blob([fs.readFileSync(`downloads/${a.zip}`)]))).get(a.file)()));
    assert.equal(a.first, 'Standing'); assert.equal(firstOf(raw).name, a.first);
    assert.deepEqual(a.animations, raw.animations.map(x => x.name)); assert.ok(a.animations.includes('Standing') && a.animations.includes('Walking'), a.id);
    if (!isPerson(raw)) { assert.equal(onlyIn(raw, 'Walking'), raw); continue; }
    persons++, assert.ok(raw.wardrobe.every(w => raw.worn[w.slot] === w.name)), assert.equal(raw.outfits, undefined);
    for (let x of raw.animations) { let m = dress(cleanModel(onlyIn(raw, x.name))); assert.deepEqual(new Set(statesOf(m)), new Set(x.states), `${a.id} ${x.name}`); assert.ok(inLook(m, x.name).parts.length); }
  }
  assert.equal(persons, 2);
});
test('tints go by how light a swatch is, and walking sprites have the sounds of their steps', async () => {
  let { measure, meshOf, STRIDE, stepsOf } = await import('../helpers/model.js'), square = (...c) => Array.from({ length: 16 }, () => c).flat(), names = measure(['', 'dark', 'pale'], Uint8Array.from([...square(128, 128, 128, 255), ...square(20, 20, 20, 255), ...square(230, 230, 230, 255)]));
  near(names.light, [128 / 255, 20 / 255, 230 / 255], 'light'); let box = swatch => meshOf(cleanModel({ name: 'x', size: [9, 9, 9], parts: [{ type: 'box', size: [2, 2, 2], swatch, tint: '#eda234' }] }), names)[STRIDE - 1]; near([box('dark'), box('pale')], [20 / 255, 230 / 255], 'in a mesh');
  let steps = { list: ['boots', '', '', '', 'paws', '', '', ''], fps: 8 }; assert.deepEqual(treads(steps, undefined, 1.01), { names: ['boots'], now: 8 }); assert.deepEqual(treads(steps, 8, 1.05).names, []);
  assert.deepEqual(treads(steps, 11, 1.7).names, ['paws']); assert.deepEqual(treads(steps, 3, 9).names, ['boots']); assert.deepEqual(treads({ list: [], fps: 6 }, 0, 3).names, []); // a frame that was never drawn still sounds
  for (let a of load(fs.readFileSync('downloads/assets.yaml', 'utf8')).sections[0].assets) { let files = await unzip(new Blob([fs.readFileSync(`downloads/${a.zip}`)])), raw = load(new TextDecoder().decode(await files.get(a.file)())), walk = raw.animations.find(x => x.name === 'Walking'); assert.ok(walk.footsteps.some(Boolean), a.id); for (let s of walk.footsteps) if (s) assert.ok(files.has(`media/sound/footstep/${s}.ogg`), `${a.id}: ${s}`); }
});
test('whoever stands in a room stays out of its ZIP', async () => {
  for (let a of load(fs.readFileSync('downloads/assets.yaml', 'utf8')).sections.flatMap(s => s.assets)) if (a.kind === 'room') { let files = await unzip(new Blob([fs.readFileSync(`downloads/${a.zip}`)])); assert.ok(![...files.keys()].some(p => p.startsWith('models/sprites/')), a.id); }
});
test('a sound that repeats has one picture for each moment of it', () => {
  let rate = 48000, tone = Float32Array.from({ length: 24000 }, (_, i) => (i < 6000 ? 0.4 * Math.sin((2 * Math.PI * 1000 * i) / rate) : 0));
  let bytes = hearAt(tone, 4000), top = bytes.indexOf(Math.max(...bytes)); assert.ok(Math.abs((top * rate) / 2048 - 1000) < 30, `${top}`);
  let round = roundOf(tone, rate), loud = round.map(r => Math.max(...r.levels)); assert.equal(round.length, 30);
  assert.ok(loud[4] > 0.8 && loud[29] < loud[4] / 2); assert.deepEqual(roundOf(tone, rate), round);
});
test('a footstep looks the same in every round, and is gone once stopped', async t => {
  let { AssetSounds } = await import('../helpers/asset_sound.js'), asset = load(fs.readFileSync('downloads/assets.yaml', 'utf8')).sections.flatMap(s => s.assets).find(a => a.kind === 'sound'), started = null, stopped = false;
  let node = () => ({ connect: x => x, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }), buffer = (n, length, sampleRate) => { let c = Array.from({ length: n }, () => new Float32Array(length)); return { numberOfChannels: n, length, sampleRate, duration: length / sampleRate, getChannelData: i => c[i] }; };
  let ctx = { currentTime: 3, outputLatency: 0.01, state: 'running', destination: {}, createBuffer: buffer, createGain: node, createAnalyser: node, createBufferSource: () => ({ ...node(), start: at => { started = at; }, stop: () => { stopped = true; } }), decodeAudioData: async () => { let b = buffer(1, 9600, 48000); b.getChannelData(0).forEach((_, i, a) => { a[i] = 0.5 * Math.sin(i * 0.2) * (1 - i / 9600); }); return b; } };
  globalThis.AudioContext = class { constructor() { return ctx; } };
  t.mock.method(globalThis, 'fetch', async () => new Response(fs.readFileSync(`downloads/${asset.zip}`)));
  let s = new AssetSounds(() => {}); assert.equal(await s.playStep(asset), true); assert.equal(s.beat(asset), null); // not heard yet
  let at = secs => { ctx.currentTime = started + 0.01 + secs; return s.beat(asset); };
  for (let x of [0.003, 0.11, 0.26, 0.49]) for (let round of [1, 2, 7]) assert.equal(at(x + round * 0.5), at(x));
  assert.notDeepEqual(at(0.11), at(0.45)); s.stopStep(); assert.ok(stopped); assert.equal(s.beat(asset), null);
});
test('a card for one kind of room has a maze with just that room, and rooms painted from one side are fixed', async () => {
  let all = load(fs.readFileSync('downloads/assets.yaml', 'utf8')).sections.flatMap(s => s.assets), by = id => all.find(a => a.id === id), { cleanRoom } = await import('../helpers/room_file.js');
  let a = by('map_forest_maze_elder_tree'), files = await unzip(new Blob([fs.readFileSync(`downloads/${a.zip}`)])), raw = load(new TextDecoder().decode(await files.get(a.file)())), room = await cleanRoom(raw, ['green-500', 'green-700'], async () => null);
  assert.equal(room.maze.rooms.length, 1), assert.deepEqual(room.maze.types.map(t => t.name), ['Elder Tree']), assert.equal(raw.maze.rooms[0].portals, undefined);
  assert.deepEqual(['map_small_chapel', 'map_chapel_bridge', 'map_prison_dungeon', 'map_prison_dungeon_3d', 'map_pink_boudoir', 'map_reactor_tower'].map(id => !!by(id).fixed), [true, true, true, false, false, false]);
  assert.ok(!by('boudoir_base')), assert.ok(!by('map_forest_maze') && !by('map_mossy_dungeon_floor_1')); // mazes have no card of their own
});
