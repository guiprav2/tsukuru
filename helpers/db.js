// Everything the browser keeps for a project is here, in IndexedDB: 'images' has rooms' image files, and 'kv' any other
// values, by key. Nothing goes in localStorage.
let NAME = 'tsukuru', VERSION = 2, STORES = ['images', 'kv'];
let opening = null;

let open = () => (opening ||= new Promise((resolve, reject) => {
  let req = indexedDB.open(NAME, VERSION);
  req.onupgradeneeded = () => {
    for (let name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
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
export let tell = what => channel?.postMessage(what);
export function hear(fn) {
  let on = ev => fn(ev.data);
  channel?.addEventListener('message', on);
  return () => channel?.removeEventListener('message', on);
}
