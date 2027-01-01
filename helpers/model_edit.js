// What the model editor does to models (helpers/model.js), without a page. Nothing changes in place: everything gives a new
// model, which shares the parts that stayed the same. A part goes by its path: its number in `parts`, then in its group's.
import { RISE, TYPES as ALL, frameOf, piecesOf } from './model.js';
import { allows } from './variables.js';

export let TYPES = ALL.filter(t => t !== 'group'); // those that can be added

let add = (a, b) => a.map((n, i) => n + b[i]), times = (a, k) => a.map(n => n * k), round = n => Math.round(n * 1000) / 1000;
export let same = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);
export let inside = (path, of) => path.length > of.length && of.every((n, i) => n === path[i]);

// What a new part of each type is like
export let NEW = {
  box: { type: 'box', size: [24, 24, 24], bevel: 1 },
  turned: { type: 'turned', sides: 20, outline: [[0, 0], [12, 0], [12, 28], [0, 28]] },
  tube: { type: 'tube', radius: 4, bend: 8, sides: 12, path: [[-16, 0, 8], [16, 0, 8], [16, 0, 32]] },
  cut: { type: 'cut', axis: 'z', thick: 6, at: [0, 0, 3], outline: [[-14, -10], [14, -10], [14, 10], [-14, 10]] },
  beam: { type: 'beam', from: [-20, 0, 4], to: [20, 0, 4], size: [6, 6], bevel: 0.8 },
  skin: { type: 'skin', sections: [[-24, 4], [-8, 10], [10, 10], [24, 3]].map(([y, r]) => Array.from({ length: 8 }, (_, i) => [round(Math.cos((i / 4) * Math.PI) * r), y, round(12 + Math.sin((i / 4) * Math.PI) * r)])) },
  card: { type: 'card', size: [40, 40], count: 1, swatch: 'leaves' },
  arc: { type: 'arc', at: [0, 0, 20], radius: 50, wide: 24, from: -80, to: 80 },
  model: { type: 'model', size: 1 },
  glow: { type: 'glow', at: [0, 0, 20], radius: 20, color: '#ffd98a', strength: 0.6, flicker: 0 },
};
export let LABELS = { model: 'Model', box: 'Box', turned: 'Turned shape', tube: 'Tube', cut: 'Cut shape', beam: 'Beam', skin: 'Skin', card: 'Cutout', arc: 'Arc', glow: 'Glow', group: 'Group' };

export let partAt = (model, path) => path.reduce((at, i) => at?.parts?.[i], model);

// Gives the model with fn(parts) in place of the parts that a path's last number is in
function among(at, path, fn) {
  if (path.length <= 1) return { ...at, parts: fn(at.parts) };
  let [i, ...rest] = path;
  return { ...at, parts: at.parts.map((p, j) => (j === i ? among(p, rest, fn) : p)) };
}
export let changePart = (model, path, fn) => among(model, path, parts => parts.map((p, i) => (i === path.at(-1) ? fn(p) : p)));
export let addPart = (model, into, part) => among(model, [...into, 0], parts => [...parts, part]);
export let insertAfter = (model, path, part) => among(model, path, parts => parts.toSpliced(path.at(-1) + 1, 0, part));
// Those inside of others that go too are gone with them.
export let removeParts = (model, paths) => [...paths].sort((a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return b[i] - a[i]; return b.length - a.length; })
  .reduce((m, path) => among(m, path, parts => parts.toSpliced(path.at(-1), 1)), model);

// One place up or down among its neighbors. Gives { model, path }.
export function shiftPart(model, path, by) {
  let i = path.at(-1), parts = partAt(model, path.slice(0, -1)).parts, to = Math.max(0, Math.min(parts.length - 1, i + by));
  return { model: among(model, path, list => { let out = list.toSpliced(i, 1); out.splice(to, 0, list[i]); return out; }), path: [...path.slice(0, -1), to] };
}

