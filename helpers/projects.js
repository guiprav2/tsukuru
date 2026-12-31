// Game projects and their files, in this browser's IndexedDB: a list of { id, name, made, opened }, and the files, each a Blob by its project
// and path, such as rooms/village.yaml. Folders are only there through what's in them; an empty one has a file .keep.
//   rooms/, zones/, models/   always there, with only .yaml files in them, in any folders: what the editors make
//   media/                    always there too, with files of any kind: textures, pictures, sounds, music. Rooms' images are in media/rooms/<room>/,
//                             and models' paintings in media/models/ (helpers/models.js)
//                             Songs made in Sin (helpers/sin.js) are media/sound/<any folders>/<name>.sin.json, and can't be anywhere else
//   anything else             up to whoever makes the game
import { dump, load } from './yaml.js';

let NAME = 'tsukuru-projects', VERSION = 1, opening = null;

export let FIXED = ['rooms', 'zones', 'models', 'media'], YAML = ['rooms', 'zones', 'models']; // folders that are always there, and those of them with only .yaml files
export let isYaml = path => path.includes('/') && YAML.includes(path.split('/')[0]);
export let isFixed = path => FIXED.includes(path.replace(/\/$/, ''));
export let topOf = path => path.split('/')[0];
export let nameOf = path => path.replace(/\/$/, '').split('/').at(-1);
export let folderOf = path => path.replace(/\/$/, '').split('/').slice(0, -1).join('/');
export let extOf = path => (/\.([^./]+)$/.exec(path)?.[1] || '').toLowerCase();

export let SOUND = 'media/sound', isSong = path => /[^/]\.sin\.json$/i.test(path); // a song made in Sin
export let inSound = folder => folder === SOUND || folder.startsWith(SOUND + '/');

