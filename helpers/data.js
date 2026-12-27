// Where a project's data lives. A source has:
//   list(folder)        the paths of the files in it, and in its folders
//   read(path)          a file as a Blob, or null if there's none
//   write(path, blob or text), remove(path)
//   watch(folder, fn)   calls fn([paths]) when some change. Gives a function that stops it
// Paths are from the project's folder, such as 'game/title.yaml'. The engine and the editor only use these.
import { hear, tell, transact, within } from './db.js';
import YAML from '../vendor/js-yaml.mjs';

export let urlOf = path => (globalThis.rootPrefix || '/').replace(/\/$/, '') + '/' + check(path).split('/').map(encodeURIComponent).join('/');

// Only files inside the project
export function check(path) {
  if (typeof path !== 'string' || !path || /^[a-z][a-z\d+.-]*:|^[\\/]|\\|(^|\/)\.\.?(\/|$)/i.test(path)) throw new Error(`"${path}" isn't a path in the project`);
  return path;
}

let bridge = () => `http://127.0.0.1:${new URLSearchParams(location.search).get('bridgePort') || 8830}/files`;
async function ask(op, path, body) {
  let res = await fetch(`${bridge()}?${new URLSearchParams({ op, path: check(path), t: Date.now() })}`, body === undefined ? {} : { method: 'POST', body });
  let out = await res.json();
  if (!out.ok) throw new Error(out.error);
  return out.result;
}

function poll(source, folder, fn) {
  let was = null, stopped = false;
  let look = async () => {
    let now = new Map((await source.about(folder).catch(() => [])).map(x => [x.path, x.changed]));
    if (stopped) return;
    if (was) {
      let paths = [...new Set([...was.keys(), ...now.keys()])].filter(p => was.get(p) !== now.get(p));
      if (paths.length) fn(paths);
    }
    was = now;
    setTimeout(look, 2000);
  };
  look();
  return () => (stopped = true);
}

// The project's folder. Reading only needs the files to be served; the rest needs the bridge (bin/bridge.mjs), which
// only changes what's in game/ and media/.
export let files = {
  async read(path) {
    let res = await fetch(urlOf(path), { cache: 'no-cache' });
    // Servers that answer unknown paths with the start page
    if (!res.ok || (/text\/html/.test(res.headers.get('content-type')) && !/\.html?$/.test(path))) return null;
    return res.blob();
  },
  about: folder => ask('list', folder),
  list: async folder => (await ask('list', folder)).map(x => x.path),
  write: (path, data) => ask('write', path, data),
  remove: path => ask('remove', path, ''),
  watch: (folder, fn) => poll(files, folder, fn),
};

// This browser's IndexedDB
let PRE = 'file:', run = (mode, fn) => transact(['kv'], mode, s => fn(s('kv')));
export let browser = {
  read: async path => (await run('readonly', s => s.get(PRE + check(path)))) ?? null,
  list: async folder => (await run('readonly', s => s.getAllKeys(within(PRE + check(folder).replace(/\/?$/, '/'))))).map(k => k.slice(PRE.length)),
  async write(path, data) {
    await run('readwrite', s => s.put(data instanceof Blob ? data : new Blob([data]), PRE + check(path)));
    tell({ files: [path] });
  },
  async remove(path) {
    await run('readwrite', s => s.delete(PRE + check(path)));
    tell({ files: [path] });
  },
  watch: (folder, fn) => hear(what => { let paths = what.files?.filter(p => p.startsWith(folder)); if (paths?.length) fn(paths); }),
};

// What's been preloaded (helpers/preload.js), which load() then gives without reading it again
let kept = new Map();
export let keep = (path, value) => kept.set(path, structuredClone(value));
export let forget = () => kept.clear();

// Reads and parses a .yaml or .json file. Without `or`, it has to be there.
export async function load(path, { source = files, or } = {}) {
  if (source === files && kept.has(path)) return structuredClone(kept.get(path));
  let blob = await source.read(path);
  if (!blob) {
    if (or !== undefined) return or;
    throw new Error(`There's no ${path}`);
  }
  let text = await blob.text();
  try {
    return path.endsWith('.json') ? JSON.parse(text) : (YAML.load(text) ?? or ?? {});
  } catch (err) {
    throw new Error(`${path}: ${err.message}`);
  }
}

export let save = (path, value, { source = files } = {}) =>
  source.write(path, path.endsWith('.json') ? JSON.stringify(value, null, 1) + '\n' : YAML.dump(value, { lineWidth: 120, noRefs: true }));