// Puts parts with the same parent in a group, where the first one is. Gives { model, path }, or null if they have different ones.
export function group(model, paths) {
  let parent = paths[0]?.slice(0, -1), list = paths.map(p => p.at(-1)).sort((a, b) => a - b);
  if (!parent || !paths.every(p => same(p.slice(0, -1), parent))) return null;
  let parts = partAt(model, parent).parts, whole = { type: 'group', name: 'Group', parts: list.map(i => parts[i]) };
  return { model: among(model, paths[0], all => all.flatMap((p, i) => (i === list[0] ? [whole] : list.includes(i) ? [] : [p]))), path: [...parent, list[0]] };
}

// Takes a group's parts out of it. Only one that's just moved, not turned or copied, or things would jump. Gives { model, paths } or null.
export function ungroup(model, path) {
  let { type, at = [0, 0, 0], rotate, repeat, parts } = partAt(model, path) || {};
  if (type !== 'group' || rotate?.some(Boolean) || repeat?.length) return null;
  let i = path.at(-1), out = parts.map(p => ({ ...p, at: add(p.at || [0, 0, 0], at).map(round) }));
  return { model: among(model, path, list => list.toSpliced(i, 1, ...out)), paths: out.map((_, n) => [...path.slice(0, -1), i + n]) };
}

// The parts as rows of a list, groups' own parts below them: { path, key, part, deep }
export let rowsOf = (parts, open, before = []) => parts.flatMap((part, i) => {
  let path = [...before, i], key = path.join('.');
  return [{ path, key, part, deep: before.length }, ...(part.type === 'group' && open(part) ? rowsOf(part.parts, open, path) : [])];
});

export let find = (model, name) => rowsOf(model.parts, () => true).find(r => r.part.name === name)?.path;

// Places on the picture, from the middle of the floor under the model, with the camera turned by `yaw` quarters. The third
// number is how near it is.
export function onPicture([x, y, z], yaw) {
  let a = (yaw * Math.PI) / 2, u = Math.cos(a) * x - Math.sin(a) * y, v = Math.sin(a) * x + Math.cos(a) * y;
  return [u - v, (u + v) / 2 - z * RISE, u + v + z * RISE];
}

// The path of the part that shows at a place on the picture, in a state of the model, or null. shown: the model as it's drawn, if that's
// another one, made of the same parts (helpers/mannequin.js)
// now: the values of the model's variables
export function pick(model, yaw, [px, py], state, shown = model, now = {}) {
  let best = -Infinity, hit = null;
  for (let [i, top] of shown.parts.entries()) if ((!top.when || top.when === state) && allows(top, now)) for (let { triangles, part, owner = part } of piecesOf(top)) for (let t of triangles) {
    let [[ax, ay, an], [bx, by, bn], [cx, cy, cn]] = t.map(v => onPicture(v.at, yaw)), size = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(size) < 1e-9) continue;
    let v = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / size, w = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / size, near = an + v * (bn - an) + w * (cn - an);
    if (v < 0 || w < 0 || v + w > 1 || near <= best) continue;
    let path = shown === model ? pathOf(model, i, owner) : model.parts.reduce((found, _, j) => found || pathOf(model, j, owner), null);
    if (!path || !isIn(model, path, state, now)) continue;
    best = near;
    hit = { path, face: t.face };
  }
  return hit;
}

// The state that a part is only there in, itself or what it's in, or undefined
export let whenOf = (model, path) => path.map((_, i) => partAt(model, path.slice(0, i + 1)).when).findLast(Boolean);
let isIn = (model, path, state, now) => path.every((_, i) => { let part = partAt(model, path.slice(0, i + 1)); return (!part.when || part.when === state) && allows(part, now); });

// Not what's locked, or in something that is
function pathOf(model, i, part) {
  let look = (at, path) => (at.locked ? null : at === part ? path : at.parts?.reduce((found, p, j) => found || look(p, [...path, j]), null) || null);
  return look(model.parts[i], [i]);
}

