// Everything the browser keeps for a project is here, in IndexedDB: 'images' has rooms' image files, and 'kv' any other
// values, by key. Nothing goes in localStorage.
import { TILE, upgradeRoom } from './room-format.js';

let NAME = 'tsukuru', VERSION = 3, STORES = ['images', 'kv'];
let opening = null;

// Version 3 has all rooms in pixels (helpers/room-format.js). It's one transaction with the new version itself, so either
// every room is converted or nothing changes, and pages from before it can't open the storage any more. A room that
// doesn't come out in whole pixels stays as it was.
function toPixels(kv) {
  let cursor = kv.openCursor(within('room.'));
  cursor.onsuccess = () => {
    let at = cursor.result;
    if (!at) return;
    let room = at.value?.layers && upgradeRoom(at.value);
    if (room && room !== at.value && room.layers.every(l => l.rects.every(r => [r.x, r.y, r.w, r.h].every(Number.isInteger)))) at.update(room);
    at.continue();
  };
  let list = kv.get('rooms');
  list.onsuccess = () => list.result && kv.put(list.result.map(x => ({ ...x, tile: x.tile ?? TILE })), 'rooms');
}

let open = () => (opening ||= new Promise((resolve, reject) => {
  let req = indexedDB.open(NAME, VERSION);
  req.onupgradeneeded = ev => {
    for (let name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    if (ev.oldVersion && ev.oldVersion < 3) toPixels(req.transaction.objectStore('kv'));
  };
  req.onsuccess = () => {
    let db = req.result;
    db.onclose = () => (opening = null);
    db.onversionchange = () => (db.close(), (opening = null)); // another tab has newer code
    resolve(db);
  };
  req.onerror = () => reject(req.error);
}).catch(err => {
  opening = null; // to try again next time
  throw err;
}));

// fn(store) makes requests on store('kv') and the others, all in one transaction: either all of it gets saved, or none.
// Gives the result of the request it returns, once it's really written. Rejects with a QuotaExceededError when it's full.
export async function transact(stores, mode, fn) {
  let tx = (await open()).transaction(stores, mode), req;
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = tx.onerror = () => reject(tx.error || req?.error || new Error('Storage failed'));
    try {
      req = fn(name => tx.objectStore(name));
    } catch (err) {
      tx.abort();
      reject(err);
    }
  });
}

export let within = prefix => IDBKeyRange.bound(prefix, prefix + '\uffff');
export let get = key => transact(['kv'], 'readonly', s => s('kv').get(key)); // or undefined
export let set = (key, value) => transact(['kv'], 'readwrite', s => s('kv').put(value, key));
export let remove = key => transact(['kv'], 'readwrite', s => s('kv').delete(key));
export let keys = (prefix = '') => transact(['kv'], 'readonly', s => s('kv').getAllKeys(within(prefix)));

// Tells the project's other tabs what changed, and hears from them. Gives a function that stops listening.
let channel = globalThis.BroadcastChannel && new BroadcastChannel(NAME);
channel?.unref?.(); // so that tests can end
export let tell = what => channel?.postMessage(what);
export function hear(fn) {
  let on = ev => fn(ev.data);
  channel?.addEventListener('message', on);
  return () => channel?.removeEventListener('message', on);
}
