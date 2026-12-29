// The camera of the 3D view (helpers/space.js), and where places are on the screen through it. It can be anywhere:
//   yaw    degrees around the room. 0 is the usual side, 90 is after one quarter turn (Q)
//   pitch  degrees over the floor. 30 is the usual one, 90 looks straight down, 0 along the floor, and less is from below
//   fov    degrees that it sees from top to bottom. 0 has no perspective, as in the flat picture. With more, it's nearer
//   scale  how big things are at the place that it looks at. In perspective, it gets nearer for that
//   at     [x, y, up], the place that it looks at, in the room's px. The floor's middle, if not given. That place is always at the
//          same spot of the picture, so moving it moves the camera, whatever that follows
// Everything on the page goes by the same px of the room's picture as before, whatever the camera does. Only the canvas gets
// bigger than the picture when it has to: see window.
import { MAX, sizeOf } from './room-format.js';
import { viewOf } from './view.js';

export let USUAL = { yaw: 0, pitch: 30, fov: 0, scale: 1 };
export let LIMITS = { yaw: [0, 360], pitch: [-90, 90], fov: [0, 120], scale: [0.25, 4] };
let HALF = Math.SQRT1_2, RISE = Math.sqrt(1.5); // heights in rooms are that much more than they'd really be (helpers/model.js)
export let DEEP = 1.5 * RISE; // how much nearer something gets, per px toward the viewer: see near in lensOf
let LEAST = 0.02; // of the distance to what it looks at: what's nearer to the camera counts as if it was there

let round = n => Math.round(n * 1000) / 1000;
export let middleOf = room => { let { width, height } = sizeOf(room); return [width / 2, height / 2, 0]; };

// A camera with everything in it and within limits, from what may be anything. at stays away if it's the middle.
export function cleanCamera(camera, room) {
  let out = {}, { at } = camera || {};
  for (let [key, [least, most]] of Object.entries(LIMITS)) {
    let n = Number(camera?.[key] ?? USUAL[key]);
    if (!Number.isFinite(n)) n = USUAL[key];
    out[key] = round(key === 'yaw' ? ((n % 360) + 360) % 360 : Math.min(most, Math.max(least, n)));
  }
  if (out.fov < 1) out.fov = 0;
  if (Array.isArray(at) && at.length === 3 && at.every(n => Number.isFinite(n) && Math.abs(n) <= MAX) && middleOf(room).some((n, i) => n !== at[i])) out.at = at.map(round);
  return out;
}
export let sameCamera = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Whether it's the flat picture's, from one of the four sides
export let isUsual = ({ yaw = 0, pitch = 30, fov = 0, scale = 1, at }) => !at && pitch === 30 && !fov && scale === 1 && Math.abs(yaw / 90 - Math.round(yaw / 90)) < 1e-6;