// A box around a part as it's drawn, in its own space: [least, most]
export function boundsOf(part) {
  if (part.type === 'glow') { let { radius: r, height: h = r, lying } = part; return lying ? [[-r, -r, 0], [r, r, 0]] : [[-r, -r, -h], [r, r, h]]; }
  let places = piecesOf({ ...part, at: undefined, rotate: undefined, repeat: undefined, hidden: false }).flatMap(p => p.triangles.flatMap(t => t.map(v => v.at)));
  if (!places.length) return [[0, 0, 0], [0, 0, 0]];
  return [Math.min, Math.max].map(fn => [0, 1, 2].map(i => places.reduce((n, p) => fn(n, p[i]), places[0][i])));
}

let AXIS = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
let least = n => Math.max(0.5, round(n));

// The handles that change a part's size: { at, way: in its own space, pull(by, snap): the part after dragging it that far }
export function sizers(part) {
  let [from, to] = boundsOf(part), middle = from.map((n, i) => (n + to[i]) / 2), at = (i, n) => middle.map((m, j) => (j === i ? n : m));
  if (part.type === 'box') return [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1]].map(([i, s]) => {
    let way = [0, 0, 0]; way[i] = s;
    return { at: at(i, s > 0 ? to[i] : from[i]), way, pull: (by, snap) => {
      let size = part.size.with(i, least(snap(part.size[i] + by))), grown = size[i] - part.size[i], one = { ...part, size };
      // The other side stays where it is.
      return i === 2 ? one : { ...one, at: moved(part, times(way, grown / 2)) };
    } };
  });
  if (part.type === 'turned') {
    let axis = AXIS[part.axis || 'z'], along = 'xyz'.indexOf(part.axis || 'z'), out = (along + 1) % 3, wide = Math.max(...part.outline.map(p => p[0])), ends = part.outline.map(p => p[1]), long = Math.max(...ends) - Math.min(...ends), low = Math.min(...ends), way = [0, 0, 0]; way[out] = 1;
    return [
      { at: at(out, to[out]), way, pull: (by, snap) => { let k = least(snap(wide + by)) / (wide || 1); return { ...part, outline: part.outline.map(([r, t]) => [round(r * k), t]) }; } },
      { at: at(along, to[along]), way: axis, pull: (by, snap) => { let k = least(snap(long + by)) / (long || 1); return { ...part, outline: part.outline.map(([r, t]) => [r, round(low + (t - low) * k)]) }; } },
    ];
  }
  if (part.type === 'model') return to[2] > 0 ? [{ at: at(2, to[2]), way: AXIS.z, pull: (by, snap) => ({ ...part, size: Math.max(0.05, Math.round((part.size ?? 1) * ((to[2] + by) / to[2]) * 100) / 100) }) }] : [];
  if (part.type === 'arc') return [{ at: at(1, to[1]), way: AXIS.y, pull: (by, snap) => ({ ...part, radius: least(snap(part.radius + by)) }) }];
  if (part.type === 'glow') return [{ at: at(0, to[0]), way: AXIS.x, pull: (by, snap) => ({ ...part, radius: least(snap(part.radius + by)) }) }];
  if (part.type === 'card') return [0, 1].map(i => { let up = i && !part.lying, end = up && part.hang ? from[2] : up ? to[2] : to[i], axis = up ? 2 : i, way = [0, 0, 0]; way[axis] = up && part.hang ? -1 : 1; return { at: at(axis, end), way, pull: (by, snap) => ({ ...part, size: part.size.with(i, least(snap(part.size[i] + by * (up ? 1 : 2)))) }) }; });
  if (part.type === 'tube') return [{ at: at(2, to[2]), way: AXIS.z, pull: (by, snap) => ({ ...part, radius: least(snap(part.radius + by)) }) }];
  if (part.type === 'cut') { let i = 'xyz'.indexOf(part.axis || 'z'); return [{ at: at(i, to[i]), way: AXIS[part.axis || 'z'], pull: (by, snap) => ({ ...part, thick: least(snap(part.thick + by * 2)) }) }]; }
  if (part.type === 'skin') return [0, 1, 2].map(i => ({ at: at(i, to[i]), way: AXIS['xyz'[i]], pull: (by, snap) => { let long = to[i] - from[i], k = least(snap(long + by)) / (long || 1); return { ...part, sections: part.sections.map(s => s.map(p => p.with(i, round(from[i] + (p[i] - from[i]) * k)))) }; } }));
  if (part.type === 'beam') return ['from', 'to'].flatMap(end => ['x', 'y', 'z'].map(a => ({ at: part[end], way: AXIS[a], end: true, pull: (by, snap) => ({ ...part, [end]: add(part[end], times(AXIS[a], by)).map((n, i) => ('xyz'[i] === a ? round(snap(n)) : n)) }) })));
  return [];
}

