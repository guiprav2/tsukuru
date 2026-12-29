// Everything that the editors keep is YAML. What fits goes on one line, so that a file with thousands of rectangles stays short and can be read:
//   rects:
//     - {x: 0, y: 32, w: 64, h: 32, color: green-500}
import YAML from '../vendor/js-yaml.mjs';

let WIDE = 120; // characters
let PLAIN = /^[A-Za-z][\w./()-]*( [\w./()'-]+)*$/, WORD = /^(true|false|null|yes|no|on|off|nan|inf)$/i, KEY = /^[A-Za-z_][\w-]*$/;

let text = s => (PLAIN.test(s) && !WORD.test(s) ? s : JSON.stringify(s).replace(/[\u007f-\u009f\u2028\u2029\ufeff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
let key = k => (KEY.test(k) && !WORD.test(k) ? k : text(k));
// Older readers only take 1.0e-7 for a number, not 1e-7
let number = n => (Number.isFinite(n) ? JSON.stringify(n).replace(/^(-?\d+)e/, '$1.0e') : 'null');
let isList = v => Array.isArray(v);
let entries = v => Object.entries(v).filter(([, x]) => x !== undefined && typeof x !== 'function');
let plain = v => (v && typeof v.toJSON === 'function' ? v.toJSON() : v ?? null);

// On one line, or null if it needs more than `left` characters
function inline(v, left) {
  v = plain(v);
  if (v === null) return 'null';
  if (typeof v === 'string') { let s = text(v); return s.length <= left ? s : null; }
  if (typeof v !== 'object') return typeof v === 'number' ? number(v) : String(v);
  let out = '', list = isList(v) ? v.map(x => ['', x]) : entries(v).map(([k, x]) => [key(k) + ': ', x]);
  for (let [k, x] of list) {
    let s = inline(x, left - out.length - k.length - 4);
    if (s === null || (out += (out && ', ') + k + s).length > left - 2) return null;
  }
  return isList(v) ? `[${out}]` : `{${out}}`;
}

function lines(v, pad, out) {
  for (let [k, x] of isList(v) ? v.map(x => ['-', x]) : entries(v).map(([k, x]) => [key(k) + ':', x])) {
    x = plain(x);
    let s = inline(x, WIDE - pad.length - k.length);
    // The top level has a line for each thing in it, so that whoever only wants to know a name needn't read it all
    if (s !== null) out.push(`${pad}${k} ${s}`);
    else if (typeof x === 'string') out.push(`${pad}${k} ${text(x)}`);
    else if (k === '-') { let at = out.length; lines(x, pad + '  ', out), (out[at] = `${pad}- ${out[at].slice(pad.length + 2)}`); }
    else out.push(`${pad}${k}`), lines(x, pad + '  ', out);
  }
}

export function dump(value) {
  value = plain(value);
  if (typeof value !== 'object' || !value || !(isList(value) ? value.length : entries(value).length)) return inline(value, Infinity) + '\n';
  let out = [];
  lines(value, '', out);
  return out.join('\n') + '\n';
}

// Also reads JSON, since that's YAML too. Errors say the line.
export function load(source) {
  try { return YAML.load(source) ?? null; } catch (err) { throw new Error(err.reason ? `${err.reason}${err.mark ? ` in line ${err.mark.line + 1}` : ''}` : err.message); }
}

// Simple values at the top of a file, without reading the rest: for lists of files
export function headOf(source) {
  let out = {};
  for (let line of source.split('\n').slice(0, -1)) {
    let m = /^([A-Za-z_][\w-]*): (.+)$/.exec(line);
    if (!m) { if (/^\S/.test(line) && !line.startsWith('#')) break; else continue; }
    try { out[m[1]] = YAML.load(m[2]); } catch { break; }
  }
  return out;
}
