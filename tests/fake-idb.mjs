// As much of IndexedDB as helpers/projects.js and helpers/db.js use, in memory, for tests in Node
let dbs = new Map(), later = fn => setTimeout(fn, 0);
export class Range { constructor(a, b) { this.a = a, this.b = b; } static bound(a, b) { return new Range(a, b); } has(k) { return k >= this.a && k <= this.b; } }
let matching = (map, q) => [...map.keys()].sort().filter(k => q === undefined || (q instanceof Range ? q.has(k) : k === q));
function transaction(stores) {
  let tx = { error: null }, copies = new Map([...stores].map(([n, m]) => [n, new Map(m)])), queue = [], done = false;
  let request = fn => { let r = {}; queue.push(() => { r.result = fn(); r.onsuccess?.({ target: r }); }); return r; };
  let run = () => { if (done) return; let next = queue.shift(); if (next) { next(); return later(run); } done = true; for (let [n, m] of copies) { stores.get(n).clear(); for (let [k, v] of m) stores.get(n).set(k, v); } tx.oncomplete?.(); };
  later(run);
  tx.abort = () => { done = true; later(() => tx.onabort?.()); };
  tx.objectStore = name => { let m = copies.get(name); if (!m) throw new Error(`No store ${name}`); return {
    get: k => request(() => m.get(k)), put: (v, k) => request(() => void m.set(k, v)), delete: q => request(() => { for (let k of matching(m, q)) m.delete(k); }),
    getAll: q => request(() => matching(m, q).map(k => m.get(k))), getAllKeys: q => request(() => matching(m, q)) }; };
  return tx;
}
export function install() {
  globalThis.IDBKeyRange = Range;
  globalThis.indexedDB = { open(name) {
    let req = {};
    later(() => {
      let fresh = !dbs.has(name), stores = dbs.get(name) || new Map();
      dbs.set(name, stores);
      req.result = { objectStoreNames: { contains: n => stores.has(n) }, createObjectStore: n => stores.set(n, new Map()), transaction: () => transaction(stores), close() {} };
      if (fresh) req.onupgradeneeded?.({ oldVersion: 0 });
      req.onsuccess?.();
    });
    return req;
  } };
}
