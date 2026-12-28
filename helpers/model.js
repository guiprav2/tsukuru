// 3D models for things in isometric rooms, as plain data: { name, size: [w, d, h], parts: [...] }, in px. 0, 0, 0 is the middle
// of the floor under the model, with x and y as on the room's floor, and z up. Shapes are true here: a ball is as high as
// it's wide. A room's heights are of its picture, which are RISE times those.
//
// Every part has a type, `at` ([x, y, z], where its own 0, 0, 0 is) and a `swatch`, and may have:
//   rotate: [x, y, z]  degrees around `at`
//   repeat: [{ row: [n, [x, y, z]] }, { ring: n, radius? }, { mirror: 'x' }, ...]  copies, each one of all before it.
//     Rows start where the part is, and rings go around that. Mirrors come last, across the middle of what the part is in.
//   scale: how big the swatch is on it, 1 if not given. shift: [x, y], where it starts. quarter: 1 to 3, how it's turned
//   when: 'On', the only state in which it's there. A room's rectangle says which one it's in, by the names of its own states.
//     With alone: 1, all else in the model is gone in that state, as with wreckage. That's for parts of the model itself, not in groups.
//     A model whose states are all like that is 'Intact' otherwise. DESTROYED is what things that can be blown up call that state.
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
//   cut: outline [[x, y], ...], thick, axis (z). A flat shape with thickness.
//   beam: from, to, size [w, h], bevel
//   skin: sections [[[x, y, z], ...], ...], one after the other, each with as many points, in the same order around. A smooth skin over them, closed
//     at both ends, as for hulls and wings. crease: edges sharper than that many degrees stay sharp (35). faces can paint every piece
//     on its own: '2.5' is the one from section 2 to 3 and from point 5 to 6, both from 0, and 'start' and 'end' are the ends.
//   group: parts
//   glow: light in the air, without a shape: radius, height (as radius if not given), color '#rrggbb', strength and flicker (0 to 1),
//     lying: 1 if it lies on what's under it. It only lightens, and has no swatch. In flight zones, it can also burn:
//     flames and smoke (0 to 1) pour out of it, as wide as its radius. With strength 0, there's no light, such as for smoke alone.
// A model can also have `outline`, how thick the dark lines around parts are (1.1), `light`, how bright it is (1),
// `soft`: 0 to 1, how much light reaches its dark sides, for clean and cozy places (0), and
// `cutaway`: 1, for walls that only show while their front, the y+ side, faces the viewer, as in a dollhouse.
// Parts are never changed in place: what's been worked out for one is kept by the object.
export let RISE = Math.sqrt(3 / 2);
export let TYPES = ['box', 'turned', 'tube', 'cut', 'beam', 'skin', 'glow', 'group'];
export let isModelName = x => typeof x === 'string' && /^[\w-]{1,60}$/.test(x);
export let STRIDE = 13; // numbers per corner: place 3, normal 3, outward 3 (for outlines), on the swatch 2, swatch, shine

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

function box({ size: [w, d, h], bevel = 0 }) {
  let half = [w / 2, d / 2, h / 2], b = Math.min(bevel, ...half.map(n => n * 0.49)), out = [], move = p => [p[0], p[1], p[2] + h / 2];
  for (let i of [0, 1, 2]) for (let s of [-1, 1]) {
    let [j, k] = [(i + 1) % 3, (i + 2) % 3], n = [0, 0, 0]; n[i] = s;
    // Upright on the sides, and not mirrored, so that screens can be read. 0, 0 is each side's middle.
    let uv = p => (i === 2 ? [p[0], p[1]] : [i === 0 ? -s * p[1] : s * p[0], -p[2]]);
    let point = (u, v) => { let p = [0, 0, 0]; p[i] = s * half[i]; p[j] = u * (half[j] - b); p[k] = v * (half[k] - b); return p; };
    for (let t of quad(...flat([point(-1, -1), point(1, -1), point(1, 1), point(-1, 1)], n, uv))) out.push(Object.assign(t, { face: 'xyz'[i] + '-+'[(s + 1) / 2] }));
  }
  if (b) {
    for (let i of [0, 1, 2]) for (let s of [-1, 1]) for (let t of [-1, 1]) {
      let [j, k] = [(i + 1) % 3, (i + 2) % 3], n = [0, 0, 0]; n[j] = s; n[k] = t; n = unit(n);
      let point = (u, onJ) => { let p = [0, 0, 0]; p[i] = u * (half[i] - b); p[j] = s * (half[j] - (onJ ? 0 : b)); p[k] = t * (half[k] - (onJ ? b : 0)); return p; };
      out.push(...quad(...flat([point(-1, true), point(1, true), point(1, false), point(-1, false)], n, p => [p[i], p[j] + p[k]], 1)));
    }
    for (let x of [-1, 1]) for (let y of [-1, 1]) for (let z of [-1, 1]) {
      let s = [x, y, z], point = i => half.map((n, j) => s[j] * (n - (i === j ? 0 : b)));
      out.push(flat([point(0), point(1), point(2)], unit(s), p => [p[0], p[2]], 1));
    }
  }
  return out.map(t => Object.assign(t.map(v => ({ ...v, at: move(v.at) })), { face: t.face }));
}

