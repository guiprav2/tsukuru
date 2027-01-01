import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { install } from './fake_idb.mjs'; install();
globalThis.location = { search: '', pathname: '/editor.html' };
let { load } = await import('../helpers/yaml.js'), { STRIDE, bare, cleanModel, gaitOf, beatsOf, inAnimation, inState, meshOf, statesOf } = await import('../helpers/model.js'), body = await import('../helpers/mannequin.js'), edit = await import('../helpers/model_edit.js'), { freeSheet, sidesOf } = await import('../helpers/model_sheet.js');
let read = n => cleanModel(load(fs.readFileSync(`library/models/mannequins/mannequin_${n}.yaml`, 'utf8'))), woman = read('female'), man = read('male'), names = ['', 'cloth', 'boot'], plain = body.resetBody(man);
let meshIn = (m, pose = 'Standing') => meshOf(body.dressed(m, pose).model, names);
let spots = (m, pose, swatch) => { let mesh = meshIn(m, pose), out = []; for (let i = 0; i < mesh.length; i += STRIDE) if (swatch === undefined || mesh[i + 11] === swatch) out.push([mesh[i], mesh[i + 1], mesh[i + 2]]); return out; };
let ends = (list, i) => [Math.min(...list.map(p => p[i])), Math.max(...list.map(p => p[i]))], high = m => ends(spots(m), 2)[1];
let near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} isn't about ${b}`);

let { meshOf: areaMesh, STRIDE: STEP, TINTED } = await import('../helpers/model.js');