// A part's `at` after moving that far in its own directions
export function moved(part, by) {
  let { way } = frameOf({ parts: [{ ...part, at: [0, 0, 0], repeat: undefined }] }, [0]);
  return add(part.at || [0, 0, 0], way(by)).map(round);
}

// How far along a direction (in the model) the mouse went, from how far it went on the picture
export function along(way, yaw, [dx, dy]) {
  let [x, y] = onPicture(way, yaw), long = x * x + y * y;
  return long < 1e-6 ? 0 : (dx * x + dy * y) / long;
}

// The points of a part that can be drawn: { key, places, names: of the numbers in each, closed, least }. A skin's are those of one of its
// sections, by its number
export function pointsOf(part, section = 0) {
  if (part?.type === 'turned') return { key: 'outline', places: part.outline, names: ['Out', 'Along'], closed: false, least: 2 };
  if (part?.type === 'cut') return { key: 'outline', places: part.outline, names: ['x', 'y'], closed: true, least: 3 };
  if (part?.type === 'skin') return { key: 'sections', section: Math.min(section, part.sections.length - 1), places: part.sections[Math.min(section, part.sections.length - 1)], names: ['x', 'y', 'z'], closed: !part.open, least: part.open ? 2 : 3 };
  if (part?.type === 'tube') return { key: 'path', places: part.path, names: ['x', 'y', 'z'], closed: !!part.closed, least: 2 };
  if (part?.type === 'beam') return { key: 'ends', places: [part.from, part.to], names: ['x', 'y', 'z'], closed: false, least: 2, fixed: true };
  return null;
}
// Paint goes by the numbers of sections and points, so it moves along when there's one more or less. which: 0 for sections, 1 for points
let paintMoved = (faces, which, after, by) => faces && Object.fromEntries(Object.entries(faces).flatMap(([key, swatch]) => {
  let at = key.split('.').map(Number), n = at[which];
  if (at.length < 2 || n < after) return [[key, swatch]];
  if (by < 0) return n === after ? [] : [[at.with(which, n - 1).join('.'), swatch]];
  return (n === after ? [n, n + 1] : [n + 1]).map(m => [at.with(which, m).join('.'), swatch]);
}));
// One more point, or one less, which all sections of a skin get, since they need as many
export function addPointTo(part, { after, place, section = 0 }) {
  if (part.type !== 'skin') return withPoints(part, pointsOf(part).places.toSpliced(after + 1, 0, place));
  return { ...part, sections: part.sections.map((s, i) => s.toSpliced(after + 1, 0, i === section ? place : s[after].map((n, j) => round((n + s[(after + 1) % s.length][j]) / 2)))), ...(part.faces && { faces: paintMoved(part.faces, 1, after, 1) }) };
}
export function removePointFrom(part, point) {
  if (part.type !== 'skin') return withPoints(part, pointsOf(part).places.toSpliced(point, 1));
  return { ...part, sections: part.sections.map(s => s.toSpliced(point, 1)), ...(part.faces && { faces: paintMoved(part.faces, 1, point, -1) }) };
}
// One more section after that one, halfway to the next, or past the end. Or without that one
export function addSection(part, after) {
  let a = part.sections[after], b = part.sections[after + 1], before = part.sections[after - 1];
  return { ...part, sections: part.sections.toSpliced(after + 1, 0, a.map((p, i) => p.map((n, j) => round(b ? (n + b[i][j]) / 2 : n * 2 - before[i][j])))), ...(part.faces && { faces: b ? paintMoved(part.faces, 0, after, 1) : part.faces }) };
}
export let removeSection = (part, n) => ({ ...part, sections: part.sections.toSpliced(n, 1), ...(part.faces && { faces: paintMoved(part.faces, 0, n, -1) }) });
export let withPoints = (part, places, section = 0) => (part.type === 'skin' ? { ...part, sections: part.sections.with(section, places) } : part.type === 'beam' ? { ...part, from: places[0], to: places[1] } : { ...part, [pointsOf(part).key]: places });

