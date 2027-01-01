// Isometric rooms in 3D, with plain WebGL 2: the same boxes, seen from anywhere. The camera is described in helpers/lens.js. The usual
// one is that of helpers/view.js, so with that, everything is where the flat picture has it, to the pixel.
//
// Paintings are for one side each, and projected onto the boxes from there, so they're exact once the room is turned to it.
// What they can't reach, while it turns, shows its color instead. Only floors take another side's painting where they have none
// of their own: they're flat and seen from above on every side, so it lies on them as it would for real.
//
// Places are in the room's px: x and y on the floor, z up. On paintings, turned by an angle around the floor's middle,
// they're at (u - v, (u + v) / 2 - z). How near they are is as in helpers/lens.js: 1 px toward the viewer on each of them adds 3.
import { again, wave } from './ambience.js';
import { STRIDE, blinksOf, coatsOf, glowsOf, lightsOf, timeOfBeat, gaitOf, inAnimation, inState, isThere, meshOf, TINTED, RISE as TALLER, stand } from './model.js';
import { FEET } from './characters.js';
import { DEEP, lensOf } from './lens.js';
import { THICK } from './strings.js';
import { heightAt } from './view.js';

let DARK = { 'x+': 0.13, 'y+': 0.1, 'x-': 0.05, 'y-': 0.07 }; // the tops of ramps, as in helpers/view.js
let NEAR = 12; // px that characters are drawn nearer than they are, so that what they stand beside doesn't cut into them
let QUARTERS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // cosines and sines
let EPS = 5; // how much nearer something has to be to hide a place from the projector
let FADE = 350; // ms

let area = points => points.reduce((sum, [x, y], i) => { let [a, b] = points[(i + 1) % points.length]; return sum + x * b - y * a; }, 0);

// Whether a model's front, its y+ side, faces the viewer. turn: the view's cosine and sine
export let showsFront = (facing = 0, [cos, sin], spin = 0) => { let a = ((facing * 90 + spin) * Math.PI) / 180, [c, s] = spin ? [Math.cos(a), Math.sin(a)] : QUARTERS[facing], [x, y] = [-s, c]; return cos * x - sin * y + (sin * x + cos * y) > 0.01; };

// A box's faces that can be seen from above, each { points: four [x, y, z], clockwise from outside, normal: [x, y] or
// [0, 0] for tops, dark, seen }, where seen has a bit for each side of the room that it can be seen from: 1 << side.
export function facesOf(rect) {
  let { x, y, w, h, rises } = rect, low = rect.under || rect.bottom || 0;
  let at = (px, py) => [px, py, rect.tall ? heightAt(rect, px, py) : 0], down = ([px, py]) => [px, py, low];
  let [a, b, c, d] = [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)];
  let from = test => [0, 1, 2, 3].reduce((bits, side) => bits | (test(...QUARTERS[side]) && 1 << side), 0);
  let side = (p, q, normal) => ({ points: [p, q, down(q), down(p)], normal, dark: 0, seen: from((cos, sin) => (cos + sin) * normal[0] + (cos - sin) * normal[1] > 0) });
  let top = { points: [a, b, c, d], normal: [0, 0], dark: DARK[rises] || 0, seen: from((cos, sin) => area([a, b, c, d].map(([px, py, z]) => { let u = cos * px - sin * py, v = sin * px + cos * py; return [u - v, (u + v) / 2 - z]; })) > 0.01) };
  let sides = [side(d, c, [0, 1]), side(c, b, [1, 0]), side(b, a, [0, -1]), side(a, d, [-1, 0])];
  return [top, ...sides.filter(({ points: [p, q] }) => p[2] > low || q[2] > low)];
}

// Lines around a box and the tiles on top of it, or on a rectangle that lies flat, as pairs of places
export function linesOf(rect, tile) {
  let { x, y, w, h, tall } = rect, out = [], z = (px, py) => (tall ? heightAt(rect, px, py) : 0);
  let line = (ax, ay, bx, by) => out.push([ax, ay, z(ax, ay)], [bx, by, z(bx, by)]);
  let along = (from, size) => { let list = [from]; for (let n = (Math.floor(from / tile) + 1) * tile; n < from + size; n += tile) list.push(n); return [...list, from + size]; };
  for (let px of along(x, w)) line(px, y, px, y + h);
  for (let py of along(y, h)) line(x, py, x + w, py);
  if (tall) for (let { points: [p, q, r, s], normal } of facesOf(rect)) if (normal[0] || normal[1]) out.push(q, r, r, s);
  return out;
}

