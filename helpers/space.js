// Isometric rooms in 3D, with plain WebGL 2: the same boxes, seen from any side. The camera is the one of helpers/view.js, so
// from the usual side everything is where the flat picture has it, to the pixel.
//
// Paintings are for one side each, and projected onto the boxes from there, so they're exact once the room is turned to it.
// What they can't reach, while it turns, shows its color instead. Only floors take another side's painting where they have none
// of their own: they're flat and seen from above on every side, so it lies on them as it would for real.
//
// Places are in the room's px: x and y on the floor, z up. On the picture, turned by an angle around the floor's middle,
// they're at (u - v, (u + v) / 2 - z), and u + v + z says how near they are: going 1 px toward the viewer adds 1 to each.
import { STRIDE, meshOf, stand } from './model.js';
import { heightAt } from './view.js';

let DARK = { 'x+': 0.13, 'y+': 0.1, 'x-': 0.05, 'y-': 0.07 }; // the tops of ramps, as in helpers/view.js
let NEAR = 12; // px that characters are drawn nearer than they are, so that what they stand beside doesn't cut into them
let QUARTERS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // cosines and sines
let EPS = 5; // how much nearer something has to be to hide a place from the projector
let FADE = 350; // ms

let area = points => points.reduce((sum, [x, y], i) => { let [a, b] = points[(i + 1) % points.length]; return sum + x * b - y * a; }, 0);

