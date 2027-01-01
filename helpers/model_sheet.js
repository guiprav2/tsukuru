// Painting a model's sides on one sheet: every side that shows is laid out flat on it, in a color of its own, for an image generator or a
// person to paint over. What comes back goes onto exactly those sides, with `on` in the parts (helpers/model.js). Nothing here needs a page.
import { frameOf, inState, isPainting, piecesOf, shapeOf, statesOf } from './model.js';
import { atRest, isPerson, isWorn } from './mannequin.js';
import { partAt, rowsOf, whenOf } from './model_edit.js';

export let SHEET = { w: 1536, h: 1152, gap: 40, back: '#ff00ff' };
let COLORS = ['#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#42d4f4', '#bfef45', '#9a6324', '#469990', '#dcbeff', '#fffac8', '#800000', '#aaffc3', '#808000', '#000075', '#a9a9a9', '#fabed4', '#ffd8b1', '#2f4f4f', '#b0c4de', '#6b8e23', '#cd5c5c', '#5f9ea0', '#f0e68c'];
let SIDES = { 'y+': 'front', 'y-': 'back', 'x+': 'right side', 'x-': 'left side', 'z+': 'top', 'z-': 'underside', start: 'one end', end: 'other end', edge: 'all around its edge, unrolled', around: 'all around it, unrolled', cutout: 'cutout' };
let sub = (a, b) => a.map((n, i) => n - b[i]), cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x], dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0);

// Whether a place is inside something solid: a line from there goes through its skin an odd number of times
let WAY = [0.5377, 0.2713, 0.7983];
function isInside(p, { triangles, low, high }) {
  if (p.some((n, i) => n < low[i] || n > high[i])) return false;
  let odd = false;
  for (let [a, b, c] of triangles) {
    let e = sub(b, a), f = sub(c, a), h = cross(WAY, f), k = dot(e, h);
    if (Math.abs(k) < 1e-9) continue;
    let s = sub(p, a), u = dot(s, h) / k, q = cross(s, e), v = dot(WAY, q) / k;
    if (u >= 0 && v >= 0 && u + v <= 1 && dot(f, q) / k > 1e-6) odd = !odd;
  }
  return odd;
}