let HEAD = `#version 300 es
precision highp float; precision highp int;
const float HALF = 0.70710678, RISE = 1.22474487;
uniform vec2 turn; uniform vec4 middle;
// The camera: what it looks at, where that is on the picture, how big things are there and how much they shrink further away,
// sine and cosine of its pitch, what depth is made of, and which part of the picture the canvas has. See lensOf in lens.js
uniform vec3 aim; uniform vec4 mid; uniform vec2 tilt, depth; uniform vec4 window;
vec3 turnedBy(vec3 n, vec2 by) { return vec3(by.x * n.x - by.y * n.y, by.y * n.x + by.x * n.y, n.z); }
vec4 seen(vec3 p) {
  p = turnedBy(p - aim, turn);
  float h = (p.x + p.y) * HALF, high = p.z / RISE, near = (h * tilt.y + high * tilt.x) * ${DEEP.toFixed(8)}, w = 1.0 - near * mid.w;
  vec2 on = (mid.xy - window.xy) / window.zw * 2.0 * w + vec2((p.x - p.y) * HALF, h * tilt.x - high * tilt.y) * mid.z / window.zw * 2.0;
  return vec4(on.x - w, w - on.y, depth.x * near + depth.y, w);
}
// Moved on the picture by px, which are as big as those at the place itself, and nearer
vec4 moved(vec4 to, vec2 px, float near) { return vec4(to.x + px.x / window.z * 2.0, to.y - px.y / window.w * 2.0, to.z + (depth.x + to.z / to.w * mid.w) * near, to.w); }
`;
let BOXES = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec4 color; layout(location = 2) in vec4 about; // normal, seen, order
uniform float nearer; uniform vec2 from; uniform int side; // where it was painted from
vec3 onPicture(vec3 p, vec2 turn) { p = turnedBy(vec3(p.xy - middle.xy, p.z), turn); return vec3(middle.zw + vec2(p.x - p.y, (p.x + p.y) * 0.5 - p.z), (p.x + p.y) * 1.125 + p.z * 0.75); }
out vec3 painter; out vec3 shown; out vec2 spot; flat out float reached;
void main() {
  painter = onPicture(place, from);
  vec2 n = vec2(turn.x * about.x - turn.y * about.y, turn.y * about.x + turn.x * about.y);
  shown = color.rgb * (1.0 - (dot(about.xy, about.xy) > 0.0 ? 0.27 + 0.09 * (n.x - n.y) : color.a));
  spot = place.xy / (middle.xy * 2.0);
  reached = float((int(about.z + 0.5) >> side) & 1);
  gl_Position = moved(seen(place), vec2(0.0), about.w + nearer);
}`, `#version 300 es
precision highp float; precision highp int;
in vec3 painter; in vec3 shown; in vec2 spot; flat in float reached;
uniform vec3 size; uniform sampler2D picture, hidden, flats; uniform vec4 at, ink; uniform float tint, alpha; uniform bool painted, isFloor;
out vec4 result;
void main() {
  vec4 plain = vec4(shown, 1.0);
  if (isFloor) plain = texture(flats, spot);
  if (ink.a > 0.0) plain = ink;
  else if (painted && reached > 0.5) {
    float nearest = -(texture(hidden, vec2(painter.x / size.x, 1.0 - painter.y / size.y)).r * 2.0 - 1.0) * size.z;
    if (nearest <= painter.z + ${EPS.toFixed(1)}) {
      vec2 uv = (painter.xy - at.xy) / at.zw;
      if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) discard;
      vec4 paint = texture(picture, uv);
      if (paint.a < 0.5) discard;
      plain = vec4(mix(paint.rgb, plain.rgb, tint * plain.a), 1.0);
    }
  }
  if (plain.a < 0.5) discard;
  result = vec4(plain.rgb, 1.0) * alpha;
}`];
// Things with a shape of their own (helpers/model.js). They're drawn twice: a little bigger, dark and inside out, which leaves
// an outline around every part, and then as they are. The light always comes from the upper left of the picture.
let MODELS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec3 normal; layout(location = 2) in vec3 outward; layout(location = 3) in vec4 look; layout(location = 4) in float its; layout(location = 5) in vec2 dye; // on the swatch, which, shine; its own brightness
uniform float outline, ground; uniform vec4 stands; uniform vec2 faces; // where it is and how big, and how far it's turned, for characters
out vec3 facing; out vec2 uv; flat out float swatch; out float shine; out float height; out float own; flat out vec2 tint;
void main() {
  own = its; tint = dye; vec3 at = turnedBy(place, faces) * stands.w + stands.xyz; vec4 p = seen(at); vec3 o = turnedBy(turnedBy(outward, faces), turn);
  vec2 away = vec2((o.x - o.y) * HALF, (o.x + o.y) * HALF * tilt.x - o.z * tilt.y);
  if (outline > 0.0) p = moved(p, away / max(length(away), 0.001) * outline * max(p.w, 1.0), -1.5);
  facing = turnedBy(turnedBy(normal, faces), turn); uv = look.xy; swatch = look.z; shine = look.w; height = (at.z - ground) / 1.2247;
  gl_Position = p;
}`, `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
uniform vec2 tilt;
in vec3 facing; in vec2 uv; flat in float swatch; in float shine; in float height; in float own;
flat in vec2 tint;
uniform sampler2DArray swatches; uniform float outline, alpha, across, bright, soft;
out vec4 result;
${TINTED}
const float ORDER[16] = float[](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
void main() {
  float dither = ORDER[(int(gl_FragCoord.y) % 4) * 4 + int(gl_FragCoord.x) % 4] / 16.0;
  if (alpha <= dither) discard;
  if (outline > 0.0) { result = vec4(0.052, 0.055, 0.063, 1.0); return; }
  int which = int(swatch + 0.5);
  vec4 paint = texture(swatches, vec3((floor(uv) + 0.5) / across, float(which)));
  vec3 color = tinted(paint.rgb, tint);
  // a < 0.5: glow swatches are colored with no opacity (shine by themselves). Near-black transparent
  // texels are sheer holes (fishnet) — discard so skin drawn under the coat shows through.
  if (paint.a < 0.5) {
    if (max(paint.r, max(paint.g, paint.b)) < 0.05) discard;
    result = vec4(color, 1.0);
    return;
  }
  vec3 n = normalize(facing), sun = normalize(vec3(-0.05, 0.62, 0.78));
  float lit = max(0.0, dot(n, sun)), gloss = pow(max(0.0, dot(n, normalize(sun + vec3(vec2(tilt.y * 0.70710678), tilt.x)))), 28.0);
  float light = (mix(0.34, 0.76, soft) + mix(1.2, 0.55, soft) * pow(lit, 1.3) + 0.12 * max(0.0, -0.7 * n.y - 0.2 * n.x)) * mix(0.72 + 0.28 * min(1.0, height / 22.0), 1.0, soft);
  light *= bright * own;
  light = (floor(light * 9.0 + dither * 0.2) + 0.6) / 9.0;
  color *= light * (1.0 + max(0.0, 1.0 - light) * vec3(-0.18, 0.0, 0.12) + max(0.0, light - 1.0) * vec3(0.1, 0.0, -0.12));
  result = vec4(color + (gloss * 0.3 + shine * lit * lit * 0.32) * vec3(1.0, 0.93, 0.74), 1.0);
}`];
// The same with a painting, smooth, and cut out along the edges of leaves
let PAINTED = [MODELS[0], `#version 300 es
precision highp float; precision highp int;
in vec3 facing; in vec2 uv; in float height; in float own; flat in float swatch; in float shine;
flat in vec2 tint;
uniform sampler2D painting; uniform float alpha, bright, soft; uniform bool leaves, adds; out vec4 result;
${TINTED}
const float ORDER[16] = float[](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
void main() {
  if (adds) { vec3 l = tinted(texture(painting, uv / 64.0).rgb, tint) * own * alpha; result = vec4(l, max(l.r, max(l.g, l.b))); return; } // with that opacity, its color is right where nothing's behind it
  if (alpha <= ORDER[(int(gl_FragCoord.y) % 4) * 4 + int(gl_FragCoord.x) % 4] / 16.0) discard;
  vec4 c = texture(painting, uv / 64.0);
  if (leaves) { if (c.a < 0.45) discard; c.rgb /= c.a; } // colors come multiplied with how solid they are, so that nothing of what's cut away shows at the edges
  c.rgb = tinted(c.rgb, tint);
  vec3 n = normalize(facing); float lit = max(0.0, dot(n, normalize(vec3(-0.05, 0.62, 0.78)))), light = (mix(0.52, 0.8, soft) + mix(0.72, 0.4, soft) * lit) * bright * own;
  result = vec4(c.rgb * light * (1.0 + max(0.0, 1.0 - light) * vec3(-0.12, 0.0, 0.08)), 1.0);
}`];
// Light in the air. It's added to what's behind it, and also tints that, or it wouldn't show on anything white. In a few steps, with a dither between them, like the models' own light.
let GLOWS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec3 off; layout(location = 2) in vec2 corner; layout(location = 3) in vec4 color;
out vec2 uv; flat out vec4 light;
void main() { uv = corner; light = color; gl_Position = moved(seen(place), off.xy, off.z); }`, `#version 300 es
precision highp float; precision highp int;
in vec2 uv; flat in vec4 light; out vec4 result;
const float ORDER[16] = float[](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
void main() {
  float left = max(0.0, 1.0 - length(uv)), dither = (ORDER[(int(gl_FragCoord.y) % 4) * 4 + int(gl_FragCoord.x) % 4] + 0.5) / 16.0;
  float much = floor(left * left * (3.0 - 2.0 * left) * 10.0 + dither) / 10.0;
  if (much <= 0.0) discard;
  result = light * much;
  result.a += 0.006; // so that rounding never leaves it below half of the color (see _glows)
}`];
// How bright something that flickers is, from 0 to 1, at a time in seconds: quick little jumps over a slow wave. seed: so that
// two of them don't go together
export function flickerAt(t, much, seed = 0) {
  if (!t || !much) return 1;
  let x = Math.sin(again(Math.floor(t * 24), 24) * 12.9898 + seed * 78.233) * 43758.5453;
  return 1 - much * (0.7 * (x - Math.floor(x)) + 0.3 * (0.5 + 0.5 * Math.sin(t * wave(2.3) + seed)));
}
let FIGURES = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec3 off; layout(location = 2) in vec2 corner;
uniform bool whole; // for characters, so that their pixels lie on the picture's
out vec2 uv;
void main() {
  uv = corner;
  vec4 p = seen(place);
  if (whole && p.w > 0.0) p.xy = (floor((p.xy / p.w * vec2(0.5, -0.5) + 0.5) * window.zw + 0.5) / window.zw - 0.5) * vec2(2.0, -2.0) * p.w;
  gl_Position = moved(p, off.xy, off.z);
}`, `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D sheet; out vec4 result;
void main() { result = texture(sheet, uv); if (result.a < 0.02) discard; }`]; // premultiplied