// What's wrong with a file's path, for users to read, or ''
export function problemWith(path) {
  if (typeof path !== 'string' || !path) return 'Give it a name.';
  if (path.length > 300) return 'That name is too long.';
  if (/[\\:*?"<>|\x00-\x1f]/.test(path)) return 'Names can\'t have \\ : * ? " < > | in them.';
  if (path.split('/').some(p => !p.trim() || p !== p.trim() || p === '.' || p === '..')) return "That isn't a path in the project.";
  if (FIXED.includes(path)) return `${path} is a folder.`;
  if (/\.sin\.json$/i.test(path) && !inSound(folderOf(path))) return `Sin's songs (.sin.json) only go in ${SOUND}/.`;
  if (YAML.includes(topOf(path)) && !/\.yaml$/.test(path) && nameOf(path) !== '.keep') return `Only .yaml files go in ${topOf(path)}/. Put other files in another folder, such as media/.`;
  return '';
}
let fine = path => { let wrong = problemWith(path); if (wrong) throw new Error(wrong); return path; };
// With the ending that files there must have
export let withEnding = path => (isSong(path) ? path : isYaml(path) && !/\.yaml$/i.test(path) && nameOf(path) !== '.keep' ? path.replace(/\.(json|yml)$/i, '') + '.yaml' : path.replace(/\.yaml$/i, '.yaml'));
// A name for a file, from what something is called
export let slug = (name, or = 'untitled') => name.toLowerCase().normalize('NFKD').replace(/['’\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60) || or;

let open = () => (opening ||= new Promise((resolve, reject) => {
  let req = indexedDB.open(NAME, VERSION);
  req.onupgradeneeded = () => { for (let name of ['projects', 'files']) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name); };
  req.onsuccess = () => { let db = req.result; db.onclose = () => (opening = null); db.onversionchange = () => (db.close(), (opening = null)); resolve(db); };
  req.onerror = () => reject(req.error);
}).catch(err => { opening = null; throw err; }));

// fn(store) makes requests, all in one transaction: either all of it gets saved, or none. Gives the result of the request that it returns.
async function transact(stores, mode, fn) {
  let tx = (await open()).transaction(stores, mode), req, failed;
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = tx.onerror = () => reject(failed || tx.error || req?.error || new Error('Storage failed'));
    let store = name => tx.objectStore(name);
    try { req = fn(store, err => { failed = err; tx.abort(); }); } catch (err) { failed = err; tx.abort(); }
  });
}

// --- Telling the other pages, and this one's other parts: fn({ project, files: [paths] } or { projects: true })
let channel = globalThis.BroadcastChannel && new BroadcastChannel(NAME), here = new Set();
channel?.unref?.(); // so that tests can end
let tell = what => { channel?.postMessage(what); for (let fn of [...here]) fn(what); };
// Hears of changes from other pages, or with own, from this one too. Gives a function that stops listening.
export function hearFiles(fn, { own } = {}) {
  let on = ev => fn(ev.data);
  channel?.addEventListener('message', on), own && here.add(fn);
  return () => { channel?.removeEventListener('message', on), here.delete(fn); };
}

// --- Projects
export let listProjects = async () => (await transact(['projects'], 'readonly', s => s('projects').getAll())).sort((a, b) => a.name.localeCompare(b.name));
let putProject = async entry => { await transact(['projects'], 'readwrite', s => s('projects').put(entry, entry.id)); tell({ projects: true }); };

// files: { [path]: Blob or text } that it starts with
export async function createProject(name, files = {}) {
  name = name?.trim().slice(0, 80);
  if (!name) throw new Error('Give the project a name.');
  let id = crypto.randomUUID(), entry = { id, name, made: Date.now(), opened: Date.now() }, list = Object.entries(files).map(([path, data]) => [fine(path), blobOf(data, path)]);
  await transact(['projects', 'files'], 'readwrite', s => { for (let [path, blob] of list) s('files').put(blob, keyOf(id, path)); s('projects').put(entry, id); });
  tell({ projects: true });
  return entry;
}
export async function renameProject(id, name) { let entry = (await listProjects()).find(p => p.id === id); if (entry && name?.trim()) await putProject({ ...entry, name: name.trim().slice(0, 80) }); }
export async function deleteProject(id) {
  if (id === 'first') await (await import('./db.js')).set('migrated', true); // made from what was there before projects, by helpers/migrate.js
  await transact(['projects', 'files'], 'readwrite', s => { s('files').delete(within(id)); s('projects').delete(id); });
  if (chosen === id) chosen = null;
  tell({ projects: true });
}

// The project that this page works on: the one in its address, or else the one that was opened last. The page of the editor calls onlyAsked, and has
// none open until the user picks one
let chosen = null, ready = null, strict = false;
export let onlyAsked = () => { strict = true; };
export async function currentProject() {
  if (chosen) return chosen;
  await firstProject();
  let list = await listProjects(), asked = globalThis.location && new URLSearchParams(location.search).get('project');
  chosen = (list.find(p => p.id === asked) || (!strict && list.toSorted((a, b) => b.opened - a.opened)[0]))?.id || null;
  if (!chosen) throw new Error('No project is open. Open one in the editor.');
  return chosen;
}
// The first time, makes a project of what was made before there were any, if there's something
export let firstProject = () => (ready ||= (async () => {
  let make = async () => { if (!(await listProjects()).length) await (await import('./migrate.js')).migrate(); };
  await (navigator.locks ? navigator.locks.request(`${NAME}.first`, make) : make());
})().catch(err => { ready = null; throw err; }));
export let addProject = putProject;
export async function useProject(id) {
  let entry = (await listProjects()).find(p => p.id === id);
  if (!entry) throw new Error("That project isn't there any more.");
  chosen = id;
  await putProject({ ...entry, opened: Date.now() });
  return entry;
}

// --- Files, by their path in the current project, or in another one with { project }
let keyOf = (id, path) => `${id}:${path}`, within = (id, folder = '') => IDBKeyRange.bound(keyOf(id, folder), keyOf(id, folder) + '\uffff');
let TYPES = { yaml: 'text/yaml', yml: 'text/yaml', json: 'application/json', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', md: 'text/markdown', txt: 'text/plain', csv: 'text/csv', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' };
export let typeOf = path => TYPES[extOf(path)] || 'application/octet-stream';
let blobOf = (data, path) => (data instanceof Blob && data.type ? data : new Blob([data], { type: typeOf(path) }));

export async function listFiles(folder = '', { project } = {}) {
  let id = project || (await currentProject()), from = folder && folder.replace(/\/?$/, '/');
  return (await transact(['files'], 'readonly', s => s('files').getAllKeys(within(id, from)))).map(k => k.slice(id.length + 1));
}
export async function readFile(path, { project } = {}) { let id = project || (await currentProject()); return (await transact(['files'], 'readonly', s => s('files').get(keyOf(id, path)))) ?? null; }
export let hasFile = async (path, opts) => !!(await readFile(path, opts));
// Several at once, all or nothing: { [path]: Blob or text, or null to delete it }
export async function writeFiles(files, { project } = {}) {
  let id = project || (await currentProject()), list = Object.entries(files).map(([path, data]) => (data === null ? [path, null] : [fine(path), blobOf(data, path)])); // what's in a wrong place can still go
  await transact(['files'], 'readwrite', s => { for (let [path, blob] of list) blob ? s('files').put(blob, keyOf(id, path)) : s('files').delete(keyOf(id, path)); });
  tell({ project: id, files: list.map(([path]) => path) });
}
export let writeFile = (path, data, opts) => writeFiles({ [path]: data }, opts);

// A path that isn't taken: village.yaml, village-2.yaml, ... taken: more that are
export async function freePath(path, { taken = [], ...opts } = {}) {
  let all = new Set([...(await listFiles(folderOf(path), opts)), ...taken]), [, base, end] = /^(.*?)(\.sin\.json|\.[^./]+)?$/i.exec(path), out = path;
  for (let n = 2; all.has(out); n++) out = `${base}_${n}${end || ''}`;
  return out;
}

// Of a file, or a folder with a slash at the end. Folders that lose their last file stay, empty.
export async function removeFile(path, opts = {}) {
  let id = opts.project || (await currentProject()), folder = path.endsWith('/');
  if (folder && isFixed(path)) throw new Error(`${path} is always there. You can delete what's in it.`);
  let gone = folder ? await listFiles(path, { project: id }) : [path], out = Object.fromEntries(gone.map(p => [p, null])), up = folderOf(path);
  if (up && !(await listFiles(up, { project: id })).some(p => !gone.includes(p))) out[`${up}/.keep`] = '';
  await writeFiles(out, { project: id });
  return gone;
}
// Renames or moves a file, or a folder with a slash at the end of both. Never over another. Gives [[from, to], ...]
export async function moveFile(from, to, opts = {}) {
  let id = opts.project || (await currentProject()), folder = from.endsWith('/');
  if (folder) { if (isFixed(from)) throw new Error(`${from} is always there, under that name.`); to = to.replace(/\/?$/, '/'); if (to.startsWith(from)) throw new Error("A folder can't go inside itself."); }
  let all = await listFiles('', { project: id }), pairs = folder ? all.filter(p => p.startsWith(from)).map(p => [p, to + p.slice(from.length)]) : [[from, to]], up = folderOf(from);
  if (!pairs.length || (!folder && !all.includes(from))) throw new Error(`There's no ${from}.`);
  if (from === to) return [];
  for (let [, p] of pairs) { fine(p); if (all.includes(p) || all.some(q => q.startsWith(p + '/'))) throw new Error(`There's a ${p} already.`); }
  let blobs = await Promise.all(pairs.map(([p]) => readFile(p, { project: id }))), out = {};
  pairs.forEach(([p, q], i) => { out[p] = null; out[q] = blobs[i]; });
  if (up && !all.some(p => p.startsWith(up + '/') && !pairs.some(([q]) => q === p)) && !pairs.some(([, q]) => q.startsWith(up + '/'))) out[`${up}/.keep`] = '';
  await writeFiles(out, { project: id });
  return pairs;
}
export async function makeFolder(path, opts) {
  path = path.replace(/\/$/, '');
  if ((await listFiles(path, opts)).length || FIXED.includes(path)) throw new Error(`There's a ${path} already.`);
  if (await hasFile(path, opts)) throw new Error(`${path} is a file.`);
  await writeFile(`${path}/.keep`, '', opts);
}

// --- As YAML
export async function readYaml(path, opts) { let blob = await readFile(path, opts); if (!blob) return null; try { return load(await blob.text()); } catch (err) { throw new Error(`${path}: ${err.message}`); } }
export let yamlBlob = value => new Blob([dump(value)], { type: 'text/yaml' });
export let writeYaml = (path, value, opts) => writeFile(path, yamlBlob(value), opts);

// Whether the start of a file looks like text
export async function isText(blob) {
  let bytes = new Uint8Array(await blob.slice(0, 8192).arrayBuffer());
  if (bytes.includes(0)) return false;
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }); return true; } catch { return false; }
}