// The sides to paint: [{ name, swatch, w, h, uses: [{ path, face }], shape: triangles from 0 to 1 }]. Sides that are the same in size, shape and
// swatch share one, and those that nobody can see are left out. leastShown: the share of it that has to show.
export function sidesOf(model, { leastShown = 0.2, least = 2.5 } = {}) {
  let nameOf = path => [...path.keys()].map(i => partAt(model, path.slice(0, i + 1))).map(p => p.name || (p.type === 'card' ? 'cutout' : p.type)).join(' > ');
  let out = new Map(), barely = [], person = isPerson(model), states = person ? [] : statesOf(model), leaves = rowsOf(model.parts, () => true).filter(r => ['box', 'beam', 'cut', 'card', 'turned', 'tube'].includes(r.part.type) && !r.part.hidden && !r.part.add && (!person || isWorn(model, r.path))); // of someone with a body, only what they wear now
  let solid = new Map((states.length ? states : ['']).map(s => [s, (s ? inState(model, s) : atRest(model)).parts.flatMap(piecesOf).filter(p => !['card', 'glow'].includes(p.part.type) && !p.part.open).map(p => { let triangles = p.triangles.map(t => t.map(v => v.at)), all = triangles.flat(), ends = f => [0, 1, 2].map(i => all.reduce((n, q) => f(n, q[i]), all[0]?.[i] ?? 0)); return { triangles, low: ends(Math.min), high: ends(Math.max) }; })]));
  for (let { part, path } of leaves) {
    if (part.type === 'card') { // all with the same name and shape look the same
      let [w, h] = part.size, key = JSON.stringify(['cutout', part.name, part.swatch, w, h]), use = { path, face: 'cutout', side: SIDES.cutout };
      if (out.has(key)) out.get(key).uses.push(use); else out.set(key, { name: nameOf(path), swatch: isPainting(part.swatch) ? '' : part.swatch, w, h, uses: [use], cutout: true, hang: !!part.hang, shape: [[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]] });
      continue;
    }
    let { place, way } = frameOf(model, path), when = whenOf(model, path), faces = new Map();
    for (let t of shapeOf({ ...part, on: { around: 1 } })) if (t[0].side) faces.has(t[0].side) ? faces.get(t[0].side).push(t) : faces.set(t[0].side, [t]);
    for (let [face, list] of faces) {
      let spots = list.flat().map(v => v.spot), [x0, y0, x1, y1] = [0, 1].map(i => Math.min(...spots.map(s => s[i]))).concat([0, 1].map(i => Math.max(...spots.map(s => s[i])))), w = x1 - x0, h = y1 - y0;
      if (face === 'around') h = part.type === 'tube' && h > w * 1.8 ? w * 3 : Math.min(h, w * 4.5), list = list.filter((_, i) => i % Math.ceil(list.length / 40) === 0); // some of them tell whether it shows
      if (Math.min(w, h) <= least) continue;
      let all = 0, shown = 0;
      for (let t of list) {
        let at = t.map(v => place(v.at)), out = way(t[0].normal), area = Math.hypot(...cross(sub(at[1], at[0]), sub(at[2], at[0]))) / 2, n = 6, free = 0, count = 0;
        for (let i = 0; i < n; i++) for (let j = 0; i + j < n; j++) {
          let [u, v] = [(i + 0.33) / n, (j + 0.33) / n], p = at[0].map((a, k) => a + u * (at[1][k] - a) + v * (at[2][k] - a) + out[k] * 0.4);
          count++;
          if (p[2] < (out[2] < -0.9 ? 20 : 0)) continue; // under the floor, or facing it from close by
          if ([...solid].some(([s, pieces]) => (!when || !s || when === s) && !pieces.some(piece => isInside(p, piece)))) free++;
        }
        all += area, shown += (area * free) / count;
      }
      if (!shown) continue;
      let shape = /^[xyz][+-]$/.test(face) && part.type !== 'cut' ? [[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]] : list.map(t => t.map(v => [(v.spot[0] - x0) / w, (v.spot[1] - y0) / h])), swatch = part.swatch || '', key = JSON.stringify([swatch, Math.round(w * 2), Math.round(h * 2), face === 'edge', face === 'edge' || /^[xyz]/.test(face) ? '' : shape.flat(2).map(n => Math.round(n * 50))]); // boxes are all rectangles, however wide their bevels are
      let name = nameOf(path);
      if (face === 'around') { // all with the same name share one, whatever their sizes
        shape = [[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]], key = JSON.stringify(['around', swatch, ...(part.name ? [part.name] : [Math.round(w * 2), Math.round(h * 2)])]);
        if (out.has(key) && out.get(key).w < w) Object.assign(out.get(key), { w, h });
      }
      if (shown / all < leastShown) { barely.push([key, { path, face, side: '' }]); continue; }
      if (out.has(key)) out.get(key).uses.push({ path, face, side: SIDES[{ start: `${part.axis || 'z'}-`, end: `${part.axis || 'z'}+` }[face] || face] }); else out.set(key, { name, swatch, w, h, uses: [{ path, face, side: SIDES[{ start: `${part.axis || 'z'}-`, end: `${part.axis || 'z'}+` }[face] || face] }], shape });
    }
  }
  for (let [key, use] of barely) out.get(key)?.uses.push(use); // those that hardly show get no area of their own, but one that's there anyway
  return [...out.values()].map(s => { let sides = [...new Set(Object.values(SIDES))].filter(x => s.uses.some(u => u.side === x)); return { ...s, name: `${s.name}: ${sides.join(' and ')}` }; });
}