// Whether a model's front, its y+ side, faces the viewer. turn: the view's cosine and sine
export let showsFront = (facing = 0, [cos, sin]) => { let [c, s] = QUARTERS[facing], [x, y] = [-s, c]; return cos * x - sin * y + (sin * x + cos * y) > 0.01; };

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
uniform vec2 turn; uniform vec4 middle; uniform vec3 size;
// middle: of the floor, and where that is on the picture. size: the picture's, and how far places can be from it
vec3 onPicture(vec3 p, vec2 turn) {
  p.xy -= middle.xy;
  vec2 q = vec2(turn.x * p.x - turn.y * p.y, turn.y * p.x + turn.x * p.y);
  return vec3(middle.zw + vec2(q.x - q.y, (q.x + q.y) * 0.5 - p.z), q.x + q.y + p.z);
}
vec4 onScreen(vec3 p) { return vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, -p.z / size.z, 1.0); }
`;
let BOXES = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec4 color; layout(location = 2) in vec4 about; // normal, seen, order
uniform float nearer; uniform vec2 from; uniform int side; // where it was painted from
out vec3 painter; out vec3 shown; out vec2 spot; flat out float seen;
void main() {
  vec3 p = onPicture(place, turn);
  painter = onPicture(place, from);
  vec2 n = vec2(turn.x * about.x - turn.y * about.y, turn.y * about.x + turn.x * about.y);
  shown = color.rgb * (1.0 - (dot(about.xy, about.xy) > 0.0 ? 0.27 + 0.09 * (n.x - n.y) : color.a));
  spot = place.xy / (middle.xy * 2.0);
  seen = float((int(about.z + 0.5) >> side) & 1);
  gl_Position = onScreen(p + vec3(0.0, 0.0, about.w + nearer));
}`, `#version 300 es
precision highp float; precision highp int;
in vec3 painter; in vec3 shown; in vec2 spot; flat in float seen;
uniform vec3 size; uniform sampler2D picture, hidden, flats; uniform vec4 at, ink; uniform float tint, alpha; uniform bool painted, isFloor;
out vec4 result;
void main() {
  vec4 plain = vec4(shown, 1.0);
  if (isFloor) plain = texture(flats, spot);
  if (ink.a > 0.0) plain = ink;
  else if (painted && seen > 0.5) {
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
layout(location = 0) in vec3 place; layout(location = 1) in vec3 normal; layout(location = 2) in vec3 outward; layout(location = 3) in vec4 look; // on the swatch, which, shine
uniform float outline, ground;
out vec3 facing; out vec2 uv; flat out float swatch; out float shine; out float height;
vec3 turned(vec3 n) { return vec3(turn.x * n.x - turn.y * n.y, turn.y * n.x + turn.x * n.y, n.z); }
void main() {
  vec3 p = onPicture(place, turn), o = turned(outward);
  vec2 away = vec2(o.x - o.y, (o.x + o.y) * 0.5 - o.z * 1.2247);
  if (outline > 0.0) p += vec3(away / max(length(away), 0.001) * outline, -1.5);
  facing = turned(normal); uv = look.xy; swatch = look.z; shine = look.w; height = (place.z - ground) / 1.2247;
  gl_Position = onScreen(p);
}`, `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
in vec3 facing; in vec2 uv; flat in float swatch; in float shine; in float height;
uniform sampler2DArray swatches; uniform float outline, alpha, across, bright, soft;
out vec4 result;
const float ORDER[16] = float[](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
void main() {
  float dither = ORDER[(int(gl_FragCoord.y) % 4) * 4 + int(gl_FragCoord.x) % 4] / 16.0;
  if (alpha <= dither) discard;
  if (outline > 0.0) { result = vec4(0.052, 0.055, 0.063, 1.0); return; }
  int which = int(swatch + 0.5);
  vec4 paint = texture(swatches, vec3((floor(uv) + 0.5) / across, float(which)));
  vec3 color = paint.rgb;
  if (paint.a < 0.5) { result = vec4(color, 1.0); return; } // it shines by itself
  vec3 n = normalize(facing), sun = normalize(vec3(-0.05, 0.62, 0.78));
  float lit = max(0.0, dot(n, sun)), gloss = pow(max(0.0, dot(n, normalize(sun + vec3(0.61237, 0.61237, 0.5)))), 28.0);
  float light = (mix(0.34, 0.76, soft) + mix(1.2, 0.55, soft) * pow(lit, 1.3) + 0.12 * max(0.0, -0.7 * n.y - 0.2 * n.x)) * mix(0.72 + 0.28 * min(1.0, height / 22.0), 1.0, soft);
  light *= bright;
  light = (floor(light * 9.0 + dither * 0.2) + 0.6) / 9.0;
  color *= light * (1.0 + max(0.0, 1.0 - light) * vec3(-0.18, 0.0, 0.12) + max(0.0, light - 1.0) * vec3(0.1, 0.0, -0.12));
  result = vec4(color + (gloss * 0.3 + shine * lit * lit * 0.32) * vec3(1.0, 0.93, 0.74), 1.0);
}`];
let FIGURES = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec2 corner;
out vec2 uv;
void main() { uv = corner; gl_Position = onScreen(place); }`, `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D sheet; out vec4 result;
void main() { result = texture(sheet, uv); if (result.a < 0.02) discard; }`]; // premultiplied

export class Space {
  // Throws if the browser has no WebGL 2
  constructor(canvas) {
    let gl = (this.gl = canvas.getContext('webgl2', { antialias: true }));
    if (!gl) throw new Error("This browser can't show 3D (WebGL 2)");
    this.canvas = canvas;
    this.boxes = this._program(BOXES);
    this.figures = this._program(FIGURES);
    this.shapes = this._program(MODELS);
    this.models = [];
    this.textures = new Map(); // by image, canvas or sheet
    this.groups = [];
    this.figureBuffer = gl.createBuffer();
    this.figureArray = gl.createVertexArray();
    gl.bindVertexArray(this.figureArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.figureBuffer);
    for (let [i, n, from] of [[0, 3, 0], [1, 2, 12]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, 20, from);
    let ring = Object.assign(document.createElement('canvas'), { width: 48, height: 24 }), c = ring.getContext('2d');
    c.ellipse(24, 12, 21.5, 9.5, 0, 0, 7);
    Object.assign(c, { fillStyle: '#fcd34d66', strokeStyle: '#fbbf24', lineWidth: 4 }), c.fill(), c.stroke();
    this.ring = ring;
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
  // A box with a model, as from helpers/models.js, shows as that. swatches are theirs.
  load({ view, side = 0, tile, flats, rects, boxes, floorPicture, slab = 0, swatches }) {
    let { gl } = this, { floor } = view, groups = new Map(), old = this.groups;
    this._drop();
    Object.assign(this, { view, side, middle: [floor.width / 2, floor.height / 2, ...view.to(floor.width / 2, floor.height / 2)], size: [view.width, view.height, view.width + view.height + 2000] });
    Object.assign(this.canvas, { width: view.width, height: view.height });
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
    this._hide();
  }

  // The things with a model, alone, for when only those changed: [{ rect, start, model }]
  shape(boxes, swatches) {
    let { gl } = this, had = this.models;
    for (let m of had) gl.deleteVertexArray(m.array), gl.deleteBuffer(m.buffer);
    if (boxes.length && this.swatches?.from !== swatches) {
      let texture = gl.createTexture(), { size, names, pixels } = swatches;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, size, size, names.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      for (let name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, gl.NEAREST);
      if (this.swatches) gl.deleteTexture(this.swatches.texture);
      this.swatches = { from: swatches, texture, size };
    }
    this.models = boxes.map(({ rect, start, model }) => {
      let mesh = stand(meshOf(model, swatches.names), model, rect), array = gl.createVertexArray(), buffer = gl.createBuffer(), key = `${model.name} ${rect.x} ${rect.y} ${start}`;
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
      for (let [i, n, from] of [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 4, 9]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, from * 4);
      return { outline: model.outline ?? 1.1, light: model.light ?? 1, soft: model.soft || 0, cutaway: model.cutaway, key, rect, start, array, buffer, count: mesh.length / STRIDE, alpha: had.find(m => m.key === key)?.alpha };
    });
  }

  _models(turn) {
    let { gl } = this, shown = this.models.filter(m => m.alpha > 0), { to } = this.shapes;
    if (!shown.length) return;
    let shadows = shown.filter(m => m.alpha === 1).map(({ soft, rect: { x, y, w, h, under, bottom } }) => ({ source: soft > 0.4 ? this.softShadow : this.shadow, corners: [[x - 7, y - 7], [x + w + 7, y - 7], [x + w + 7, y + h + 7], [x - 7, y + h + 7]].map(([px, py], i) => [...this._onPicture(px, py, under || bottom || 0, turn, 1), ...[[0, 0], [1, 0], [1, 1], [0, 1]][i]]) }));
    this._use(turn, this.shapes);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.swatches.texture);
    gl.uniform1i(to.swatches, 0);
    gl.uniform1f(to.across, this.swatches.size);
    for (let m of shown) {
      gl.bindVertexArray(m.array);
      gl.uniform1f(to.alpha, m.alpha);
      gl.uniform1f(to.ground, m.rect.under || m.rect.bottom || 0);
      gl.uniform1f(to.bright, m.light);
      gl.uniform1f(to.soft, m.soft);
      for (let [outline, side] of [[m.outline, gl.FRONT], [0, gl.BACK]]) (outline || side === gl.BACK) && (gl.uniform1f(to.outline, outline), gl.cullFace(side), gl.drawArrays(gl.TRIANGLES, 0, m.count));
    }
    gl.cullFace(gl.BACK);
    // After what they fall on, which can be other models, and without getting in the way of what's drawn later
    gl.depthMask(false);
    this._quads(shadows, turn);
    gl.depthMask(true);
  }

  // Where a place is on the picture, and how near
  _onPicture(x, y, z, turn, nearer = 0) {
    let [cx, cy, mx, my] = this.middle, u = turn[0] * (x - cx) - turn[1] * (y - cy), v = turn[1] * (x - cx) + turn[0] * (y - cy);
    return [mx + u - v, my + (u + v) / 2 - z, u + v + z + nearer];
  }

  // For each picture, how near its frontmost thing is at every pixel, from where it was painted
  _hide() {
    let { gl } = this, [width, height] = this.size, frame = gl.createFramebuffer();
    this.hidden = new Map();
    this._use(QUARTERS[this.side]);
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
      gl.uniform2f(this.boxes.to.turn, ...QUARTERS[picture.side ?? this.side]);
      gl.uniform1i(this.boxes.to.painted, 0);
      gl.uniform1i(this.boxes.to.isFloor, 0);
      gl.uniform4f(this.boxes.to.ink, 1, 1, 1, 1); // all of it, whatever its color
      for (let g of this.groups) if (g.of?.key === picture.key) gl.drawArrays(gl.TRIANGLES, g.faces.from, g.faces.count);
      this.hidden.set(picture.key, texture);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(frame);
  }

  _use(turn, { program, to } = this.boxes) {
    let { gl } = this;
    gl.useProgram(program);
    gl.uniform2f(to.turn, ...turn);
    gl.uniform4f(to.middle, ...this.middle);
    gl.uniform3f(to.size, ...this.size);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.frontFace(gl.CW);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (program !== this.boxes.program) return void gl.disable(gl.CULL_FACE);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(this.array);
    for (let [name, i] of [['picture', 0], ['flats', 1], ['hidden', 2]]) gl.uniform1i(to[name], i);
    gl.uniform1f(to.nearer, 0);
    gl.uniform2f(to.from, ...QUARTERS[this.side]);
    gl.uniform1i(to.side, this.side);
    gl.uniform1f(to.alpha, 1);
    gl.uniform4f(to.ink, 0, 0, 0, 0);
  }

  // yaw: in quarter turns. cut: from how high up everything is off, or undefined. painted: whether paintings show, with
  // tint from 0 to 1 of the colors over them. figures: { x, y, up, height, sheet: an image, column, row, chosen }.
  // whole: walls with a cutaway show from behind too. now: ms, for fading, or Infinity to be done with it. Says whether it's still fading.
  draw({ yaw = 0, cut, painted, tint = 0, lines = false, figures = [], whole, now }) {
    let { gl } = this, angle = (yaw * Math.PI) / 2, turn = [Math.cos(angle), Math.sin(angle)], passed = Math.min(1, (now - (this.last ?? now)) / FADE), busy = false;
    if (now === Infinity) passed = 1;
    else this.last = now;
    for (let g of this.groups) {
      let to = cut !== undefined && g.start >= cut && !g.isFloor && !(painted && g.of && !g.of.from) ? 0 : 1;
      g.alpha ??= to; // new ones don't fade in
      g.alpha = to ? Math.min(1, g.alpha + passed) : Math.max(0, g.alpha - passed);
      if (g.alpha !== to) busy = true;
    }
    for (let m of this.models) {
      let to = (cut !== undefined && m.start >= cut) || (m.cutaway && !whole && !showsFront(m.rect.facing, turn)) ? 0 : 1;
      m.alpha ??= to;
      m.alpha = to ? Math.min(1, m.alpha + passed) : Math.max(0, m.alpha - passed);
      if (m.alpha !== to) busy = true;
    }
    if (!busy) this.last = undefined;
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
    this._use(turn);
    gl.disable(gl.BLEND);
    for (let g of this.groups) if (g.alpha === 1) group(g), ink(g);
    this._models(turn);
    this._figures(figures, turn);
    // What's fading is drawn as a whole, so that its own insides don't show through it.
    this._use(turn);
    let fading = this.groups.filter(g => g.alpha > 0 && g.alpha < 1);
    gl.colorMask(false, false, false, false);
    fading.forEach(group);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
    for (let g of fading) group(g), ink(g);
    return busy;
  }

  // Characters stand upright and always face the camera. What of them is below their position, the tips of their feet, lies on
  // the ground in front of them.
  _figures(list, turn) {
    let quads = [];
    let quad = (source, left, right, top, bottom, nearTop, nearBottom, [u0, v0, u1, v1]) => {
      quads.push({ source, small: source !== this.ring, corners: [[left, top, nearTop, u0, v0], [right, top, nearTop, u1, v0], [right, bottom, nearBottom, u1, v1], [left, bottom, nearBottom, u0, v1]] });
    };
    for (let { x, y, up, height, sheet, column, row, chosen } of list) {
      let [across, along, near] = this._onPicture(x, y, up, turn), px = Math.round(across), py = Math.round(along), wide = (height * sheet.naturalWidth) / sheet.naturalHeight / 2;
      let above = Math.round((height * 46) / 56), below = height - above, split = (row + above / height) / 4;
      if (chosen) quad(this.ring, px - 12, px + 12, py - 6, py + 6, near - 12 + 8, near + 12 + 8, [0, 0, 1, 1]);
      let front = near + 3 * NEAR;
      quad(sheet, px - wide, px + wide, py - above, py, front + above, front, [column / 4, row / 4, (column + 1) / 4, split]);
      quad(sheet, px - wide, px + wide, py, py + below, front, front + 2 * below, [column / 4, split, (column + 1) / 4, (row + 1) / 4]);
    }
    this._quads(quads, turn);
  }

  // Flat pictures: { source, small, corners: four [x, y, how near, u, v], on the picture and on the source }
  _quads(quads, turn) {
    if (!quads.length) return;
    let { gl } = this, data = quads.flatMap(({ corners: [a, b, c, e] }) => [...a, ...b, ...c, ...a, ...c, ...e]);
    let textures = quads.map(({ source, small }) => this._texture(source, { small, premultiplied: true }));
    this._use(turn, this.figures);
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
  close() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
