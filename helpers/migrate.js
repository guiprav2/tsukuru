// Makes a project of what was made before there were projects, which stays where it was (helpers/db.js), so nothing can get lost here.
// Each room is written alone, and the project only gets on the list at the end: if it stops in the middle, it starts over.
import { get, keys, set, transact } from './db.js';
import { swatchFiles } from './models.js';
import { addProject, slug, writeFile, writeFiles, writeYaml, yamlBlob } from './projects.js';
import { roomPath, roomYaml } from './room_store.js';
import { packZone } from './zone.js';
import { zonePath } from './zones.js';

let ID = 'first', at = { project: ID }, ENDS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp' };
let free = (taken, base, end = '') => { let out = base + end; for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${base}_${n}${end}`; taken.add(out.toLowerCase()); return out; };

export async function migrate() {
  if (await get('migrated')) return null; // only once, or it would come back after the user deletes it
  let old = await Promise.all([get('rooms'), get('paintings'), ...['model.', 'model-pictures.', 'swatch.', 'zone.'].map(keys)]);
  if (!old.some(x => x && Object.keys(x).length)) return null;
  let missing = [], ids = new Set();
  for (let entry of (await get('rooms')) || []) {
    let saved = await get(`room.${entry.id}`);
    if (!saved) { missing.push(entry.name); continue; }
    let id = free(ids, slug(entry.name, 'room')), files = {}, paths = new Map(), names = new Set(), old = `tsukuru.room.${entry.id}.image`;
    // Only the images that are still in the room. Their files are found by their key
    let place = async i => {
      let key = i.key ?? old + (i.id ? `.${i.id}` : '');
      if (!paths.has(key)) {
        let blob = await transact(['images'], 'readonly', s => s('images').get(key));
        if (!blob) missing.push(`${entry.name}: ${i.name}`);
        let base = String(i.name || 'image').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 80).replace(/^\.+/, '').trim() || 'image', path = blob && `media/rooms/${id}/${free(names, base, `.${ENDS[blob.type] || 'png'}`)}`;
        paths.set(key, path), path && (files[path] = blob);
      }
      return paths.get(key) && { ...i, key: paths.get(key) };
    };
    let all = async list => (await list.reduce(async (out, i) => [...(await out), await place(i)], [])).filter(Boolean), change = { ...saved, images: await all(saved.images || []) };
    if (saved.maze) change.maze = { ...saved.maze, types: await saved.maze.types.reduce(async (out, t) => [...(await out), { ...t, images: await all(t.images || []) }], []) };
    await writeFiles({ ...files, [roomPath(id)]: yamlBlob(roomYaml({ ...entry, id }, change)) }, at);
  }

  for (let key of await keys('model.')) await writeYaml(`models/${key.slice(6)}.yaml`, await get(key), at);
  for (let key of await keys('model-pictures.')) {
    let id = key.slice(15), about = {}, files = {};
    for (let [side, { blob, ...p }] of Object.entries((await get(key)) || {})) { let file = `media/models/guides/${id}_${side}.${ENDS[blob.type] || 'png'}`; files[file] = blob, about[side] = { ...p, file }; }
    if (Object.keys(about).length) await writeFiles({ ...files, [`media/models/guides/${id}.yaml`]: yamlBlob(about) }, at);
  }
  let swatches = await Promise.all((await keys('swatch.')).map(async k => [k.slice(7), (await get(k)).pixels]));
  if (swatches.length) await writeFiles({ ...(await swatchFiles(swatches)), 'media/models/swatches.yaml': yamlBlob({ glow: swatches.filter(([, p]) => p[3] === 0).map(([n]) => n) }) }, at);
  let paintings = await get('paintings');
  if (paintings && Object.keys(paintings).length) {
    for (let name of Object.keys(paintings)) { let blob = await get(`painting.${name}`); if (blob) await writeFile(`media/models/${name}.webp`, blob, at); else missing.push(name); }
    await writeYaml('media/models/paintings.yaml', paintings, at);
  }
  for (let key of await keys('zone.')) { let { version, name, ...rest } = await packZone(await get(key)); await writeYaml(zonePath(key.slice(5)), { version, name, ...rest }, at); }

  let now = Date.now(), entry = { id: ID, name: 'My game', made: now, opened: now, ...(missing.length && { missing }) };
  await addProject(entry), await set('migrated', true);
  return entry;
}
