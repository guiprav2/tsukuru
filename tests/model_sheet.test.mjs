// Painting a model on a sheet, without a browser: node --test tests/model_sheet.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRIDE, cleanModel, meshOf } from '../helpers/model.js';
import { SHEET, areasOf, bleed, findAreas, layOut, sidesOf } from '../helpers/model_sheet.js';

let arch = [[-20, 0], [20, 0], [20, 10], [10, 20], [-10, 20], [-20, 10]];
let model = cleanModel({ name: 'Trial', size: [60, 60, 60], parts: [{ type: 'box', name: 'Box', size: [40, 30, 20], bevel: 2, swatch: 'wood' }, { type: 'cut', name: 'Lid', axis: 'x', outline: arch, thick: 40, at: [0, 0, 20], swatch: 'wood' }] });

test('sides that nobody sees are left out, and the same ones share an area', () => {
  let sides = sidesOf(model), uses = sides.flatMap(s => s.uses.map(u => `${u.path}${u.face}`));
  assert.ok(!uses.includes('0z-') && !uses.includes('0z+')); // on the floor, and under the lid
  assert.equal(sides.find(s => s.uses.some(u => u.face === 'y+')).uses.length, 2);
});

test('areas fit on the sheet without touching', () => {
  let list = layOut(sidesOf(model));
  for (let [i, { at: [x, y, w, h] }] of list.entries()) {
    assert.ok(x > 0 && y > 0 && x + w < SHEET.w && y + h < SHEET.h);
    for (let { at: [a, b, c, e] } of list.slice(i + 1)) assert.ok(x + w < a || a + c < x || y + h < b || b + e < y);
  }
});

test('a painting that moved a little is found again, arches too, and no magenta is left', () => {
  let { w: W, h: H } = SHEET, list = layOut(sidesOf(model)), pixels = new Uint8ClampedArray(W * H * 4), by = [4, -3];
  for (let i = 0; i < W * H; i++) pixels.set([255, 0, 255, 255], i * 4);
  let inside = ([a, b, c], u, v) => { let k = (p, q) => (q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]), n = [k(a, b), k(b, c), k(c, a)]; return n.every(x => x >= 0) || n.every(x => x <= 0); };
  for (let { at: [x, y, w, h], shape } of list) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (shape.some(t => inside(t, (i + 0.5) / w, (j + 0.5) / h))) pixels.set([120, 80, 40, 255], ((y + j + by[1]) * W + x + i + by[0]) * 4);
  for (let [i, { at, found }] of findAreas(pixels, list).entries()) { let [x, y, w, h] = list[i].at; assert.ok(found); [x + by[0], y + by[1], w, h].forEach((n, k) => assert.ok(Math.abs(n - at[k]) <= 3, `${list[i].name}: ${at} for ${list[i].at}`)); }
  bleed(pixels);
  assert.ok(!pixels.some((n, i) => i % 4 === 0 && n > 200));
});

test('a side shows exactly its area, the right way round, and other sides stay as they were', () => {
  let names = ['', 'wood', 'sheets/trial'], part = { type: 'box', size: [40, 30, 20], bevel: 2, swatch: 'wood', scale: 2, faces: { 'y+': 'sheets/trial' }, on: { 'y+': [0.5, 0.25, 0.2, 0.1] } }, mesh = meshOf(cleanModel({ name: 'x', size: [40, 40, 40], parts: [part] }), names), seen = 0;
  for (let i = 0; i < mesh.length; i += STRIDE) if (mesh[i + 11] === 2) {
    let [x, , z] = mesh.subarray(i, i + 3), [u, v] = mesh.subarray(i + 9, i + 11);
    assert.ok(Math.abs(u / 64 - (0.5 + ((x + 20) / 40) * 0.2)) < 1e-4 && Math.abs(v / 64 - (0.25 + ((20 - z) / 20) * 0.1)) < 1e-4), seen++;
  }
  assert.ok(seen > 6);
  assert.equal(areasOf({ parts: [part] }, 'sheets/trial').length, 1);
});

test('scattered copies stay in their area, are always the same, and another seed moves them', async () => {
  let { scattered, piecesOf } = await import('../helpers/model.js'), r = { scatter: 40, size: [60, 40, 0], scale: [0.5, 2], apart: 3 };
  let at = r => scattered(r).map(c => c.place([0, 0, 0]).map(n => Math.round(n * 100)));
  for (let [x, y, z] of at(r)) assert.ok(Math.abs(x) <= 3000 && Math.abs(y) <= 2000 && z === 0);
  assert.deepEqual(at(r), at(r)), assert.notDeepEqual(at(r), at({ ...r, seed: 2 }));
  for (let [x, y, z] of at({ ...r, ball: 2, size: [60, 60, 30] })) assert.ok(z >= 0 && Math.abs(Math.hypot(x, y, z) - 3000) < 3);
  let out = scattered({ scatter: 20, size: [50, 50, 50], ball: 1, lean: 1 }).map(c => [c.place([0, 0, 0]), c.way([0, 0, 1])]); // pointing away from the middle
  for (let [p, way] of out) assert.ok(p.reduce((n, x, i) => n + (x / 25) * way[i], 0) > 0.999);
  let part = cleanModel({ name: 'x', size: [9, 9, 9], parts: [{ type: 'box', size: [2, 2, 2], repeat: [r] }] }).parts[0];
  assert.equal(piecesOf(part).length, 40);
  assert.throws(() => cleanModel({ name: 'x', size: [9, 9, 9], parts: [{ type: 'box', size: [2, 2, 2], repeat: [{ ...r, scatter: 0.5 }] }] }));
});

