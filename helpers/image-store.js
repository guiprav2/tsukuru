// Keeps rooms' images in IndexedDB, as files.
import { transact, within } from './db.js';

let run = (mode, fn) => transact(['images'], mode, s => fn(s('images')));
export let putImage = (key, blob) => run('readwrite', s => s.put(blob, key));
export let getImage = key => run('readonly', s => s.get(key)); // or undefined
export let deleteImage = key => run('readwrite', s => s.delete(key));
// Those whose key starts with this
export let imageKeys = prefix => run('readonly', s => s.getAllKeys(within(prefix)));
