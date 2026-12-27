// 3D models (helpers/model.js) and the swatches that they're painted with. The project's are files in media/models/, listed in
// models.json and swatches.json. Those made or changed on this computer are in IndexedDB, and count before the project's.
import { cleanModel, isModelName } from './model.js';
import { get, hear, keys, remove, set, tell } from './db.js';

let kept = new Map(), url = file => `${(globalThis.rootPrefix || '/').replace(/\/$/, '')}/media/models/${file}`;
let once = (key, load) => { if (!kept.has(key)) kept.set(key, load().catch(err => { kept.delete(key); throw err; })); return kept.get(key); };
let json = async file => { let res = await fetch(url(file), { cache: 'no-cache' }); if (!res.ok) throw new Error(`media/models/${file} isn't there`); return res.json(); };
let changed = key => { for (let k of kept.keys()) if (k === key || (key.startsWith('swatch') && k.startsWith('swatch'))) kept.delete(k); };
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
export let loadModel = id => once(`model.${id}`, async () => cleanModel((await get(`model.${id}`)) || (isModelName(id) ? await json(`${id}.json`) : null)));
export async function saveModel(id, model) { await set(`model.${id}`, model); say(`model.${id}`); }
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
  let names = ['', ...new Set([...about.names, ...own])], pixels = new Uint8Array(names.length * SWATCH * SWATCH * 4), one = SWATCH * SWATCH * 4;
  for (let i = 0; i < one; i++) pixels[i] = i % 4 === 3 ? 255 : (Math.floor(i / 4 / 8) + Math.floor(i / 4 / SWATCH / 8)) % 2 ? 128 : 104;
  for (let [i, name] of names.entries()) {
    if (!i) continue;
    let from = own.includes(name) ? (await get(`swatch.${name}`)).pixels : ctx.getImageData(0, about.names.indexOf(name) * SWATCH, SWATCH, SWATCH).data;
    pixels.set(from, i * one);
    if (!own.includes(name) && about.glow.includes(name)) for (let j = 3; j < one; j += 4) pixels[i * one + j] = 0;
  }
  return { size: SWATCH, names, own, pixels };
});
