// The room builder's rooms, in IndexedDB: a list of { id, name, cols, rows, tile }, and for each room what's in it, with the
// keys of its images' files (helpers/image-store.js).
import { get, set, tell, transact, within } from './db.js';
import { getImage, imageKeys, putImage } from './image-store.js';

let LIST = 'rooms';
let roomKey = id => `room.${id}`;
export let imagePrefix = id => `tsukuru.room.${id}.image`;
// The key of images from before they said theirs. Image 0 is from when rooms had a single one.
export let oldKey = (id, imageId) => imagePrefix(id) + (imageId ? `.${imageId}` : '');

export let listRooms = async () => (await get(LIST)) || [];
export let readRoom = id => get(roomKey(id)); // or undefined

// Runs change(list) on the newest list, as another tab may have changed it, in the same transaction as the rest.
function changeList(s, change) {
  let req = s('kv').get(LIST);
  req.onsuccess = () => s('kv').put(change(req.result || []), LIST);
}

// Saves a room, its place on the list, and image files that it needs again, all or nothing.
export async function saveRoom(entry, saved, blobs = []) {
  await transact(['kv', 'images'], 'readwrite', s => {
    for (let { key, blob } of blobs) s('images').put(blob, key);
    s('kv').put(saved, roomKey(entry.id));
    changeList(s, list => (list.some(x => x.id === entry.id) ? list.map(x => (x.id === entry.id ? entry : x)) : [...list, entry]));
  });
  tell({ rooms: true });
}

export async function deleteRoom(id) {
  await transact(['kv', 'images'], 'readwrite', s => {
    s('kv').delete(roomKey(id));
    s('images').delete(within(imagePrefix(id)));
    changeList(s, list => list.filter(x => x.id !== id));
  });
  tell({ rooms: true });
}

// Deletes the files of images that a room doesn't have any more. Deleting an image leaves its file until then, for undo.
export async function sweep(id) {
  await transact(['kv', 'images'], 'readwrite', s => {
    let req = s('kv').get(roomKey(id));
    req.onsuccess = () => {
      if (!req.result?.images) return;
      let used = req.result.images.map(x => x.key ?? oldKey(id, x.id)), all = s('images').getAllKeys(within(imagePrefix(id)));
      all.onsuccess = () => { for (let key of all.result) if (!used.includes(key)) s('images').delete(key); };
    };
  });
}

// Rooms used to be in localStorage, and before that their images too. Moves them, and takes each thing out of there only
// once it has been read back whole. What can't be moved stays, for next time, and is listed in what this gives.
export async function moveOldRooms() {
  let OLD = 'tsukuru.rooms', ROOM = /^tsukuru\.room\.([a-z\d]+)$/, IMAGE = /^tsukuru\.room\.[a-z\d]+\.image(\.\d+)?$/, stuck = [];
  let trying = async (key, fn) => {
    try {
      if (await fn(localStorage.getItem(key))) return localStorage.removeItem(key);
    } catch (err) {
      console.error(`${key} is still in localStorage:`, err);
    }
    stuck.push(key);
  };
  for (let key of Object.keys(localStorage).filter(k => IMAGE.test(k))) {
    await trying(key, async uri => {
      let blob = await (await fetch(uri)).blob();
      await putImage(key, blob);
      let [a, b] = await Promise.all([blob, await getImage(key)].map(async x => new Uint8Array(await x.arrayBuffer())));
      return a.length && a.length === b.length && a.every((x, i) => x === b[i]);
    });
  }
  if (localStorage.getItem(OLD) === null) return stuck;
  let old = JSON.parse(localStorage.getItem(OLD)) || [], there = await listRooms();
  for (let key of Object.keys(localStorage).filter(k => old.some(x => x.id === ROOM.exec(k)?.[1]))) {
    await trying(key, async text => {
      let id = ROOM.exec(key)[1], entry = old.find(x => x.id === id);
      if (there.some(x => x.id === id)) return true; // moved before, and maybe changed since
      await saveRoom(entry, JSON.parse(text));
      return JSON.stringify(await readRoom(id)) === text && (await listRooms()).some(x => x.id === id);
    });
  }
  if (!stuck.some(k => ROOM.test(k))) {
    let now = await listRooms(), order = id => (old.findIndex(x => x.id === id) + 1 || Infinity);
    await set(LIST, now.toSorted((a, b) => order(a.id) - order(b.id) || 0));
    localStorage.removeItem(OLD);
  }
  return stuck;
}
