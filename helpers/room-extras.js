// What rectangles and characters in a room can have for games, besides how they look:
//   name      for scripts to find it by. Several can share one, and then change together
//   onaction  the path of a module that exports a function, run on K in front of it. ontouch: when the hero walks in.
//             onlook: on J, anywhere inside of it
//   params    an object for those
//   when      a condition on the game's flags: "sword & !festival", with & | ! and parentheses. Without it holding,
//             a rectangle does nothing, and a character isn't there
//   about     what should be painted there, in words
//   model     a 3D model's name, for a box in an isometric room to show as in 3D. facing: 1 to 3 quarters that it's turned
import { isModelName } from './model.js';

export let ACTIONS = ['onaction', 'ontouch', 'onlook'];

let plain = x => {
  try { return x && typeof x === 'object' && !Array.isArray(x) && JSON.stringify(x).length < 20000; } catch { return false; }
};
let isPath = x => typeof x === 'string' && /^[\w-]+(\/[\w.-]+)*\.m?js$/.test(x) && !x.includes('..');

// Only what's right, in the same order each time. Files can come from anyone.
export function cleanExtras(x) {
  let out = {};
  if (typeof x.name === 'string' && x.name.trim()) out.name = x.name.trim().slice(0, 100);
  for (let key of ACTIONS) if (isPath(x[key])) out[key] = x[key];
  if (isModelName(x.model)) out.model = x.model, [1, 2, 3].includes(x.facing) && (out.facing = x.facing);
  if (plain(x.params)) out.params = x.params;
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