function turned({ outline, sides = 20, axis = 'z', shine = 0 }) {
  let out = [], to = AXES[axis], widest = Math.max(...outline.map(p => p[0])), along = 0;
  let slopes = outline.slice(1).map(([r, t], i) => unit([t - outline[i][1], outline[i][0] - r])); // each stretch's normal: outward, along
  let soft = (i, j) => (slopes[j] && dot(slopes[i], slopes[j]) > 0.75 ? unit(add(slopes[i], slopes[j])) : slopes[i]);
  outline.slice(1).forEach(([r2, t2], i) => {
    let [r1, t1] = outline[i], long = Math.hypot(r2 - r1, t2 - t1), lid = Math.abs(slopes[i][1]) > 0.8, ends = [soft(i, i - 1), soft(i, i + 1)];
    if (long < 1e-6) return;
    for (let k = 0; k < sides; k++) {
      let corner = (e, m) => {
        let a = (m / sides) * 2 * Math.PI, [r, t] = e ? [r2, t2] : [r1, t1], [cos, sin] = [Math.cos(a), Math.sin(a)], [o, n] = ends[e];
        return { at: to([r * cos, r * sin, t]), normal: to([o * cos, o * sin, n]), uv: lid ? [r * cos, r * sin] : [(m / sides) * 2 * Math.PI * widest, -(along + (e ? long : 0))], shine: shine || (long < 3 && !lid && slopes[i][0] > 0 ? 0.5 : 0) };
      };
      out.push(...quad(corner(0, k), corner(0, k + 1), corner(1, k + 1), corner(1, k)));
    }
    along += long;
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

function tube({ path, radius, bend = radius * 1.5, sides = 12, closed = false }) {
  let line = bent(path, bend, closed), out = [], count = line.length, way = i => {
    let [a, b] = closed ? [line[(i - 1 + count) % count], line[(i + 1) % count]] : [line[Math.max(0, i - 1)], line[Math.min(count - 1, i + 1)]];
    return unit(sub(b, a));
  };
  let side = unit(cross(way(0), Math.abs(way(0)[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), along = 0, rings = [];
  for (let i = 0; i < count + (closed ? 1 : 0); i++) {
    let at = line[i % count], w = way(i % count);
    side = unit(sub(side, times(w, dot(side, w))));
    let up = cross(w, side);
    if (i) along += Math.hypot(...sub(at, line[(i - 1) % count]));
    rings.push({ w, at, corners: Array.from({ length: sides + 1 }, (_, k) => { let a = (k / sides) * 2 * Math.PI, normal = add(times(side, Math.cos(a)), times(up, Math.sin(a))); return { at: add(at, times(normal, radius)), normal, uv: [(k / sides) * 2 * Math.PI * radius, along], shine: 0 }; }) });
  }
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < sides; k++) out.push(...quad(rings[i - 1].corners[k], rings[i - 1].corners[k + 1], rings[i].corners[k + 1], rings[i].corners[k]));
  if (!closed) for (let [ring, s] of [[rings[0], -1], [rings.at(-1), 1]]) for (let k = 0; k < sides; k++) out.push([{ at: ring.at, uv: [0, 0] }, ring.corners[k], ring.corners[k + 1]].map(v => ({ at: v.at, uv: v.uv, normal: times(ring.w, s), shine: 0 })));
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
  for (let s of [-1, 1]) for (let t of fill(outline)) out.push(t.map(i => ({ at: to([...outline[i], (s * thick) / 2]), normal: to([0, 0, s]), uv: outline[i], shine: 0 })));
  outline.forEach((a, i) => {
    let b = outline[(i + 1) % outline.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]), normal = to(times(unit([b[1] - a[1], a[0] - b[0], 0]), way)), from = along;
    if (long < 1e-6) return;
    let corner = (p, u, s) => ({ at: to([...p, (s * thick) / 2]), normal, uv: [from + u, (s * thick) / 2], shine: 0.4 });
    out.push(...quad(corner(a, 0, -1), corner(b, long, -1), corner(b, long, 1), corner(a, 0, 1)));
    along += long;
  });
  return out;
}

function beam({ from, to, size: [w, h], bevel = 0 }) {
  let way = unit(sub(to, from)), side = unit(cross(way, Math.abs(way[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1])), up = cross(side, way), long = Math.hypot(...sub(to, from));
  let on = ([a, b, c]) => add(add(times(side, a), times(way, b)), times(up, c)), middle = times(add(from, to), 0.5);
  return box({ size: [w, long, h], bevel }).map(t => Object.assign(t.map(v => ({ ...v, at: add(middle, on([v.at[0], v.at[1], v.at[2] - h / 2])), normal: on(v.normal) })), { face: t.face }));
}

function skin({ sections, crease = 35 }) {
  let round = sections[0].length, tris = [], last = sections.length - 1;
  for (let i = 0; i < last; i++) for (let k = 0; k < round; k++) {
    let m = (k + 1) % round, [a, b, c, e] = [sections[i][k], sections[i][m], sections[i + 1][m], sections[i + 1][k]];
    // Along the shorter diagonal, which bulges less
    for (let t of Math.hypot(...sub(a, c)) <= Math.hypot(...sub(b, e)) ? [[a, b, c], [a, c, e]] : [[a, b, e], [b, c, e]]) tris.push({ t, face: `${i}.${k}` });
  }
  for (let [i, face] of [[0, 'start'], [last, 'end']]) { let ring = sections[i], middle = times(ring.reduce(add), 1 / round); ring.forEach((p, k) => { let q = ring[(k + 1) % round]; tris.push({ t: i ? [middle, p, q] : [middle, q, p], face }); }); }
  tris = tris.map(x => ({ ...x, normal: cross(sub(x.t[1], x.t[0]), sub(x.t[2], x.t[0])) })).filter(x => Math.hypot(...x.normal) > 1e-6);
  let way = Math.sign(tris.reduce((n, { t: [a, b, c] }) => n + dot(a, cross(b, c)), 0)) || 1, key = p => p.map(n => Math.round(n * 100)).join(), there = new Map(), flat = Math.cos((crease * Math.PI) / 180);
  for (let x of tris) { x.normal = times(x.normal, way), x.out = unit(x.normal); for (let p of x.t) { let k = key(p); if (!there.has(k)) there.set(k, []); there.get(k).push(x); } }
  return tris.map(({ t, face, out }) => {
    let [a, b, c] = out.map(Math.abs), uv = c >= a && c >= b ? p => [p[0], p[1]] : a >= b ? p => [p[1], -p[2]] : p => [p[0], -p[2]];
    return Object.assign(t.map(at => ({ at, normal: unit(there.get(key(at)).filter(x => dot(x.out, out) >= flat).reduce((n, x) => add(n, x.normal), [0, 0, 0])), uv: uv(at), shine: 0 })), { face });
  });
}

// Only a place, which goes through turns and copies like any shape. See glowsOf.
let glow = () => { let v = { at: [0, 0, 0], normal: [0, 0, 1], uv: [0, 0], shine: 0 }; return [[v, v, v]]; };
let SHAPES = { box, turned, tube, cut, beam, skin, glow };
let map = (list, place, way = place) => list.map(({ triangles, ...x }) => ({ ...x, triangles: triangles.map(t => Object.assign(t.map(v => ({ ...v, at: place(v.at), normal: way(v.normal) })), { face: t.face })) }));

// A part's pieces: [{ triangles, part }], one for each thing that gets an outline of its own. part is the one it's a shape of.
let pieces = new WeakMap(), meshes = new WeakMap();
export function piecesOf(part) {
  if (!pieces.has(part)) pieces.set(part, makePieces(part));
  return pieces.get(part);
}

function makePieces(part) {
  let { type, at = [0, 0, 0], rotate, repeat = [], hidden } = part;
  if (hidden) return [];
  let list = type === 'group' ? part.parts.flatMap(piecesOf) : [{ triangles: SHAPES[type](part), part }];
  if (part.stretch) list = map(list, p => p.map((n, i) => n * part.stretch[i]), n => unit(n.map((v, i) => v / part.stretch[i]))); // only from posed
  if (rotate) list = map(list, turn(rotate));
  for (let { row, ring, radius = 0 } of repeat) {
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
  model.parts.forEach(look);
  let alone = new Set(model.parts.filter(p => p.alone).map(p => p.when));
  return out.size && [...out].every(s => alone.has(s)) ? [INTACT, ...out] : [...out];
}
// The model with only what's there in a state: the first one, if none is given. Parts without a state are always there.
let inStates = new WeakMap();
export function inState(model, state = statesOf(model)[0]) {
  let known = inStates.get(model) || inStates.set(model, new Map()).get(model);
  let only = parts => { let left = parts.filter(p => !p.when || p.when === state).map(p => { let inner = p.parts && only(p.parts); return inner === p.parts ? p : { ...p, parts: inner }; }); return left.length === parts.length && left.every((p, i) => p === parts[i]) ? parts : left; };
  if (!known.has(state)) { let parts = only(state && model.parts.some(p => p.alone && p.when === state) ? model.parts.filter(p => p.when === state) : model.parts); known.set(state, parts === model.parts ? model : { ...model, parts }); }
  return known.get(state);
}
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
  let [every, from, to] = blink, share = (t / every) % 1;
  return from <= to ? share >= from && share < to : share >= from || share < to;
}
// Its glows: { at, part }, one for each copy
export let glowsOf = model => model.parts.flatMap(piecesOf).filter(p => p.part.type === 'glow').map(({ triangles, part }) => ({ at: triangles[0][0].at, part }));

// How a mesh stands in a rectangle on a room's floor: in its middle, on what's under it, turned by `facing` quarters and as big as
// fits. Changes the places to the room's, and normals with them.
export function stand(mesh, { size: [w, d] }, rect) {
  let { facing = 0 } = rect, odd = facing % 2, by = Math.min(rect.w / (odd ? d : w), rect.h / (odd ? w : d)), out = new Float32Array(mesh);
  let [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][facing], [x, y, z] = [rect.x + rect.w / 2, rect.y + rect.h / 2, rect.under || rect.bottom || 0];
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
    let out = repeat.reduce((n, r) => n + (r.ring ? r.radius || 0 : 0), 0);
    frame = { place: p => before.place(add(add(by(p), [out, 0, 0]), at)), way: p => before.way(by(p)) };
    parts = inside;
  }
  return { ...frame, parent };
}

function meshOfPart(part, swatches) {
  let known = meshes.get(part);
  if (known?.swatches === swatches) return known.data;
  let out = [];
  for (let { triangles, part: { swatch = '', faces, scale = 1, shift: [right, down] = [0, 0], quarter = 0 } } of piecesOf(part)) {
    let key = p => p.map(n => Math.round(n * 50)).join(), outward = new Map(); // what sides meet at a place point, on average
    for (let t of triangles) for (let v of t) { let k = key(v.at), list = outward.get(k) || outward.set(k, []).get(k); if (!list.some(n => dot(n, v.normal) > 0.999)) list.push(v.normal); }
    for (let whole of triangles) {
      let [a, b, c] = whole, t = whole, face = cross(sub(b.at, a.at), sub(c.at, a.at)), which = Math.max(0, swatches.indexOf(faces?.[whole.face] || swatch));
      if (Math.hypot(...face) < 1e-6) continue;
      if (dot(face, add(add(a.normal, b.normal), c.normal)) < 0) t = [a, c, b];
      for (let v of t) {
        let [x, y] = [v.uv[0] / scale, v.uv[1] / scale], [u, w] = [[x, y], [y, -x], [-x, -y], [-y, x]][quarter];
        out.push(...v.at, ...v.normal, ...unit(outward.get(key(v.at)).reduce(add)), u + right, w + down, which, v.shine);
      }
    }
  }
  let data = new Float32Array(out);
  meshes.set(part, { swatches, data });
  return data;
}

// A model as triangles, for a graphics card: STRIDE numbers per corner, three corners each. swatches: their names in order.
export function meshOf(model, swatches) {
  let list = model.parts.map(p => meshOfPart(p, swatches)), out = new Float32Array(list.reduce((n, x) => n + x.length, 0)), at = 0;
  for (let x of list) out.set(x, at), at += x.length;
  return out;
}

let MOST = { parts: 500, triangles: 60000, points: 200, repeats: 6, copies: 60, size: 2000 };

// A model with only what's right in it. Files can come from anyone, so it throws an error for users if something can't be.
export function cleanModel(x) {
  let ok = (is, what) => { if (!is) throw new Error(`${what} can't be right`); }, count = 0;
  let number = (n, what, least = -MOST.size, most = MOST.size) => { ok(typeof n === 'number' && n >= least && n <= most, what); return Math.round(n * 1000) / 1000; };
  let numbers = (list, n, what, ...limits) => { ok(Array.isArray(list) && list.length === n, what); return list.map(v => number(v, what, ...limits)); };
  let points = (list, n, least, what) => { ok(Array.isArray(list) && list.length >= least && list.length <= MOST.points, what); return list.map(p => numbers(p, n, what)); };
  let label = (s, what) => { ok(typeof s === 'string' && s.length <= 60, what); return s.trim(); };
  let part = (p, deep, moves = true) => {
    ok(p && typeof p === 'object' && TYPES.includes(p.type) && deep < 12 && ++count <= MOST.parts, 'Its parts');
    let what = p.name || p.type, out = { ...(p.name && { name: label(p.name, 'A name') }), type: p.type }, has = (key, fn) => { if (p[key] !== undefined && p[key] !== null) out[key] = fn(p[key]); };
    if (p.type === 'box') out.size = numbers(p.size, 3, `The size of ${what}`, 0.1);
    if (p.type === 'turned') out.outline = points(p.outline, 2, 2, `The outline of ${what}`), ok(out.outline.every(q => q[0] >= 0), `The outline of ${what}`);
    if (p.type === 'cut') out.outline = points(p.outline, 2, 3, `The outline of ${what}`), out.thick = number(p.thick, `The thickness of ${what}`, 0.1);
    if (p.type === 'tube') out.path = points(p.path, 3, 2, `The path of ${what}`), out.radius = number(p.radius, `The radius of ${what}`, 0.1), has('bend', n => number(n, `The bend of ${what}`, 0)), p.closed && (out.closed = true);
    if (p.type === 'beam') out.from = numbers(p.from, 3, `The start of ${what}`), out.to = numbers(p.to, 3, `The end of ${what}`), out.size = numbers(p.size, 2, `The size of ${what}`, 0.1);
    if (p.type === 'skin') {
      ok(Array.isArray(p.sections) && p.sections.length >= 2 && p.sections.length <= 60 && p.sections.every(s => s?.length === p.sections[0]?.length && s.length <= 64), `The sections of ${what}`);
      out.sections = p.sections.map(s => points(s, 3, 3, `The sections of ${what}`));
      has('crease', n => number(n, `The crease of ${what}`, 0, 180));
      has('faces', f => { ok(typeof f === 'object', `The faces of ${what}`); return Object.fromEntries(Object.entries(f).filter(([k, v]) => /^(\d{1,2}\.\d{1,2}|start|end)$/.test(k) && v).map(([k, v]) => [k, label(v, 'A swatch')])); });
    }
    if (['turned', 'tube'].includes(p.type)) has('sides', n => { ok(Number.isInteger(n) && n >= 3 && n <= 64, `The sides of ${what}`); return n; });
    if (['turned', 'cut'].includes(p.type)) has('axis', a => { ok(a in AXES, `The axis of ${what}`); return a; });
    if (['box', 'beam'].includes(p.type)) has('bevel', n => number(n, `The bevel of ${what}`, 0)), has('faces', f => { ok(typeof f === 'object', `The faces of ${what}`); return Object.fromEntries(Object.entries(f).filter(([k, v]) => /^[xyz][+-]$/.test(k) && v).map(([k, v]) => [k, label(v, 'A swatch')])); });
    if (p.type === 'glow') {
      out.radius = number(p.radius, `The radius of ${what}`, 0.5, 500);
      ok(p.color === undefined || /^#[\da-f]{6}$/i.test(p.color), `The color of ${what}`);
      if (p.color) out.color = p.color;
      has('height', n => number(n, `The height of ${what}`, 0.5, 500));
      for (let key of ['strength', 'flicker', 'lying', 'flames', 'smoke']) has(key, n => number(n, `The ${key} of ${what}`, 0, 1));
    }
    has('blink', v => { ok(Array.isArray(v) && v.length === 3, `The blinking of ${what}`); return [number(v[0], `The blinking of ${what}`, 0.1, 600), ...v.slice(1).map(n => number(n, `The blinking of ${what}`, 0, 1))]; });
    if (p.when) out.when = label(p.when, `The state of ${what}`);
    if (p.when && Number(p.alone) && !deep) out.alone = 1;
    has('at', v => numbers(v, 3, `The place of ${what}`));
    has('rotate', v => numbers(v, 3, `The turn of ${what}`, -360, 360));
    if (!['group', 'glow'].includes(p.type)) has('swatch', s => label(s, 'A swatch')), has('scale', n => number(n, `The swatch of ${what}`, 0.1, 20)), has('shift', v => numbers(v, 2, `The swatch of ${what}`)), has('quarter', n => { ok([0, 1, 2, 3].includes(n), `The swatch of ${what}`); return n; });
    has('repeat', list => {
      ok(Array.isArray(list) && list.length <= MOST.repeats, `The copies of ${what}`);
      let some = n => { ok(Number.isInteger(n) && n >= 1 && n <= MOST.copies, `The copies of ${what}`); return n; };
      return list.map(r => {
        if (r?.row) return ok(Array.isArray(r.row), `The copies of ${what}`), { row: [some(r.row[0]), numbers(r.row[1], 3, `The copies of ${what}`)] };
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
  let out = { name: label(x.name || 'Model', 'Its name'), size: numbers(x.size, 3, 'Its size', 1), ...(x.outline !== undefined && { outline: number(x.outline, 'Its outline', 0, 4) }), ...(x.light !== undefined && { light: number(x.light, 'Its light', 0.2, 3) }), ...(x.soft && { soft: number(x.soft, 'Its soft light', 0, 1) }), ...(Number(x.cutaway) && { cutaway: 1 }), parts: x.parts.map(p => part(p, 0)) };
  // Repeats of repeats add up quickly, so this counts before anything is made.
  let sum = p => { let one = p.type === 'group' ? p.parts.reduce((n, q) => n + sum(q), 0) : p.type === 'turned' ? p.outline.length * (p.sides || 20) * 2 : p.type === 'tube' ? p.path.length * (p.sides || 12) * 8 : p.type === 'cut' ? p.outline.length * 4 : p.type === 'skin' ? (p.sections.length + 1) * p.sections[0].length * 2 : 44; return (p.repeat || []).reduce((n, r) => n * (r.row?.[0] || r.ring || 2), one); };
  ok(out.parts.reduce((n, p) => n + sum(p), 0) <= MOST.triangles, 'The number of copies');
  return out;
}
