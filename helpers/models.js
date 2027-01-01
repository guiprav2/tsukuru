// The project's 3D models (helpers/model.js), and the swatches that they're painted with:
//   models/<id>.yaml                     the id can have folders in it, as furniture/chair
//   media/models/swatches/<name>.png     its own swatches. swatches.yaml beside that folder lists those that shine, under `glow`
//   media/models/<painting>.webp         its paintings, with their color from far away and their height in media/models/paintings.yaml
//   media/models/guides/<id>.yaml        pictures to work from, beside their files
// Tsukuru comes with models in library/models/, listed in library/models.yaml, and its own swatches in media/models/. A project's own count before those.
import { bare, cleanModel, isModelName, isPainting, know, modelsIn } from './model.js';
import { dress } from './mannequin.js';
import { libraryYaml, urlOf } from './library.js';
import { freePath, hearFiles, listFiles, readFile, readYaml, removeFile, slug, writeFiles, writeYaml, yamlBlob } from './projects.js';

let PRE = 'models/', END = '.yaml', ART = 'media/models/';
export let modelPath = id => PRE + id + END;
export let modelIdOf = path => (path.startsWith(PRE) && path.endsWith(END) ? path.slice(PRE.length, -END.length) : null);

let kept = new Map();
let once = (key, load) => { if (!kept.has(key)) kept.set(key, load().catch(err => { kept.delete(key); throw err; })); return kept.get(key); };
// Has whatever comes from those files load again
let changed = files => { for (let path of files) { let id = modelIdOf(path); if (id) forget(id); else if (path.startsWith(ART) && !path.startsWith(`${ART}guides/`)) kept.delete('swatches'); } };
hearFiles(what => what.files && changed(what.files), { own: true }); // also what the bridge writes
// Whether some of these files change models or how they're painted
export let touchModels = files => files.some(p => modelIdOf(p) || (p.startsWith(ART) && !p.startsWith(`${ART}guides/`)));

// Its files had hyphens in their names once, and weren't in folders. Projects from then still say those names
let nowCalled = name => name.replaceAll('-', '_');
export let nowAt = (id, library) => { let name = nowCalled(id), last = `/${name}`; return library.includes(name) ? name : library.find(x => x.endsWith(last)) || name; };
let fromLibrary = async id => libraryYaml(`models/${nowAt(id, await ofLibrary())}.yaml`);
// The same for the paintings of a project's own models, unless it has one of that name
let repaint = async model => {
  let mine, now = async name => { if (!isPainting(name) || !name.includes('-')) return name; mine ||= (await readYaml(PAINTINGS)) || {}; return mine[name] ? name : nowCalled(name); };
  let all = async list => { for (let p of list || []) { if (p.swatch) p.swatch = await now(p.swatch); for (let k in p.faces) p.faces[k] = await now(p.faces[k]); await all(p.parts); } };
  await all(model?.parts);
  return model;
};
// Another project has others
export let forgetModels = () => { for (let x of [kept, made, within]) x.clear(); };
let ofLibrary = () => once('list', () => libraryYaml('models.yaml').catch(() => []));

