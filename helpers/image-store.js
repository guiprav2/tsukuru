// Keeps rooms' images in IndexedDB, as files. It has far more space than localStorage, where they'd take 5 MB in all.
let opening = null;

let open = () => (opening ||= new Promise((resolve, reject) => {
  let req = indexedDB.open('tsukuru', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('images');
  req.onsuccess = () => {
    let db = req.result;
    db.onclose = () => (opening = null);
    db.onversionchange = () => (db.close(), (opening = null));
    resolve(db);
  };
  req.onerror = () => reject(req.error);
}).catch(err => {
  opening = null; // to try again next time
  throw err;
}));

// Done once it's really written. Rejects with a QuotaExceededError when there's no space.
async function run(mode, fn) {
  let tx = (await open()).transaction('images', mode), req = fn(tx.objectStore('images'));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(tx.error || req.error || new Error('Storage failed'));
  });
}

export let putImage = (key, blob) => run('readwrite', s => s.put(blob, key));
export let getImage = key => run('readonly', s => s.get(key)); // or undefined
export let deleteImage = key => run('readwrite', s => s.delete(key));
// Those whose key starts with this
export let imageKeys = prefix => run('readonly', s => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')));

// Images used to be data URIs in localStorage. Moves those whose key matches, each deleted from there only once
// it has been read back whole. Any that can't be moved stay.
export async function moveImages(pattern) {
  for (let key of Object.keys(localStorage).filter(k => pattern.test(k))) {
    try {
      let blob = await (await fetch(localStorage.getItem(key))).blob();
      await putImage(key, blob);
      let [a, b] = await Promise.all([blob, await getImage(key)].map(x => x.arrayBuffer()));
      a = new Uint8Array(a);
      b = new Uint8Array(b);
      if (a.length && a.length === b.length && a.every((x, i) => x === b[i])) localStorage.removeItem(key);
    } catch (err) {
      console.error(`${key} is still in localStorage:`, err);
    }
  }
}
