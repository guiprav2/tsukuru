// The project's rooms (helpers/projects.js): rooms/<id>.yaml each, where the id can have folders in it, as town/inn. Their images are files in
// media/rooms/<id>/, and a room says which ones in `file`. In the builder, an image's `key` is that path.
import { freePath, listFiles, readFile, readYaml, slug, writeFiles, yamlBlob } from './projects.js';
import { headOf } from './yaml.js';

let PRE = 'rooms/', END = '.yaml';
export let roomPath = id => PRE + id + END;
export let roomIdOf = path => (path.startsWith(PRE) && path.endsWith(END) ? path.slice(PRE.length, -END.length) : null);
export let imageFolder = id => `media/${PRE}${id}`;

let FRAME = ['cols', 'rows', 'tile', 'view', 'walls', 'headroom', 'footroom', 'radius'];
let entryOf = (id, about) => ({ id, name: String(about?.name || id), ...Object.fromEntries(FRAME.filter(k => about?.[k] !== undefined).map(k => [k, about[k]])) });

// { id, name, cols, rows, tile, ... } of each. Only reads the top of the files, where those are.
export async function listRooms() {
  let ids = (await listFiles('rooms')).map(roomIdOf).filter(Boolean);
  let list = await Promise.all(ids.map(async id => { let blob = await readFile(roomPath(id)); return blob && entryOf(id, headOf(await blob.slice(0, 2000).text() + '\n')); }));
  return list.filter(Boolean);
}

// The images of a room, or of all the subrooms of a maze
let withImages = (json, change) => ({ ...json, ...(json.images && { images: json.images.map(change) }), ...(json.maze?.types && { maze: { ...json.maze, types: json.maze.types.map(t => ({ ...t, ...(t.images && { images: t.images.map(change) }) })) } }) });

// What its file has, or null
export let readRoom = id => readYaml(roomPath(id));
export async function newRoomId(name, folder = '') { return roomIdOf(await freePath(roomPath((folder && folder + '/') + slug(name, 'room')))); }

export function roomYaml({ id, name, ...frame }, { version, look, solid, maze, entry, ...saved }) {
  let plain = ({ key, ...i }) => ({ ...i, file: key });
  let inside = maze ? withImages({ solid, look, ...(saved.music && { music: saved.music }), subroom: saved.subroom, mazeRoom: saved.mazeRoom, maze }, plain) : withImages({ solid, look, ...saved }, plain);
  return { format: 'tsukuru-room', version, name, ...Object.fromEntries(FRAME.filter(k => frame[k] !== undefined).map(k => [k, frame[k]])), ...inside };
}

// Saves a room, and image files that it needs again, all or nothing.
export let saveRoom = (entry, saved, blobs = []) => writeFiles({ ...Object.fromEntries(blobs.map(({ key, blob }) => [key, blob])), [roomPath(entry.id)]: yamlBlob(roomYaml(entry, saved)) });

// With its images, except for those that another room shows too
export async function deleteRoom(id) {
  let own = await listFiles(imageFolder(id)), others = own.length ? await Promise.all((await listFiles('rooms')).filter(p => roomIdOf(p) && p !== roomPath(id)).map(async p => (await readFile(p)).text())) : [];
  await writeFiles({ ...Object.fromEntries(own.filter(p => !others.some(text => text.includes(p))).map(p => [p, null])), [roomPath(id)]: null });
}

// The path for a new image of a room. type: its file's
let ENDS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp' };
let promised = []; // those that were given but aren't written yet
export async function imagePath(id, name, type) {
  let base = name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 80).replace(/^\.+/, '').trim() || 'image';
  let path = await freePath(`${imageFolder(id)}/${base}.${ENDS[type] || 'png'}`, { taken: promised });
  promised = [...promised.slice(-50), path];
  return path;
}