test('the mannequins are right, keep what is in their files, and others see ordinary models', () => {
  for (let m of [woman, man]) {
    assert.deepEqual(cleanModel(JSON.parse(JSON.stringify(bare(m)))), m);
    let d = body.dress(m); assert.equal(body.asMade(d), m); assert.equal(body.dress(m), d); assert.ok(!('body' in d) && !('poses' in d) && !('worn' in d));
    assert.equal(statesOf(d)[0], 'Standing'); assert.equal(beatsOf(d, gaitOf(d, true)), 8); assert.equal(beatsOf(d, gaitOf(d, false)), 1);
    assert.equal(meshOf(inState(d, 'Walk 2'), names).length, meshIn(m, 'Walk 2').length); assert.ok(meshOf(inAnimation(d, d.animations.find(a => a.name === 'Walking')), names).length);
  }
  let box = cleanModel({ name: 'x', size: [9, 9, 9], parts: [{ type: 'box', size: [1, 1, 1] }] }); assert.equal(body.dress(box), box);
});
test('it is the same on both sides, and closed', () => {
  let bare = body.setPose(plain, 'Standing', { turns: { left_forearm: null, right_forearm: null } }), [a, b] = ends(spots(bare), 0); near(a, -b, 0.01);
  let mesh = meshIn(plain), sum = 0; for (let i = 0; i < mesh.length; i += STRIDE * 3) { let [p, q, r] = [0, 1, 2].map(k => mesh.slice(i + k * STRIDE, i + k * STRIDE + 3)); sum += (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6; } assert.ok(sum > 20000, `${sum}`);
  // Outward faces outward on the mirrored side, too
  for (let side of [-1, 1]) { let good = 0, all = 0; for (let i = 0; i < mesh.length; i += STRIDE * 3) { let [p, q, r] = [0, 1, 2].map(k => mesh.slice(i + k * STRIDE, i + k * STRIDE + 6)); if (p[0] * side < 16) continue; let e = [0, 1, 2].map(k => q[k] - p[k]), f = [0, 1, 2].map(k => r[k] - p[k]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; all++, (good += n[0] * p[3] + n[1] * p[4] + n[2] * p[5] >= 0); } assert.ok(all > 100 && good === all, `${good} of ${all}`); }
});
test('hips have a buttcrack', () => {
  let butt = m => { let list = spots(m).filter(p => p[2] > 58 && p[2] < 72 && p[1] < 0); let mid = list.filter(p => Math.abs(p[0]) < 1), cheek = list.filter(p => Math.abs(p[0]) > 3.5 && Math.abs(p[0]) < 11); return { mid: Math.min(...mid.map(p => p[1])), cheek: Math.min(...cheek.map(p => p[1])), n: mid.length && cheek.length }; };
  let manB = butt(plain), womanB = butt(woman);
  // Crease only: midline is further in than the cheeks, without deep extra cheek sculpt
  assert.ok(manB.n && manB.cheek < manB.mid - 0.35 && manB.mid - manB.cheek < 2.5, `male crack ${JSON.stringify(manB)}`);
  assert.ok(womanB.n && womanB.cheek < womanB.mid - 0.35 && womanB.mid - womanB.cheek < 2.5, `female crack ${JSON.stringify(womanB)}`);
});
test('pussy is a painted crack coat sized by proportion, and pubes are a colorable coat covered by briefs', () => {
  // Pussy = thin blush coat (not a mesh warp). Count front crotch blush tris; keep them under halfway up the hips.
  let light = Object.assign(['', 'skin tan', 'cloth', 'faux fur', 'blush'], { light: [0.5, 0.5, 0.5, 0.4] });
  let crack = m => { let mesh = areaMesh(body.dressed(cleanModel(m), 'Standing').model, light), n = 0, low = 0, high = 0, zs = []; for (let i = 0; i < mesh.length; i += STEP) { if (mesh[i + 11] !== 4) continue; if (mesh[i + 1] <= 0 || Math.abs(mesh[i]) > 10) continue; n++; zs.push(mesh[i + 2]); if (mesh[i + 2] < 66) low++; else high++; } return { n, low, high, z0: zs.length ? Math.min(...zs) : 0, z1: zs.length ? Math.max(...zs) : 0 }; };
  assert.equal(crack(plain).n, 0, 'no crack coat without pussy');
  let deep = crack(body.setBody(plain, { pussy: 100 })), shallow = crack(body.setBody(plain, { pussy: 30 }));
  assert.ok(deep.n > 40, `pussy coat ${JSON.stringify(deep)}`);
  assert.ok(deep.n > shallow.n, `bigger at 100 than 30: ${deep.n} vs ${shallow.n}`);
  assert.ok(deep.high < deep.n * 0.15, `crack stays low, not up the belly: ${JSON.stringify(deep)}`);
  assert.ok(crack(woman).n > 20, `female mannequin defaults to a pussy coat ${JSON.stringify(crack(woman))}`);

  // Pubes sit on the mons (higher z) above the crack coat, not over it
  let fur = 1 + 0x3a2a28;
  let pubes = m => { let mesh = areaMesh(body.dressed(cleanModel(m), 'Standing').model, light), n = 0, mons = 0, overCrack = 0; for (let i = 0; i < mesh.length; i += STEP) { if (mesh[i + 11] === 3 || mesh[i + 14] === fur) { n++; if (mesh[i + 1] > 0 && Math.abs(mesh[i]) < 12) { if (mesh[i + 2] > 62 && mesh[i + 2] < 78) mons++; if (mesh[i + 2] > 48 && mesh[i + 2] < 58) overCrack++; } } } return { n, mons, overCrack }; };
  assert.equal(pubes(plain).n, 0); assert.equal(pubes(body.setBody(plain, { pubes: 'None' })).n, 0);
  let bush = body.setBody(plain, { pubes: 'Full', pussy: 60 }), lightP = body.setBody(plain, { pubes: 'Light', pussy: 60 });
  assert.ok(pubes(bush).mons > 40, `full pubes on mons ${JSON.stringify(pubes(bush))}`);
  assert.ok(pubes(bush).overCrack < pubes(bush).mons * 0.15, `pubes stay above the crack ${JSON.stringify(pubes(bush))}`);
  assert.ok(pubes(bush).mons > pubes(lightP).mons, `full denser than light: ${pubes(bush).mons} vs ${pubes(lightP).mons}`);
  assert.ok(body.materialsOf(bush).includes(body.PUBES_SWATCH));
  assert.ok(body.materialsOf(bush).includes(body.PUSSY_SWATCH));
  let dyed = body.setColor(bush, undefined, undefined, body.PUBES_SWATCH, '#221108');
  dyed = body.setColor(dyed, undefined, undefined, body.PUSSY_SWATCH, '#cc6688');
  assert.deepEqual(dyed.colors[body.PUBES_SWATCH], '#221108');
  assert.deepEqual(dyed.colors[body.PUSSY_SWATCH], '#cc6688');
  assert.deepEqual(body.anatomyDyes(bush).map(d => d.name), ['Pussy', 'Pubes']);
  assert.deepEqual(body.anatomyDyes(plain).map(d => d.name), []);
  let briefs = body.addItem(bush, { pattern: 'Briefs', swatch: 'cloth' });
  // Briefs cover the crack coat; a Full bush can peek above the waistband
  assert.equal(crack(briefs).n, 0, `briefs cover pussy coat ${JSON.stringify(crack(briefs))}`);
  assert.ok(pubes(briefs).mons < pubes(bush).mons * 0.35, `briefs cover pubes ${JSON.stringify(pubes(briefs))} vs ${JSON.stringify(pubes(bush))}`);
  // Crotchless opens the midline low; crack + mons hair still show
  let open = body.addItem(bush, { slot: 'Underwear bottom', name: 'Open', swatch: 'cloth', coats: [{ bone: 'hips', top: [80, 82, 86, 82], bottom: [70, 72, 76, 72], across: [0, 100] }, { bone: 'hips', top: [70, 76, 72, 76], bottom: [48, 0, 55, 0], across: [42, 100] }] });
  assert.ok(crack(open).n > 20, `crotchless shows pussy coat ${JSON.stringify(crack(open))}`);
  assert.ok(pubes(open).mons > pubes(briefs).mons * 3, `crotchless shows pubes ${JSON.stringify(pubes(open))}`);
});
test('every proportion changes the body, and the feet stay on the ground in every pose', () => {
  let cups = body.setBody(plain, { breasts: 'C' }), bare = meshIn(plain), full = meshIn(cups); // a breast shape needs a cup size
  // Named options (cups, shapes, pubes) sit in the 6th field; numeric sliders use least/most. pussy is coat-only (thick 0), so skip the mesh-shape check.
  for (let [key, , least, most, normal, options] of Object.values(body.PROPORTIONS).flat()) if (key !== 'pussy') for (let n of options || [least, most]) if (n !== normal) {
    let shape = key === 'breast_shape', usual = shape ? full : bare, m = body.setBody(shape ? cups : plain, { [key]: n }), mesh = meshIn(m); assert.ok(mesh.length !== usual.length || mesh.some((v, i) => Math.abs(v - usual[i]) > 0.1), key); assert.ok(mesh.every(Number.isFinite), key); near(ends(spots(m), 2)[0], 0, 0.5);
  }
  for (let m of [woman, man, body.setBody(man, { leg_length: 130, feet: 150 })]) for (let p of m.poses) near(ends(spots(m, p.name), 2)[0], 0, 1.2);
  near(high(body.setBody(plain, { height: 120 })) / high(plain), 1.2, 0.01); near(high(plain), 128, 1); assert.ok(high(body.setBody(plain, { leg_length: 120 })) > high(plain) + 10); assert.throws(() => body.setBody(plain, { tail: 3 }), /no proportion/);
  assert.equal(body.setBody(body.setBody(plain, { head: 120 }), { head: null }).body, undefined); assert.equal(body.setBody(plain, { head: 999 }).body.head, 160);
});
test('cup sizes get wider and fuller, not only longer, and old numbers become one', () => {
  let shape = c => { let list = spots(body.setBody(plain, { breasts: c })), flat = spots(plain), chest = l => l.filter(p => p[2] > 82 && p[2] < 106 && p[1] > 0), out = Math.max(...chest(list).map(p => p[1])) - Math.max(...chest(flat).map(p => p[1])), line = chest(list).filter(p => p[1] > Math.max(...chest(flat).map(q => q[1])) + 0.3); return { out, wide: line.length ? ends(line, 0)[1] - Math.min(...line.filter(p => p[0] > 0).map(p => p[0])) : 0 }; };
  let all = body.CUPS.slice(1).map(shape); for (let i = 1; i < all.length; i++) assert.ok(all[i].out > all[i - 1].out && all[i].wide > all[i - 1].wide - 0.4, JSON.stringify(all)); assert.ok(all.at(-1).wide > all[0].wide + 1.5 && all.at(-1).out < all.at(-1).wide, JSON.stringify(all));
  assert.equal(body.setBody(plain, { breasts: 'c' }).body.breasts, 'C'); assert.equal(body.setBody(woman, { breasts: null }).body.breasts, undefined); assert.throws(() => body.setBody(plain, { breasts: 'Z' }), /one of None, A/);
  assert.equal(cleanModel({ ...man, body: { breasts: 45 } }).body.breasts, 'C'); assert.equal(cleanModel({ ...man, body: { breasts: 0 } }).body, undefined); assert.throws(() => cleanModel({ ...man, body: { breasts: 'Q' } }), /can't be right/);
});
test('breast shapes differ at the same cup size, and only matter with one', () => {
  let names = Object.keys(body.CUP_SHAPES), of = (shape, breasts = 'D') => spots(body.setBody(plain, { breasts, breast_shape: shape })), tip = list => list.filter(p => p[2] > 75 && p[2] < 106 && p[0] > 0).reduce((a, p) => (p[1] > a[1] ? p : a), [0, -99, 0]);
  assert.equal(new Set(names.map(n => tip(of(n)).map(v => v.toFixed(2)).join())).size, names.length);
  assert.ok(tip(of('Perky'))[2] > tip(of('Standard'))[2] && tip(of('Standard'))[2] > tip(of('Heavy'))[2]); assert.ok(tip(of('Shallow'))[1] < tip(of('Standard'))[1]); assert.ok(tip(of('Wide-set'))[0] > tip(of('Close-set'))[0]);
  assert.deepEqual(of('Heavy', 'None'), of('Standard', 'None'));
  let heavy = body.setBody(plain, { breasts: 'D', breast_shape: 'heavy' }); assert.equal(cleanModel(heavy).body.breast_shape, 'Heavy'); assert.equal(body.setBody(heavy, { breast_shape: 'Standard' }).body.breast_shape, undefined); assert.throws(() => cleanModel({ ...man, body: { breast_shape: 'Odd' } }), /can't be right/); assert.throws(() => cleanModel({ ...man, body: { breast_shape: 3 } }), /can't be right/);
});
test('things to wear hide the body under them, follow its shape, and can be mixed', () => {
  let m = body.addItem(plain, { slot: 'Torso', name: 'Shirt', covers: ['Torso', 'Arms'], swatch: 'cloth' });
  assert.deepEqual(m.worn, { Torso: 'Shirt' }); assert.ok(!body.isWorn(m, edit.find(m, 'Trunk'))); cleanModel(m);
  m = body.addItem(m, { slot: 'Feet', name: 'Boots', swatch: 'boot' }); assert.deepEqual(m.worn, { Torso: 'Shirt', Feet: 'Boots' });
  let wide = body.setBody(m, { belly: 100, chest: 140, breasts: 'D' }), naked = body.wear(wide, 'Torso', null), front = list => ends(list.filter(p => Math.abs(p[0]) < 8 && p[2] > 70 && p[2] < 105), 1)[1];
  assert.ok(front(spots(wide, 'Standing', 1)) > front(spots(naked)) - 0.01, 'the shirt is around the belly'); assert.ok(front(spots(naked)) > front(spots(plain)) + 5);
  assert.equal(spots(naked, 'Standing', 1).length, 0); assert.ok(spots(naked, 'Standing', 2).length > 0); assert.equal(meshIn(body.wear(naked, 'Feet', null)).length, meshIn(body.setBody(plain, wide.body)).length);
  let two = body.addItem(m, { slot: 'Torso', name: 'Coat', loose: 2 }); assert.equal(two.worn.Torso, 'Coat'); assert.ok(body.isWorn(two, edit.find(two, 'Upper arm')), 'the coat has no sleeves'); assert.throws(() => body.addItem(two, { slot: 'Torso', name: 'Coat' }), /already/); assert.throws(() => body.wear(two, 'Hat', 'Fez'), /no "Fez"/);
  let renamed = body.renameItem(two, 'Torso', 'Coat', 'Cape'); assert.equal(renamed.worn.Torso, 'Cape'); let gone = body.removeItem(renamed, 'Torso', 'Cape'); assert.equal(gone.worn.Torso, undefined); assert.deepEqual(gone.wardrobe, m.wardrobe); assert.ok(!JSON.stringify(gone.parts).includes('Cape'));
});
test('underwear is cloth on the body: skin shows around it, none is under it, and armor covers it all', () => {
  let colors = m => { let mesh = areaMesh(body.dressed(m, 'Standing').model, ['', 'cloth', 'plate']), n = [0, 0, 0]; for (let i = 0; i < mesh.length; i += STEP * 3) { let [a, b, c] = [0, 1, 2].map(j => mesh.slice(i + j * STEP, i + j * STEP + 3)), u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]); n[mesh[i + 11]] += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return n; };
  let [skin] = colors(plain), socks = body.addItem(plain, { pattern: 'Thigh-highs', swatch: 'cloth' }), [left, cloth] = colors(socks);
  assert.ok(cloth > 500); assert.ok(Math.abs(left + cloth - skin) < skin * 0.002, 'painted on, nothing gets larger or lost'); assert.deepEqual(socks.worn, { Stockings: 'Thigh-highs' });
  let bra = body.addItem(socks, { slot: 'Underwear top', name: 'Bra', swatch: 'cloth', coats: [{ bone: 'torso', top: [64, 58, 42, 58], bottom: [31, 31, 31, 31] }, { bone: 'torso', bottom: [55, 50, 42, 50], across: [40, 52] }] }); cleanModel(bra); assert.ok(colors(bra)[1] > cloth + 200); assert.ok(colors(bra)[0] < left, 'no skin under it');
  let armor = body.addItem(bra, { slot: 'Armor', name: 'Plate', covers: ['Torso'], swatch: 'plate' }); assert.equal(armor.wardrobe.at(-1).hides.Torso, 'all'); assert.ok(Math.abs(colors(armor)[1] - cloth) < 1, 'only the stockings are left'); assert.ok(!body.wears(armor)({ slot: 'Underwear top', item: 'Bra' }));
  for (let name of Object.keys(body.PATTERNS)) { let m = body.addItem(plain, { pattern: name, swatch: 'cloth' }); cleanModel(m); assert.ok(colors(m)[1] > 100, name); }
  let one = body.setCoat(socks, 'Stockings', 'Thigh-highs', 0, { only: 'left' }), x = spots(one, 'Standing', 1).filter(p => p[2] > 45).map(p => p[0]); assert.ok(x.every(n => n > 0), 'only on the left thigh');
  assert.equal(body.setCoat(one, 'Stockings', 'Thigh-highs', 0, null).wardrobe[0].coats.length, 2); assert.throws(() => body.setCoat(one, 'Stockings', 'Thigh-highs', 0, { bone: 'tail' }), /can't be right/); assert.throws(() => body.addItem(plain, { pattern: 'Kilt' }), /no pattern/);
  assert.equal(body.bringItem(man, bra, 'Underwear top', 'Bra').wardrobe[0].coats.length, 2);
});
test('underwear tops cover underwear bottoms and garter belts where they overlap', () => {
  // Camisole (Underwear top) must paint over Crotchless briefs and Lace garter belt on the shared hips band
  let undies = cleanModel(load(fs.readFileSync('library/models/wardrobes/underwear.yaml', 'utf8')));
  let m = body.wear(body.wear(body.wear(undies, 'Underwear bottom', 'Crotchless briefs'), 'Belt', 'Lace garter belt'), 'Underwear top', 'Camisole');
  let light = Object.assign(['', 'lace pattern', 'cotton', 'satin'], { light: [0.5, 0.5, 0.5, 0.4] });
  let mesh = areaMesh(body.dressed(cleanModel(m), 'Standing').model, light), cottonZ = [], underAbove = 0;
  for (let i = 0; i < mesh.length; i += STEP) {
    if (mesh[i + 1] <= 0 || Math.abs(mesh[i]) > 16) continue;
    if (mesh[i + 11] === 2) cottonZ.push(mesh[i + 2]);
  }
  let hem = Math.min(...cottonZ);
  for (let i = 0; i < mesh.length; i += STEP) {
    if (mesh[i + 1] <= 0 || Math.abs(mesh[i]) > 16) continue;
    // lace pattern (1) or satin suspenders (3) above the camisole hem = wrong layer
    if ((mesh[i + 11] === 1 || mesh[i + 11] === 3) && mesh[i + 2] > hem + 1) underAbove++;
  }
  assert.ok(cottonZ.length > 1000, 'camisole is there');
  assert.ok(underAbove < 80, `briefs and garter stay under the camisole (${underAbove} tris above the hem)`);
});
test('stockings cover garter belts where they overlap on the thighs', () => {
  // Lace garter (lace pattern) under Sheer red thigh-highs (cotton): straps along the thigh must not show
  let undies = cleanModel(load(fs.readFileSync('library/models/wardrobes/underwear.yaml', 'utf8')));
  let m = body.wear(body.wear(undies, 'Belt', 'Lace garter belt'), 'Stockings', 'Sheer red thigh-highs');
  let light = Object.assign(['', 'lace pattern', 'cotton'], { light: [0.5, 0.5, 0.5] });
  let mesh = areaMesh(body.dressed(cleanModel(m), 'Standing').model, light), cottonN = 0, laceOnThigh = 0;
  for (let i = 0; i < mesh.length; i += STEP) {
    // mid-thigh outer band where suspenders and stocking overlap
    if (mesh[i + 2] < 35 || mesh[i + 2] > 55 || Math.abs(mesh[i]) < 8) continue;
    if (mesh[i + 11] === 2) cottonN++;
    if (mesh[i + 11] === 1) laceOnThigh++;
  }
  assert.ok(cottonN > 200, 'stockings are on the thighs');
  assert.ok(laceOnThigh < 80, `garter stays under stockings on the thighs (${laceOnThigh} lace tris)`);
});
test('heels lift the body and slope the foot, and the toes stay flat', () => {
  let m = body.setItem(body.addItem(plain, { slot: 'Feet', name: 'Heels', covers: [] }), 'Feet', 'Heels', { heel: 5, sole: 1 }); cleanModel(m); near(high(m) - high(plain), 6, 0.2); near(ends(spots(m), 2)[0], 1, 0.2);
  near(high(body.wear(m, 'Feet', null)), high(plain), 0.01); assert.equal(body.setItem(m, 'Feet', 'Heels', { heel: 0, sole: 0 }).wardrobe[0].heel, undefined);
});
test('a helmet can hide the hair, and only its own', () => {
  let hair = body.addItem(plain, { slot: 'Hair', name: 'Bun', covers: ['Head'] }), m = body.addItem(hair, { slot: 'Hat', name: 'Helmet', covers: ['Head'] }), shows = (m, item) => { let there = body.wears(m); return there({ slot: item === 'Bun' ? 'Hair' : 'Hat', item }); };
  assert.ok(shows(m, 'Bun') && shows(m, 'Helmet')); m = body.setHides(m, 'Hat', 'Helmet', 'Hair', 'all'); assert.ok(!shows(m, 'Bun') && shows(m, 'Helmet')); assert.ok(shows(body.wear(m, 'Hat', null), 'Bun')); cleanModel(m);
});
test('clothes go from one character to another', () => {
  let from = body.addItem(woman, { slot: 'Legs', name: 'Trousers', swatch: 'cloth' }), to = body.bringItem(man, from, 'Legs', 'Trousers'); assert.deepEqual(to.worn, { Legs: 'Trousers' }); assert.ok(spots(to, 'Standing', 1).length); assert.equal(body.bringItem(to, from, 'Legs', 'Trousers').wardrobe.length, 1); assert.equal(man.wardrobe, undefined);
  assert.throws(() => body.bringItem(man, woman, 'Legs', 'Skirt'), /no "Skirt"/);
});
test('every character has a walk and poses of its own', () => {
  let proud = body.makeWalk(man, { lean: -10, swing: 50, stride: 40, speed: 8 }); cleanModel(proud);
  assert.notDeepEqual(proud.poses, man.poses); assert.equal(proud.poses.length, man.poses.length); assert.equal(proud.animations.find(a => a.name === 'Walking').fps, 8); assert.equal(man.animations.find(a => a.name === 'Walking').fps, 12); assert.throws(() => body.makeWalk(man, { hop: 1 }), /no "hop"/);
  let { model, name } = body.addPose(proud, 'Wave', 'Standing'); model = body.setPose(model, name, { turns: { right_upper_arm: [0, 150, 0] } }); assert.ok(high(plain) < 130 && ends(spots(model, 'Wave').filter(p => p[0] < -20), 2)[1] > 120, 'the right hand is up'); assert.ok(ends(spots(body.swapSides(model, 'Wave'), 'Wave').filter(p => p[0] > 20), 2)[1] > 120);
  let other = body.renamePose({ ...model, animations: [...model.animations, { name: 'Hello', states: ['Wave', 'Standing'], fps: 3 }] }, 'Wave', 'Greet'); assert.deepEqual(other.animations.at(-1).states, ['Greet', 'Standing']); assert.throws(() => body.renamePose(other, 'Greet', 'Standing'), /already/); cleanModel(other);
});
test('a body can be made from nothing, and wrong ones are said', () => {
  let m = body.startBody(cleanModel({ name: 'New', size: [40, 30, 100], parts: [] })); cleanModel(m); assert.ok(body.isPerson(m)); meshIn(m); m = edit.addPart(m, body.pathOfBone(m, 'head'), { ...edit.NEW.box, size: [8, 8, 8] }); assert.ok(high(m) > 85);
  let legs = body.pathOfBone(m, 'thigh'), twice = edit.addPart(m, [0], edit.partAt(m, legs)); assert.match(body.wrongBody(twice), /only have one thigh/); assert.throws(() => cleanModel(twice), /only have one thigh/); assert.throws(() => cleanModel(edit.changePart(m, legs, p => ({ ...p, rotate: [9, 0, 0] }))), /Turn it in a pose/);
});
test('clicks find parts on the shaped, posed body, on both sides, and handles are where they are', () => {
  let m = body.addItem(woman, { slot: 'Hands', name: 'Gloves', swatch: 'cloth' }), pose = 'Walk 1', shown = body.dressed(m, pose).model;
  for (let name of ['Skull', 'Trunk', 'Lower leg']) { let path = edit.find(m, name), frame = body.frameOn(m, path, pose), part = edit.partAt(m, path), [from, to] = edit.boundsOf(part), at = edit.onPicture(frame.place(from.map((n, i) => (n + to[i]) / 2)), 0), hit = edit.pick(m, 0, at.slice(0, 2), pose, shown); assert.ok(hit, name); if (name !== 'Lower leg') assert.deepEqual(hit.path, path); assert.equal(body.pickedAt(m, path), path.length); }
  let hits = new Set(); for (let x = -40; x < 40; x += 4) for (let y = -170; y < 10; y += 6) { let hit = edit.pick(m, 0, [x, y], pose, shown); if (hit) assert.ok(body.isWorn(m, hit.path)), hits.add(edit.partAt(m, hit.path).name); } for (let n of ['Foot', 'Skull', 'Palm', 'Thigh']) assert.ok(hits.has(n), n);
  let frame = body.frameOn(m, edit.find(m, 'Trunk'), pose); for (let v of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { let n = Math.hypot(...frame.parent.way(v)); assert.ok(n > 0.4 && n < 2.5, `${n}`); }
});
test('only what is worn gets painted, and other clothes keep their paint', () => {
  let box = { ...edit.NEW.box, name: 'Buckle', swatch: 'cloth' }, m = body.addItem(plain, { slot: 'Belt', name: 'Belt', covers: [] }); m = edit.addPart(m, body.pathOfBone(m, 'hips'), { ...box, at: [0, 20, 5], slot: 'Belt', item: 'Belt', faces: { 'y+': 'sheets/x' }, on: { 'y+': [0, 0, 1, 1] } });
  assert.ok(sidesOf(m).some(s => s.name.includes('Buckle'))); let off = body.wear(m, 'Belt', null); assert.ok(!sidesOf(off).some(s => s.name.includes('Buckle'))); assert.equal(freeSheet(m, 'sheets/x'), 'sheets/x'); assert.equal(freeSheet(off, 'sheets/x'), 'sheets/x_2');
});
test('new characters start from a mannequin', async () => {
  globalThis.fetch = async url => { let file = String(url).replace(/^(https?:\/\/[^/]*)?\//, '').replace(/\?.*/, ''); return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('', { status: 404 }); };
  let files = await import('../helpers/projects.js'), { newFile, settings } = await import('../helpers/new_file.js'), { listBodies, loadModel } = await import('../helpers/models.js'), p = await files.createProject('A'), set = settings(); await files.useProject(p.id);
  let ids = (await listBodies()).map(b => b.id); assert.deepEqual(ids, ['mannequins/mannequin_female', 'mannequins/mannequin_male']);
  set.model.from = ids[0]; await files.writeFile('models/people/ana.yaml', await newFile('models/people/ana.yaml', set)); let ana = body.asMade(await loadModel('people/ana')); assert.equal(ana.name, 'ana'); assert.deepEqual(ana.parts, woman.parts); assert.deepEqual(ana.body, woman.body); assert.equal((await listBodies()).at(-1).id, 'people/ana');
});
test('colors of clothes, of the body and of single parts', () => {
  let light = Object.assign(['', 'cloth', 'plate'], { light: [0, 0.8, 0.5] }), dyes = m => { let mesh = areaMesh(body.dressed(cleanModel(m), 'Standing').model, light), out = new Set(); for (let i = 0; i < mesh.length; i += STEP) out.add(`${mesh[i + 11]} ${mesh[i + 14] ? '#' + (mesh[i + 14] - 1).toString(16).padStart(6, '0') : ''}`); return [...out]; };
  let m = body.addItem(body.addItem(plain, { slot: 'Hat', name: 'Cap', covers: ['Head'], swatch: 'plate' }), { pattern: 'Thigh-highs', swatch: 'cloth', color: '#FF88CC' }); assert.ok(dyes(m).includes('1 #ff88cc')); assert.ok(dyes(m).includes('2 '));
  m = body.setColor(m, 'Hat', 'Cap', 'plate', '#102030'); assert.ok(dyes(m).includes('2 #102030')); assert.ok(!dyes(m).includes('2 ')); let [skin] = body.materialsOf(m); assert.ok(skin); m = body.setColor(m, undefined, undefined, skin, '#aa7755'); assert.ok(dyes(m).includes('0 #aa7755')); assert.deepEqual(cleanModel(m).colors, { [skin]: '#aa7755' });
  assert.ok(!dyes(body.setColor(m, 'Hat', 'Cap', 'plate', null)).includes('2 #102030')); assert.throws(() => body.setColor(m, 'Hat', 'Cap', 'plate', 'red'), /such as/); assert.throws(() => body.setColor(m, 'Hat', 'Cap', 'wool', '#ffffff'), /has the swatch/); assert.throws(() => cleanModel({ ...m, colors: { x: 'url(1)' } }), /can't be right/);
  assert.deepEqual(body.bringItem(plain, m, 'Stockings', 'Thigh-highs').wardrobe[0].colors, { cloth: '#ff88cc' }); let box = { name: 'x', size: [9, 9, 9], parts: [{ type: 'box', size: [2, 2, 2], swatch: 'cloth', tint: '#010203' }] }; assert.ok(areaMesh(cleanModel(box), light)[14] === 1 + 0x010203); assert.throws(() => cleanModel({ ...box, parts: [{ ...box.parts[0], tint: 'pink' }] }), /color/);
});
test('every color gets through the shader as it is', () => { // in floats, as TINTED does it
  assert.match(TINTED, /n = tint\.x - 1\.0/); let f = Math.fround; for (let hex of ['8fc8ff', 'ffffff', '000000', 'ff00ff', '7fffff', '800001', '010203']) { let n = f(f(1 + parseInt(hex, 16)) - 1), back = [Math.floor(f(n / 65536)), Math.floor(f(n / 256)) % 256, n % 256]; assert.equal(back.map(x => x.toString(16).padStart(2, '0')).join(''), hex); }
});
for (let [file, least] of [['underwear', 40], ['gyaru', 25], ['gothic_lolita', 30], ['street_and_formal', 40], ['traditional_and_costumes', 37], ['tails', 1]]) test(`all of the wardrobe ${file} fits both mannequins`, async () => {
  let fs = await import('node:fs'), from = cleanModel(load(fs.readFileSync(`library/models/wardrobes/${file}.yaml`, 'utf8'))), about = load(fs.readFileSync('media/models/swatches.yaml', 'utf8')).names; assert.ok(from.wardrobe.length >= least); assert.ok(fs.readFileSync('library/models.yaml', 'utf8').includes(`wardrobes/${file}`));
  for (let { slot, name } of from.wardrobe) for (let who of [plain, man]) { let m = body.bringItem(who, from, slot, name), its = body.materialsOf(m, slot, name); assert.deepEqual(m.worn, { [slot]: name }); assert.ok(its.length && its.every(s => about.includes(s)), name); assert.ok(Object.keys(m.wardrobe[0].colors).every(s => its.includes(s)), `${name} has colors for what isn't there`); }
  if (!['underwear', 'tails'].includes(file)) assert.ok(from.outfits.length >= 5); for (let { name, worn } of from.outfits || []) for (let who of [plain, man]) { let m = cleanModel(body.bringOutfit(who, from, name)); assert.deepEqual(m.worn, worn); assert.deepEqual(body.bringOutfit(m, from, name).wardrobe, m.wardrobe, 'nothing twice'); }
});
test('a tail that swings does so on whoever gets it, and stays in poses that it has no shape for', () => {
  let from = cleanModel(load(fs.readFileSync('library/models/wardrobes/tails.yaml', 'utf8'))), tail = (m, pose) => { let list = spots(m, pose, 1); assert.ok(list.length, pose); return list.map(p => p.map(n => n.toFixed(1)).join()).join(' '); }, names = ['', 'cotton'], spots = (m, pose) => { let mesh = meshOf(body.dressed(m, pose).model, names), out = []; for (let i = 0; i < mesh.length; i += STRIDE) if (mesh[i + 11] === 1) out.push([...mesh.slice(i, i + 3)]); return out; };
  for (let who of [plain, woman]) {
    let m = cleanModel(body.bringItem(who, from, 'Tail', 'Cat tail')), stand = m.animations.find(a => a.name === 'Standing'), walk = m.animations.find(a => a.name === 'Walking');
    assert.equal(stand.states.length, 8); assert.deepEqual(walk, who.animations.find(a => a.name === 'Walking')); for (let a of who === plain ? [stand, walk] : [stand]) { let some = a.states.filter((_, i) => i % 3 === 0); assert.equal(new Set(some.map(s => tail(m, s))).size, some.length, a.name); }
    let own = who.poses.find(p => p.name === 'Standing'); for (let s of stand.states) assert.deepEqual(m.poses.find(p => p.name === s).turns, own.turns); assert.ok(!statesOf(body.dress(m)).some(s => s.startsWith('Crawl')));
    assert.equal(body.bringItem(m, from, 'Tail', 'Cat tail').wardrobe.length, 1, 'nothing twice'); assert.equal(who.poses.length, 9);
    let { model: wave } = body.addPose(m, 'Wave', 'Standing'); assert.equal(tail(wave, 'Wave'), tail(m, 'Standing')); assert.ok(!spots(body.wear(wave, 'Tail', null), 'Wave').length);
  }
  // "All fours" is a single frame of crawling for some
  let down = { ...plain, poses: [...plain.poses, { name: 'Crawl 3', turns: { hips: [80, 0, 0] } }], animations: [...plain.animations, { name: 'All fours', states: ['Crawl 3'], fps: 6 }] }, low = cleanModel(body.bringItem(down, from, 'Tail', 'Cat tail')), fours = low.animations.find(a => a.name === 'All fours');
  assert.equal(fours.states.length, 8); assert.notEqual(tail(low, fours.states[0]), tail(low, fours.states[3])); for (let s of fours.states) assert.deepEqual(low.poses.find(p => p.name === s).turns, { hips: [80, 0, 0] });
  let busy = { ...plain, animations: plain.animations.map(a => (a.name === 'Standing' ? { ...a, states: ['Standing', 'Walk 3'] } : a)) }; assert.deepEqual(body.bringItem(busy, from, 'Tail', 'Cat tail').animations, busy.animations, 'who moves already keeps that');
});
test('arms hang further out with narrow shoulders and wide hips, but not when raised', () => {
  let bare = { ...plain, body: {} }, hand = (body_, pose = 'Standing') => body.dressed({ ...bare, body: body_ }, pose).places.left_hand([0, 0, 0])[0], usual = hand({});
  for (let b of [{ shoulders: 65 }, { hips: 130 }, { shoulders: 70, arm_length: 72 }]) { let off = hand(b), more = 13 * ((b.hips || 100) / 100 - 1); assert.ok(off > usual + more - 1 && off < usual + more + 2.5, `${JSON.stringify(b)}: ${off} for ${usual}`); }
  let out = (b, turn) => body.armsOut(body.warps({ ...bare, body: b }), turn); assert.equal(out({}, [0, 8]), 0); assert.equal(out({ shoulders: 140 }, [0, 8]), 0); assert.ok(out({ shoulders: 65 }, [0, 8]) > 5); assert.equal(out({ shoulders: 65 }, [0, 120]), 0); assert.ok(out({ shoulders: 65 }, [80, 0]) < 2);
  let last = 0; for (let n = 100; n >= 65; n -= 5) { let now = out({ shoulders: n }, [0, 8]); assert.ok(now >= last && now - last < 3); last = now; }
});
test('the same thing is only brought once, and keeps its colors here', () => {
  let from = body.addItem(woman, { slot: 'Legs', name: 'Trousers', swatch: 'cloth' }), one = body.bringItem(man, from, 'Legs', 'Trousers'), dyed = body.setColor(one, 'Legs', 'Trousers', 'cloth', '#123456'), again = body.bringItem(body.wear(dyed, 'Legs', null), from, 'Legs', 'Trousers');
  assert.deepEqual(again.worn, { Legs: 'Trousers' }); assert.equal(again.wardrobe.length, 1); assert.deepEqual(again.wardrobe[0].colors, { cloth: '#123456' });
  let other = body.bringItem(one, body.addItem({ ...woman, wardrobe: [], worn: {} }, { slot: 'Legs', name: 'Trousers', covers: [] }), 'Legs', 'Trousers'); assert.equal(other.wardrobe.length, 2);
});
test('skirts and capes follow the legs on hands and knees, outside of the body and over the floor, and stay as they are otherwise', () => {
  let ring = (r, z) => Array.from({ length: 24 }, (_, i) => [Math.cos((i / 12) * Math.PI) * r, Math.sin((i / 12) * Math.PI) * r * 0.9, z]), skirt = { type: 'skin', name: 'Skirt', swatch: 'cloth', slot: 'Legs', item: 'Skirt', sections: [ring(12, 11), ring(15, 3), ring(17, -6), ring(18, -15), ring(19, -24), ring(20, -33)] };
  let on = m => ({ ...m, wardrobe: [...(m.wardrobe || []), { slot: 'Legs', name: 'Skirt', hides: {} }], worn: { ...m.worn, Legs: 'Skirt' }, parts: m.parts.map(function look(p) { return p.bone === 'hips' ? { ...p, parts: [...p.parts, skirt] } : p.parts ? { ...p, parts: p.parts.map(look) } : p; }) });
  let turns = { hips: [82, 0, 0], torso: [7, 0, 0], left_thigh: [90, 0, 0], right_thigh: [74, 0, 0], left_shin: [-85, 0, 0], right_shin: [-68, 0, 0], left_foot: [-52, 0, 0], right_foot: [-52, 0, 0] }, m = on(plain);
  m = body.setPose(body.addPose(m, 'Crawl').model, 'Crawl', { turns, up: 3 });
  let cloth = pose => spots(m, pose, 1), hips = body.dressed(m, 'Crawl').places.hips([0, 0, 0]), crawl = cloth('Crawl');
  assert.ok(ends(crawl, 2)[0] > -0.01); assert.ok(ends(crawl, 1)[0] > hips[1] - 34, 'it still sticks out behind'); assert.ok(ends(crawl, 2)[0] < hips[2] - 18, "it doesn't hang down");
  // The seat is under it: nothing of the body is further back and up than the cloth there
  let back = list => Math.max(...list.filter(p => Math.abs(p[0]) < 4 && p[2] > hips[2]).map(p => hips[1] - p[1])), bodyOnly = spots(body.wear(m, 'Legs', null), 'Crawl'); assert.ok(back(crawl) > back(bodyOnly));
  let stiff = body.dressed(m, 'Walk 1'), { place } = { place: stiff.places.hips }, walk = cloth('Walk 1'); for (let q of skirt.sections.flat()) { let p = place(q); assert.ok(walk.some(w => Math.hypot(...w.map((n, i) => n - p[i])) < 0.02)); }
});
test('something with a shape for some poses stays in its first one in all others, in animations too', () => {
  let bell = (name, x) => ({ name, type: 'box', size: [4, 4, 4], at: [x, -14, 0], slot: 'Tail', item: 'Bell', when: name }), into = p => (p.bone === 'hips' ? { ...p, parts: [...p.parts, bell('Walk 1', 0), bell('Walk 2', 3)] } : p);
  let m = cleanModel({ ...JSON.parse(JSON.stringify(bare(man))), wardrobe: [...(man.wardrobe || []), { slot: 'Tail', name: 'Bell', hides: {} }], worn: { ...man.worn, Tail: 'Bell' }, parts: man.parts.map(into) }), off = body.wear(m, 'Tail', null), d = body.dress(m), without = body.dress(off);
  let long = (x, state) => meshOf(inState(x, state), names).length, more = long(d, 'Walk 1') - long(without, 'Walk 1'); assert.ok(more > 0);
  assert.ok(long(d, 'Walk 2') > long(without, 'Walk 2')); for (let state of ['Walk 5', 'Standing']) assert.equal(long(d, state) - long(without, state), more, state);
});
test('cloth with a shape made for a pose is not draped once more in it', () => {
  let ring = (r, z) => Array.from({ length: 24 }, (_, i) => [Math.cos((i / 12) * Math.PI) * r, Math.sin((i / 12) * Math.PI) * r * 0.9, z]), skirt = when => ({ type: 'skin', name: 'Skirt', swatch: 'cloth', slot: 'Legs', item: 'Skirt', sections: [ring(12, 11), ring(15, 3), ring(18, -15), ring(20, -33)], ...(when && { when }) });
  let start = body.addPose(plain, 'Perched', 'Standing').model, of = list => { let m = { ...start, wardrobe: [...(plain.wardrobe || []), { slot: 'Legs', name: 'Skirt', hides: {} }], worn: { ...plain.worn, Legs: 'Skirt' }, parts: start.parts.map(p => (p.bone === 'hips' ? { ...p, parts: [...p.parts, ...list] } : p)) }; return body.setPose(m, 'Perched', { turns: { left_thigh: [70, 0, 0], right_thigh: [70, 0, 0] } }); };
  let ahead = list => { let m = of(list); return ends(spots(m, 'Perched', 1), 1)[1] - body.dressed(m, 'Perched').places.hips([0, 0, 0])[1]; }; near(ahead([skirt('Standing'), skirt('Perched')]), 18, 1); assert.ok(ahead([skirt()]) > 22, 'others still are draped');
});