// { id, own: whether it's a file of this project, project: whether it comes with Tsukuru }
export async function listModels() {
  let own = (await listFiles('models')).map(modelIdOf).filter(Boolean), library = await ofLibrary();
  return [...new Set([...library, ...own])].sort().map(id => ({ id, own: own.includes(id), project: library.includes(id) }));
}
// An id that isn't taken, from a name
export async function newModelId(name, folder = '') { return modelIdOf(await freePath(modelPath((folder && folder + '/') + slug(name, 'model')), { taken: (await ofLibrary()).map(modelPath) })); }
// Models can have others in them, which load along: first those farthest in. made: those ready so far, within: the ids of all that are in each
let made = new Map(), within = new Map(), rawOf = id => once(`raw.${id}`, async () => isModelName(id) ? (await repaint(await readYaml(modelPath(id)))) || fromLibrary(id) : null);
let forget = id => { for (let x of [id, ...[...within].filter(([, all]) => all.has(id)).map(([x]) => x)]) made.delete(x), kept.delete(`model.${x}`); kept.delete(`raw.${id}`); };
export let loadModel = id => once(`model.${id}`, async () => {
  let visit = async (x, chain) => {
    if (made.has(x)) return void know(x, made.get(x));
    let raw = await rawOf(x), all = new Set();
    for (let y of modelsIn(raw)) if (y !== x && !chain.includes(y)) await visit(y, [...chain, x]).then(() => { all.add(y), within.get(y)?.forEach(z => all.add(z)); }, () => all.add(y)); // one that isn't there leaves a gap, not an error
    let model = dress(cleanModel(raw)); // characters with a body get to be ordinary models here. asMade gives what's in the file
    made.set(x, model), within.set(x, all), know(x, model);
  };
  await visit(id, []);
  return made.get(id);
});
// Before cleaning something that isn't kept yet: loads the models in it
export let loadInside = async model => { await Promise.all(modelsIn(model).map(id => loadModel(id).catch(() => null))); return model; };
export let hasInside = (id, other) => id === other || !!within.get(id)?.has(other);
// Those with a body, which new characters can start from: [{ id, name, own }]. wardrobes: also those that only have things to wear, for others to take, first
export async function listBodies({ wardrobes = false } = {}) {
  let out = [];
  for (let { id, own } of await listModels()) {
    if (id.startsWith('wardrobes/') ? !wardrobes : !own && !id.startsWith('mannequins/')) continue; // the library's are all in there
    let raw = await rawOf(id).catch(() => null);
    if (JSON.stringify(raw?.parts || []).includes('"bone":')) out.push({ id, name: raw.name || id, own });
  }
  return out.sort((a, b) => b.id.startsWith('wardrobes/') - a.id.startsWith('wardrobes/') || a.own - b.own);
}
export async function saveModel(id, model) { await writeYaml(modelPath(id), bare(model)); forget(id); }
// Back to the one that comes with Tsukuru, if there is one
export async function deleteModel(id) { await removeFile(modelPath(id)); await savePictures(id, {}); forget(id); }

// After models got other ids: has the rooms, zones and models that use them say the new ones. pairs: [[from, to], ...] of files
export async function followModels(pairs) {
  let ids = new Map(pairs.map(([a, b]) => [modelIdOf(a), modelIdOf(b)]).filter(([a, b]) => a && b)), out = {};
  if (!ids.size) return;
  let look = x => { let hit = false; if (x && typeof x === 'object') for (let [k, v] of Object.entries(x)) { if (typeof v === 'string' && ids.has(v) && ['model', 'open', 'closed', 'jet'].includes(k)) x[k] = ids.get(v), (hit = true); else if (typeof v === 'object' && look(v)) hit = true; } return hit; };
  for (let path of [...(await listFiles('rooms')), ...(await listFiles('zones')), ...(await listFiles('models'))]) if (path.endsWith(END)) { let data = await readYaml(path).catch(() => null); if (look(data)) out[path] = yamlBlob(data); }
  if (Object.keys(out).length) await writeFiles(out);
  for (let [a, b] of ids) { let pictures = await loadPictures(a).catch(() => ({})); if (a !== b && Object.keys(pictures).length) await savePictures(b, pictures), await savePictures(a, {}); }
}

