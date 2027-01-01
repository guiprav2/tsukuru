// 3D models for things in isometric rooms, as plain data: { name, size: [w, d, h], parts: [...] }, in px. 0, 0, 0 is the middle
// of the floor under the model, with x and y as on the room's floor, and z up. Shapes are true here: a ball is as high as
// it's wide. A room's heights are of its picture, which are RISE times those.
//
// Every part has a type, `at` ([x, y, z], where its own 0, 0, 0 is) and a `swatch`, and may have:
//   rotate: [x, y, z]  degrees around `at`
//   repeat: [{ row: [n, [x, y, z]] }, { ring: n, radius? }, { mirror: 'x' }, ...]  copies, each one of all before it.
//     { scatter: n, size: [w, d, h], ball, scale: [from, to], turn, tilt, lean, apart, seed } spreads n copies unevenly over an area, with 0, 0, 0 in its middle. h is how far
//     up they go, too. With ball: 1, they're around the outside of a ball of that size instead, only its upper part with ball: 2, and `lean` (0 to 1) is how much they
//     point away from its middle. turn: up to how many degrees they're turned (360), which on a ball is from facing outward if it's less, tilt: up to how many they lean over. apart: px that they keep between them, if there's room. seed: another arrangement
//     Rows start where the part is, and rings go around that. Mirrors come last, across the middle of what the part is in.
//   tint: '#rrggbb', a color in place of the swatch's own, which only keeps its pattern
//   scale: how big the swatch is on it, 1 if not given. shift: [x, y], where it starts. quarter: 1 to 3, how it's turned
//   when: 'On', the only state in which it's there. A room's rectangle says which one it's in, by the names of its own states.
//     With alone: 1, all else in the model is gone in that state, as with wreckage. That's for parts of the model itself, not in groups.
//     A model whose states are all like that is 'Intact' otherwise. DESTROYED is what things that can be blown up call that state.
//   if: { 'Right Hand': ['Iron Sword'] }, only there while those of the model's `variables` have one of these values (helpers/variables.js)
//   blink: [every, from, to], for parts that come and go: a round takes `every` seconds, and it's there between those shares of it
//     (0 to 1). With [1, 0, 0.5] and [1, 0.5, 1], two parts take turns. From 0.75 to 0.25 goes on into the next round. Parts in a group go by the group's, without one of their own.
//   joint: for a group that moves by itself, such as a gun's barrels: { name, axis: 'x' | 'y' | 'z', slide, range: [least, most], speed, idle, every, aim, fires }
//     It turns around its own `at`, in degrees, or slides along the axis in px with slide: 1. A pose, { [name]: number }, says how far.
//     With stretch: 1, it gets as long along the axis as the pose says, in percent, and its lights as strong, such as an engine's exhaust. At 0 it's gone.
//     speed: degrees or px a second. idle: what it does by itself, 'spin' at that speed, or 'sweep' from one end of the range to the other
//     and back in `every` seconds. aim: 'turn' or 'tilt', for the joints that point the model's front at a target. fires: 1 if it spins
//     while the model fires. Such a group can't be turned or repeated, and is only in the model itself or in another one with a joint.
//   hidden: true, only while editing. locked: true, so that clicks don't pick it
// The types:
//   box: size [w, d, h], bevel, faces { 'z+': swatch, ... }. Stands on its `at`, in the middle.
//   turned: outline [[radius, along], ...], sides, axis (z). Spun around, like on a lathe.
//   tube: path [[x, y, z], ...], radius, bend (the radius of its corners), sides, closed (a ring)
//   cut: outline [[x, y], ...], thick, axis (z). A flat shape with thickness. faces: start, end, and edge for all around it.
//   beam: from, to, size [w, h], bevel
//   skin: sections [[[x, y, z], ...], ...], one after the other, each with as many points, in the same order around. A smooth skin over them, closed
//     at both ends, as for hulls and wings. crease: edges sharper than that many degrees stay sharp (35). faces can paint every piece
//     on its own: '2.5' is the one from section 2 to 3 and from point 5 to 6, both from 0, and 'start' and 'end' are the ends.
//   group: parts
// turned and tube can be uneven: 0 to 1, how far they are from round, and a tube can have a taper: how thick its end is, as a share of its start.
// Swatches with a slash in their name are paintings, such as 'forest/bark': pictures of any size, instead of squares of 64 px. At scale 1, one is 64 px wide too. '.../water' moves in mazes.
// on: { 'y+': [x, y, w, h], ... } has sides of a box, beam, cut or skin show exactly that area of the painting that `faces` gives them, or else `swatch`, in shares of its
//     width and height. scale, shift and quarter don't count there. See helpers/model_sheet.js, which paints all sides of a model on one sheet.
// bright: 0 to 2, for a part that's darker or lighter than its light makes it, such as deep inside a cave.
//     open: 1 leaves it open, as a sheet: the points go from one edge to the other, which a painting covers once, and it repeats along the sections.
//   card: a cutout, which is a painting that's cut out along its edges, such as leaves, a banner or a chain: size [w, h]. count: how many stand across each other (3), hang: 1 if
//     it's held at the top, lying: 1 if it lies on its `at`, sway: how many px its loose end moves in the wind. With a swatch that's no painting, it's a plain rectangle. `on` can have its `cutout`.
//   arc: radius, wide, from, to, rise (0): how much higher its inner edge is, or it's only a line when seen along it. A flat piece of a ring, such as the trail of a sword: `wide` px inward from `radius`, and from one angle to another, in
//     degrees: 0 is ahead (y+), 90 toward x+. A painting runs along it once, its left end at `from`, and its top at the outer edge. Seen from both sides.
//   glow: light in the air, without a shape: radius, height (as radius if not given), color '#rrggbb', strength and flicker (0 to 1),
//     lying: 1 if it lies on what's under it. It only lightens, and has no swatch. In flight zones, it can also burn:
//     beam: 1 has it fall at a slant, as through leaves, `height` px up and down from its place.
//     flames and smoke (0 to 1) pour out of it, as wide as its radius. With strength 0, there's no light, such as for smoke alone.
// A model can also have `outline`, how thick the dark lines around parts are (1.1), `light`, how bright it is (1),
// `soft`: 0 to 1, how much light reaches its dark sides, for clean and cozy places (0), and
// `solid`: how many px around its middle block those who walk in a maze (0 is nothing, and half its smaller side if not given), and
// add: 1, for a cutout or arc with a painting whose colors are added to what's behind it, as light is: black in it is nothing, and `bright` is how strong.
//   Only what draws with helpers/space.js shows those, and only there do they count (lightsOf).
// `cutaway`: 1, for walls that only show while their front, the y+ side, faces the viewer, as in a dollhouse.
// `animations`: [{ name, states: [...], fps, footsteps: [...] }, ...], each a list of its states that show one after the other, over and over, fps of them a second (6).
// footsteps has what steps in each of those frames, such as 'heavy_boots', or '' for no sound (helpers/footsteps.js). Not there if none has any.
// effects has the sound effect of each in the same way, such as 'sword_swing', which plays whenever that frame does, or several with commas between them.
// gallery: 1 in the one that plays first on its card in the asset library (firstOf). Without it, that's the first one.
//     One can be in a list several times. inLook gives the model as it is in one, and looksOfModel what others can choose from.
// holds: how many ms longer each of those frames stays, such as [0, 0, 120], for the moment when a blow lands. Not there if none does.
// `ownSteps`: 1, for one whose footsteps sound the same on any ground, such as heavy boots: the ground only counts if there's no sound for them.
// `variables`: [{ name, values: [...], value }, ...], such as what's in each hand. inState and the others take the usual values, and withValues any.
// Characters can have a body, whose proportions, poses and clothes can be changed: see helpers/mannequin.js, which also has the parts' `bone`, `slot`, `item` and `only`.
// Parts are never changed in place: what's been worked out for one is kept by the object.
import { rounds } from './ambience.js';
import { cleanEffect, cleanStep } from './footsteps.js';
import { BONES, cleanBody } from './mannequin.js';
import { cleanIf, cleanValues, cleanVariables, withValues } from './variables.js';
export let RISE = Math.sqrt(3 / 2);
export let TYPES = ['box', 'turned', 'tube', 'cut', 'beam', 'skin', 'card', 'arc', 'glow', 'group', 'model'];
// A model's id, which is its file's path in models/, without the ending
export let isModelName = x => typeof x === 'string' && x.length <= 200 && /^[^\s/\\:*?"<>|.][^\\:*?"<>|\x00-\x1f]*$/.test(x) && !x.split('/').some(p => !p.trim() || p === '..' || p === '.');
export let STRIDE = 16; // numbers per corner: place 3, normal 3, outward 3 (for outlines), on the swatch 2, swatch, shine, bright, tint, how light its swatch is
// A tint is one number: 0 for none, or 1 + the color's. The swatch then only says how light each spot is, so its weave stays. In paintings (light: -1), only what
// has a color changes, so white and black stay. This is for the shaders of everything that draws models.
// The number takes all 24 bits that a float is exact to, so it only gets there right in a flat varying, and nothing smaller than 1 may be added to it
let tintOf = hex => (hex ? 1 + parseInt(hex.slice(1), 16) : 0);
export let isColor = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
export let TINTED = `
vec3 tinted(vec3 c, vec2 tint) {
  if (tint.x < 0.5) return c;
  float n = tint.x - 1.0, l = dot(c, vec3(0.3, 0.59, 0.11)); vec3 to = vec3(floor(n / 65536.0), mod(floor(n / 256.0), 256.0), mod(n, 256.0)) / 255.0;
  if (tint.y >= 0.0) return min(to * l / max(tint.y, 0.02), vec3(1.0));
  float most = max(c.r, max(c.g, c.b)), much = smoothstep(0.12, 0.35, (most - min(c.r, min(c.g, c.b))) / max(most, 0.01));
  return mix(c, l < 0.5 ? to * l * 2.0 : mix(to, vec3(1.0), l * 2.0 - 1.0), much);
}
`;
export let LIGHT = 100, CARD = 10, LYING = 50; // a card's shine is CARD and how much that corner sways, or LYING
export let isPainting = name => !!name?.includes('/');
// Says in the names of swatches what meshes have to know of their pixels (RGBA, one square under the other): light, how light each is, for tints, and sheer, those with holes.
// Whatever gives names to meshOf has to do this first, or tints come out wrong
export function measure(names, pixels) {
  let one = pixels.length / names.length;
  names.light = names.map((_, i) => { let n = 0; for (let j = i * one; j < (i + 1) * one; j += 4) n += pixels[j] * 0.3 + pixels[j + 1] * 0.59 + pixels[j + 2] * 0.11; return n / (one / 4) / 255; });
  // Mixed solid + near-black clear texels (fishnet holes). Glow swatches are all clear and colored, so they stay out.
  names.sheer = new Set(names.filter((name, i) => {
    if (!i || isPainting(name)) return false;
    let hole = false, solid = false;
    for (let j = i * one; j < (i + 1) * one; j += 4) {
      if (pixels[j + 3] < 128 && Math.max(pixels[j], pixels[j + 1], pixels[j + 2]) < 13) hole = true;
      else if (pixels[j + 3] >= 128) solid = true;
      if (hole && solid) return true;
    }
    return false;
  }));
  return names;
}
let uneven = (much, a, left) => 1 + much * (Math.sin(a * 5) * 0.6 + Math.sin(a * 3 + 1) * 0.4) * Math.max(0.25, left);

