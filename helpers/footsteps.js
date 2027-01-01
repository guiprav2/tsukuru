// Footsteps. A frame of a model's animation says what steps there (`footsteps` in helpers/model.js, such as heavy_boots), and what's under the feet says what it is:
// `footstep` of a rectangle, or else that of the room, such as grass. The sounds are the project's, in media/sound/footstep/. For boots on grass, the first there is of
//   boots_on_grass.ogg, grass.ogg, boots.ogg
// plays, then the same with the room's own ground if the rectangle's has none. A frame with nothing is silent. Models with `ownSteps` have it the other way
// around: boots.ogg first, whatever the ground is, and the others only if there's no such sound.
// Sound effects are simpler: `effects` of an animation has one for each frame, such as sword_swing, which is media/sound/effect/sword_swing.ogg and plays whenever
// that frame begins, whether someone walks or not. Several at once have commas between them: 'sword_swing, shout'.
import { decode, playBuffer } from './audio.js';
import { heightAt } from './view.js';

export let FOLDER = 'media/sound/footstep/', EFFECTS = 'media/sound/effect/';
let CLIMB = 12; // px between feet and a rectangle that still are the same height, as in helpers/collision.js
let LATE = 150; // ms after which a sound that had to load first is left out

// A name as the files have it: "Heavy boots" is heavy_boots. '' if there's nothing in it
export let cleanStep = x => (typeof x === 'string' ? x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 40).replace(/^_+|_+$/g, '') : '');

// The sounds that a frame's effect names, up to 4, and the same as it's written in files
export let namesIn = x => [...new Set((typeof x === 'string' ? x : '').split(',').map(cleanStep).filter(Boolean))].slice(0, 4);
export let cleanEffect = x => namesIn(x).join(', ');

// The names to look for, best first. Without `step`, it's someone who isn't seen, as in a maze, so only the ground counts. own: the model's `ownSteps`
export function soundsFor(step, ground, usual, own) {
  let on = x => (x ? [...(step ? [`${step}_on_${x}`] : []), x] : []);
  return [...new Set([...(step && own ? [step] : []), ...on(ground || usual), ...(step ? [step] : []), ...on(usual)])];
}

// The footstep of the topmost rectangle under someone's feet that has one, or ''. With `up`, how high they are, it has to be at that height. Layers count even if they're
// hidden, as with triggers. ok(rect): whether it counts now
export function groundUnder(layers, { x, y, up }, ok = () => true) {
  for (let l of layers.toReversed()) for (let r of l.rects.toReversed()) {
    if (r.footstep && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h && (r.states || up === undefined || Math.abs(heightAt(r, x, y) - up) <= CLIMB) && ok(r)) return r.footstep;
  }
  return '';
}

// Which frame that is after so many seconds, counted on from round to round. starts, every: for animations with frames that are held (timingOf in helpers/model.js).
// once: a single frame, which only begins once
export let beatAfter = ({ list = [], fps = 6, starts, every, once } = {}, seconds) => (once ? 0 : starts?.length ? Math.floor((seconds + 1e-6) / every) * list.length + Math.max(0, starts.findLastIndex(s => s <= (seconds + 1e-6) % every)) : Math.floor(seconds * fps + 1e-6));
// Says when a frame begins. Give it the seconds that an animation has played, and it gives what steps in the frame that just began, or ''
export class Beats {
  last = -1;
  at(steps = {}, seconds) {
    let { list = [] } = steps, beat = beatAfter(steps, seconds), began = beat !== this.last;
    this.last = beat;
    return (began && beat >= 0 && list[beat % list.length]) || '';
  }
}

// Plays them, or sound effects. read(path) gives a file as a Blob, or null. vary: how much each differs from the others
export class Footsteps {
  known = new Map(); // by name, a promise of the sound, or of null if there's none
  heard = []; // the names of the last 20
  constructor(read, { folder = FOLDER, vary = 0.12 } = {}) { Object.assign(this, { read, folder, vary }); }
  forget() { this.known.clear(); }
  sound(name) {
    if (!this.known.has(name)) this.known.set(name, (async () => { try { let blob = await this.read(`${this.folder}${name}.ogg`); return blob ? await decode(await blob.arrayBuffer()) : null; } catch (err) { console.warn(`The sound "${name}" can't be played`, err); return null; } })());
    return this.known.get(name);
  }
  async find(names) { for (let name of names) { let sound = await this.sound(name); if (sound) return { name, sound }; } return null; }
  // Gives the name of what played, or null. Each is a bit different, or walking would sound like a machine
  async play(names, volume = 0.6) {
    let asked = performance.now(), hit = names.length ? await this.find(names) : null;
    if (!hit || performance.now() - asked > LATE) return null;
    playBuffer(hit.sound, { volume: volume * (0.85 + Math.random() * 0.15), rate: 1 + (Math.random() - 0.5) * this.vary });
    this.heard = [...this.heard.slice(-19), hit.name];
    return hit.name;
  }
}

// All that a room's file names as ground
export let groundsIn = room => [...new Set([room, ...(room?.maze?.types || [])].flatMap(t => [t?.footstep, ...(t?.layers || []).flatMap(l => (l.rects || []).map(r => r.footstep))]).filter(Boolean))];

// The sound effects of everyone in a room, by what they play. sounds: a Footsteps for EFFECTS
export class Effects {
  by = new Map(); // by who it is, { plays, last }
  constructor(sounds) { this.sounds = sounds; }
  // Once a frame, for everyone that's there: { who, plays: what stays the same while the same animation goes on, list: what sounds in each frame, beat: which one it
  // is now, counted on from round to round or not, volume }
  hear(all) {
    let was = this.by;
    this.by = new Map();
    for (let { who, plays, list, beat, volume } of all) {
      if (!list?.some(Boolean)) continue;
      let had = was.get(who), name = list[beat % list.length];
      this.by.set(who, { plays, last: beat });
      if (had?.plays !== plays) for (let x of new Set(list.flatMap(namesIn))) this.sounds.sound(x); // so that the others are there in time
      if (name && (had?.plays !== plays || had.last !== beat)) for (let x of namesIn(name)) this.sounds.play([x], volume).catch(console.error);
    }
  }
}
