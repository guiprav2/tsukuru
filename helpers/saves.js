// Saved games, in this browser's IndexedDB: { play, at: { module, props }, about, seconds, when } in numbered slots.
import { get, set, remove } from './db.js';

export let SLOTS = 6;
let key = (game, slot) => `save.${game}.${slot}`;
export let listSaves = game => Promise.all(Array.from({ length: SLOTS }, (_, i) => get(key(game, i)))); // undefined for empty ones
export let writeSave = (game, slot, data) => set(key(game, slot), { ...data, when: Date.now() });
export let removeSave = (game, slot) => remove(key(game, slot));
