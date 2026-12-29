// The project's flight zones (helpers/zone.js): zones/<id>.yaml each, where the id can have folders in it. Those that come with Tsukuru are in
// library/zones/, listed in library/zones.yaml: { [id]: name }. A project's own counts before one of those with the same id.
import { cleanZone, packZone, unpackZone } from './zone.js';
import { libraryYaml, urlOf } from './library.js';
import { freePath, listFiles, problemWith, readFile, readYaml, removeFile, slug, writeYaml } from './projects.js';
import { headOf } from './yaml.js';

let PRE = 'zones/', END = '.yaml';
export let zonePath = id => PRE + id + END;
export let zoneIdOf = path => (path.startsWith(PRE) && path.endsWith(END) ? path.slice(PRE.length, -END.length) : null);
export let isZoneId = x => typeof x === 'string' && !problemWith(zonePath(x));

// { id, name, own: whether it's a file of this project, project: whether it comes with Tsukuru }
export async function listZones() {
  let own = (await listFiles('zones')).map(zoneIdOf).filter(Boolean), listed = await libraryYaml('zones.yaml').catch(() => ({})), names = Object.fromEntries(await Promise.all(own.map(async id => [id, headOf((await (await readFile(zonePath(id)))?.slice(0, 1000).text()) + '\n').name])));
  return [...new Set([...Object.keys(listed), ...own])].sort().map(id => ({ id, name: String((own.includes(id) && names[id]) || listed[id] || id), own: own.includes(id), project: id in listed }));
}
export async function newZoneId(name, folder = '') { return zoneIdOf(await freePath(zonePath((folder && folder + '/') + slug(name, 'zone')), { taken: Object.keys(await libraryYaml('zones.yaml').catch(() => ({}))).map(zonePath) })); }
export async function loadZone(id) { return unpackZone((await readYaml(zonePath(id))) || (await libraryYaml(`zones/${id.replaceAll('-', '_')}.yaml`))); }
export async function saveZone(id, zone) { let { version, name, ...rest } = await packZone(zone); await writeYaml(zonePath(id), { version, name, ...rest }); }
// Back to the one that comes with Tsukuru, if there is one
export let deleteZone = id => removeFile(zonePath(id));

// land: what's in GROUNDS, as seen from high up, each for about 32 x 32 tiles. pieces: what's in PIECES, each for one tile. cells: what's in CELLS of helpers/cells.js, and the sea. One square under the other
export async function loadGround() { let [land, pieces, cells, borders] = await Promise.all(['land.jpg', 'ground.png', 'cells.png', 'borders.png'].map(async file => { let img = new Image(); img.src = urlOf(`media/zones/${file}`); await img.decode(); return img; })); return { land, pieces, cells, borders }; }