// Paintings to work from: { [side]: { blob, x, y, w, h } }, on the picture from the middle of the floor under the model
let guides = id => `${ART}guides/${id}`;
export async function loadPictures(id) {
  let list = await Promise.all(Object.entries((await readYaml(guides(id) + END)) || {}).map(async ([side, { file, ...p }]) => [side, { ...p, blob: await readFile(file) }]));
  return Object.fromEntries(list.filter(([, p]) => p.blob));
}
export async function savePictures(id, pictures) {
  let was = (await readYaml(guides(id) + END)) || {}, out = Object.fromEntries(Object.values(was).map(p => [p.file, null])), about = {};
  for (let [side, { blob, ...p }] of Object.entries(pictures)) { let file = `${guides(id)}_${side}.${{ 'image/jpeg': 'jpg', 'image/webp': 'webp' }[blob.type] || 'png'}`; out[file] = blob, about[side] = { ...p, file }; }
  if (Object.keys(was).length || Object.keys(about).length) await writeFiles({ ...out, [guides(id) + END]: Object.keys(about).length ? yamlBlob(about) : null });
}

export let SWATCH = 64; // px, their width and height
let canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
let swatchFile = name => `${ART}swatches/${name}.png`, GLOW = `${ART}swatches.yaml`;
let swatchNames = async () => (await listFiles(`${ART}swatches`)).filter(p => p.endsWith('.png')).map(p => p.slice(ART.length + 9, -4));
// In their files, those that shine are opaque too, since colors without opacity get lost
export async function swatchFiles(list) {
  let out = {};
  for (let [name, pixels] of list) { let ctx = canvasOf(SWATCH, SWATCH), data = ctx.createImageData(SWATCH, SWATCH); data.data.set(pixels); for (let j = 3; j < data.data.length; j += 4) data.data[j] = 255; ctx.putImageData(data, 0, 0); out[swatchFile(name)] = await new Promise(done => ctx.canvas.toBlob(done, 'image/png')); }
  return out;
}
export async function saveSwatch(name, pixels) {
  let glow = ((await readYaml(GLOW))?.glow || []).filter(n => n !== name);
  if (pixels[3] === 0) glow.push(name);
  await writeFiles({ ...(await swatchFiles([[name, pixels]])), [GLOW]: yamlBlob({ glow }) });
  kept.delete('swatches');
}
export async function deleteSwatch(name) { await removeFile(swatchFile(name)); kept.delete('swatches'); }

let PAINTINGS = `${ART}paintings.yaml`, paintingFile = name => `${ART}${name}.webp`;
async function pixelsIn(blob) { let img = await createImageBitmap(blob), ctx = canvasOf(SWATCH, SWATCH); ctx.drawImage(img, 0, 0, SWATCH, SWATCH); return ctx.getImageData(0, 0, SWATCH, SWATCH).data; }

