// What rectangles and characters in a room can have for games, besides how they look:
//   name      for scripts to find it by. Several can share one, and then change together
//   onprimary the path of a module that exports a function, run on K or Enter in front of it. ontouch: when the hero walks in, or against
//             a portal. onlook: on J, anywhere inside of it. Each gets one event (helpers/room_events.js). It was called onaction once
//   params    an object for those
//   fixed     true if K doesn't switch its states by itself, such as a gate that only the story opens
//   when      a condition on the game's flags: "sword & !festival", with & | ! and parentheses. Without it holding,
//             a rectangle does nothing, and a character isn't there
//   key       a number that a maze's rooms keep its state by, since each has its own
//   about     what should be painted there, in words
//   model     a 3D model's name, for a box in an isometric room to show as in 3D. facing: 1 to 3 quarters that it's turned,
//             and spin: 1 to 359 degrees more, which only turn its looks
//   values    what the variables of its model are, such as { 'Right Hand': 'Iron Sword' } (helpers/variables.js)
//   portal    where whoever walks onto a rectangle, or against it, comes out (helpers/portals.js)
//   footstep  what ground a rectangle is, such as grass, for how steps sound on it (helpers/footsteps.js)
//   local     true for a character that portals do nothing to
import { cleanStep } from './footsteps.js';
import { isModelName } from './model.js';
import { cleanPortal } from './portals.js';
import { cleanValues } from './variables.js';

export let ACTIONS = ['onprimary', 'ontouch', 'onlook'];

export let plain = x => {
  try { return x && typeof x === 'object' && !Array.isArray(x) && JSON.stringify(x).length < 20000; } catch { return false; }
};
export let isPath = x => typeof x === 'string' && /^[\w-]+(\/[\w.-]+)*\.m?js$/.test(x) && !x.includes('..');

// Only what's right, in the same order each time. Files can come from anyone.
export function cleanExtras(x) {
  let out = {};
  if (typeof x.name === 'string' && x.name.trim()) out.name = x.name.trim().slice(0, 100);
  if (x.onaction) x = { onprimary: x.onaction, ...x };
  for (let key of ACTIONS) if (isPath(x[key])) out[key] = x[key];
  if (isModelName(x.model)) out.model = x.model, [1, 2, 3].includes(x.facing) && (out.facing = x.facing), Number.isInteger(x.spin) && x.spin > 0 && x.spin < 360 && (out.spin = x.spin);
  if (cleanValues(x.values)) out.values = cleanValues(x.values);
  if (Number.isInteger(x.key) && x.key > 0) out.key = x.key;
  if (plain(x.params)) out.params = x.params;
  if (cleanPortal(x.portal)) out.portal = cleanPortal(x.portal);
  if (cleanStep(x.footstep)) out.footstep = cleanStep(x.footstep);
  if (x.local === true) out.local = true;
  if (x.fixed === true) out.fixed = true;
  if (typeof x.when === 'string' && parse(x.when)) out.when = x.when;
  if (typeof x.about === 'string' && x.about.trim()) out.about = x.about.trim().slice(0, 2000);
  return out;
}

let parsed = new Map();

// Gives a function(has) of a condition, or null if it can't be read. has(name) says whether a flag is on.
export function parse(text) {
  if (parsed.has(text)) return parsed.get(text);
  let tokens = text.match(/[&|]{1,2}|[!()]|[\w.:-]+|\S/g) || [], i = 0, bad = false;
  let either = () => { let a = both(); while (/^\|/.test(tokens[i] || '')) { i++; let l = a, r = both(); a = has => l(has) || r(has); } return a; };
  let both = () => { let a = one(); while (/^&/.test(tokens[i] || '')) { i++; let l = a, r = one(); a = has => l(has) && r(has); } return a; };
  let one = () => {
    let t = tokens[i++];
    if (t === '!') { let x = one(); return has => !x(has); }
    if (t === '(') { let x = either(); if (tokens[i++] !== ')') bad = true; return x; }
    if (!t || !/^[\w.:-]+$/.test(t)) return (bad = true), () => false;
    return has => !!has(t);
  };
  let out = either();
  if (i !== tokens.length) bad = true;
  parsed.set(text, bad ? null : out);
  return parsed.get(text);
}

export let holds = (when, flags) => !when || !!parse(when)?.(name => flags[name]);

// The states of a box that gets another model, or null for none: { states, state }. names: those of the new model. What only came from the
// old model goes with it, and the box stays in the state that it's in if the new one has that too. States with pictures are the user's own, and stay.
export function statesFor(rect, model, names) {
  let { model: was, states, state = 0, w, h } = rect, own = states && (!was || states.some(s => s.image || s.frames));
  if (own || (states && was === model && states.some(s => names.includes(s.name)))) return { states, state };
  return names.length ? { states: names.map(name => ({ name, image: null, solid: Math.min(w, h) })), state: Math.max(0, names.indexOf(states?.[state]?.name)) } : null;
}
// The state that a box's model shows in: the box's, or undefined for the usual one if the box has states that have nothing to do with the model
export let stateFor = ({ states, state = 0 }, names) => (states?.some(s => names.includes(s.name)) ? states[state].name : undefined);