// Puts them on a sheet, as large as they fit: the same with { at: [x, y, w, h] in px of the sheet, color }. All have the same scale, but
// cutouts get larger if there's room left, since they're mostly seen from close by.
export function layOut(sides, { w: W, h: H, gap } = SHEET) {
  let orders = [(a, b) => b.h - a.h || b.w - a.w, (a, b) => b.w * b.h - a.w * a.h, (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h), (a, b) => b.w - a.w || b.h - a.h].map(by => [...sides].sort(by));
  let rules = [(x, y, right, below) => Math.min(right, below), (x, y) => y * 1e4 + x, (x, y, right, below, a, b) => a * b]; // the free place with the least of this is taken
  let put = ([list, rule], k, more = 1) => {
    let free = [[gap, gap, W - gap, H - gap]], out = []; // all the largest places that are left, over one another: [x, y, w, h], each with a gap after it
    for (let s of list) {
      let by = s.cutout ? k * more : k, [w, h] = [s.w * by + gap, s.h * by + gap], best = null;
      for (let [x, y, a, b] of free) if (w <= a && h <= b) { let least = rule(x, y, a - w, b - h, a, b); if (!best || least < best.least) best = { x, y, least }; }
      if (!best) return null;
      let { x, y } = best;
      out.push({ ...s, at: [x, y, w - gap, h - gap].map(Math.round) });
      let left = free.flatMap(r => { let [p, q, a, b] = r; return x >= p + a || x + w <= p || y >= q + b || y + h <= q ? [r] : [[p, q, x - p, b], [x + w, q, p + a - x - w, b], [p, q, a, y - q], [p, y + h, a, q + b - y - h]].filter(n => n[2] > gap && n[3] > gap); });
      free = left.filter((r, i) => !left.some((o, j) => i !== j && r[0] >= o[0] && r[1] >= o[1] && r[0] + r[2] <= o[0] + o[2] && r[1] + r[3] <= o[1] + o[3] && (j < i || r.some((n, m) => n !== o[m]))));
    }
    return out;
  };
  // A bit larger may fit when a bit smaller doesn't, so all sizes are tried, from the largest that there could be room for
  let ways = orders.flatMap(list => rules.map(rule => [list, rule])), best = null, k = Math.min(200, Math.sqrt((W * H) / Math.max(1e-6, sides.reduce((n, s) => n + s.w * s.h, 0))));
  for (let i = 0; !best && i < 400; i++, k *= 0.985) for (let way of ways) if ((best = put(way, k))) { for (let more = 3; more > 1; more -= 0.1) { let larger = put(way, k, more); if (larger) { best = larger; break; } } break; }
  return (best || []).map((s, i) => ({ ...s, color: COLORS[i] || `hsl(${(i * 47) % 280} ${50 + (i % 3) * 20}% ${35 + (i % 4) * 12}%)` }));
}

export function drawSheet(ctx, sides, { w, h, back } = SHEET) {
  ctx.fillStyle = back, ctx.fillRect(0, 0, w, h);
  for (let { at: [x, y, a, b], shape, color } of sides) {
    ctx.fillStyle = ctx.strokeStyle = color, ctx.lineWidth = 1, ctx.beginPath();
    for (let t of shape) t.forEach(([u, v], i) => ctx[i ? 'lineTo' : 'moveTo'](x + u * a, y + v * b)), ctx.closePath();
    ctx.fill(), ctx.stroke();
  }
}

