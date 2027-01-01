// How steps sound in games (helpers/footsteps.js). One for the whole game, so that what was loaded stays.
import { files } from '../helpers/data.js';
import { Beats, EFFECTS, Effects, Footsteps, groundUnder, soundsFor } from '../helpers/footsteps.js';
import { holds } from '../helpers/room_extras.js';
import { frameShown } from '../helpers/strings.js';

export let footsteps = new Footsteps(path => files.read(path)), effects = new Footsteps(path => files.read(path), { folder: EFFECTS, vary: 0.04 });
let heard = new Effects(effects);

let walks = new WeakMap(); // by person who walks, { from, beats }
// Once a frame: plays the sound effects of everyone, and the steps of those who walk. Others are quieter than the hero
export function hearSteps(scene, hero, now) {
  // Sound effects go by the frame that shows, so that they're never ahead of it
  heard.hear(scene.people.filter(p => p.look.stand?.effects?.some(Boolean) || p.look.walk?.effects?.some(Boolean)).map(p => { let plays = p.walking ? p.look.walk : p.look.stand; return { who: p, plays, list: plays.effects, beat: frameShown(p.figure, p.look, p.walking), volume: p === hero ? 0.6 : 0.3 }; }));
  for (let p of scene.people) {
    if (!p.walking || !p.look.steps?.list.length) { walks.delete(p); continue; }
    if (!walks.has(p)) walks.set(p, { from: now, beats: new Beats() });
    let { from, beats } = walks.get(p), step = beats.at(p.look.steps, (now - from) / 1000);
    if (step) footsteps.play(soundsFor(step, groundUnder(scene.room.layers, p, r => holds(r.when, scene.flags)), scene.room.footstep, p.look.steps.own), p === hero ? 0.6 : 0.25).catch(console.error);
  }
}
