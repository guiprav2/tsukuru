// 3D models (helpers/model.js) and the swatches that they're painted with. The project's are files in media/models/, listed in
// models.json and swatches.json. Those made or changed on this computer are in IndexedDB, and count before the project's.
import { bare, cleanModel, isModelName, isPainting, know, modelsIn } from './model.js';
import { get, hear, keys, remove, set, tell } from './db.js';

let kept = new Map(), url = file => `${(globalThis.rootPrefix || '/').replace(/\/$/, '')}/media/models/${file}`;
let once = (key, load) => { if (!kept.has(key)) kept.set(key, load().catch(err => { kept.delete(key); throw err; })); return kept.get(key); };
let json = async file => { let res = await fetch(url(file), { cache: 'no-cache' }); if (!res.ok) throw new Error(`media/models/${file} isn't there`); return res.json(); };
let changed = key => { if (key.startsWith('model.')) forget(key.slice(6)); for (let k of kept.keys()) if (k === key || (key.startsWith('swatch') && k.startsWith('swatch'))) kept.delete(k); };
hear(what => what.model && changed(what.model));
let say = key => (changed(key), tell({ model: key }));

let ofProject = () => once('list', () => json('models.json').catch(() => []));

// { id, own: whether it's kept on this computer, project: whether there's a file for it }
export async function listModels() {
  let own = (await keys('model.')).map(k => k.slice(6)), project = await ofProject();
  return [...new Set([...project, ...own])].sort().map(id => ({ id, own: own.includes(id), project: project.includes(id) }));
}
// An id that isn't taken, from a name
export async function newModelId(name) {
  let base = name.toLowerCase().normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'model', taken = (await listModels()).map(m => m.id), id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}
// Models can have others in them, which load along: first those farthest in. made: those ready so far, within: the ids of all that are in each
let made = new Map(), within = new Map(), rawOf = id => once(`raw.${id}`, async () => (await get(`model.${id}`)) || (isModelName(id) ? await json(`${id}.json`) : null));
let forget = id => { for (let x of [id, ...[...within].filter(([, all]) => all.has(id)).map(([x]) => x)]) made.delete(x), kept.delete(`model.${x}`); kept.delete(`raw.${id}`); };
export let loadModel = id => once(`model.${id}`, async () => {
  let visit = async (x, chain) => {
    if (made.has(x)) return void know(x, made.get(x));
    let raw = await rawOf(x), all = new Set();
    for (let y of modelsIn(raw)) if (y !== x && !chain.includes(y)) await visit(y, [...chain, x]).then(() => { all.add(y), within.get(y)?.forEach(z => all.add(z)); }, () => all.add(y)); // one that isn't there leaves a gap, not an error
    let model = cleanModel(raw);
    made.set(x, model), within.set(x, all), know(x, model);
  };
  await visit(id, []);
  return made.get(id);
});
// Before cleaning something that isn't kept yet: loads the models in it
export let loadInside = async model => { await Promise.all(modelsIn(model).map(id => loadModel(id).catch(() => null))); return model; };
export let hasInside = (id, other) => id === other || !!within.get(id)?.has(other);
export async function saveModel(id, model) { await set(`model.${id}`, bare(model)); say(`model.${id}`); }
// Back to the project's, if there's a file for it
export async function deleteModel(id) { await remove(`model.${id}`); await remove(`model-pictures.${id}`); say(`model.${id}`); }

// Paintings to work from: { [side]: { blob, x, y, w, h } }, on the picture from the middle of the floor under the model
export let loadPictures = async id => (await get(`model-pictures.${id}`)) || {};
export let savePictures = (id, pictures) => set(`model-pictures.${id}`, pictures);

export let SWATCH = 64; // px, their width and height
export async function saveSwatch(name, pixels) { await set(`swatch.${name}`, { pixels }); say('swatches'); }
export async function deleteSwatch(name) { await remove(`swatch.${name}`); say('swatches'); }

// { size, names, own: the names of those kept on this computer, pixels: RGBA, one square under the other }. Those that shine by
// themselves have no opacity. The first one, without a name, is for parts whose swatch isn't there.
export let loadSwatches = () => once('swatches', async () => {
  let about = await json('swatches.json'), img = new Image(), own = (await keys('swatch.')).map(k => k.slice(7));
  img.src = url('swatches.png');
  await img.decode();
  let ctx = Object.assign(document.createElement('canvas'), { width: SWATCH, height: SWATCH * about.names.length }).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  let painted = await json('paintings.json').catch(() => ({})), mine = (await get('paintings')) || {}, all = { ...painted, ...mine }, there = new Map();
  let names = ['', ...new Set([...about.names, ...own, ...Object.keys(all)])], pixels = new Uint8Array(names.length * SWATCH * SWATCH * 4), one = SWATCH * SWATCH * 4;
  for (let i = 0; i < one; i++) pixels[i] = i % 4 === 3 ? 255 : (Math.floor(i / 4 / 8) + Math.floor(i / 4 / SWATCH / 8)) % 2 ? 128 : 104;
  for (let [i, name] of names.entries()) {
    if (!i) continue;
    if (isPainting(name)) { let rgb = [1, 3, 5].map(n => parseInt(all[name][0].slice(n, n + 2), 16)); for (let j = 0; j < one; j++) pixels[i * one + j] = rgb[j % 4] ?? 255; continue; } // until it's loaded
    let from = own.includes(name) ? (await get(`swatch.${name}`)).pixels : ctx.getImageData(0, about.names.indexOf(name) * SWATCH, SWATCH, SWATCH).data;
    pixels.set(from, i * one);
    if (!own.includes(name) && about.glow.includes(name)) for (let j = 3; j < one; j += 4) pixels[i * one + j] = 0;
  }
  names.high = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v[1]])); // for how many times their width paintings are high
  let once = new Map(), painting = name => { // loads one, as an image
    if (!once.has(name)) once.set(name, (async () => { let img = new Image(), blob = mine[name] && (await get(`painting.${name}`)); img.src = blob ? URL.createObjectURL(blob) : url(`${name}.webp`); await img.decode(); there.set(name, img); return img; })().catch(err => { once.delete(name); console.error(`${name}:`, err); }));
    return once.get(name);
  };
  let of = models => { let out = new Set(), look = p => { for (let n of [p.swatch, ...Object.values(p.faces || {})]) if (isPainting(n) && all[n]) out.add(n); p.parts?.forEach(look); }; for (let m of models) m?.parts.forEach(look); return [...out]; };
  // paintings: those loaded so far, by name. ready(models): loads what those are painted with, and gives false if it all was there already
  return { size: SWATCH, names, own: [...own, ...Object.keys(mine)], pixels, paintings: there, painting, ready: models => { let left = of(models).filter(n => !there.has(n)); return left.length ? Promise.all(left.map(painting)) : false; }, urlOf: async name => { let blob = mine[name] && (await get(`painting.${name}`)); return blob ? URL.createObjectURL(blob) : url(`${name}.webp`); } };
});
// A painting to put on models, of any size: its file, '#rrggbb' for from far away, and how many times its width it's high. Its name has a slash.
export async function savePainting(name, blob, color, high) { await set(`painting.${name}`, blob); await set('paintings', { ...(await get('paintings')), [name]: [color, high] }); say('swatches'); }
export async function deletePainting(name) { let { [name]: gone, ...rest } = (await get('paintings')) || {}; await remove(`painting.${name}`); await set('paintings', rest); say('swatches'); }