// view: from viewOf, not turned. Gives
//   project(x, y, up)  [px, py, near, w]: where that is on the picture, how near, and how far from the camera, as a share of the distance
//                      to what it looks at. It's behind the camera if w is under 0
//   place(px, py, up)  back again, for a height: [x, y]
//   sees(rect, facing) whether the front of a wall, a model's y+ side, faces the camera
//   window             { x, y, w, h }, the part of the picture's plane that the canvas has to have
// and what the shaders need. near goes up by 3 for a px toward the viewer on each of x, y and up, from the usual side.
export function lensOf(view, camera = {}, far = view.width + view.height + 2000) {
  let { yaw = 0, pitch = 30, fov = 0, scale = 1 } = camera, { floor } = view, rad = Math.PI / 180, square = Math.abs(yaw / 90 - Math.round(yaw / 90)) < 1e-9;
  let [cos, sin] = square ? [[1, 0], [0, 1], [-1, 0], [0, -1]][((Math.round(yaw / 90) % 4) + 4) % 4] : [Math.cos(yaw * rad), Math.sin(yaw * rad)];
  let up = pitch === 30 ? 0.5 : Math.sin(pitch * rad), flat = Math.abs(pitch) === 90 ? 0 : Math.cos(pitch * rad);
  let at = camera.at || [floor.width / 2, floor.height / 2, 0], mid = view.to(floor.width / 2, floor.height / 2), big = Math.SQRT2 * scale;
  let away = fov ? view.height / 2 / Math.tan((fov * rad) / 2) / big : Infinity, shrink = 1 / (DEEP * away);
  // Depth, as a * near + b, over w: -1 at the nearest that's drawn, and 1 at the farthest
  let nearest = Math.min(far, (1 - LEAST) / shrink), a = -(1 - nearest * shrink + 1 + far * shrink) / (nearest + far), b = -(1 - nearest * shrink) - a * nearest;
  let parts = (x, y, z) => {
    let dx = x - at[0], dy = y - at[1], u = cos * dx - sin * dy, v = sin * dx + cos * dy, h = (u + v) * HALF, high = (z - at[2]) / RISE;
    return [(u - v) * HALF, h * up - high * flat, DEEP * (h * flat + high * up)];
  };
  let project = (x, y, z = 0) => {
    let [right, down, near] = parts(x, y, z), w = 1 - near * shrink, by = big / Math.max(w, LEAST);
    return [mid[0] + right * by, mid[1] + down * by, near, w];
  };
  let place = (px, py, z = 0) => {
    let right = (px - mid[0]) / big, down = (py - mid[1]) / big, high = (z - at[2]) / RISE, slope = up + (down * flat) / away;
    if (Math.abs(slope) < 1e-4) slope = 1e-4;
    let h = (down * (1 - (high * up) / away) + high * flat) / slope, w = 1 - (h * flat + high * up) / away;
    if (w <= 0) return [1e6, 1e6]; // over the horizon
    let u = (h + right * w) * HALF, v = (h - right * w) * HALF;
    return [at[0] + cos * u + sin * v, at[1] - sin * u + cos * v];
  };
  let toward = [(cos + sin) * HALF, (cos - sin) * HALF]; // where the viewer is, over the floor
  let sees = ({ x, y, w, h, spin = 0 }, facing = 0) => {
    let n = [[0, 1], [-1, 0], [0, -1], [1, 0]][facing];
    if (spin) { let a = (spin * Math.PI) / 180, [c, s] = [Math.cos(a), Math.sin(a)]; n = [c * n[0] - s * n[1], s * n[0] + c * n[1]]; }
    if (fov) return (at[0] + toward[0] * flat * away - x - w / 2) * n[0] + (at[1] + toward[1] * flat * away - y - h / 2) * n[1] > 0;
    return toward[0] * n[0] + toward[1] * n[1] > 0.007;
  };
  let window = { x: 0, y: 0, w: view.width, h: view.height };
  if (!isUsual(camera)) {
    let high = view.height - (floor.width + floor.height) / 2, all = Math.hypot(floor.width / 2, floor.height / 2, high / RISE) * big + 16, most = Math.max(1000, view.width / 2, view.height / 2);
    let [cx, cy] = all > most || fov ? mid : project(floor.width / 2, floor.height / 2), r = Math.ceil(Math.min(all * (fov ? 1.3 : 1), most));
    window = { x: Math.round(cx) - r, y: Math.round(cy) - r, w: r * 2, h: r * 2 };
  }
  // How a floor lies on the picture, for CSS. Straight lines stay straight, so four numbers more do for perspective.
  let css = () => {
    let row = (x, y) => { let [right, down, near] = parts(x, y, 0), w = 1 - near * shrink; return [mid[0] * w + right * big, mid[1] * w + down * big, w]; };
    let o = row(0, 0), [x, y] = [row(1, 0), row(0, 1)].map(p => p.map((n, i) => n - o[i]));
    return `matrix3d(${[x[0], x[1], 0, x[2], y[0], y[1], 0, y[2], 0, 0, 1, 0, o[0], o[1], 0, o[2]].map(n => +n.toFixed(9))})`;
  };
  return { camera, cos, sin, up, flat, at, mid, big, scale, shrink, a, b, far, project, place, sees, window, css };
}

// What viewOf gives, but as this camera sees it. turned and plain are the nearest of the four sides, for what only goes by that.
export function viewThrough(room, camera) {
  let turn = Math.round(camera.yaw / 90) % 4, near = viewOf(room, turn);
  if (isUsual(camera)) return near;
  let lens = lensOf(viewOf(room), camera);
  return { ...near, turn, lens, to: (x, y, up) => lens.project(x, y, up).slice(0, 2), from: lens.place, css: lens.css() };
}

// How high up something is that shows at a point of the picture: where the line of sight first meets a box, or undefined if it
// doesn't. Of several, the one that shows is the highest, or from below, the lowest.
export function hitOf(view, rect, px, py) {
  let [ax, ay] = view.from(px, py, 0), [bx, by] = view.from(px, py, 100), low = rect.under || rect.bottom || 0, high = rect.tall || 0;
  for (let [from, by100, start, size] of [[ax, bx - ax, rect.x, rect.w], [ay, by - ay, rect.y, rect.h]]) {
    if (Math.abs(by100) < 1e-9) { if (from < start || from > start + size) return; continue; }
    let ends = [((start - from) / by100) * 100, ((start + size - from) / by100) * 100];
    low = Math.max(low, Math.min(...ends)), high = Math.min(high, Math.max(...ends));
  }
  if (low <= high + 1e-6) return view.lens.up < 0 ? low : high;
}