let sub = (a, b) => a.map((n, i) => n - b[i]), add = (a, b) => a.map((n, i) => n + b[i]), times = (a, k) => a.map(n => n * k);
let dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0), cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
let unit = a => { let n = Math.hypot(...a); return n > 1e-9 ? times(a, 1 / n) : [0, 0, 0]; };
let AXES = { x: ([a, b, c]) => [c, a, b], y: ([a, b, c]) => [b, c, a], z: p => p };

function turn([rx = 0, ry = 0, rz = 0]) {
  let [a, b, c] = [rx, ry, rz].map(n => (n * Math.PI) / 180), on = (n, p, i, j) => { let q = [...p]; q[i] = p[i] * Math.cos(n) - p[j] * Math.sin(n); q[j] = p[i] * Math.sin(n) + p[j] * Math.cos(n); return q; };
  return p => on(c, on(b, on(a, p, 1, 2), 2, 0), 0, 1);
}

// Triangles are [three corners], each { at, normal, uv, shine }. Which way round they go is settled at the end.
let quad = (a, b, c, d) => [[a, b, c], [a, c, d]];
let flat = (points, normal, uv, shine = 0) => points.map(at => ({ at, normal, uv: uv(at), shine }));

// For `on`: every corner says which side it's on, and its `spot` there, seen from outside, with y down. Bevels go with the side beside them.
let seenFrom = (i, s, p) => (i === 2 ? [s * p[0], p[1]] : [i === 0 ? -s * p[1] : s * p[0], -p[2]]);
let lies = (t, i, s, side = 'xyz'[i] + (s > 0 ? '+' : '-')) => { for (let v of t) v.side = side, v.spot = seenFrom(i, s, v.at); return t; };

function box({ size: [w, d, h], bevel = 0 }) {
  let half = [w / 2, d / 2, h / 2], b = Math.min(bevel, ...half.map(n => n * 0.49)), out = [], move = p => [p[0], p[1], p[2] + h / 2];
  for (let i of [0, 1, 2]) for (let s of [-1, 1]) {
    let [j, k] = [(i + 1) % 3, (i + 2) % 3], n = [0, 0, 0]; n[i] = s;
    // Upright on the sides, and not mirrored, so that screens can be read. 0, 0 is each side's middle.
    let uv = p => (i === 2 ? [p[0], p[1]] : [i === 0 ? -s * p[1] : s * p[0], -p[2]]);
    let point = (u, v) => { let p = [0, 0, 0]; p[i] = s * half[i]; p[j] = u * (half[j] - b); p[k] = v * (half[k] - b); return p; };
    for (let t of quad(...flat([point(-1, -1), point(1, -1), point(1, 1), point(-1, 1)], n, uv))) out.push(Object.assign(lies(t.map(v => ({ ...v })), i, s), { face: 'xyz'[i] + '-+'[(s + 1) / 2] }));
  }
  if (b) {
    for (let i of [0, 1, 2]) for (let s of [-1, 1]) for (let t of [-1, 1]) {
      let [j, k] = [(i + 1) % 3, (i + 2) % 3], n = [0, 0, 0]; n[j] = s; n[k] = t; n = unit(n);
      let point = (u, onJ) => { let p = [0, 0, 0]; p[i] = u * (half[i] - b); p[j] = s * (half[j] - (onJ ? 0 : b)); p[k] = t * (half[k] - (onJ ? b : 0)); return p; };
      for (let q of quad(...flat([point(-1, true), point(1, true), point(1, false), point(-1, false)], n, p => [p[i], p[j] + p[k]], 1))) out.push(lies(q.map(v => ({ ...v })), ...(j === 2 ? [k, t] : [j, s])));
    }
    for (let x of [-1, 1]) for (let y of [-1, 1]) for (let z of [-1, 1]) {
      let s = [x, y, z], point = i => half.map((n, j) => s[j] * (n - (i === j ? 0 : b)));
      out.push(lies(flat([point(0), point(1), point(2)], unit(s), p => [p[0], p[2]], 1), 1, y));
    }
  }
  return out.map(t => Object.assign(t.map(v => ({ ...v, at: move(v.at) })), { face: t.face }));
}

// Round shapes have a side `around` that can show an area of a painting: it covers the half that faces the front, and the back mirrors it, so
// there's no seam. Long tubes show it several times along them, every other time mirrored, so that it isn't stretched.
// halfway: how far across the area the corner number k is, there and back, always turning around at a corner
let halfway = (k, sides) => { let half = Math.floor(sides / 2), m = k % sides; return m <= half ? m / half : (sides - m) / (sides - half); };
let AROUND = 3, fold = n => { let left = n % 2; return left > 1 ? 2 - left : left; };

function turned({ outline, sides = 20, axis = 'z', shine = 0, uneven: much = 0 }) {
  let out = [], to = AXES[axis], widest = Math.max(...outline.map(p => p[0])), along = 0, up = 0;
  let slopes = outline.slice(1).map(([r, t], i) => unit([t - outline[i][1], outline[i][0] - r])); // each stretch's normal: outward, along
  let soft = (i, j) => (slopes[j] && dot(slopes[i], slopes[j]) > 0.75 ? unit(add(slopes[i], slopes[j])) : slopes[i]);
  outline.slice(1).forEach(([r2, t2], i) => {
    let [r1, t1] = outline[i], long = Math.hypot(r2 - r1, t2 - t1), lid = Math.abs(slopes[i][1]) > 0.8, ends = [soft(i, i - 1), soft(i, i + 1)];
    if (long < 1e-6) return;
    for (let k = 0; k < sides; k++) {
      let corner = (e, m) => {
        let a = (m / sides) * 2 * Math.PI, [r0, t] = e ? [r2, t2] : [r1, t1], r = r0 * (much ? uneven(much, a, 1 - (i + e) / 4) : 1), [cos, sin] = [Math.cos(a), Math.sin(a)], [o, n] = ends[e];
        return { at: to([r * cos, r * sin, t]), normal: to([o * cos, o * sin, n]), uv: lid ? [r * cos, r * sin] : [(m / sides) * 2 * Math.PI * widest, -(along + (e ? long : 0))], ...(lid ? { side: slopes[i][1] < 0 ? 'start' : 'end', spot: [r * cos, r * sin] } : { side: 'around', spot: [halfway(m, sides) * Math.PI * widest, -(up + (e ? long : 0))] }), round: lid ? 0 : 2 * Math.PI * widest, shine: shine || (long < 3 && !lid && slopes[i][0] > 0 ? 0.5 : 0) };
      };
      out.push(...quad(corner(0, k), corner(0, k + 1), corner(1, k + 1), corner(1, k)));
    }
    along += long;
    if (!lid) up += long;
  });
  return out;
}

// A path with its corners rounded off
function bent(path, bend, closed) {
  if (!bend || closed) return path;
  let out = [path[0]];
  for (let i = 1; i < path.length - 1; i++) {
    let p = path[i], a = sub(path[i - 1], p), b = sub(path[i + 1], p), r = Math.min(bend, Math.hypot(...a) * (i > 1 ? 0.5 : 0.98), Math.hypot(...b) * (i < path.length - 2 ? 0.5 : 0.98));
    let from = add(p, times(unit(a), r)), to = add(p, times(unit(b), r)), angle = Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b)))));
    if (angle > 3.1) { out.push(p); continue; }
    let middle = add(p, times(unit(add(unit(a), unit(b))), r / Math.cos(angle / 2))), size = r * Math.tan(angle / 2), u = unit(sub(from, middle)), v = unit(sub(to, middle)), sweep = Math.PI - angle, steps = Math.max(2, Math.round(sweep / 0.3));
    for (let k = 0; k <= steps; k++) { let t = k / steps; out.push(add(middle, times(add(times(u, Math.sin((1 - t) * sweep) / Math.sin(sweep)), times(v, Math.sin(t * sweep) / Math.sin(sweep))), size))); }
  }
  return [...out, path.at(-1)];
}