let where = ([x, y, w, h], { w: W, h: H }) => { let [a, b] = [Math.floor(((x + w / 2) / W) * 3), Math.floor(((y + h / 2) / H) * 3)]; return `${['top', 'middle', 'bottom'][b]} ${['left', 'center', 'right'][a]}`; };
export let sheetPrompt = (model, sides, looks = '') => `The FIRST image is a color-coded texture sheet for a 3D model in a game: "${model.name}". It has ${sides.length} flat areas on a magenta background. Each is one side of the object, seen exactly straight on, as if the object had been taken apart and laid out flat. The SECOND image only shows the finished shape, so that you understand what goes where: don't paint that view.

Paint each colored area as the surface that's listed for it. ALIGNMENT IS THE MOST IMPORTANT RULE: every area keeps exactly its position, size, proportions and outline, and is painted all the way to its edges. The background stays flat, solid magenta (${SHEET.back}). Add no other areas, and leave none out.

THE AREAS, all ${sides.length} of them:
${sides.map(s => `- ${s.color}, ${where(s.at, SHEET)}, ${Math.round(s.at[2])} x ${Math.round(s.at[3])} px: ${s.cutout ? `CUTOUT of ${s.name.replace(/: cutout$/, '')}, ${s.hang ? 'hanging from the middle of the top edge' : 'growing from the middle of the bottom edge'}` : s.name}. Material: ${s.swatch || 'as fits'}.`).join('\n')}
${sides.some(s => s.cutout) ? `
CUTOUTS: in those areas, the colored rectangle is only the space that there is. Paint just the thing itself in it, whole, as large as fits, reaching to near all four edges. All of the rectangle that's around it and between its parts becomes the same flat, solid magenta as the background, with crisp edges: no glow, no shadow, no soft blur into the magenta.
` : ''}${sides.some(s => s.uses.some(u => u.face === 'around')) ? `
UNROLLED: those areas are the skin of something round, such as a trunk or a pillar, unrolled to be flat. The bottom edge is where it begins, mostly at the ground. The grain, and all that grows on it, runs along its length, from the bottom to the top. Paint it evenly over the whole width: no darker sides, no rounded look.
` : ''}
LIGHT: flat and even everywhere, as in a texture map. No shadows cast from one area to another, no highlights from one direction, no perspective, no depth beyond the material's own seams and grooves. The game adds light.

STYLE: ${looks || 'detailed, hand-painted game textures with clear shapes, rich but natural colors, and crisp edges.'} Areas of the same material match each other in color and scale. No text, no numbers, no grid lines, and none of the flat map colors left over.`;

let isBack = (p, i) => p[i] > 130 && p[i + 2] > 130 && p[i + 1] < Math.min(p[i], p[i + 2]) * 0.6 && Math.abs(p[i] - p[i + 2]) < 90;
// Where the areas really are in a painting of the sheet, since painters move them a little: { at: [x, y, w, h], found }. pixels: RGBA, as large as the sheet
export function findAreas(pixels, sides, { w: W, h: H, gap } = SHEET) {
  let paintedShare = (x0, y0, x1, y1) => { let n = 0, all = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) all++, (n += !isBack(pixels, (y * W + x) * 4)); return n / Math.max(1, all); };
  return sides.map(({ at: [x, y, w, h], shape, cutout }) => {
    if (cutout) return { at: [x, y, w, h], found: true }; // whatever is in there, at its place
    // Arches and such are narrow at their ends, so a line counts with half of what the shape itself has at that end
    let inShape = (u, v) => shape.some(([a, b, c]) => { let k = (p, q) => (q[0] - p[0]) * (v - p[1]) - (q[1] - p[1]) * (u - p[0]), n = [k(a, b), k(b, c), k(c, a)]; return n.every(x => x >= -1e-9) || n.every(x => x <= 1e-9); });
    let share = at => Array.from({ length: 50 }, (_, i) => +inShape(...at((i + 0.5) / 50))).reduce((n, x) => n + x, 0) / 50, needs = { l: share(t => [0.01, t]), r: share(t => [0.99, t]), t: share(t => [t, 0.01]), b: share(t => [t, 0.99]) };
    let reach = Math.floor(gap / 2) - 1, column = need => X => X >= 0 && X < W && paintedShare(X, y, X + 1, y + h) > need * 0.5, row = need => Y => Y >= 0 && Y < H && paintedShare(x, Y, x + w, Y + 1) > need * 0.5;
    let edge = (from, way, is) => { // the outermost line that's painted, around where it should be
      if (is(from)) { let n = 0; while (n < reach && is(from + way * (n + 1))) n++; return n < reach ? from + way * n : null; }
      for (let n = 1; n <= reach; n++) if (is(from - way * n)) return from - way * n;
      return null;
    };
    let [l, r, t, b] = [edge(x, -1, column(needs.l)), edge(x + w - 1, 1, column(needs.r)), edge(y, -1, row(needs.t)), edge(y + h - 1, 1, row(needs.b))], found = ![l, r, t, b].includes(null);
    return { at: [l ?? x, t ?? y, (r ?? x + w - 1) - (l ?? x) + 1, (b ?? y + h - 1) - (t ?? y) + 1], found };
  });
}