test('cutouts get an area each by name, whatever is magenta in them gets see-through, and what is on them is kept', () => {
  let card = (name, more) => ({ type: 'card', name, size: [20, 30], count: 1, swatch: 'leaves', ...more }), plant = cleanModel({ name: 'Plant', size: [60, 60, 60], parts: [card('Fern', { repeat: [{ scatter: 9, size: [40, 40, 0] }] }), card('Fern'), card('Rose')] });
  let list = layOut(sidesOf(plant)), { w: W, h: H } = SHEET, pixels = new Uint8ClampedArray(W * H * 4), [x, y, w, h] = list[0].at;
  assert.deepEqual(list.map(s => s.uses.length).sort(), [1, 2]);
  for (let i = 0; i < W * H; i++) pixels.set([255, 0, 255, 255], i * 4);
  for (let j = 50; j < 150; j++) for (let i = 50; i < 150; i++) pixels.set([20, 120, 30, 255], ((y + j) * W + x + i) * 4);
  bleed(pixels, undefined, undefined, list.map(s => s.at));
  let alpha = (i, j) => pixels[((y + j) * W + x + i) * 4 + 3];
  assert.deepEqual([alpha(100, 100), alpha(10, 10), alpha(-5, 100), alpha(w - 1, h - 1)], [255, 0, 0, 0]);
  let on = { cutout: [0.1, 0.1, 0.2, 0.3] }, kept = cleanModel({ ...plant, parts: [card('Fern', { faces: { cutout: 'sheets/plant' }, on })] }).parts[0], mesh = meshOf({ parts: [kept] }, ['', 'leaves', 'sheets/plant']);
  assert.deepEqual(kept.on, on);
  for (let i = 0; i < mesh.length; i += STRIDE) assert.ok(mesh[i + 11] === 2 && mesh[i + 9] / 64 > 0.099 && mesh[i + 9] / 64 < 0.301 && mesh[i + 10] / 64 < 0.401);
  assert.equal(meshOf({ parts: [card('Plain')] }, ['', 'leaves']).length / STRIDE, 12); // without a painting, both sides show
});

test('tubes and turned shapes get one area by name, mirrored so that nothing is stretched or has a seam', () => {
  let tube = more => ({ type: 'tube', name: 'Bark', radius: 10, bend: 40, sides: 12, path: [[-100, 0, 0], [-90, 0, 180], [90, 0, 180], [100, 0, 0]], swatch: 'wood', ...more });
  let model = cleanModel({ name: 'Arch', size: [250, 60, 200], parts: [tube(), tube({ radius: 6, taper: 0.4, at: [0, 30, 0] }), { type: 'turned', name: 'Pillar', sides: 16, outline: [[0, 0], [12, 0], [12, 60], [0, 60]], at: [0, 80, 0], swatch: 'wood' }] });
  let sides = sidesOf(model), bark = sides.find(s => /Bark/.test(s.name) && s.uses.some(u => u.face === 'around'));
  assert.equal(bark.uses.filter(u => u.face === 'around').length, 2);
  assert.ok(Math.abs(bark.w - Math.PI * 10) < 0.5 && bark.h / bark.w > 2 && bark.h / bark.w < 4.5);
  assert.ok(sides.some(s => /Pillar/.test(s.name) && s.uses.some(u => u.face === 'end')));
  let on = { around: [0.2, 0.1, 0.1, 0.4] }, path = JSON.stringify(model.parts[0].path), part = cleanModel({ ...model, parts: [{ ...model.parts[0], faces: { around: 'sheets/arch' }, on }] }).parts[0], mesh = meshOf({ parts: [part] }, ['', 'wood', 'sheets/arch']), ends = [1, 1, 0, 0], shown = 0;
  assert.deepEqual(part.on, on), assert.equal(JSON.stringify(model.parts[0].path), path);
  let at = new Map();
  for (let i = 0; i < mesh.length; i += STRIDE) if (mesh[i + 11] === 2) {
    let [u, v] = [mesh[i + 9] / 64, mesh[i + 10] / 64], key = [0, 1, 2].map(k => Math.round(mesh[i + k] * 50)).join();
    shown++, ends = [Math.min(ends[0], u), Math.min(ends[1], v), Math.max(ends[2], u), Math.max(ends[3], v)];
    if (at.has(key)) assert.ok(Math.hypot(at.get(key)[0] - u, at.get(key)[1] - v) < 1e-3); else at.set(key, [u, v]); // the same place always shows the same spot: no seam
  }
  assert.ok(shown > 100), [0.2, 0.1, 0.3, 0.5].forEach((n, i) => assert.ok(Math.abs(ends[i] - n) < 1e-3));
});

