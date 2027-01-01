#!/usr/bin/env node
// Packs what pages/assets.html offers: downloads/<section>/<id>.zip for each asset, and downloads/assets.yaml, the list that the page shows.
//   node bin/assets.mjs [--from <folder with a project's files>]
// Without --from, it reads the project that's open in the editor, over the bridge (bin/bridge.mjs). With
// several pages open, TSUKURU_INSTANCE says which one (node bin/tsukuru.mjs instances). What's in library/ goes along.
// bin/assets.yaml says which sections there are. Each ZIP has the files that a project needs for that asset, at their paths there. What
// comes with Tsukuru anyway, such as its usual swatches, isn't in them.
import { namesIn } from '../helpers/footsteps.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { load, dump } from '../helpers/yaml.js';
import { firstOf } from '../helpers/model.js';
import { zip } from '../helpers/zip.js';

let ROOT = path.resolve(import.meta.dirname, '..'), OUT = path.join(ROOT, 'downloads'), ART = 'media/models/';
let from = process.argv.includes('--from') ? path.resolve(process.argv[process.argv.indexOf('--from') + 1]) : '';
let LICENSE = "By Vessel Software, made with Tsukuru.\nLicense: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)\nhttps://creativecommons.org/licenses/by-sa/4.0/\n";