function tube({ path, radius, bend = radius * 1.5, sides = 12, closed = false, taper = 1, uneven: much = 0, on }) {
  let line = bent(path, bend, closed).filter((p, i, all) => !i || Math.hypot(...sub(p, all[i - 1])) > 0.01), shares = line.map((_, i) => i / Math.max(1, line.length - 1)), out = [];
  let far = line.map((p, i) => (i < line.length - 1 || closed ? Math.hypot(...sub(line[(i + 1) % line.length], p)) : 0)), long = far.reduce((n, x) => n + x, 0);
  let turns = long / (Math.PI * radius * AROUND), every = long / (closed ? 2 * Math.max(1, Math.round(turns / 2)) : Math.max(1, Math.round(turns)));
  if (on?.around) { // needs a ring wherever the painting turns around
    let all = [], those = [], gone = 0, next = every;
    line.forEach((p, i) => {
      let to = line[(i + 1) % line.length];
      all.push(p), those.push(shares[i]);
      for (; next < Math.min(long, gone + far[i]) - 0.01; next += every) if (next > gone + 0.01) { let k = (next - gone) / far[i]; all.push(add(p, times(sub(to, p), k))), those.push(shares[i] + ((shares[i + 1] ?? 1) - shares[i]) * k); }
      gone += far[i];
    });
    line = all, shares = those;
  }
  let count = line.length, way = i => {
    let [a, b] = closed ? [line[(i - 1 + count) % count], line[(i + 1) % count]] : [line[Math.max(0, i - 1)], line[Math.min(count - 1, i + 1)]];
    return unit(sub(b, a));
  };
  let side = unit(cross(way(0), Math.abs(way(0)[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), along = 0, rings = [];
  for (let i = 0; i < count + (closed ? 1 : 0); i++) {
    let at = line[i % count], w = way(i % count);
    side = unit(sub(side, times(w, dot(side, w))));
    let up = cross(w, side);
    if (i) along += Math.hypot(...sub(at, line[(i - 1) % count]));
    rings.push({ w, at, corners: Array.from({ length: sides + 1 }, (_, k) => { let a = (k / sides) * 2 * Math.PI, normal = add(times(side, Math.cos(a)), times(up, Math.sin(a))), share = shares[i % count], r = radius * (closed ? 1 : 1 + (taper - 1) * share) * (much ? uneven(much, a, 1 - share * 1.5) : 1); return { at: add(at, times(normal, r)), normal, uv: [(k / sides) * 2 * Math.PI * radius, along], side: 'around', spot: [halfway(k + Math.round(sides / 4), sides) * Math.PI * radius, -fold(along / every) * every], round: 2 * Math.PI * radius, shine: 0 }; }) });
  }
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) out.push(...quad(rings[i - 1].corners[k], rings[i - 1].corners[k + 1], rings[i].corners[k + 1], rings[i].corners[k]));
  if (!closed) for (let [ring, s] of [[rings[0], -1], [rings.at(-1), 1]]) for (let k = 0; k < sides; k++) out.push([{ at: ring.at, uv: [0, 0], spot: [0, 0] }, ...[k, k + 1].map(m => { let a = (m / sides) * 2 * Math.PI, c = ring.corners[m], r = Math.hypot(...sub(c.at, ring.at)); return { ...c, spot: [Math.cos(a) * r * s, Math.sin(a) * r] }; })].map(v => ({ at: v.at, uv: v.uv, side: s < 0 ? 'start' : 'end', spot: v.spot, normal: times(ring.w, s), shine: 0 })));
  return out;
}

// Triangles that fill a flat outline without holes, as numbers of its points
function fill(points) {
  let left = points.map((_, i) => i), out = [], turnOf = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let way = Math.sign(points.reduce((n, [x, y], i) => { let [a, b] = points[(i + 1) % points.length]; return n + x * b - y * a; }, 0)) || 1;
  while (left.length > 3) {
    let i = left.findIndex((b, i) => {
      let [p, q, r] = [left.at(i - 1), b, left[(i + 1) % left.length]].map(n => points[n]);
      if (turnOf(p, q, r) * way <= 1e-9) return false;
      return left.every(n => { let s = points[n]; return s === p || s === q || s === r || !(turnOf(p, q, s) * way >= 0 && turnOf(q, r, s) * way >= 0 && turnOf(r, p, s) * way >= 0); });
    });
    if (i < 0) i = 0; // it crosses itself: anything will do
    out.push([left.at(i - 1), left[i], left[(i + 1) % left.length]]);
    left.splice(i, 1);
  }
  return [...out, left];
}

function cut({ outline, thick, axis = 'z' }) {
  let out = [], to = AXES[axis], way = Math.sign(outline.reduce((n, [x, y], i) => { let [a, b] = outline[(i + 1) % outline.length]; return n + x * b - y * a; }, 0)) || 1, along = 0;
  for (let s of [-1, 1]) for (let t of fill(outline)) out.push(Object.assign(lies(t.map(i => ({ at: to([...outline[i], (s * thick) / 2]), normal: to([0, 0, s]), uv: outline[i], shine: 0 })), 'xyz'.indexOf(axis), s, s < 0 ? 'start' : 'end'), { face: s < 0 ? 'start' : 'end' }));
  outline.forEach((a, i) => {
    let b = outline[(i + 1) % outline.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]), normal = to(times(unit([b[1] - a[1], a[0] - b[0], 0]), way)), from = along;
    if (long < 1e-6) return;
    let corner = (p, u, s) => ({ at: to([...p, (s * thick) / 2]), normal, uv: [from + u, (s * thick) / 2], shine: 0.4, side: 'edge', spot: [from + u, (-way * s * thick) / 2] });
    for (let t of quad(corner(a, 0, -1), corner(b, long, -1), corner(b, long, 1), corner(a, 0, 1))) out.push(Object.assign(t, { face: 'edge' }));
    along += long;
  });
  return out;
}

function beam({ from, to, size: [w, h], bevel = 0 }) {
  let way = unit(sub(to, from)), side = unit(cross(way, Math.abs(way[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1])), up = cross(side, way), long = Math.hypot(...sub(to, from));
  let on = ([a, b, c]) => add(add(times(side, a), times(way, b)), times(up, c)), middle = times(add(from, to), 0.5);
  return box({ size: [w, long, h], bevel }).map(t => Object.assign(t.map(v => ({ ...v, at: add(middle, on([v.at[0], v.at[1], v.at[2] - h / 2])), normal: on(v.normal) })), { face: t.face }));
}

function skin({ sections, crease = 35, open }) {
  let round = sections[0].length, tris = [], last = sections.length - 1;
  for (let i = 0; i < last; i++) for (let k = 0; k < (open ? round - 1 : round); k++) {
    let m = (k + 1) % round, [a, b, c, e] = [sections[i][k], sections[i][m], sections[i + 1][m], sections[i + 1][k]];
    // Along the shorter diagonal, which bulges less
    for (let t of Math.hypot(...sub(a, c)) <= Math.hypot(...sub(b, e)) ? [[a, b, c], [a, c, e]] : [[a, b, e], [b, c, e]]) tris.push({ t, face: `${i}.${k}` });
  }
  // On a sheet, a painting reaches from one edge to the other, and repeats along the sections at the same size
  let far = (a, b) => Math.hypot(...sub(a, b)), mid = sections[last >> 1], across = mid.map((p, k) => mid.slice(1, k + 1).reduce((n, q, j) => n + far(q, mid[j]), 0)), along = sections.map((s, i) => sections.slice(1, i + 1).reduce((n, q, j) => n + far(times(q.reduce(add), 1 / round), times(sections[j].reduce(add), 1 / round)), 0));
  let spot = new Map(open ? sections.flatMap((s, i) => s.map((p, k) => [p, [(along[i] / across.at(-1)) * 64, (across[k] / across.at(-1)) * 64]])) : []);
  if (!open) for (let [i, face] of [[0, 'start'], [last, 'end']]) { let ring = sections[i], middle = times(ring.reduce(add), 1 / round); ring.forEach((p, k) => { let q = ring[(k + 1) % round]; tris.push({ t: i ? [middle, p, q] : [middle, q, p], face }); }); }
  tris = tris.map(x => ({ ...x, normal: cross(sub(x.t[1], x.t[0]), sub(x.t[2], x.t[0])) })).filter(x => Math.hypot(...x.normal) > 1e-6);
  let way = Math.sign(tris.reduce((n, { t: [a, b, c], normal }) => n + (open ? normal[1] + normal[2] : dot(a, cross(b, c))), 0)) || 1, key = p => p.map(n => Math.round(n * 100)).join(), there = new Map(), flat = Math.cos((crease * Math.PI) / 180);
  for (let x of tris) { x.normal = times(x.normal, way), x.out = unit(x.normal); for (let p of x.t) { let k = key(p); if (!there.has(k)) there.set(k, []); there.get(k).push(x); } }
  return tris.map(({ t, face, out }) => {
    let [a, b, c] = out.map(Math.abs), uv = c >= a && c >= b ? p => [p[0], p[1]] : a >= b ? p => [p[1], -p[2]] : p => [p[0], -p[2]];
    return Object.assign(t.map(at => ({ at, normal: unit(there.get(key(at)).filter(x => dot(x.out, out) >= flat).reduce((n, x) => add(n, x.normal), [0, 0, 0])), uv: spot.get(at) || uv(at), side: face, spot: spot.get(at) || uv(at), whole: !!open, shine: 0 })), { face });
  });
}

// Its light comes from above on all sides, as if it were round
function card({ size: [w, h], count = 3, hang, lying, sway = 0 }) {
  let at = [[0, 64], [64, 64], [64, 0], [0, 0]];
  let named = { side: 'cutout' };
  if (lying) return quad(...[[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y], i) => ({ at: [(x * w) / 2, (y * h) / 2, 0], normal: [0, 0, 1], ...named, spot: at[i], uv: at[i], whole: true, shine: LYING, bright: 1 })));
  return Array.from({ length: count }, (_, k) => {
    let a = (k * Math.PI) / count + (count > 1 ? 0.12 : 0), [c, s] = [Math.cos(a), Math.sin(a)];
    return quad(...[[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].map(([x, z], i) => ({ at: [c * x * w, s * x * w, hang ? (z - 1) * h : z * h], normal: unit(count > 1 && !hang ? [c * x * 1.6 - s * 0.5, s * x * 1.6 + c * 0.5, 0.9] : [-s, c, 0.8]), ...named, spot: at[i], uv: at[i], whole: true, shine: CARD + (z === (hang ? 0 : 1) ? sway : 0), bright: hang ? (z ? 0.75 : 1.1) : z ? 1.08 : 0.66 })));
  }).flat();
}
// A piece of a flat ring. Both of its sides show, as with cutouts
function arc({ radius, wide, from = -90, to = 90, rise = 0 }) {
  let n = Math.max(1, Math.ceil(Math.abs(to - from) / 6)), low = Math.max(0, radius - wide), out = [];
  let at = (i, j) => { let a = ((from + ((to - from) * i) / n) * Math.PI) / 180, r = j ? low : radius, uv = [(i / n) * 64, j * 64]; return { at: [Math.sin(a) * r, Math.cos(a) * r, j * rise], normal: unit([(Math.sin(a) * rise) / wide, (Math.cos(a) * rise) / wide, 1]), side: 'cutout', spot: uv, uv, whole: true, shine: CARD, bright: 1 }; };
  for (let i = 0; i < n; i++) out.push(...quad(at(i, 0), at(i + 1, 0), at(i + 1, 1), at(i, 1)));
  return out;
}
// Only a place, which goes through turns and copies like any shape. See glowsOf.
let glow = () => { let v = { at: [0, 0, 0], normal: [0, 0, 1], uv: [0, 0], shine: 0 }; return [[v, v, v]]; };
let SHAPES = { box, turned, tube, cut, beam, skin, card, arc, glow };
export let shapeOf = part => SHAPES[part.type](part); // its triangles where it has its own 0, 0, 0
let map = (list, place, way = place) => list.map(({ triangles, ...x }) => ({ ...x, triangles: triangles.map(t => Object.assign(t.map(v => ({ ...v, at: place(v.at), normal: way(v.normal) })), { face: t.face })) }));

// Where scattered copies go: [{ place, way }], always the same ones for the same numbers
export function scattered({ scatter: n, size: [w, d, h] = [40, 40, 0], ball = 0, scale: [small, large] = [0.8, 1.2], turn: around = 360, tilt = 0, lean = 0, apart = 0, seed = 1 }) {
  let state = (seed * 2654435761) >>> 0 || 1, any = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let there = [], out = [];
  for (let i = 0; i < n; i++) {
    let best = null;
    for (let k = 0; k < (apart || ball ? 14 : 1); k++) { // the first try that's far enough from the others, or else the one that's farthest
      let at, dir = [0, 0, 1];
      if (ball) { let z = ball === 2 ? any() : any() * 2 - 1, a = any() * 2 * Math.PI, r = Math.sqrt(1 - z * z); dir = [r * Math.cos(a), r * Math.sin(a), z]; at = [(dir[0] * w) / 2, (dir[1] * d) / 2, ball === 2 ? dir[2] * h : (dir[2] * h) / 2]; }
      else at = [(any() - 0.5) * w, (any() - 0.5) * d, any() * h];
      let far = Math.min(Infinity, ...there.map(p => Math.hypot(...sub(p, at))));
      if (!best || far > best.far) best = { at, dir, far };
      if (apart && !ball && far >= apart) break;
    }
    there.push(best.at);
    let by = small + (large - small) * any(), a = any() * 2 * Math.PI, spin = turn([0, 0, (any() - 0.5) * around + (ball && around < 360 ? (Math.atan2(best.dir[1], best.dir[0]) * 180) / Math.PI - 90 : 0)]), [ax, ay] = [Math.cos(a), Math.sin(a)], over = (any() * tilt * Math.PI) / 180;
    let [dx, dy, dz] = best.dir, flat = Math.hypot(dx, dy), to = Math.atan2(flat, dz) * lean;
    let roll = (ux, uy, n) => p => { let [c, s] = [Math.cos(n), Math.sin(n)], axis = [-uy, ux, 0], k = cross(axis, p), on = dot(axis, p) * (1 - c); return p.map((v, i) => v * c + k[i] * s + axis[i] * on); }; // tips what points up toward [ux, uy]
    let first = roll(ax, ay, over), then = flat > 1e-6 ? roll(dx / flat, dy / flat, to) : p => p, way = p => then(first(spin(p)));
    out.push({ place: p => add(way(times(p, by)), best.at), way });
  }
  return out;
}

// A part's pieces: [{ triangles, part }], one for each thing that gets an outline of its own. part is the one it's a shape of.
let pieces = new WeakMap(), meshes = new WeakMap();
// Models in other models: a part { type: 'model', model: its id, state, values, size: 1 } has that one's parts, in one of its states, with its variables' values, and that many times
// as large. Only the id is kept in files. Whoever loads models says here what they are (helpers/models.js).
let others = new Map(), insides = new WeakMap();
export let know = (id, model) => void others.set(id, model);
export function insideOf(id, state, values) {
  let model = withValues(others.get(id), values);
  if (!model) return [];
  let known = insides.get(model) || insides.set(model, new Map()).get(model), states = statesOf(model), look = states.includes(state) ? state : states[0], plain = ({ when, alone, joint, if: _, ...p }) => (p.parts ? { ...p, parts: p.parts.map(plain) } : p);
  if (!known.has(look)) known.set(look, inState(model, look).parts.map(plain));
  return known.get(look);
}
export let looksOf = id => (others.has(id) ? statesOf(others.get(id)) : []);
export let variablesOf = id => others.get(id)?.variables || [];
export let modelsIn = model => { let out = new Set(), look = p => { if (p?.type === 'model') out.add(p.model); else if (Array.isArray(p?.parts)) p.parts.forEach(look); }; if (Array.isArray(model?.parts)) model.parts.forEach(look); return [...out]; };
// As it's kept: without the parts of those inside
export let bare = model => { let look = p => { if (p.type === 'model') { let { parts, ...rest } = p; return rest; } return p.parts ? { ...p, parts: p.parts.map(look) } : p; }; return { ...model, parts: model.parts.map(look) }; };

export function piecesOf(part) {
  if (!pieces.has(part)) pieces.set(part, makePieces(part));
  return pieces.get(part);
}
// The same for making meshes, which are kept themselves: shapes only for a second, since a limb is in many frames, and never what groups and models make
// of them. With joints in joints, every level would have all triangles once more for each frame, which is hundreds of MB for a character
let brief = new Map(), clearing = null;
let passing = part => {
  if (pieces.has(part)) return pieces.get(part);
  if (part.type === 'group' || part.type === 'model') return makePieces(part);
  if (!brief.has(part)) brief.set(part, makePieces(part)), clearing ||= setTimeout(() => { brief.clear(), (clearing = null); }, 1000);
  return brief.get(part);
};

// Pieces with every place moved by fn, and their light too. soft(middle, length): how long an edge can be there. Large triangles are cut into smaller ones first, or they'd stay flat where it bulges.
// Edges are cut by their length and place alone, so that two triangles always agree on the one that they share
function finer(t, most) {
  let long = [0, 1, 2].map(i => { let a = t[i].at, b = t[(i + 1) % 3].at, far = Math.hypot(...sub(b, a)); return far > most(times(add(a, b), 0.5), far); }), cut = long.filter(Boolean).length, half = i => { let [a, b] = [t[i], t[(i + 1) % 3]], mix = k => a[k].map((n, j) => (n + b[k][j]) / 2); return { ...a, at: mix('at'), normal: unit(mix('normal')), uv: mix('uv'), ...(a.spot && b.spot && { spot: mix('spot') }) }; };
  if (!cut) return [t];
  let as = list => list.map(x => Object.assign(x, { face: t.face }));
  if (cut === 3) { let [d, e, f] = [half(0), half(1), half(2)]; return as([[t[0], d, f], [d, t[1], e], [f, e, t[2]], [d, e, f]]); }
  if (cut === 1) { let i = long.indexOf(true), m = half(i), c = t[(i + 2) % 3]; return as([[t[i], m, c], [m, t[(i + 1) % 3], c]]); }
  let i = (long.indexOf(false) + 1) % 3, [a, b, c] = [t[i], t[(i + 1) % 3], t[(i + 2) % 3]], [m, n] = [half(i), half((i + 1) % 3)]; // a-b and b-c are the long ones
  return as([[m, b, n], [a, m, n], [a, n, c]]);
}
// once: fn is slow, so how it tilts is only looked up once for each place, and not for each side that meets there
function bend(list, fn, soft, once) {
  let known = new Map(), ways = new Map(), move = at => { let k = at.join(); if (!known.has(k)) known.set(k, fn(at)); return known.get(k); };
  let way = (at, n) => { let k = `${at}|${n}`; if (ways.has(k)) return ways.get(k); let u = unit(cross(n, Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), v = cross(n, u), from = move(at), to = d => sub(fn(add(at, times(d, 0.01))), from), out = unit(cross(to(u), to(v))); if (!out.some(Boolean)) out = n; ways.set(k, out); return out; };
  if (once) {
    let tilts = new Map(), tilt = at => { let k = at.join(); if (!tilts.has(k)) { let from = move(at), [a, b, c] = [[0.01, 0, 0], [0, 0.01, 0], [0, 0, 0.01]].map(d => sub(fn(add(at, d)), from)); tilts.set(k, [cross(b, c), cross(c, a), cross(a, b)]); } return tilts.get(k); };
    way = (at, n) => { let [a, b, c] = tilt(at), out = unit([0, 1, 2].map(i => a[i] * n[0] + b[i] * n[1] + c[i] * n[2])); return out.some(Boolean) ? out : n; };
  }
  return list.map(({ triangles, ...x }) => {
    if (soft && x.part.type !== 'glow') for (let i = 0; i < 5; i++) { let next = triangles.flatMap(t => finer(t, soft)); if (next.length === triangles.length) break; triangles = next; }
    return { ...x, triangles: triangles.map(t => Object.assign(t.map(v => ({ ...v, at: move(v.at), normal: way(v.at, v.normal) })), { face: t.face })) };
  });
}

// Pieces with cloth on them: coats is [{ inside: a place => how many px it's inside, or less than 0, swatch, thick, fine, sheer? }], the lowest first.
// Opaque coats cut the skin out and replace it. Sheer coats (fishnet and the like) keep the skin and draw the cloth over it, so transparent
// swatch holes show what's underneath. Thick still stands the cloth off; sheer coats get a tiny raise even at thick 0 so they win the depth test.
function coated(list, coats) {
  return list.flatMap(piece => {
    if (piece.part.type === 'glow') return [piece];
    let layers = [{ triangles: piece.triangles }];
    for (let coat of coats) {
      let known = new Map(), far = v => { let k = v.at.join(); if (!known.has(k)) known.set(k, coat.inside(v.at)); return known.get(k); }, within = [];
      let take = triangles => {
        for (let i = 0; i < 4; i++) { let next = triangles.flatMap(t => finer(t, (middle, long) => (Math.abs(coat.inside(middle)) < long ? coat.fine : Infinity))); if (next.length === triangles.length) break; triangles = next; }
        let out = [], mine = [];
        for (let t of triangles) {
          let there = t.map(v => far(v) >= 0), count = there.filter(Boolean).length;
          if (count === 3 || !count) { (count ? mine : out).push(t); continue; }
          // One corner is alone on its side of the edge. Both triangles on a side meet the edge at the same place, so they have to count from the same end
          let i = there.indexOf(count === 1), [a, b, c] = [t[i], t[(i + 1) % 3], t[(i + 2) % 3]], as = x => Object.assign(x, { face: t.face });
          let at = (p, q) => { if (p.at.join() > q.at.join()) [p, q] = [q, p]; let k = far(p) / (far(p) - far(q)), mix = key => p[key].map((n, j) => n + (q[key][j] - n) * k); return { ...a, at: mix('at'), normal: unit(mix('normal')), uv: mix('uv'), ...(p.spot && q.spot && { spot: mix('spot') }) }; };
          let m = at(a, b), n = at(a, c);
          (count === 1 ? mine : out).push(as([a, m, n])), (count === 1 ? out : mine).push(as([m, b, c]), as([m, c, n]));
        }
        return { out, mine };
      };
      if (coat.sheer) {
        for (let layer of layers) within.push(...take(layer.triangles).mine);
      } else {
        layers = layers.map(layer => {
          let { out, mine } = take(layer.triangles);
          within.push(...mine);
          return { ...layer, triangles: out };
        });
      }
      layers.push({ triangles: within, coat });
    }
    return layers.filter(l => l.triangles.length).map(({ triangles, coat }) => (coat ? { ...piece, owner: piece.owner || piece.part, tints: coat.tints, part: { type: piece.part.type, swatch: coat.swatch, scale: coat.scale }, triangles: raised(triangles, coat.thick || (coat.sheer ? 0.12 : 0)) } : { ...piece, triangles }));
  });
}
function raised(triangles, thick) {
  let clean = t => Object.assign(t.map(({ side, spot, ...v }) => v), { face: undefined });
  if (!thick) return triangles.map(clean);
  let key = p => p.map(n => Math.round(n * 1000)).join(), ways = new Map(), sides = new Map();
  for (let t of triangles) t.forEach((v, i) => {
    let k = key(v.at), list = ways.get(k) || ways.set(k, []).get(k), next = t[(i + 1) % 3], edge = [k, key(next.at)].sort().join('|');
    if (!list.some(n => dot(n, v.normal) > 0.999)) list.push(v.normal);
    sides.set(edge, [...(sides.get(edge) || []), [v, next, t[(i + 2) % 3]]]);
  });
  let up = v => ({ ...v, at: add(v.at, times(unit(ways.get(key(v.at)).reduce(add)), thick)) }), out = triangles.map(t => clean(t.map(up)));
  for (let list of sides.values()) if (list.length === 1) { // the rim, down to the skin
    let [a, b, c] = list[0], along = sub(b.at, a.at), normal = unit(cross(along, a.normal));
    if (Math.hypot(...along) < 1e-4) continue;
    if (dot(normal, sub(c.at, a.at)) > 0) normal = times(normal, -1);
    let [p, q, r, s] = [up(a), up(b), b, a].map(v => ({ ...v, normal }));
    out.push(clean([p, q, r]), clean([p, r, s]));
  }
  return out;
}

function makePieces(part) {
  let { type, at = [0, 0, 0], rotate, repeat = [], hidden } = part;
  if (hidden) return [];
  let list = type === 'group' ? part.parts.flatMap(passing) : type === 'model' ? map((part.parts || []).flatMap(passing), p => times(p, part.size ?? 1), n => n).map(x => ({ ...x, part: x.part.type === 'glow' && (part.size ?? 1) !== 1 ? { ...x.part, radius: x.part.radius * part.size, height: (x.part.height ?? x.part.radius) * part.size } : x.part, owner: part })) : [{ triangles: SHAPES[type](part), part }];
  if (part.tints) list = list.map(x => (x.tints ? x : { ...x, tints: part.tints }));
  if (part.coats) list = coated(list, part.coats); // these four are only from posed and helpers/mannequin.js
  if (part.bent) list = bend(list, part.bent, part.soft, part.once);
  if (part.flip) list = map(list, ([x, y, z]) => [-x, y, z]);
  if (part.stretch) list = map(list, p => p.map((n, i) => n * part.stretch[i]), n => unit(n.map((v, i) => v / part.stretch[i])));
  if (rotate) list = map(list, turn(rotate));
  for (let { row, ring, radius = 0, ...more } of repeat) {
    if (more.scatter) list = scattered(more).flatMap(({ place, way }) => map(list, place, way));
    if (row) list = Array.from({ length: row[0] }, (_, i) => map(list, p => add(p, times(row[1], i)), n => n)).flat();
    if (ring) list = Array.from({ length: ring }, (_, i) => { let by = turn([0, 0, (360 * i) / ring]); return map(list, p => by(add(p, [radius, 0, 0])), by); }).flat();
  }
  list = map(list, p => add(p, at), n => n);
  for (let { mirror } of repeat) if (mirror) { let i = 'xyz'.indexOf(mirror), other = p => p.map((n, j) => (i === j ? -n : n)); list = [...list, ...map(list, other)]; }
  return list;
}

// The groups with a joint: { joint, path }, those that others are in first
export let jointsOf = model => { let look = (parts, path) => parts.flatMap((p, i) => (p.joint ? [{ joint: p.joint, path: [...path, i] }, ...look(p.parts, [...path, i])] : [])); return look(model.parts, []); };
export let withinRange = ({ range }, n) => (range ? Math.min(range[1], Math.max(range[0], n)) : n);
// The model as it is in a pose
export function posed(model, pose) {
  if (!pose || !jointsOf(model).length) return model;
  let look = parts => parts.map(p => {
    if (!p.joint) return p;
    let { name, axis = 'z', slide, stretch } = p.joint, n = withinRange(p.joint, pose[name] || 0), i = 'xyz'.indexOf(axis);
    if (stretch) return n > 0 ? { ...p, parts: look(p.parts).map(q => (q.type === 'glow' ? { ...q, strength: Math.min(1, ((q.strength ?? 0.6) * n) / 100) } : q)), stretch: [0, 1, 2].map(j => (i === j ? n / 100 : 1)) } : { ...p, parts: [] };
    return { ...p, parts: look(p.parts), ...(slide ? { at: (p.at || [0, 0, 0]).map((v, j) => (i === j ? v + n : v)) } : { rotate: [0, 1, 2].map(j => (i === j ? n % 360 : 0)) }) };
  });
  return { ...model, parts: look(model.parts) };
}
// The same in pieces that stay as they are, for drawing many that move: [{ joint, parent: a number in this list, pivot, model }],
// where the first one is all that doesn't move, and places are the model's own, in its pose without any turns.
let bones = new WeakMap();
export function bonesOf(model) {
  if (bones.has(model)) return bones.get(model);
  let out = [], look = (parts, pivot, parent, joint) => {
    let i = out.push({ joint, parent, pivot, model: { ...model, parts: [{ type: 'group', at: pivot, parts: parts.filter(p => !p.joint) }] } }) - 1;
    for (let p of parts) if (p.joint) look(p.parts, add(pivot, p.at || [0, 0, 0]), i, p.joint);
  };
  look(model.parts, [0, 0, 0], -1);
  bones.set(model, out);
  return out;
}

// What a slider for a joint goes by, and what a number of it is
export let sliderOf = ({ name, range, slide, stretch }) => ({ name, least: range?.[0] ?? (stretch ? 0 : slide ? -100 : -180), most: range?.[1] ?? (stretch ? 150 : slide ? 100 : 180), unit: stretch ? '%' : slide ? 'px' : '°' });

export let DESTROYED = 'Destroyed', INTACT = 'Intact';
// The names of a model's states, in the order of its parts
export function statesOf(model) {
  let out = new Set(), look = p => { if (p.when) out.add(p.when); p.parts?.forEach(look); };
  model.poses?.forEach(p => out.add(p.name)); // before it's dressed (helpers/mannequin.js)
  model.parts.forEach(look);
  let alone = new Set(model.parts.filter(p => p.alone).map(p => p.when));
  return out.size && [...out].every(s => alone.has(s)) ? [INTACT, ...out] : [...out];
}
// The model with only what's there in a state: the first one, if none is given. Parts without a state are always there.
let inStates = new WeakMap();
export function inState(model, state = statesOf(model)[0]) {
  model = withValues(model);
  let known = inStates.get(model) || inStates.set(model, new Map()).get(model);
  let only = parts => { let left = parts.filter(p => !p.when || p.when === state).map(p => { let inner = p.parts && only(p.parts); return inner === p.parts ? p : { ...p, parts: inner }; }); return left.length === parts.length && left.every((p, i) => p === parts[i]) ? parts : left; };
  if (!known.has(state)) { let parts = only(state && model.parts.some(p => p.alone && p.when === state) ? model.parts.filter(p => p.when === state) : model.parts); known.set(state, parts === model.parts ? model : { ...model, parts }); }
  return known.get(state);
}
// The model while an animation plays: whatever is only in some of its states blinks in turn with the rest. Parts in there don't
// blink by themselves too. States that are gone are skipped. As with any blink, only views that go by blinksOf show it.
let playing = new WeakMap();
export let animationOf = (model, name) => model.animations?.find(a => a.name === name);
export function inAnimation(model, { states, fps = 6, holds }) {
  model = withValues(model);
  let there = statesOf(model), list = states.filter(s => there.includes(s)), known = playing.get(model) || playing.set(model, new Map()).get(model), { every, starts } = timingOf(model, { states, fps, holds }), key = JSON.stringify([list, every, starts]);
  if (new Set(list).size < 2) return inState(model, list[0]);
  if (!known.has(key)) {
    // When something is there that's in these states: [from, to] in frames, with those beside each other as one
    let spans = fn => list.reduce((out, s, i) => { if (fn(s)) out.at(-1)?.[1] === i ? (out.at(-1)[1] = i + 1) : out.push([i, i + 1]); return out; }, []);
    let steady = p => { let { blink, ...rest } = p, parts = p.parts?.map(steady), same = !parts || parts.every((q, i) => q === p.parts[i]); return !blink && same ? p : parts ? { ...rest, parts } : rest; }; // whatever doesn't blink stays the same object, and keeps its mesh
    let during = (p, all) => all.map(([from, to]) => (to - from === list.length ? p : { ...steady(p), blink: [every, starts[from] / every, (starts[to] ?? every) / every] }));
    let alone = new Set(model.parts.filter(p => p.alone).map(p => p.when));
    let hasWhen = p => !!p.when || !!p.parts?.some(hasWhen);
    // What's there in one state (or null, what's always there), as in inState: something in a group with a state can only have the same one.
    let only = (parts, when) => parts.filter(p => !p.when || p.when === when).map(p => (p.parts?.some(hasWhen) ? { ...p, parts: only(p.parts, when) } : p));
    let turns = p => during(p.parts ? { ...p, parts: only(p.parts, p.when) } : p, spans(s => s === p.when));
    let look = parts => parts.flatMap(p => (p.when ? turns(p) : p.parts?.some(hasWhen) ? { ...p, parts: look(p.parts) } : p));
    // While a state is alone, what's always there otherwise isn't.
    let changing = parts => parts.flatMap(p => (p.when ? turns(p) : p.parts?.some(hasWhen) ? { ...p, parts: changing(p.parts) } : []));
    let usual = list.some(s => alone.has(s)) && spans(s => !alone.has(s));
    let parts = usual ? [...only(model.parts, null).flatMap(p => during(p, usual)), ...changing(model.parts)] : look(model.parts);
    known.set(key, { ...model, parts });
  }
  return known.get(key);
}
// What a model can be set to show, by name: its animations, and then the states that are in none of them
export let looksOfModel = model => { let list = model.animations || [], names = list.map(a => a.name), used = new Set([...names, ...list.flatMap(a => a.states)]); return [...names, ...statesOf(model).filter(s => !used.has(s))]; };
// What a model plays as a character: its animation "Walking" while it moves, "Standing" while it doesn't, and its first one for
// whichever of them it lacks. Null if it has none at all: then it's as in its first state.
// name: optional override (e.g. a sprite's walk: "Crawling"), matched case-insensitively; falls back to Walking/Standing if missing.
export let gaitOf = ({ animations = [] }, moving, name) => {
  if (typeof name === 'string' && name.trim()) {
    let want = name.trim().toLowerCase(), found = animations.find(a => a.name.toLowerCase() === want);
    if (found) return found;
  }
  return animations.find(a => a.name.toLowerCase() === (moving ? 'walking' : 'standing')) || animations[0] || null;
};
// How many frames that has. States that are gone are skipped, and one that's always the same needs no more than one.
export let beatsOf = (model, animation) => { let there = statesOf(model), list = (animation?.states || []).filter(s => there.includes(s)); return new Set(list).size < 2 ? 1 : list.length; };
// When its frames begin, in seconds, with the same frames left out, and how long it is: { starts, every }
export function timingOf(model, { states = [], fps = 6, holds } = {}) {
  let there = statesOf(model), at = 0, starts = [];
  states.forEach((s, i) => { if (there.includes(s)) starts.push(holds ? at : starts.length / fps), (at += 1 / fps + (holds?.[i] || 0) / 1000); });
  return { starts, every: (holds ? at : starts.length / fps) || 1 / fps };
}
// Which of its frames shows after so many seconds, and a time at which a frame does
export function beatAt(model, a, seconds) { if (beatsOf(model, a) < 2) return 0; let { starts, every } = timingOf(model, a), t = (((seconds + 1e-6) % every) + every) % every; return Math.max(0, starts.findLastIndex(s => s <= t)); }
export function timeOfBeat(model, a, beat) { let { starts, every } = timingOf(model, a || {}), i = beat % (starts.length || 1); return ((starts[i] || 0) + (starts[i + 1] ?? every)) / 2; }
// The animation that plays first in the asset library, or undefined
export let firstOf = ({ animations = [] }) => animations.find(a => a.gallery) || animations[0];
// What steps in each frame of that: { list, fps }, for Beats in helpers/footsteps.js, with the same frames left out as in beatsOf
export let stepsOf = (model, a) => { let there = a?.footsteps && statesOf(model); return { list: there ? a.footsteps.filter((_, i) => there.includes(a.states[i])) : [], fps: a?.fps || 6, ...(there && a.holds && timingOf(model, a)), ...(model.ownSteps && { own: true }) }; };
// The sound effects of those frames, in the same way. A single frame has its own only once
export let effectsOf = (model, a) => { let there = a?.effects && statesOf(model), list = there ? a.effects.filter((_, i) => there.includes(a.states[i])) : []; return { list, fps: a?.fps || 6, ...(there && a.holds && timingOf(model, a)), ...(list.length === 1 && { once: true }) }; };
// How far a model is turned, as an angle, for its front (y+) to face a direction on the floor
export let headingOf = ([x, y]) => Math.atan2(-x, y);
// All names that inLook knows
export let namesOf = model => [...new Set([...(model.animations || []).map(a => a.name), ...statesOf(model)])];
// The model as it is in one of those. An animation goes before a state of the same name.
export function inLook(model, name = looksOfModel(model)[0]) { let a = animationOf(model, name); return a ? inAnimation(model, a) : inState(model, name); }

// A model in pieces that come and go together: [{ blink, model }]. What's always there has no blink.
let blinks = new WeakMap();
export function blinksOf(model) {
  if (blinks.has(model)) return blinks.get(model);
  let found = new Map(), look = (p, of) => { let b = p.blink || of; if (p.parts) p.parts.forEach(q => look(q, b)); else found.set(`${b}`, b); };
  model.parts.forEach(p => look(p));
  let only = (parts, key, of) => parts.flatMap(p => {
    let b = p.blink || of;
    if (!p.parts) return `${b}` === key ? [p] : [];
    let left = only(p.parts, key, b);
    return !left.length ? [] : left.length === p.parts.length && left.every((q, i) => q === p.parts[i]) ? [p] : [{ ...p, parts: left }];
  });
  let list = found.size < 2 ? [{ blink: [...found.values()][0], model }] : [...found].map(([key, blink]) => ({ blink, model: { ...model, parts: only(model.parts, key) } }));
  blinks.set(model, list);
  return list;
}
// Whether something with that blink is there, at a time in seconds
export function isThere(blink, t = 0) {
  if (!blink) return true;
  let [every, from, to] = blink, share = (t * rounds(1 / every) + 1e-6) % 1; // a little more, or a beat right on an edge could miss it
  return from <= to ? share >= from && share < to : share >= from || share < to;
}
// Its glows: { at, part }, one for each copy
let shines = p => p.type === 'glow' || !!p.parts?.some(shines);
export let glowsOf = model => model.parts.filter(shines).flatMap(passing).filter(p => p.part.type === 'glow').map(({ triangles, part }) => ({ at: triangles[0][0].at, part }));

// How a mesh stands in a rectangle on a room's floor: in its middle, on what's under it, turned by `facing` quarters and as big as
// fits. Changes the places to the room's, and normals with them.
// facing: quarters. spin: degrees on top of that, clockwise from above, which don't change its size
export function standing([w, d], { x, y, w: wide, h: deep, facing = 0, spin = 0, under, bottom }) {
  let odd = facing % 2, by = Math.min(wide / (odd ? d : w), deep / (odd ? w : d));
  return { x: x + wide / 2, y: y + deep / 2, z: (under || bottom || 0) / RISE, by, turn: (((facing * 90 + spin) % 360) + 360) % 360 };
}
export function stand(mesh, { size: [w, d] }, rect) {
  let { x, y, z, by, turn } = standing([w, d], rect), out = new Float32Array(mesh), quarter = [[1, 0], [0, 1], [-1, 0], [0, -1]][turn / 90];
  let [cos, sin] = quarter || [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  z *= RISE;
  for (let i = 0; i < out.length; i += STRIDE) {
    for (let j of [i, i + 3, i + 6]) { let [a, b] = [out[j], out[j + 1]]; out[j] = cos * a - sin * b; out[j + 1] = sin * a + cos * b; }
    out[i] = out[i] * by + x; out[i + 1] = out[i + 1] * by + y; out[i + 2] = out[i + 2] * by * RISE + z;
  }
  return out;
}

// Where a part is in its model: { place, way } take places and directions from its own space to the model's, and parent has the
// same for what it's in, which is where its `at` counts. path: its number in `parts`, then in its group's, and so on. With
// repeats, that's the first copy.
export function frameOf(model, path) {
  let frame = { place: p => p, way: p => p }, parent = frame, parts = model.parts;
  for (let i of path) {
    let { at = [0, 0, 0], rotate, repeat = [], parts: inside } = parts[i], by = rotate ? turn(rotate) : p => p, before = (parent = frame);
    let out = repeat.reduce((n, r) => n + (r.ring ? r.radius || 0 : 0), 0), first = repeat.filter(r => r.scatter).map(r => scattered({ ...r, scatter: 1 })[0]);
    frame = { place: p => before.place(add(first.reduce((q, f) => f.place(q), add(by(p), [out, 0, 0])), at)), way: p => before.way(first.reduce((q, f) => f.way(q), by(p))) };
    parts = inside;
  }
  return { ...frame, parent };
}

// Groups with `rigid`, which only helpers/mannequin.js makes, are put together from the meshes of what's in them, moved as a whole. So what
// a bone looks like is only worked out once, for all poses that it's in. Only the outermost one is kept, and not what's in between.
function rigidMesh(part, swatches) {
  let all = [], look = (p, before) => {
    if (p.hidden) return;
    if (!p.rigid) return void all.push([meshOfPart(p, swatches), before]);
    let { at = [0, 0, 0], rotate = [0, 0, 0], stretch: k = [1, 1, 1], flip } = p, by = turn(rotate), way = v => by([(flip ? -v[0] : v[0]) * k[0], v[1] * k[1], v[2] * k[2]]);
    let [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => before.way(way(v))), start = before.place(at);
    let whole = v => [0, 1, 2].map(i => x[i] * v[0] + y[i] * v[1] + z[i] * v[2]), next = { way: whole, place: v => add(whole(v), start), flip: before.flip !== !!flip, x, y, z, start };
    for (let q of p.parts) look(q, next);
  };
  look(part, { way: v => v, place: v => v, flip: false });
  let out = new Float32Array(all.reduce((n, [m]) => n + m.length, 0)), o = 0;
  for (let [mesh, { flip, x, y, z, start }] of all) {
    let big = Math.hypot(...x) || 1; // the same each way: only the whole body is stretched
    for (let i = 0; i < mesh.length; i += STRIDE, o += STRIDE) {
      let from = flip ? i + [0, STRIDE, -STRIDE][(i / STRIDE) % 3] : i; // a mirror image goes the other way round
      for (let j = 0; j < 9; j += 3) { let a = mesh[from + j], b = mesh[from + j + 1], c = mesh[from + j + 2], k = j ? 1 / big : 1; for (let n = 0; n < 3; n++) out[o + j + n] = (x[n] * a + y[n] * b + z[n] * c) * k + (j ? 0 : start[n]); }
      for (let j = 9; j < STRIDE; j++) out[o + j] = mesh[from + j];
    }
  }
  return out;
}

// Mark coats whose swatch has sheer holes so coated() keeps the skin underneath (loadSwatches sets names.sheer).
function withSheer(part, sheer) {
  if (!sheer?.size) return part;
  let go = p => {
    let coats = p.coats?.some(c => !c.sheer && sheer.has(c.swatch)) ? p.coats.map(c => (c.sheer || !sheer.has(c.swatch) ? c : { ...c, sheer: true })) : p.coats;
    let parts = p.parts?.map(go);
    return coats !== p.coats || parts !== p.parts ? { ...p, ...(coats && { coats }), ...(parts && { parts }) } : p;
  };
  return go(part);
}

function meshOfPart(part, swatches) {
  let known = meshes.get(part);
  if (known?.swatches === swatches) return known.data;
  if (part.rigid) { let data = rigidMesh(part, swatches); meshes.set(part, { swatches, data }); return data; }
  let out = [];
  for (let { triangles, part: { add: lit, swatch = '', faces, scale = 1, shift: [right, down] = [0, 0], quarter = 0, bright = 1, on, tint }, tints } of passing(withSheer(part, swatches.sheer))) {
    let key = p => p.map(n => Math.round(n * 50)).join(), outward = new Map(); // what sides meet at a place point, on average
    for (let t of triangles) for (let v of t) { let k = key(v.at), list = outward.get(k) || outward.set(k, []).get(k); if (!list.some(n => dot(n, v.normal) > 0.999)) list.push(v.normal); }
    let area = new Map(); // of each side that shows an area of a painting: what its spots go from and to
    if (on) for (let v of triangles.flat()) if (on[v.side] && isPainting(faces?.[v.side] || swatch)) { let [x, y] = v.spot, b = area.get(v.side) || area.set(v.side, [x, y, x, y]).get(v.side); b[0] = Math.min(b[0], x), b[1] = Math.min(b[1], y), b[2] = Math.max(b[2], x), b[3] = Math.max(b[3], y); }
    for (let whole of triangles) {
      let exact = area.get(whole[0].side), bare = whole[0].shine >= CARD && !isPainting(faces?.[whole[0].side] || swatch), side = exact ? whole[0].side : whole.face;
      let [a, b, c] = whole, t = whole, face = cross(sub(b.at, a.at), sub(c.at, a.at)), which = Math.max(0, swatches.indexOf(faces?.[side] || swatch));
      if (Math.hypot(...face) < 1e-6) continue;
      if (dot(face, add(add(a.normal, b.normal), c.normal)) < 0) t = [a, c, b];
      let name = faces?.[side] || swatch, painted = isPainting(name), high = (painted && swatches.high?.[name]) || 1, dye = tintOf(tint || tints?.[name]);
      for (let v of t) {
        // A painting covers sheets and cards once, and goes around round things a whole number of times, so that there's no seam
        let around = painted && v.round ? Math.max(1, Math.round(v.round / scale / 64)) / (v.round / scale / 64) : 1, [x, y] = v.whole && painted ? (v.shine >= CARD ? v.uv : [(v.uv[0] * high) / scale, v.uv[1]]) : [(v.uv[0] / scale) * around, v.uv[1] / scale / high], [u, w] = [[x, y], [y, -x], [-x, -y], [-y, x]][quarter];
        let spot = [u + right, w + down], light = lit && painted;
        if (exact) { let [x, y, w, h] = on[side], [x0, y0, x1, y1] = exact; spot = [(x + ((v.spot[0] - x0) / (x1 - x0 || 1)) * w) * 64, (y + ((v.spot[1] - y0) / (y1 - y0 || 1)) * h) * 64]; }
        out.push(...v.at, ...v.normal, ...unit(outward.get(key(v.at)).reduce(add)), ...spot, which, bare ? 0 : light ? LIGHT : v.shine, bright * (light ? 1 : v.bright ?? 1), dye, painted ? -1 : swatches.light?.[which] ?? 0.5);
      }
      if (bare) { let last = out.slice(-3 * STRIDE); for (let i of [0, 2, 1]) out.push(...last.slice(i * STRIDE, (i + 1) * STRIDE)); } // its back
    }
  }
  let data = new Float32Array(out);
  meshes.set(part, { swatches, data });
  return data;
}

// What's in a mesh that adds light, or all but that
let adds = p => !!p.add || !!p.parts?.some(adds);
let kept = (mesh, light) => { let out = [], n = STRIDE * 3; for (let i = 0; i < mesh.length; i += n) if (mesh[i + 12] >= LIGHT === light) out.push(mesh.subarray(i, i + n)); let all = new Float32Array(out.length * n); out.forEach((t, i) => all.set(t, i * n)); return all; };
// Its parts that add light, as triangles like meshOf's, which doesn't have them
export let lightsOf = (model, swatches) => kept(joined(model.parts.filter(adds), swatches), true);
// A model as triangles, for a graphics card: STRIDE numbers per corner, three corners each. swatches: their names in order.
export let meshOf = (model, swatches) => joined(model.parts, swatches, true);
function joined(parts, swatches, solid) {
  let list = parts.map(p => (solid && adds(p) ? kept(meshOfPart(p, swatches), false) : meshOfPart(p, swatches))), out = new Float32Array(list.reduce((n, x) => n + x.length, 0)), at = 0;
  for (let x of list) out.set(x, at), at += x.length;
  return out;
}

// A mesh by what it's painted with: [{ painting: a swatch's name, or null for all with squares, card, lying, mesh }]. Cards without a painting don't show.
export function coatsOf(mesh, swatches) {
  let out = new Map();
  for (let i = 0; i < mesh.length; i += STRIDE * 3) {
    let name = swatches[mesh[i + 11]], painting = isPainting(name) ? name : null, add = mesh[i + 12] >= LIGHT, card = mesh[i + 12] >= CARD, lying = !add && mesh[i + 12] >= LYING, key = `${painting} ${card} ${lying} ${add}`;
    if (card && !painting) continue;
    if (!out.has(key)) out.set(key, { painting, card, lying, ...(add && { add }), at: [] });
    out.get(key).at.push(i);
  }
  return [...out.values()].map(({ at, ...more }) => { let part = new Float32Array(at.length * STRIDE * 3); at.forEach((from, i) => part.set(mesh.subarray(from, from + STRIDE * 3), i * STRIDE * 3)); return { ...more, mesh: part }; });
}

// A model with only what's right in it. Files can come from anyone, so it throws an error for users if something can't be. There's no limit to how much
// is in one: parts, copies, points, states, triangles.
export function cleanModel(x) {
  let ok = (is, what) => { if (!is) throw new Error(`${what} can't be right`); };
  let number = (n, what, least = -Infinity, most = Infinity) => { ok(Number.isFinite(n) && n >= least && n <= most, what); return Math.round(n * 1000) / 1000; };
  let numbers = (list, n, what, ...limits) => { ok(Array.isArray(list) && list.length === n, what); return list.map(v => number(v, what, ...limits)); };
  let points = (list, n, least, what) => { ok(Array.isArray(list) && list.length >= least, what); return list.map(p => numbers(p, n, what)); };
  let label = (s, what) => { ok(typeof s === 'string' && s.length <= 60, what); return s.trim(); };
  let part = (p, deep, moves = true) => {
    ok(p && typeof p === 'object' && TYPES.includes(p.type), 'Its parts');
    let what = p.name || p.type, out = { ...(p.name && { name: label(p.name, 'A name') }), type: p.type }, has = (key, fn) => { if (p[key] !== undefined && p[key] !== null) out[key] = fn(p[key]); };
    if (p.type === 'box') out.size = numbers(p.size, 3, `The size of ${what}`, 0.1);
    if (p.type === 'turned') out.outline = points(p.outline, 2, 2, `The outline of ${what}`), ok(out.outline.every(q => q[0] >= 0), `The outline of ${what}`);
    if (p.type === 'cut') out.outline = points(p.outline, 2, 3, `The outline of ${what}`), out.thick = number(p.thick, `The thickness of ${what}`, 0.1);
    if (p.type === 'tube') out.path = points(p.path, 3, 2, `The path of ${what}`), out.radius = number(p.radius, `The radius of ${what}`, 0.1), has('bend', n => number(n, `The bend of ${what}`, 0)), p.closed && (out.closed = true);
    if (p.type === 'beam') out.from = numbers(p.from, 3, `The start of ${what}`), out.to = numbers(p.to, 3, `The end of ${what}`), out.size = numbers(p.size, 2, `The size of ${what}`, 0.1);
    if (p.type === 'skin') {
      ok(Array.isArray(p.sections) && p.sections.length >= 2 && p.sections.every(s => s?.length === p.sections[0]?.length), `The sections of ${what}`);
      out.sections = p.sections.map(s => points(s, 3, 3, `The sections of ${what}`));
      if (Number(p.open)) out.open = 1;
      has('crease', n => number(n, `The crease of ${what}`, 0, 180));
      has('faces', f => { ok(typeof f === 'object', `The faces of ${what}`); return Object.fromEntries(Object.entries(f).filter(([k, v]) => /^(\d+\.\d+|start|end)$/.test(k) && v).map(([k, v]) => [k, label(v, 'A swatch')])); });
    }
    if (['turned', 'tube'].includes(p.type)) has('sides', n => { ok(Number.isInteger(n) && n >= 3, `The sides of ${what}`); return n; });
    if (['turned', 'cut'].includes(p.type)) has('axis', a => { ok(a in AXES, `The axis of ${what}`); return a; });
    if (['box', 'beam'].includes(p.type)) has('bevel', n => number(n, `The bevel of ${what}`, 0)), has('faces', f => { ok(typeof f === 'object', `The faces of ${what}`); return Object.fromEntries(Object.entries(f).filter(([k, v]) => /^[xyz][+-]$/.test(k) && v).map(([k, v]) => [k, label(v, 'A swatch')])); });
    if (p.type === 'cut') has('faces', f => { ok(typeof f === 'object', `The faces of ${what}`); return Object.fromEntries(Object.entries(f).filter(([k, v]) => /^(start|end|edge)$/.test(k) && v).map(([k, v]) => [k, label(v, 'A swatch')])); });
    if (['turned', 'tube'].includes(p.type) && p.faces) { let some = ['around', 'start', 'end'].filter(k => p.faces[k]); if (some.length) out.faces = Object.fromEntries(some.map(k => [k, label(p.faces[k], 'A swatch')])); }
    if (['card', 'arc'].includes(p.type) && p.faces?.cutout) out.faces = { cutout: label(p.faces.cutout, 'A swatch') };
    if (['box', 'beam', 'cut', 'skin', 'card', 'arc', 'turned', 'tube'].includes(p.type)) has('on', f => { ok(typeof f === 'object', `The painted sides of ${what}`); return Object.fromEntries(Object.entries(f).filter(([k]) => out.faces?.[k] || isPainting(p.swatch)).map(([k, v]) => [k, numbers(v, 4, `The painted sides of ${what}`)])); });
    if (p.type === 'card') {
      out.size = numbers(p.size, 2, `The size of ${what}`, 0.1);
      has('count', n => { ok(Number.isInteger(n) && n >= 1, `The number of ${what}`); return n; }), has('sway', n => number(n, `The swaying of ${what}`, 0, 30));
      if (Number(p.lying)) out.lying = 1; else if (Number(p.hang)) out.hang = 1;
    }
    if (p.type === 'arc') out.radius = number(p.radius, `The radius of ${what}`, 0.1), out.wide = number(p.wide, `How wide ${what} is`, 0.1), has('rise', n => number(n, `How much ${what} rises`)), has('from', n => number(n, `Where ${what} begins`, -720, 720)), has('to', n => number(n, `Where ${what} ends`, -720, 720));
    if (['card', 'arc'].includes(p.type) && Number(p.add)) out.add = 1;
    if (['turned', 'tube'].includes(p.type)) has('uneven', n => number(n, `How uneven ${what} is`, 0, 1));
    if (p.type === 'tube') has('taper', n => number(n, `The taper of ${what}`, 0, 3));
    if (p.type === 'glow') {
      out.radius = number(p.radius, `The radius of ${what}`, 0.5, 1000);
      ok(p.color === undefined || /^#[\da-f]{6}$/i.test(p.color), `The color of ${what}`);
      if (p.color) out.color = p.color;
      has('height', n => number(n, `The height of ${what}`, 0.5, 1000));
      for (let key of ['strength', 'flicker', 'lying', 'beam', 'flames', 'smoke']) has(key, n => number(n, `The ${key} of ${what}`, 0, 1));
    }
    has('blink', v => { ok(Array.isArray(v) && v.length === 3, `The blinking of ${what}`); return [number(v[0], `The blinking of ${what}`, 0.1, 600), ...v.slice(1).map(n => number(n, `The blinking of ${what}`, 0, 1))]; });
    if (p.when) out.when = label(p.when, `The state of ${what}`);
    if (p.when && Number(p.alone) && !deep) out.alone = 1;
    if (p.if) { let only = cleanIf(p.if, what, { ok, label }); if (only) out.if = only; }
    if (p.bone) ok(p.type === 'group' && Object.hasOwn(BONES, p.bone), `Which part of the body ${what} is`), (out.bone = p.bone);
    if (p.slot) out.slot = label(p.slot, `The slot of ${what}`);
    if (p.slot && p.item) out.item = label(p.item, `What ${what} belongs to`);
    if (p.only) out.only = ok(['left', 'right'].includes(p.only), `The side of ${what}`) || p.only;
    has('at', v => numbers(v, 3, `The place of ${what}`));
    has('rotate', v => numbers(v, 3, `The turn of ${what}`, -360, 360));
    if (p.type === 'model') {
      ok(isModelName(p.model), `The model in ${what}`), (out.model = p.model);
      has('size', n => number(n, `The size of ${what}`, 0.02, 50)), p.state && (out.state = label(p.state, `The state of ${what}`));
      has('values', cleanValues), out.values || delete out.values;
      out.parts = insideOf(out.model, out.state, out.values);
    }
    if (!['group', 'glow', 'model'].includes(p.type)) has('swatch', s => label(s, 'A swatch')), has('tint', s => { ok(isColor(s), `The color of ${what}`); return s.toLowerCase(); }), has('bright', n => number(n, `The brightness of ${what}`, 0, 2)), has('scale', n => number(n, `The swatch of ${what}`, 0.1, 60)), has('shift', v => numbers(v, 2, `The swatch of ${what}`)), has('quarter', n => { ok([0, 1, 2, 3].includes(n), `The swatch of ${what}`); return n; });
    has('repeat', list => {
      ok(Array.isArray(list), `The copies of ${what}`);
      let some = n => { ok(Number.isInteger(n) && n >= 1, `The copies of ${what}`); return n; };
      return list.map(r => {
        if (r?.row) return ok(Array.isArray(r.row), `The copies of ${what}`), { row: [some(r.row[0]), numbers(r.row[1], 3, `The copies of ${what}`)] };
        if (r?.scatter) {
          let its = `The scattered copies of ${what}`, set = {};
          ok(Number.isInteger(r.scatter) && r.scatter >= 1, its);
          for (let [key, least, most] of [['turn', 0, 360], ['tilt', 0, 180], ['lean', 0, 1], ['apart', 0, 1000], ['seed', 0, 1e9]]) if (r[key] !== undefined) set[key] = number(r[key], its, least, most);
          if (r.ball) set.ball = ok([1, 2].includes(r.ball), its) || r.ball;
          return { scatter: r.scatter, size: numbers(r.size, 3, its, 0), ...(r.scale && { scale: numbers(r.scale, 2, its, 0.05, 20) }), ...set };
        }
        if (r?.ring) return { ring: some(r.ring), ...(r.radius && { radius: number(r.radius, `The copies of ${what}`) }) };
        ok(['x', 'y', 'z'].includes(r?.mirror), `The copies of ${what}`);
        return { mirror: r.mirror };
      });
    });
    if (p.joint) {
      let j = p.joint, its = `The joint of ${what}`, set = (key, fn) => { if (j[key] !== undefined && j[key] !== null) out.joint[key] = fn(j[key]); };
      ok(p.type === 'group' && moves && !p.repeat?.length && !p.rotate?.some(Boolean), `${its}, which has to be on a group that isn't turned or repeated, in the model itself or another one with a joint,`);
      out.joint = { name: label(j.name, its), axis: ok(j.axis === undefined || j.axis in AXES, its) || j.axis || 'z' };
      ok(out.joint.name, its);
      if (Number(j.slide)) out.joint.slide = 1;
      else if (Number(j.stretch)) out.joint.stretch = 1;
      set('range', v => { let list = numbers(v, 2, its); ok(list[0] <= list[1], its); return list; });
      set('speed', n => number(n, its, 0, 5000)), set('every', n => number(n, its, 0.5, 600));
      if (j.idle) out.joint.idle = ok(['spin', 'sweep'].includes(j.idle), its) || j.idle;
      if (j.aim) out.joint.aim = ok(['turn', 'tilt'].includes(j.aim), its) || j.aim;
      if (Number(j.fires)) out.joint.fires = 1;
    }
    for (let key of ['hidden', 'locked']) if (p[key] === true) out[key] = true;
    if (p.type === 'group') ok(Array.isArray(p.parts), `The parts of ${what}`), out.parts = p.parts.map(q => part(q, deep + 1, !!p.joint));
    return out;
  };
  ok(x && typeof x === 'object' && Array.isArray(x.parts), 'This model');
  let out = { name: label(x.name || 'Model', 'Its name'), size: numbers(x.size, 3, 'Its size', 1), ...(x.outline !== undefined && { outline: number(x.outline, 'Its outline', 0, 4) }), ...(x.light !== undefined && { light: number(x.light, 'Its light', 0.2, 3) }), ...(x.soft && { soft: number(x.soft, 'Its soft light', 0, 1) }), ...(Number(x.cutaway) && { cutaway: 1 }), ...(Number(x.ownSteps) && { ownSteps: 1 }), ...(x.solid !== undefined && x.solid !== null && { solid: number(x.solid, 'How much it blocks', 0, 1000) }), parts: x.parts.map(p => part(p, 0)) };
  if (x.variables?.length) { let { parts, ...rest } = out; out = { ...rest, variables: cleanVariables(x.variables, { ok, label }), parts }; }
  let body = cleanBody(x, { ok, number, numbers, label });
  if (Object.keys(body).length) { let { parts, ...rest } = out; out = { ...rest, ...body, parts }; }
  if (x.animations !== undefined && x.animations !== null) {
    ok(Array.isArray(x.animations), 'Its animations');
    let names = new Set(), chosen = false, list = x.animations.map(a => {
      let name = label(a?.name, "An animation's name");
      ok(name && !names.has(name), `Its animations, which all need a name of their own: ${name || 'one has none'}. That`);
      names.add(name);
      ok(Array.isArray(a.states), `The states of ${name}`);
      let footsteps = a.states.map((_, i) => cleanStep(a.footsteps?.[i])), effects = a.states.map((_, i) => cleanEffect(a.effects?.[i])), holds = a.states.map((_, i) => Math.round(number(Number(a.holds?.[i] || 0), `How long the frames of ${name} are held`, 0, 10000)));
      return { name, states: a.states.map(s => label(s, `The states of ${name}`)), fps: number(a.fps ?? 6, `How fast ${name} is`, 0.1, 12), ...(holds.some(Boolean) && { holds }), ...(footsteps.some(Boolean) && { footsteps }), ...(effects.some(Boolean) && { effects }), ...(a.gallery && !chosen && (chosen = true) && { gallery: 1 }) };
    });
    if (list.length) { let { parts, ...rest } = out; out = { ...rest, animations: list, parts }; }
  }
  return out;
}