// { size, names, own: the names of those kept on this computer, pixels: RGBA, one square under the other }. Those that shine by
// themselves have no opacity. The first one, without a name, is for parts whose swatch isn't there.
export let loadSwatches = () => once('swatches', async () => {
  let about = await libraryYaml(`${ART}swatches.yaml`), img = new Image(), own = await swatchNames(), shining = (await readYaml(GLOW))?.glow || [];
  img.src = urlOf(`${ART}swatches.png`);
  await img.decode();
  let ctx = canvasOf(SWATCH, SWATCH * about.names.length);
  ctx.drawImage(img, 0, 0);
  let painted = await libraryYaml(`${ART}paintings.yaml`).catch(() => ({})), mine = (await readYaml(PAINTINGS)) || {}, all = { ...painted, ...mine }, there = new Map();
  // Swatches with a slash in their name, such as those in a folder, count as paintings everywhere, so they're loaded as such
  let loose = new Set(own.filter(n => isPainting(n) && !all[n])), blobFor = async name => (loose.has(name) ? readFile(swatchFile(name)) : mine[name] && readFile(paintingFile(name)));
  for (let name of loose) {
    let data = await pixelsIn(await readFile(swatchFile(name))), sum = [0, 0, 0];
    for (let j = 0; j < data.length; j++) if (j % 4 < 3) sum[j % 4] += data[j];
    all[name] = ['#' + sum.map(n => Math.round((n * 4) / data.length).toString(16).padStart(2, '0')).join(''), 1];
  }
  let names = ['', ...new Set([...about.names, ...own, ...Object.keys(all)])], pixels = new Uint8Array(names.length * SWATCH * SWATCH * 4), one = SWATCH * SWATCH * 4;
  for (let i = 0; i < one; i++) pixels[i] = i % 4 === 3 ? 255 : (Math.floor(i / 4 / 8) + Math.floor(i / 4 / SWATCH / 8)) % 2 ? 128 : 104;
  for (let [i, name] of names.entries()) {
    if (!i) continue;
    if (isPainting(name)) { let rgb = [1, 3, 5].map(n => parseInt(all[name][0].slice(n, n + 2), 16)); for (let j = 0; j < one; j++) pixels[i * one + j] = rgb[j % 4] ?? 255; continue; } // until it's loaded
    let from = own.includes(name) ? await pixelsIn(await readFile(swatchFile(name))) : ctx.getImageData(0, about.names.indexOf(name) * SWATCH, SWATCH, SWATCH).data;
    pixels.set(from, i * one);
    if ((own.includes(name) ? shining : about.glow).includes(name)) for (let j = 3; j < one; j += 4) pixels[i * one + j] = 0;
  }
  names.high = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v[1]])); // for how many times their width paintings are high
  names.light = names.map((_, i) => { let n = 0; for (let j = i * one; j < (i + 1) * one; j += 4) n += pixels[j] * 0.3 + pixels[j + 1] * 0.59 + pixels[j + 2] * 0.11; return n / (one / 4) / 255; }); // for tints
  // Mixed solid + near-black clear texels (fishnet holes). Glow swatches are all clear and colored, so they stay out.
  names.sheer = new Set(names.filter((name, i) => {
    if (!i || isPainting(name)) return false;
    let hole = false, solid = false;
    for (let j = i * one; j < (i + 1) * one; j += 4) {
      if (pixels[j + 3] < 128 && Math.max(pixels[j], pixels[j + 1], pixels[j + 2]) < 13) hole = true;
      else if (pixels[j + 3] >= 128) solid = true;
      if (hole && solid) return true;
    }
    return false;
  }));
  let once = new Map(), painting = name => { // loads one, as an image
    if (!once.has(name)) once.set(name, (async () => { let img = new Image(), blob = await blobFor(name); img.src = blob ? URL.createObjectURL(blob) : urlOf(paintingFile(name)); await img.decode(); there.set(name, img); return img; })().catch(err => { once.delete(name); console.error(`${name}:`, err); }));
    return once.get(name);
  };
  let of = models => { let out = new Set(), look = p => { for (let n of [p.swatch, ...Object.values(p.faces || {})]) if (isPainting(n) && all[n]) out.add(n); p.parts?.forEach(look); }; for (let m of models) m?.parts.forEach(look); return [...out]; };
  // paintings: those loaded so far, by name. ready(models): loads what those are painted with, and gives false if it all was there already
  return { size: SWATCH, names, own: [...own, ...Object.keys(mine)], pixels, paintings: there, painting, ready: models => { let left = of(models).filter(n => !there.has(n)); return left.length ? Promise.all(left.map(painting)) : false; }, urlOf: async name => { let blob = await blobFor(name); return blob ? URL.createObjectURL(blob) : urlOf(paintingFile(name)); } };
});
// A painting to put on models, of any size: its file, '#rrggbb' for from far away, and how many times its width it's high. Its name has a slash.
export async function savePainting(name, blob, color, high) { await writeFiles({ [paintingFile(name)]: blob, [PAINTINGS]: yamlBlob({ ...(await readYaml(PAINTINGS)), [name]: [color, high] }) }); kept.delete('swatches'); }
export async function deletePainting(name) { let { [name]: gone, ...rest } = (await readYaml(PAINTINGS)) || {}; await writeFiles({ [paintingFile(name)]: null, [PAINTINGS]: yamlBlob(rest) }); kept.delete('swatches'); }