let instance = process.env.TSUKURU_INSTANCE; // from the first answer on, always the same one
let rpc = async (op, args = {}) => {
  let res = await fetch(`http://127.0.0.1:${process.env.TSUKURU_BRIDGE_PORT || 8830}/rpc`, { method: 'POST', body: JSON.stringify({ op, args, instance, timeoutMs: 60000 }) }), { ok, result, error, instance: who } = await res.json();
  if (!ok) throw new Error(error);
  instance = who;
  return result;
};
let walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
let listed = new Set(from ? walk(from).map(f => path.relative(from, f).split(path.sep).join('/')) : await rpc('files.list')), kept = new Map();
// A file of the project, or else one that comes with Tsukuru, or null
async function read(file) {
  if (!kept.has(file)) {
    let own = path.join(ROOT, /^(models|zones)\//.test(file) ? 'library' : '', file), bytes = null;
    if (listed.has(file)) bytes = from ? fs.readFileSync(path.join(from, file)) : Buffer.from((await rpc('file.read', { path: file, base64: true })).base64, 'base64');
    else if (/^(models|zones|media\/models)\//.test(file) && fs.existsSync(own)) bytes = fs.readFileSync(own);
    kept.set(file, bytes);
  }
  return kept.get(file);
}
let yaml = async file => { let bytes = await read(file); return bytes && load(bytes.toString('utf8')); };
let libraryArt = async file => load(fs.readFileSync(path.join(ROOT, ART, file), 'utf8'));
let paintings = { ...(await libraryArt('paintings.yaml')), ...((await yaml(`${ART}paintings.yaml`)) || {}) }, usual = new Set((await libraryArt('swatches.yaml')).names), glow = new Set((await yaml(`${ART}swatches.yaml`))?.glow || []);

// Models had hyphens in their names once, and no folders, and some zones still say those names (as nowAt in helpers/models.js)
let everyModel = [...new Set([...listed].filter(f => /^models\/.+\.yaml$/.test(f)).map(f => f.slice(7, -5)).concat(load(fs.readFileSync(path.join(ROOT, 'library/models.yaml'), 'utf8'))))].sort();
let modelName = async id => { if (await read(`models/${id}.yaml`)) return id; let name = id.replaceAll('-', '_'); return everyModel.includes(name) ? name : everyModel.find(x => x.endsWith(`/${name}`)) || name; };
let notes = [], about = load(fs.readFileSync(path.join(ROOT, 'bin/assets.yaml'), 'utf8')), privates = about.private || [], isPrivate = file => privates.some(p => (p.endsWith('*') ? file.startsWith(p.slice(0, -1)) : file === p)); // private: files that never get into a ZIP
// Whoever stands in a room stays out of its ZIP: sprites that are models are only public if a section lists them
let isCast = s => !!s.model, emptied = x => (x.sprites?.some(isCast) ? { ...x, sprites: x.sprites.filter(s => !isCast(s)) } : x);
function withoutCast(data) { let { maze } = data; return maze?.types?.some(t => t.sprites?.some(isCast)) ? emptied({ ...data, maze: { ...maze, types: maze.types.map(emptied) } }) : emptied(data); }
// A sprite with a body only brings what it wears, not its whole wardrobe, which can be 20 times as large
function asWorn({ outfits, ...model }) {
  if (!model.wardrobe) return model;
  let on = (slot, name) => model.worn?.[slot] === name, keep = parts => parts.filter(p => !p.item || on(p.slot, p.item)).map(p => (p.parts ? { ...p, parts: keep(p.parts) } : p));
  return { ...model, wardrobe: model.wardrobe.filter(w => on(w.slot, w.name)), parts: keep(model.parts) };
}

// Everything that something needs, as { path: bytes }
class Pack {
  files = {}; paint = {}; shine = []; models = new Set();
  async put(file) { let bytes = await read(file); if (bytes) this.files[file] = bytes; else notes.push(`There's no ${file}`); return bytes; }
  async model(id) {
    id = await modelName(id);
    if (this.models.has(id)) return id;
    this.models.add(id);
    let bytes = await this.put(`models/${id}.yaml`);
    if (!bytes) return id;
    let about = load(bytes.toString('utf8'));
    if (about.wardrobe) about = asWorn(about), (this.files[`models/${id}.yaml`] = Buffer.from(dump(about)));
    let inside = new Set(), painted = new Set(), look = p => { if (p.type === 'model') inside.add(p.model); for (let n of [p.swatch, ...Object.values(p.faces || {})]) if (n) painted.add(n); p.parts?.forEach(look); };
    about.parts?.forEach(look);
    for (let w of about.wardrobe || []) for (let c of w.coats || []) if (c.swatch) painted.add(c.swatch);
    for (let name of painted) {
      if (paintings[name]) await this.painting(name);
      else if (listed.has(`${ART}swatches/${name}.png`)) { await this.put(`${ART}swatches/${name}.png`); if (glow.has(name)) this.shine.push(name); }
      else if (!usual.has(name)) notes.push(`${id} has the swatch "${name}", which isn't there`);
    }
    for (let x of inside) await this.model(x);
    // The sounds of its footsteps, as far as there are any without a ground
    for (let a of about.animations || []) for (let step of new Set(a.footsteps || [])) if (step && listed.has(`media/sound/footstep/${step}.ogg`)) await this.put(`media/sound/footstep/${step}.ogg`);
    // And its sound effects, but for those that aren't ours to give away
    for (let x of new Set((about.animations || []).flatMap(a => a.effects || []).flatMap(namesIn))) {
      let file = `media/sound/effect/${x}.ogg`;
      if (x && isPrivate(file)) notes.push(`${id} has the sound ${file}, which is private, so it's left out`);
      else if (x && listed.has(file)) await this.put(file);
    }
    return id;
  }
  // A room, maze or zone: its models, pictures and music
  // change: gives what the file should say instead
  async map(file, change) {
    let bytes = await this.put(file);
    if (!bytes) return;
    let all = load(bytes.toString('utf8')), mine = withoutCast(change ? change(all) : all);
    if (mine !== all) bytes = this.files[file] = Buffer.from(dump(mine));
    let ids = new Set(), others = new Set(), look = x => { if (!x || typeof x !== 'object') return; for (let [k, v] of Object.entries(x)) { if (typeof v === 'object') look(v); else if (typeof v === 'string' && ['model', 'open', 'closed', 'jet'].includes(k)) ids.add(v); else if (typeof v === 'string' && k === 'file' && v.startsWith('media/')) others.add(v); } }, data = load(bytes.toString('utf8')), names = new Map();
    let { cells, heights, ...rest } = data;
    look(rest);
    for (let id of ids) names.set(id, await this.model(id));
    for (let f of others) await this.put(f);
    // Floors of mazes and their subrooms
    for (let x of [data.maze, ...(data.maze?.types || [])]) if (x?.ground && paintings[x.ground]) await this.painting(x.ground);
    if ([...names].some(([a, b]) => a !== b)) this.files[file] = Buffer.from(bytes.toString('utf8').replace(/\b(model|open|closed|jet): ([\w/-]+)/g, (all, k, id) => (names.has(id) ? `${k}: ${names.get(id)}` : all)));
    return data;
  }
  async painting(name) { this.paint[name] = paintings[name]; await this.put(`${ART}${name}.webp`); }
  done() {
    let files = { 'LICENSE.txt': LICENSE, ...this.files };
    if (Object.keys(this.paint).length) files[`${ART}paintings.yaml`] = dump(this.paint);
    if (this.shine.length) files[`${ART}swatches.yaml`] = dump({ glow: this.shine });
    return Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, x]) => [p, typeof x === 'string' ? x : new Uint8Array(x)]);
  }
}