test('models in models: only the id is kept, they go in one state and size, and clicks pick the one that was put in', async () => {
  let { bare, know, insideOf, modelsIn, piecesOf } = await import('../helpers/model.js'), { pick, changePart } = await import('../helpers/model_edit.js');
  let box = (size, more) => ({ type: 'box', size: [size, size, size], swatch: 'wood', ...more });
  know('lamp', cleanModel({ name: 'Lamp', size: [20, 20, 20], parts: [box(10), box(4, { when: 'Off', at: [0, 0, 10] }), box(6, { when: 'On', at: [0, 0, 10] })] }));
  let two = cleanModel({ name: 'Lamps', size: [100, 40, 40], parts: [{ type: 'group', parts: [{ type: 'model', model: 'lamp', at: [-30, 0, 0] }, { type: 'model', model: 'lamp', state: 'On', size: 2, at: [30, 0, 0] }] }] }), [a, b] = two.parts[0].parts;
  assert.deepEqual(modelsIn(two), ['lamp']);
  let high = p => Math.max(...piecesOf(p).flatMap(x => x.triangles.flat().map(v => v.at[2])));
  assert.deepEqual([high(a), high(b), piecesOf(a).length], [14, 32, 2]);
  assert.ok(!insideOf('lamp', 'On').some(p => p.when));
  let kept = JSON.stringify(bare(two)); assert.ok(!kept.includes('wood')), assert.deepEqual(cleanModel(JSON.parse(kept)), two);
  let hits = new Set(); for (let x = -80; x < 80; x += 3) for (let y = -60; y < 60; y += 3) { let hit = pick(two, 0, [x, y]); if (hit) hits.add(hit.path.join()); }
  assert.deepEqual([...hits].sort(), ['0,0', '0,1']); // each by itself, never what's in them
  assert.equal(cleanModel({ ...two, parts: [{ type: 'model', model: 'gone' }] }).parts[0].parts.length, 0);
  assert.throws(() => cleanModel({ ...two, parts: [{ type: 'model', model: '../x' }] }));
});

test('areas never overlap or leave the sheet, and copies around a ball can face outward', async () => {
  let sides = Array.from({ length: 23 }, (_, i) => ({ w: 10 + ((i * 37) % 90), h: 8 + ((i * 53) % 120), cutout: i % 3 === 0, uses: [] })), list = layOut(sides), { w: W, h: H, gap } = SHEET;
  assert.equal(list.length, 23);
  for (let [i, { at: [x, y, w, h] }] of list.entries()) { assert.ok(x >= gap && y >= gap && x + w <= W - gap + 1 && y + h <= H - gap + 1); for (let { at: [a, b, c, d] } of list.slice(i + 1)) assert.ok(x + w + gap - 2 <= a || a + c + gap - 2 <= x || y + h + gap - 2 <= b || b + d + gap - 2 <= y); }
  let { scattered } = await import('../helpers/model.js');
  for (let { place, way } of scattered({ scatter: 30, size: [40, 40, 200], ball: 1, turn: 0 })) { let [x, y] = place([0, 0, 0]), [a, b] = way([0, 1, 0]), long = Math.hypot(x, y); if (long > 1) assert.ok((x * a + y * b) / long > 0.999); }
});

test('no facet of a painted tube or turned shape is smeared, whatever the number of sides', () => {
  for (let sides of [5, 6, 9, 12, 18, 21]) for (let p of [{ type: 'tube', path: [[0, 0, 0], [0, 0, 100]], radius: 10, sides }, { type: 'turned', outline: [[10, 0], [10, 60]], sides }]) {
    let mesh = meshOf({ parts: [{ ...p, swatch: 'wood', faces: { around: 'sheets/x' }, on: { around: [0, 0, 1, 1] } }] }, ['', 'wood', 'sheets/x']);
    for (let i = 0; i < mesh.length; i += STRIDE * 3) if (mesh[i + 11] === 2) { let u = [0, 1, 2].map(k => mesh[i + k * STRIDE + 9] / 64); assert.ok(Math.max(...u) - Math.min(...u) > 1 / sides); }
  }
});
test('a side shows its area of the swatch too, if that is a painting and no other is named for the side', () => {
  let on = { 'y+': [0.25, 0.5, 0.1, 0.2] }, box = more => cleanModel({ name: 'Trial', size: [60, 60, 60], parts: [{ type: 'box', size: [40, 30, 20], swatch: 'x/trial', on, ...more }] }), names = ['', 'x/trial', 'wood'];
  let short = box({}), long = box({ faces: { 'y+': 'x/trial' } }); assert.deepEqual(short.parts[0].on, on); assert.deepEqual([...meshOf(short, names)], [...meshOf(long, names)]);
  assert.ok(!Object.keys(box({ swatch: 'wood' }).parts[0].on || {}).length);
});