// A view in an element of the page, in a new canvas each time: one that was closed can't show anything again, and wf-if puts
// the same elements back. again: called if the browser took the canvas' graphics away, as it may, to open another.
export function spaceIn(host, again) {
  let canvas = Object.assign(document.createElement('canvas'), { className: 'block size-full' }), space = new Space(canvas);
  canvas.addEventListener('webglcontextlost', () => setTimeout(() => !space.closed && host.isConnected && again(), 500));
  host.replaceChildren(canvas);
  return space;
}

export class Space {
  // Throws if the browser has no WebGL 2
  constructor(canvas) {
    let gl = (this.gl = canvas.getContext('webgl2', { antialias: true }));
    if (!gl) throw new Error("This browser can't show 3D (WebGL 2)");
    this.canvas = canvas;
    this.boxes = this._program(BOXES);
    this.figures = this._program(FIGURES);
    this.shapes = this._program(MODELS);
    this.glows = this._program(GLOWS);
    this.coats = this._program(PAINTED);
    this.paintings = new Map(); // by image
    this.models = [];
    this.actors = new Map(); // by model, what it plays while it stands and while it walks
    this.cast = []; // the characters among the models, in the last picture
    this.textures = new Map(); // by image, canvas or sheet
    this.groups = [];
    this.figureBuffer = gl.createBuffer();
    this.figureArray = gl.createVertexArray();
    gl.bindVertexArray(this.figureArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.figureBuffer);
    for (let [i, n, from] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, from);
    this.glowBuffer = gl.createBuffer();
    this.glowArray = gl.createVertexArray();
    gl.bindVertexArray(this.glowArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuffer);
    for (let [i, n, from] of [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 4, 32]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, 48, from);
    let ring = Object.assign(document.createElement('canvas'), { width: 48, height: 48 }), c = ring.getContext('2d');
    c.arc(24, 24, 20.5, 0, 7);
    Object.assign(c, { fillStyle: '#fcd34d66', strokeStyle: '#fbbf24', lineWidth: 6 }), c.fill(), c.stroke();
    this.ring = ring;
    this.ink = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), this.ink.getContext('2d').fillRect(0, 0, 1, 1);
    let dark = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), s = dark.getContext('2d');
    for (let i = 0; i < 12; i++) s.fillStyle = 'rgb(0 0 0 / 0.085)', s.beginPath(), s.roundRect(1 + i, 1 + i, 62 - 2 * i, 62 - 2 * i, 12 - i * 0.8), s.fill();
    this.shadow = dark;
    this.softShadow = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    s = this.softShadow.getContext('2d');
    for (let i = 0; i < 14; i++) s.fillStyle = 'rgb(40 0 30 / 0.032)', s.beginPath(), s.roundRect(1 + i, 1 + i, 62 - 2 * i, 62 - 2 * i, 20 - i * 0.8), s.fill();
  }

  _program([vertex, fragment]) {
    let { gl } = this, program = gl.createProgram();
    for (let [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      let shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`3D: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`3D: ${gl.getProgramInfoLog(program)}`);
    let to = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) { let { name } = gl.getActiveUniform(program, i); to[name] = gl.getUniformLocation(program, name); }
    return { program, to };
  }

  _texture(source, { small = false, premultiplied = false } = {}) {
    if (this.textures.has(source)) return this.textures.get(source);
    let { gl } = this, texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiplied);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (let name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
    if (small) gl.generateMipmap(gl.TEXTURE_2D); // for what's shown much smaller than it is
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    this.textures.set(source, texture);
    return texture;
  }

  // What there is: view (from viewOf, not turned), tile, flats (a canvas with the floor's colors), rects (flat ones, for lines),
  // boxes: [{ rect, rgb: [0..1], start: how high up it goes off, picture }], and floorPicture, for the floor. A picture is
  // { key, source: an image or canvas, at: { x, y, w, h } on the room's picture, side: that it was painted from, if not the one
  // that shows }. A box's floor is a picture for its top alone. slab: px that the floor is thick, if painted.
  // A box with a model, as from helpers/models.js, shows as that. actors: the models that characters can be. swatches are theirs.
  load({ view, side = 0, tile, flats, rects, boxes, floorPicture, slab = 0, swatches, actors = [] }) {
    let { gl } = this, { floor } = view, groups = new Map(), old = this.groups;
    this._drop();
    Object.assign(this, { view, side, middle: [floor.width / 2, floor.height / 2, ...view.to(floor.width / 2, floor.height / 2)], size: [view.width, view.height, view.width + view.height + 2000] });
    this._window({ x: 0, y: 0, w: view.width, h: view.height });
    // of: the picture that they hide things in, also where it isn't on them
    let groupOf = (picture, start, isFloor, of = picture) => {
      let key = `${picture?.key ?? ''} ${of?.key ?? ''} ${start} ${isFloor}`;
      if (!groups.has(key)) groups.set(key, { key, picture, of, start, isFloor, faces: [], lines: [], alpha: old.find(g => g.key === key)?.alpha });
      return groups.get(key);
    };
    let put = (group, rect, [r, g, b], order, top = group) => {
      for (let { points: [p, q, s, t], normal, dark, seen } of facesOf(rect)) for (let point of [p, q, s, p, s, t]) (normal[0] || normal[1] ? group : top).faces.push(...point, r, g, b, dark, ...normal, seen, order);
      for (let point of linesOf(rect, tile)) group.lines.push(...point, 0, 0, 0, 0, 0, 0, 0, order);
    };
    let whole = { x: 0, y: 0, w: floor.width, h: floor.height }, ground = groupOf(floorPicture, 0, true);
    put(ground, whole, [1, 1, 1], 0);
    ground.lines = [];
    for (let rect of rects) for (let point of linesOf(rect, tile)) ground.lines.push(...point, 0, 0, 0, 0, 0, 0, 0, 0);
    if (slab) {
      let edge = groupOf(floorPicture?.side === undefined ? floorPicture : null, 0, false, floorPicture);
      put(edge, { ...whole, bottom: -slab }, [0.27, 0.25, 0.23], -0.01);
      edge.lines = [];
    }
    boxes.forEach(({ rect, rgb, start, picture, model, floor }, i) => model || put(groupOf(picture, start, false, picture || floor), rect, rgb, 0.02 * (i + 1), floor ? groupOf(floor, start, false) : undefined)); // where two are in the same place, the upper layer's shows
    this.groups = [...groups.values()];
    let all = this.groups.flatMap(g => [g.faces, g.lines]), data = new Float32Array(all.reduce((n, x) => n + x.length, 0)), n = 0;
    for (let g of this.groups) for (let kind of ['faces', 'lines']) {
      data.set(g[kind], n);
      g[kind] = { from: n / 11, count: g[kind].length / 11 };
      n += g[kind].count * 11;
    }
    this.array = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (let [i, count, from] of [[0, 3, 0], [1, 4, 12], [2, 4, 28]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, count, gl.FLOAT, false, 44, from);
    this.flats = this._texture(flats);
    this.shape(boxes.filter(b => b.model), swatches);
    this._ready(actors, swatches);
    this._hide();
  }

  // The things with a model, alone, for when only those changed: [{ rect, start, model }]
  shape(boxes, swatches) {
    let had = this.models;
    this._free(had);
    if (boxes.length) this._paints(swatches);
    this.models = boxes.map(({ rect, start, model }) => {
      let key = `${model.name} ${rect.x} ${rect.y} ${start}`;
      return { ...this._made(model, rect, swatches), cutaway: model.cutaway, key, rect, start, alpha: had.find(m => m.key === key)?.alpha };
    });
  }

  _free(list) { let { gl } = this; for (let m of list) gl.deleteVertexArray(m.array), gl.deleteBuffer(m.buffer); }
  // Lets go of pictures that won't be shown again: images or canvases
  forget(pictures) { for (let x of pictures) for (let had of [this.paintings, this.textures]) if (had.has(x)) this.gl.deleteTexture(had.get(x)), had.delete(x); }

  // Makes what characters show, ahead, so that nothing stops for it when they start to walk.
  // Extra gaits (sprite walk/stand overrides) are made on demand in _gait.
  _ready(models, swatches) {
    if (models.length) this._paints(swatches);
    for (let [model, x] of this.actors) if (!models.includes(model) || x.swatches !== swatches) this._free([...x.gaits.values()]), this.actors.delete(model);
    for (let model of models) if (!this.actors.has(model)) {
      let { size: [w, d] } = model, make = a => ({ ...this._made(a ? inAnimation(model, a) : inState(model), { x: -w / 2, y: -d / 2, w, h: d }, swatches), timeOf: beat => timeOfBeat(model, a, beat) });
      let [a, b] = [gaitOf(model, false), gaitOf(model, true)], still = make(a), gaits = new Map([[a, still]]);
      if (b !== a) gaits.set(b, make(b));
      this.actors.set(model, { swatches, make, gaits, still: a, moving: b });
    }
  }

  // Mesh for this animation of a ready actor (caches overrides such as Crawling / All fours)
  _gait(model, plays) {
    let slot = this.actors.get(model);
    if (!slot) return null;
    if (!plays) plays = slot.still;
    if (!slot.gaits.has(plays)) slot.gaits.set(plays, slot.make(plays));
    return slot.gaits.get(plays);
  }

  // A character as one of the models, where it is now. beat: which frame of what it plays
  // plays: animation from gaitOf (sprite walk/stand can override Walking/Standing)
  _actor({ x, y, up, height, model, walks, beat = 0, angle, plays }) {
    let of = this._gait(model, plays ?? gaitOf(model, walks)), by = (height * FEET) / (model.size[2] * TALLER), [cos, sin] = [Math.cos(angle), Math.sin(angle)], r = height * 0.16;
    if (!of) return [];
    let glows = of.glows.map(g => ({ ...g, at: [x + (cos * g.at[0] - sin * g.at[1]) * by, y + (sin * g.at[0] + cos * g.at[1]) * by, up + g.at[2] * by], radius: g.radius * by, height: g.height * by }));
    return [{ ...of, glows, stands: [x, y, up, by], faces: [cos, sin], t: of.timeOf(beat), alpha: 1, rect: { x: x - r + 7, y: y - r + 7, w: 2 * r - 14, h: 2 * r - 14, under: up } }]; // shadows are 7 px wider than that
  }

  // Puts the swatches on the graphics card, unless they're there
  _paints(swatches) {
    let { gl } = this;
    if (this.swatches?.from !== swatches) {
      let texture = gl.createTexture(), { size, names, pixels } = swatches;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, size, size, names.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      for (let name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, gl.NEAREST);
      if (this.swatches) gl.deleteTexture(this.swatches.texture);
      this.swatches = { from: swatches, texture, size };
    }
  }

  // A model as it's drawn, standing in a rectangle: its corners, on the graphics card, and its lights
  _made(model, rect, swatches) {
    let { gl } = this;
    let split = blinksOf(model), meshes = split.map(s => stand(meshOf(s.model, swatches.names), model, rect)), corners = 0;
    let lights = split.map(s => stand(lightsOf(s.model, swatches.names), model, rect)), coats = [meshes, lights].flatMap(list => list.flatMap((m, i) => coatsOf(m, swatches.names).map(c => ({ ...c, blink: split[i].blink })))), solid = meshes.reduce((n, m) => n + m.length, 0);
    let pieces = coats.map(({ mesh, ...c }) => { let from = corners; corners += mesh.length / STRIDE; return { ...c, from, count: mesh.length / STRIDE }; }), mesh = new Float32Array(corners * STRIDE);
    coats.forEach((c, i) => mesh.set(c.mesh, pieces[i].from * STRIDE));
    let reach = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]; // from where to where it goes, which can be more than its size
    for (let m of meshes) for (let i = 0; i < m.length; i += STRIDE) for (let k = 0; k < 3; k++) reach[0][k] = Math.min(reach[0][k], m[i + k]), reach[1][k] = Math.max(reach[1][k], m[i + k]);
    let array = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    for (let [i, n, from] of [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 4, 9], [4, 1, 13], [5, 2, 14]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, from * 4);
    // Where its glows are, and next to that 1 px further, for how much bigger or smaller it stands there
    let glows = split.flatMap(({ blink, model }) => glowsOf(model).map(g => ({ ...g, blink }))), spots = new Float32Array(glows.length * STRIDE * 2);
    glows.forEach(({ at }, i) => { spots.set(at, i * STRIDE * 2); spots.set([at[0] + 1, at[1], at[2]], (i * 2 + 1) * STRIDE); });
    spots = stand(spots, model, rect);
    glows = glows.map(({ blink, part: { radius, height = radius, color = '#ffd98a', strength = 0.6, flicker = 0, lying } }, i) => {
      let [a, b] = [0, 1].map(j => [...spots.subarray((i * 2 + j) * STRIDE, (i * 2 + j) * STRIDE + 3)]), by = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return { at: a, radius: radius * by, height: height * by, light: [...[1, 3, 5].map(n => (parseInt(color.slice(n, n + 2), 16) / 255) * strength), strength * 0.5], flicker, lying, blink, seed: rect.x * 0.37 + rect.y * 0.71 }; // all of a lamp's together
    });
    return { glows, outline: model.outline ?? 1.1, light: model.light ?? 1, soft: model.soft || 0, reach: solid ? reach : null, array, buffer, pieces };
  }

  _models(lens, t) {
    let { gl } = this, shown = [...this.models, ...this.cast].filter(m => m.alpha > 0), { to } = this.shapes;
    if (!shown.length) return;
    let shadows = shown.filter(m => m.alpha === 1 && !m.rect.bare).map(({ soft, rect: { x, y, w, h, under, bottom } }) => ({ source: soft > 0.4 ? this.softShadow : this.shadow, corners: [[x - 7, y - 7, 0, 0], [x + w + 7, y - 7, 1, 0], [x + w + 7, y + h + 7, 1, 1], [x - 7, y + h + 7, 0, 1]].map(([px, py, u, v]) => [px, py, under || bottom || 0, 0, 0, 1, u, v]) }));
    this._use(lens, this.shapes);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.swatches.texture);
    gl.uniform1i(to.swatches, 0);
    gl.uniform1f(to.across, this.swatches.size);
    for (let m of shown) {
      gl.bindVertexArray(m.array);
      gl.uniform1f(to.alpha, m.alpha);
      this._place(m, to);
      gl.uniform1f(to.ground, m.rect.under || m.rect.bottom || 0);
      gl.uniform1f(to.bright, m.light);
      gl.uniform1f(to.soft, m.soft);
      for (let [outline, side] of [[m.outline, gl.FRONT], [0, gl.BACK]]) (outline || side === gl.BACK) && (gl.uniform1f(to.outline, outline), gl.cullFace(side), m.pieces.forEach(p => (outline ? !p.card : !p.painting) && isThere(p.blink, m.t ?? t) && gl.drawArrays(gl.TRIANGLES, p.from, p.count)));
    }
    this._coats(shown, lens, t);
    gl.cullFace(gl.BACK);
    // After what they fall on, which can be other models, and without getting in the way of what's drawn later
    gl.depthMask(false);
    if (lens.up > 0) this._quads(shadows, lens); // from below, they'd be over everything
    gl.depthMask(true);
  }

  // Characters are the only ones that move about: everything else already has its place in its corners.
  _place({ stands = [0, 0, 0, 1], faces = [1, 0] }, to) { this.gl.uniform4f(to.stands, ...stands), this.gl.uniform2f(to.faces, ...faces); }

  // What's painted with whole paintings
  // light: only what adds to what's behind it, after all else, or only the rest
  _coats(shown, lens, t, light = false) {
    let { gl } = this, { to } = this.coats, names = new Set(shown.flatMap(m => m.pieces.filter(p => !!p.add === light).map(p => p.painting).filter(Boolean)));
    if (!names.size) return;
    let { paintings } = this.swatches.from, of = new Map([...names].map(n => [n, paintings?.get(n) && this._painting(paintings.get(n))]));
    this._use(lens, this.coats);
    gl.disable(gl.CULL_FACE), gl.activeTexture(gl.TEXTURE0), gl.uniform1i(to.painting, 0), gl.uniform1f(to.outline, 0), gl.uniform1i(to.adds, light);
    if (light) gl.enable(gl.BLEND), gl.blendFunc(gl.ONE, gl.ONE), gl.depthMask(false);
    for (let m of shown) {
      this._place(m, to), gl.bindVertexArray(m.array), gl.uniform1f(to.alpha, m.alpha), gl.uniform1f(to.ground, 0), gl.uniform1f(to.bright, m.light), gl.uniform1f(to.soft, m.soft);
      for (let p of m.pieces) if (!!p.add === light && of.get(p.painting) && isThere(p.blink, m.t ?? t)) gl.uniform1i(to.leaves, p.card), gl.bindTexture(gl.TEXTURE_2D, of.get(p.painting)), gl.drawArrays(gl.TRIANGLES, p.from, p.count);
    }
    gl.enable(gl.CULL_FACE);
    if (light) gl.depthMask(true), gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  _painting(img) {
    let { gl } = this;
    if (!this.paintings.has(img)) {
      let x = gl.createTexture(), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
      gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D, x), gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true), gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img), gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false), gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR), gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      this.paintings.set(img, x);
    }
    return this.paintings.get(img);
  }

  // Whether anything that shows moves by itself
  get moves() { return this.models.some(m => m.alpha > 0 && (m.pieces.some(p => p.blink) || m.glows.some(g => g.flicker))); }
  // Something that's only the same for two times, in seconds, if everything looks the same at both
  phase(t) {
    let shown = this.models.filter(m => m.alpha > 0);
    if (shown.some(m => m.glows.some(g => g.flicker && isThere(g.blink, t)))) return t;
    return shown.flatMap(m => m.pieces.filter(p => p.blink).map(p => +isThere(p.blink, t))).join('');
  }

  // After everything else, because it changes how that looks
  _glows(lens, t) {
    let { gl } = this, data = [], wide = lens.big, { standing } = this._slopes(lens); // a ball's radius on the picture
    for (let m of [...this.models, ...this.cast]) if (m.alpha > 0) for (let { at: [x, y, z], radius, height, light, flicker, lying, seed, blink } of m.glows) {
      if (!isThere(blink, m.t ?? t)) continue;
      let color = light.map(n => n * m.alpha * flickerAt(t, flicker, seed)), w = radius * wide, h = height * wide;
      let corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [...(lying ? [x + u * radius, y + v * radius, z, 0, 0, 1.5] : [x, y, z, u * w, v * h, -v * h * standing]), u, v, ...color]);
      for (let i of [0, 1, 2, 0, 2, 3]) data.push(...corners[i]);
    }
    if (!data.length) return;
    this._use(lens, this.glows);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.bindVertexArray(this.glowArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 12);
    // Where nothing's behind it, its opacity has to be as high as its color, twice what it tints with, or the color comes out wrong.
    gl.colorMask(false, false, false, true);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 12);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
  }

  // How much nearer something gets per px up on the picture, if it stands, and per px down, if it lies on the floor
  _slopes({ up, flat, scale }) {
    let within = n => Math.min(4, Math.max(-4, n)), by = DEEP / Math.SQRT2 / scale;
    return { standing: within((by * up) / Math.max(flat, 0.01)), lying: within((by * flat) / (Math.abs(up) < 0.01 ? 0.01 : up)) };
  }

  // Which part of the picture's plane the canvas shows, for cameras that see more than the picture has room for
  _window({ x, y, w, h }) {
    let { canvas, view } = this, all = w === view.width && h === view.height && !x && !y;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    Object.assign(canvas.style, all ? { position: '', maxWidth: '', left: '', top: '', width: '', height: '' } : { position: 'absolute', maxWidth: 'none', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  }

  // For each picture, how near its frontmost thing is at every pixel, from where it was painted
  _hide() {
    let { gl } = this, [width, height] = this.size, frame = gl.createFramebuffer();
    this.hidden = new Map();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.drawBuffers([gl.NONE]);
    gl.viewport(0, 0, width, height);
    for (let picture of new Map(this.groups.filter(g => g.of).map(g => [g.of.key, g.of])).values()) {
      let texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT16, width, height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_SHORT, null);
      for (let name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
      for (let name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.bindTexture(gl.TEXTURE_2D, null); // it's what's drawn to
      this._use(lensOf(this.view, { yaw: (picture.side ?? this.side) * 90 }));
      gl.uniform1i(this.boxes.to.painted, 0);
      gl.uniform1i(this.boxes.to.isFloor, 0);
      gl.uniform4f(this.boxes.to.ink, 1, 1, 1, 1); // all of it, whatever its color
      for (let g of this.groups) if (g.of?.key === picture.key) gl.drawArrays(gl.TRIANGLES, g.faces.from, g.faces.count);
      this.hidden.set(picture.key, texture);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(frame);
  }

  _use(lens, { program, to } = this.boxes) {
    let { gl } = this;
    gl.useProgram(program);
    gl.uniform2f(to.turn, lens.cos, lens.sin);
    gl.uniform3f(to.aim, ...lens.at);
    gl.uniform4f(to.mid, ...lens.mid, lens.big, lens.shrink);
    gl.uniform2f(to.tilt, lens.up, lens.flat);
    gl.uniform2f(to.depth, lens.a, lens.b);
    gl.uniform4f(to.window, lens.window.x, lens.window.y, lens.window.w, lens.window.h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.frontFace(gl.CW);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (program !== this.boxes.program) return void gl.disable(gl.CULL_FACE);
    gl.enable(gl.CULL_FACE);
    gl.uniform4f(to.middle, ...this.middle);
    gl.uniform3f(to.size, ...this.size);
    gl.bindVertexArray(this.array);
    for (let [name, i] of [['picture', 0], ['flats', 1], ['hidden', 2]]) gl.uniform1i(to[name], i);
    gl.uniform1f(to.nearer, 0);
    gl.uniform2f(to.from, ...QUARTERS[this.side]);
    gl.uniform1i(to.side, this.side);
    gl.uniform1f(to.alpha, 1);
    gl.uniform4f(to.ink, 0, 0, 0, 0);
  }

  // yaw: in quarter turns. cut: from how high up everything is off, or undefined. painted: whether paintings show, with
  // tint from 0 to 1 of the colors over them. figures: { x, y, up, height, sheet: an image, column, row, chosen }, or
  // for 3D models { x, y, up, height, model: one of load's actors, walks, beat: its frame, angle: as from headingOf, chosen }.
  // strings: between hands, each a list of places [x, y, up].
  // frame: { x, y, w, h }, the part of the picture's plane to draw, if not as much as the camera needs.
  // whole: walls with a cutaway show from behind too. t: seconds, for what flickers and blinks, or none for it to be still. now: ms, for fading, or Infinity to be done with it. Says whether it's still fading.
  draw({ camera, yaw = 0, cut, painted, tint = 0, lines = false, figures = [], strings = [], whole, now, t, frame }) {
    let { gl } = this, lens = lensOf(this.view, camera || { yaw: yaw * 90 }), passed = Math.min(1, (now - (this.last ?? now)) / FADE), busy = false;
    if (now === Infinity) passed = 1;
    else this.last = now;
    for (let g of this.groups) {
      let to = cut !== undefined && g.start >= cut && !g.isFloor && !(painted && g.of && !g.of.from) ? 0 : 1;
      g.alpha ??= to; // new ones don't fade in
      g.alpha = to ? Math.min(1, g.alpha + passed) : Math.max(0, g.alpha - passed);
      if (g.alpha !== to) busy = true;
    }
    for (let m of this.models) {
      let to = (cut !== undefined && m.start >= cut) || (m.cutaway && !whole && !lens.sees(m.rect, m.rect.facing)) ? 0 : 1;
      m.alpha ??= to;
      m.alpha = to ? Math.min(1, m.alpha + passed) : Math.max(0, m.alpha - passed);
      if (m.alpha !== to) busy = true;
    }
    if (!busy) this.last = undefined;
    if (frame || !camera) lens.window = frame || { x: 0, y: 0, w: this.view.width, h: this.view.height };
    this._window(lens.window);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let { to } = this.boxes;
    let group = g => {
      let on = painted && !!g.picture;
      gl.uniform1i(to.painted, on);
      gl.uniform1i(to.isFloor, g.isFloor);
      gl.uniform1f(to.tint, tint);
      gl.uniform1f(to.alpha, g.alpha);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.flats);
      if (on) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this._texture(g.picture.source));
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.hidden.get(g.picture.key));
        let { x, y, w, h } = g.picture.at;
        gl.uniform4f(to.at, x, y, w, h);
        gl.uniform2f(to.from, ...QUARTERS[g.picture.side ?? this.side]);
        gl.uniform1i(to.side, g.picture.side ?? this.side);
      }
      gl.drawArrays(gl.TRIANGLES, g.faces.from, g.faces.count);
    };
    let ink = g => {
      if (!lines) return;
      gl.uniform4f(to.ink, 0.08, 0.08, 0.1, 1);
      gl.uniform1f(to.nearer, 2);
      gl.drawArrays(gl.LINES, g.lines.from, g.lines.count);
      gl.uniform1f(to.nearer, 0);
      gl.uniform4f(to.ink, 0, 0, 0, 0);
    };
    if (painted) for (let g of this.groups) if (g.picture) this._texture(g.picture.source); // before anything's bound for drawing
    this._use(lens);
    gl.disable(gl.BLEND);
    for (let g of this.groups) if (g.alpha === 1) group(g), ink(g);
    this.cast = figures.filter(f => f.model).flatMap(f => this._actor(f));
    this._models(lens, t);
    this._figures(figures, lens);
    this._strings(strings, lens);
    // What's fading is drawn as a whole, so that its own insides don't show through it.
    this._use(lens);
    let fading = this.groups.filter(g => g.alpha > 0 && g.alpha < 1);
    gl.colorMask(false, false, false, false);
    fading.forEach(group);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
    for (let g of fading) group(g), ink(g);
    this._glows(lens, t);
    this._coats([...this.models, ...this.cast].filter(m => m.alpha > 0), lens, t, true);
    return busy;
  }

  // Characters stand upright and always face the camera. What of them is below their position, the tips of their feet, lies on
  // the ground in front of them.
  _figures(list, lens) {
    let quads = [], { standing, lying } = this._slopes(lens), by = lens.scale;
    let ringed = ({ x, y, up }, near) => quads.push({ source: this.ring, corners: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + u * 8.5, y + v * 8.5, up, 0, 0, near, (u + 1) / 2, (v + 1) / 2]) });
    for (let f of list) if (f.model && f.chosen) ringed(f, 1.5);
    for (let { x, y, up, height, sheet, column, row, chosen, model } of list) {
      if (model) continue;
      let wide = ((height * sheet.naturalWidth) / sheet.naturalHeight / 2) * by, above = Math.round((height * 46) / 56), below = height - above, split = (row + above / height) / 4, front = 3 * NEAR;
      if (chosen) ringed({ x, y, up }, 8);
      let quad = (top, bottom, nearTop, nearBottom, v0, v1) => quads.push({ source: sheet, small: true, corners: [[-wide, top, nearTop, column / 4, v0], [wide, top, nearTop, (column + 1) / 4, v0], [wide, bottom, nearBottom, (column + 1) / 4, v1], [-wide, bottom, nearBottom, column / 4, v1]].map(c => [x, y, up, ...c]) });
      quad(-above * by, 0, front + above * by * standing, front, row / 4, split);
      quad(0, below * by, front, front + below * by * Math.abs(lying), split, (row + 1) / 4);
    }
    this._quads(quads, lens, true);
  }

  // Black lines along places in the room, which always face the camera
  _strings(list, lens) {
    this._quads(list.flatMap(places => {
      let on = places.map(p => lens.project(...p)), half = (THICK / 2) * lens.scale, at = places.map((p, i) => {
        let [a, b] = [on[Math.max(0, i - 1)], on[Math.min(on.length - 1, i + 1)]], [dx, dy] = [b[0] - a[0], b[1] - a[1]], far = Math.hypot(dx, dy) || 1;
        return [1, -1].map(side => [...p, (-dy / far) * half * side, (dx / far) * half * side, 1]);
      });
      return at.slice(1).map((to, i) => ({ source: this.ink, corners: [at[i][0], to[0], to[1], at[i][1]].map(c => [...c, 0.5, 0.5]) }));
    }), lens);
  }

  _quads(quads, lens, whole = false) {
    if (!quads.length) return;
    let { gl } = this, data = quads.flatMap(({ corners: [a, b, c, e] }) => [...a, ...b, ...c, ...a, ...c, ...e]);
    let textures = quads.map(({ source, small }) => this._texture(source, { small, premultiplied: true }));
    this._use(lens, this.figures);
    gl.uniform1i(this.figures.to.whole, whole);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(this.figureArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.figureBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.figures.to.sheet, 0);
    textures.forEach((texture, i) => { gl.bindTexture(gl.TEXTURE_2D, texture); gl.drawArrays(gl.TRIANGLES, i * 6, 6); });
  }

  _drop() {
    let { gl } = this;
    for (let texture of this.hidden?.values() || []) gl.deleteTexture(texture);
    if (this.flats) gl.deleteTexture(this.flats);
    for (let [source, texture] of this.textures) if (texture === this.flats) this.textures.delete(source);
    if (this.array) gl.deleteVertexArray(this.array), gl.deleteBuffer(this.buffer);
  }

  // Gives the graphics memory back at once
  // What's really on the canvas, to find out why nothing shows: draws it once more, and counts what it covers
  check(look) {
    let { gl } = this, { width, height } = this.canvas, pixels = new Uint8Array(width * height * 4), shown = 0;
    if (gl.isContextLost()) return { lost: true };
    if (!this.view) return { loaded: false };
    while (gl.getError());
    this.draw(look);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) shown++;
    let info = gl.getExtension('WEBGL_debug_renderer_info');
    return { width, height, covered: +(shown / width / height).toFixed(3), error: gl.getError(), camera: look.camera, boxes: this.groups.length, models: this.models.length, renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) };
  }

  closed = false;
  close() { this.closed = true; this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