fs.mkdirSync(OUT, { recursive: true });
// There while it runs. If it's there already, the last run was stopped halfway, so its ZIPs may not be those on the list, and all are written again
let UNFINISHED = path.join(OUT, '.unfinished'), stopped = fs.existsSync(UNFINISHED);
fs.writeFileSync(UNFINISHED, '');
let before = !stopped && fs.existsSync(path.join(OUT, 'assets.yaml')) ? load(fs.readFileSync(path.join(OUT, 'assets.yaml'), 'utf8')) : null, was = new Map((before?.sections || []).flatMap(s => [...s.assets, ...(s.zip ? [s] : [])]).map(a => [a.zip, a.version])), used = new Set();
let folder = ''; // the section's
let slug = x => x.normalize('NFKD').toLowerCase().replace(/['’\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
// Its ZIP is only written if something in it changed
async function save(id, pack) {
  let files = pack.done(), hash = crypto.createHash('sha1'), file = `${folder}/${id}.zip`, to = path.join(OUT, file);
  if (used.has(file)) throw new Error(`Two assets are called ${id}`);
  used.add(file);
  for (let [p, x] of files) hash.update(p + '\0').update(x);
  let version = hash.digest('hex').slice(0, 8);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (was.get(file) !== version || !fs.existsSync(to)) fs.writeFileSync(to, Buffer.from(await zip(files).arrayBuffer()));
  return { zip: file, version, size: fs.statSync(to).size };
}

let sections = [], taken = new Set(), all = everyModel, ids = new Set();
async function modelCard(file) { taken.add(file); let pack = new Pack(), id = file.split('/').at(-1); if (ids.has(id)) throw new Error(`Two models are called ${id}`); ids.add(id); await pack.model(file); let { name = id, animations = [] } = (await yaml(`models/${file}.yaml`)) || {}; return { id, name: name[0].toUpperCase() + name.slice(1), kind: 'model', file: `models/${file}.yaml`, ...(animations.length > 1 && { animations: animations.map(a => a.name), first: firstOf({ animations }).name }), ...(await save(id, pack)) }; }
// A maze with only one of its subrooms, and a room of that kind, the one with the most ways out. Without portals, which lead to other files, and without music, which has a card of its own
function onlyOne(data, type) {
  let { music, ...rest } = data, { maze } = data, open = r => r.doors.filter(x => x === 'open').length, [room] = maze.rooms.filter(r => r.type === type.id).sort((a, b) => open(b) - open(a)), { portals, ...mine } = room;
  return { ...rest, name: type.name, subroom: type.id, mazeRoom: room.id, maze: { ...maze, types: [type], rooms: [{ ...mine, q: 0, r: 0 }], start: { room: room.id, yaw: 0 } } };
}
// Whether a room only looks right from the side that it was painted from: nothing in it is a model, and there's no other side's painting
let isFixed = data => data.view !== 'maze' && !(data.images || []).some(i => i.side) && (data.view !== 'isometric' || !data.layers.some(l => l.rects.some(r => r.model)));
for (let s of about.sections) {
  let assets = [], models = new Set();
  folder = slug(s.name);
  let named = m => (m.endsWith('*') ? all.filter(x => x.startsWith(m.slice(0, -1))) : [m]);
  for (let m of s.without || []) for (let id of named(m)) taken.add(id);
  for (let map of s.maps || []) {
    let pack = new Pack(), data = await pack.map(`${map}.yaml`), id = map.replace(/^\w+\//, '');
    if (!data) continue;
    if (data.view !== 'maze') assets.push({ id: `map_${id}`, name: data.name, kind: map.startsWith('zones/') ? 'zone' : 'room', file: `${map}.yaml`, ...(!map.startsWith('zones/') && isFixed(data) && { fixed: true }), ...(await save(`map_${id}`, pack)) });
    else for (let type of data.maze.types) if (data.maze.rooms.some(r => r.type === type.id)) {
      let one = new Pack(), room = `map_${id}_${slug(type.name)}`;
      await one.map(`${map}.yaml`, x => onlyOne(x, x.maze.types.find(t => t.id === type.id)));
      one.files = Object.fromEntries(Object.entries(one.files).map(([p, x]) => [p === `${map}.yaml` ? `rooms/${slug(type.name)}.yaml` : p, x]));
      assets.push({ id: room, name: type.name, kind: 'maze', file: `rooms/${slug(type.name)}.yaml`, ...(await save(room, one)) });
    }
    pack.models.forEach(m => models.add(m));
  }
  for (let m of s.models || []) for (let id of named(m)) models.add(id);
  for (let id of [...models].sort()) if (!taken.has(id) && all.includes(id)) assets.push(await modelCard(id));
  let whole = new Pack(), song = f => f.slice(f.lastIndexOf('/') + 1, -4);
  for (let folder of s.sounds || []) for (let file of [...listed].filter(f => f.startsWith(folder) && f.endsWith('.ogg') && !isPrivate(f)).sort()) {
    let pack = new Pack(), source = file.replace(/\.ogg$/, '.sin.json');
    await pack.put(file);
    if (listed.has(source)) await pack.put(source);
    Object.assign(whole.files, pack.files);
    let name = (listed.has(source) && JSON.parse((await read(source)).toString('utf8')).name) || song(file), id = `${s.kind}_${slug(name)}`;
    assets.push({ id, name: s.kind === 'music' ? name : name[0].toUpperCase() + name.slice(1).replaceAll('_', ' '), kind: s.kind, file, ...(await save(id, pack)) });
  }
  for (let folder of s.sounds || []) if (s.kind === 'music') for (let f of [...listed].filter(f => f.startsWith(folder) && f.endsWith('.sin.json') && !isPrivate(f) && !listed.has(f.replace(/\.sin\.json$/, '.ogg')))) notes.push(`${song(f.replace(/\.sin\.json$/, '.ogg'))} isn't there, because it hasn't been rendered to an OGG yet`);
  if (assets.length) sections.push({ id: slug(s.name), name: s.name, ...(s.about && { about: s.about }), ...(s.together && (await save(slug(s.name), whole))), assets });
}
for (let id of all) if (!taken.has(id)) notes.push(`${id} is in no section of bin/assets.yaml, so it isn't there`);
for (let f of walk(OUT).map(x => path.relative(OUT, x).split(path.sep).join('/'))) if (f.endsWith('.zip') && !used.has(f)) fs.unlinkSync(path.join(OUT, f));
for (let e of fs.readdirSync(OUT, { withFileTypes: true })) if (e.isDirectory() && !fs.readdirSync(path.join(OUT, e.name)).length) fs.rmdirSync(path.join(OUT, e.name));
fs.writeFileSync(path.join(OUT, 'assets.yaml'), dump({ sections })), fs.unlinkSync(UNFINISHED);
for (let s of sections) console.log(`${s.name}: ${s.assets.length}`);
for (let n of new Set(notes)) console.log(`- ${n}`);
console.log(`${used.size} ZIPs, ${(sections.flatMap(s => s.assets).reduce((n, a) => n + a.size, 0) / 1e6).toFixed(1)} MB`);
