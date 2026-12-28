// Where flight zones are kept (helpers/zone.js). The project's are files in media/zones/, listed in zones.json there: { [id]: name }. Those made or
// changed on this computer are in IndexedDB, and count before the project's.
import { cleanZone, unpackZone } from './zone.js';
import { get, keys, remove, set, tell } from './db.js';

let url = file => `${(globalThis.rootPrefix || '/').replace(/\/$/, '')}/media/zones/${file}`;
let json = async file => { let res = await fetch(url(file), { cache: 'no-cache' }); if (!res.ok) throw new Error(`media/zones/${file} isn't there`); return res.json(); };
export let isZoneId = x => typeof x === 'string' && /^[\w-]{1,60}$/.test(x);

// { id, name, own: whether it's kept on this computer, project: whether there's a file for it }
export async function listZones() {
  let own = (await keys('zone.')).map(k => k.slice(5)), names = (await get('zones')) || {}, listed = await json('zones.json').catch(() => ({})), project = Object.keys(listed);
  return [...new Set([...project, ...own])].sort().map(id => ({ id, name: (own.includes(id) && names[id]) || listed[id] || id, own: own.includes(id), project: project.includes(id) }));
}
export async function newZoneId(name) {
  let base = name.toLowerCase().normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'zone', taken = (await listZones()).map(m => m.id), id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}
export async function loadZone(id) { let own = await get(`zone.${id}`); return own ? cleanZone(own) : unpackZone(await json(`${id}.json`)); }
export async function saveZone(id, zone) { await set(`zone.${id}`, zone); await set('zones', { ...(await get('zones')), [id]: zone.name }); tell({ zone: id }); }
// Back to the project's, if there's a file for it
export async function deleteZone(id) { await remove(`zone.${id}`); tell({ zone: id }); }

// land: what's in GROUNDS, as seen from high up, each for about 32 x 32 tiles. pieces: what's in PIECES, each for one tile. cells: what's in CELLS of helpers/cells.js, and the sea. One square under the other
export async function loadGround() { let [land, pieces, cells, borders] = await Promise.all(['land.jpg', 'ground.png', 'cells.png', 'borders.png'].map(async file => { let img = new Image(); img.src = url(file); await img.decode(); return img; })); return { land, pieces, cells, borders }; }