// A square of a picture as a swatch that tiles: pixels in, pixels out, RGBA, size by size. even: takes out what's only light
// and shadow. Its edges fade into the opposite ones.
export function toSwatch(pixels, size, { even = true, tile = true } = {}) {
  let out = Float32Array.from(pixels), at = (x, y) => (((y % size) + size) % size) * size + (((x % size) + size) % size);
  if (even) {
    let light = new Float32Array(size * size).map((_, i) => pixels[i * 4] * 0.3 + pixels[i * 4 + 1] * 0.59 + pixels[i * 4 + 2] * 0.11), all = light.reduce((a, b) => a + b, 0) / light.length, far = Math.round(size / 5);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let sum = 0, n = 0;
      for (let b = Math.max(0, y - far); b <= Math.min(size - 1, y + far); b += 2) for (let a = Math.max(0, x - far); a <= Math.min(size - 1, x + far); a += 2) sum += light[b * size + a], n++;
      for (let c = 0; c < 3; c++) out[(y * size + x) * 4 + c] *= Math.min(2.5, Math.max(0.4, all / Math.max(4, sum / n)));
    }
  }
  if (tile) {
    let edge = Math.round(size / 6), was = out.slice();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) {
      // Near the right and lower edges, it turns into what comes before the left and upper ones, mirrored.
      let kx = Math.max(0, (x - (size - edge) + 1) / edge), ky = Math.max(0, (y - (size - edge) + 1) / edge), mx = at(size - 1 - x, y), my = at(x, size - 1 - y), mxy = at(size - 1 - x, size - 1 - y);
      out[(y * size + x) * 4 + c] = (was[(y * size + x) * 4 + c] * (1 - kx) + was[mx * 4 + c] * kx) * (1 - ky) + (was[my * 4 + c] * (1 - kx) + was[mxy * 4 + c] * kx) * ky;
    }
  }
  return Uint8ClampedArray.from(out, (n, i) => (i % 4 === 3 ? 255 : n));
}

// What to ask an image generator for, so that it paints swatches
export let swatchPrompt = (names, looks = '') => {
  let cols = Math.ceil(Math.sqrt(names.length)), rows = Math.ceil(names.length / cols);
  return `A sheet of ${names.length} square material swatches for a pixel art game, ${cols} across and ${rows} down, all the same size, touching each other without any gaps, borders or labels.

Each square shows ONE flat material, seen exactly straight on, filling its whole square, from left to right and top to bottom:
${names.map((n, i) => `${i + 1}. ${n}`).join('\n')}

IMPORTANT: no light and no shadow. No highlights, no gradients, no dark edges, no depth: the game adds all of that. Only the material's own colors, with its scratches, stains, grain or rust. Low contrast, evenly spread, so that each square can repeat in all directions without a visible seam. Nothing that stands out at one spot.

STYLE: crisp pixel art with large, clearly visible pixels, about 64 of them across each square. ${looks || 'Gritty and worn, in the muted palette of late-1990s console RPGs.'} No text, no numbers, no objects.`;
};
