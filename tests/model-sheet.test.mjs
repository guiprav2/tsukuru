// Painting a model on a sheet, without a browser: node --test tests/model-sheet.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRIDE, cleanModel, meshOf } from '../helpers/model.js';
import { SHEET, areasOf, bleed, findAreas, layOut, sidesOf } from '../helpers/model-sheet.js';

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
