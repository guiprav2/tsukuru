// Loads everything a game uses before it starts, and keeps it, so that nothing pops in later or has to be waited for.
// It begins at the project's config (game/game.yaml) and follows every path it finds: in .yaml and .json files, and in
// the strings of scripts. What data only names is found too: `rooms` and `data` of the config (rooms' folders, and
// game/<name>.yaml), characters' sheets, fonts, and the files in audio.yaml. Under `preload`, the config lists anything else.
import { portalsIn } from './portals.js';
import { loadSound } from './audio.js';
import { loadCharacter } from './characters.js';
import { keep, load, urlOf } from './data.js';
import { loadFigure } from './figures.js';
import { groundsIn, namesIn, soundsFor } from './footsteps.js';
import { effects, footsteps } from '../core/footsteps.js';
import { roomMusic } from '../core/room_music.js';
import { cleanMusic } from './room_music.js';
import { loadFont } from './fonts.js';
import { keepPicture } from './pictures.js';
import { isIso } from './room_format.js';

let PATH = /^(media|game|games|core|kits)\/[\w\-./ ]+\.(png|jpe?g|webp|gif|mp4|webm|ogg|js|yaml|json)$/i;
let AT_ONCE = 5;

// Every string in a value
function* strings(x) {
  if (typeof x === 'string') yield x;
  else if (x && typeof x === 'object') for (let y of Object.values(x)) yield* strings(y);
}

// Every font family in a value: whatever is under `font`, or something like `titleFont`
function* fonts(x) {
  if (x && typeof x === 'object') for (let [k, y] of Object.entries(x)) if (/^font$|Font$/.test(k) && typeof y === 'string') yield y; else yield* fonts(y);
}

// onProgress(done, total) hears of each. The total grows while more is found. Gives the paths that failed.
export async function preload(configPath, onProgress = () => {}) {
  let seen = new Set(), queue = [], failed = [], done = 0;
  let add = (path, first) => {
    if (!PATH.test(path) || seen.has(path)) return;
    seen.add(path);
    first ? queue.unshift(path) : queue.push(path);
  };

  // Characters that are 3D models
  let addModel = (model, view) => { let it = `model:${isIso(view) ? 'iso' : ''}:${model}`; if (!seen.has(it)) seen.add(it), queue.push(it); };

  let addFont = family => {
    if (!seen.has('font:' + family)) seen.add('font:' + family), queue.push('font:' + family);
  };

  let read = async path => {
    let value = await load(path);
    keep(path, value);
    for (let x of fonts(value)) addFont(x);
    if (path === configPath) {
      root = value.root || 'game';
      for (let id of value.rooms || []) add(`${root}/rooms/${id}/room.yaml`, true);
      for (let name of value.data || []) add(`${root}/${name}.yaml`, true);
      if (value.audio) audio = value.audio;
      hero = value.hero;
      if (value.hero?.sheet) add(`media/char/${value.hero.sheet}.png`);
    }
    if (path === audio) {
      for (let [kind, folder] of [['sfx', 'sfx'], ['music', 'bgm']]) for (let [name, x] of Object.entries(value[kind] || {})) add(`media/${folder}/${x?.file || name}.ogg`);
    }
    if (/(^|\/)characters\.yaml$/.test(path)) for (let x of Object.values(value)) if (x.sheet) add(`media/char/${x.sheet}.png`);
    if (path.endsWith('/room.yaml')) {
      for (let x of (value.images || []).filter(i => !i.side)) add(path.replace('room.yaml', x.file));
      for (let x of portalsIn(value)) if (x.room === undefined) add(`${root}/rooms/${x.to}/room.yaml`);
      for (let x of groundsIn(value)) grounds.add(x);
      if (hero?.model) addModel(hero.model, value.view);
      for (let x of value.sprites || []) if (x.model) addModel(x.model, value.view); else add(`media/char/${x.sheet}.png`);
    }
    // Rooms' music is only read here, and decoded when it plays, since that takes a lot of memory
    let { file } = (path.endsWith('/room.yaml') && cleanMusic(value.music)) || {};
    if (file && !seen.has(file)) seen.add(file), queue.push('music:' + file);
    for (let x of strings(value)) add(x);
  };
  let audio = 'game/audio.yaml', root = 'game', hero = null, grounds = new Set(), steps = new Set();

  let script = async path => {
    let blob = await fetch(urlOf(path)).then(res => (res.ok ? res.text() : Promise.reject(new Error(`There's no ${path}`))));
    for (let line of blob.split('\n')) if (!/^\s*\/\//.test(line)) for (let [, x] of line.matchAll(/['"`]([^'"`]+)['"`]/g)) add(x);
    for (let [, x] of blob.replace(/^\s*\/\/.*$/gm, '').matchAll(/\b(?:font|\w+Font):\s*['"`]([^'"`$]+)['"`]/g)) addFont(x);
    await import(urlOf(path));
  };

  let one = async path => {
    if (path.startsWith('model:')) { let [, iso, model] = path.match(/^model:(\w*):(.*)$/); return loadFigure({ model }, iso).then(look => { look.steps.list.forEach(x => x && steps.add(x)); return Promise.all([look.stand, look.walk].flatMap(x => x.effects || []).flatMap(namesIn).map(x => effects.sound(x))); }); }
    if (path.startsWith('music:')) return roomMusic.preload(path.slice(6));
    if (path.startsWith('font:')) return loadFont(path.slice(5));
    if (/\.(yaml|json)$/.test(path)) return read(path);
    if (path.endsWith('.js')) return script(path);
    if (path.endsWith('.ogg')) return loadSound(path);
    if (/^media\/char\/[^/]+\.png$/.test(path)) return loadCharacter(path.slice(11, -4));
    if (/\.(mp4|webm)$/i.test(path)) return fetch(urlOf(path)).then(res => res.blob()); // into the browser's cache
    return keepPicture(urlOf(path));
  };

  add(configPath);
  for (let x of ['core/tsu_dialog.js', 'core/tsu_load_game.js', 'core/tsu_save_game.js']) add(x);
  let running = 0;
  await new Promise(resolve => {
    let more = () => {
      if (!queue.length && !running) return resolve();
      while (running < AT_ONCE && queue.length) {
        let path = queue.shift();
        running++;
        one(path).catch(err => { failed.push(path); console.warn('Not preloaded:', path, err.message); }).finally(() => {
          running--;
          onProgress(++done, seen.size);
          more();
        });
      }
    };
    more();
  });
  // How each steps on every ground. Not all of those have to exist
  await Promise.all([...steps].flatMap(step => [step, ...grounds].flatMap(ground => soundsFor(step, ground, ''))).map(name => footsteps.sound(name)));
  await document.fonts?.ready;
  return failed;
}