// Lets the areas run out over the background, in place, so that no magenta shows along the model's edges. edge: how many px at their rims are taken too, where colors mix
// cutouts: [x, y, w, h] of the areas where the background gets see-through
export function bleed(pixels, { w: W, h: H } = SHEET, edge = 2, cutouts = []) {
  let there = new Uint8Array(W * H).fill(1), last = [];
  for (let i = 0; i < W * H; i++) if (isBack(pixels, i * 4)) there[i] = 0, last.push(i);
  let bare = there.slice();
  let around = i => { let x = i % W; return [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W].filter(j => j >= 0 && j < W * H); };
  for (let n = 0; n < edge; n++) { let next = []; for (let i of last) for (let j of around(i)) if (there[j]) there[j] = 0, next.push(j); last = next; }
  let queue = [];
  for (let i = 0; i < W * H; i++) if (there[i] && around(i).some(j => !there[j])) queue.push(i);
  for (let at = 0; at < queue.length; at++) for (let j of around(queue[at])) if (!there[j]) { there[j] = 1; for (let k = 0; k < 3; k++) pixels[j * 4 + k] = pixels[queue[at] * 4 + k]; pixels[j * 4 + 3] = 255; queue.push(j); }
  let rim = 16; // around them too, or it shows as a line along their edges
  for (let [x, y, w, h] of cutouts) for (let j = Math.max(0, y - rim); j < Math.min(H, y + h + rim); j++) for (let i = Math.max(0, x - rim); i < Math.min(W, x + w + rim); i++) if (!bare[j * W + i]) pixels[(j * W + i) * 4 + 3] = 0;
  return pixels;
}

// A model's areas on one painting: [{ at: [x, y, w, h] in shares of it, uses }], those that share one together
export function areasOf(model, painting) {
  let out = new Map();
  for (let { part, path } of rowsOf(model.parts, () => true)) for (let [face, at] of Object.entries(part.on || {})) if (part.faces?.[face] === painting) { let key = at.join(); if (!out.has(key)) out.set(key, { at, uses: [], name: `${part.name || part.type}, ${SIDES[face] || face}` }); out.get(key).uses.push({ path, face }); }
  return [...out.values()];
}
// A name for a new sheet that takes no painting away from what isn't on it, such as clothes that aren't worn now
export function freeSheet(model, name) {
  if (!isPerson(model)) return name;
  let kept = new Set(rowsOf(model.parts, () => true).filter(r => !isWorn(model, r.path)).flatMap(({ part }) => Object.values(part.faces || {})));
  for (let i = 1; ; i++) { let next = i < 2 ? name : `${name.slice(0, 56)}_${i}`; if (!kept.has(next)) return next; }
}
export let sheetsOf = model => [...new Set(rowsOf(model.parts, () => true).filter(r => !isPerson(model) || isWorn(model, r.path)).flatMap(({ part }) => Object.keys(part.on || {}).map(f => part.faces?.[f]).filter(isPainting)))];
