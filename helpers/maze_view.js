// Draws mazes (helpers/maze.js) as seen from inside, with WebGL 2 and no library: every room with its subroom's boxes, 3D models and
// characters. Heights are true here, so a room's heights go by RISE (helpers/model.js). Places are px from the middle of the room at 0, 0.
import { OPEN, angleOf, centerOf, cornersOf, isCorner, leadsNowhere, longOf, stepOf, toMaze, turned, typeOf, wallOf } from './maze.js';
import { CARD, RISE, STRIDE as LONG, TINTED, bonesOf, coatsOf, glowsOf, inState, meshOf, standing, statesOf } from './model.js';
import { loopOf, wave } from './ambience.js';
import { keyOf as sheetOf } from './characters.js';
import { sideOf } from './ways.js';
import { facesOf, flickerAt } from './space.js';
import { settle } from './view.js';
import { framesOf, placeOf, through } from './turrets.js';
import { facingOf } from './zone.js';
import { valuesOf, withValues } from './variables.js';

// mist: near the ground and up high. sun: what falls through the leaves. shade: everywhere else. far: px until things fade
let MOODS = {
  plain: { low: [0.66, 0.76, 0.84], high: [0.72, 0.86, 0.98], sun: [0.8, 0.77, 0.66], shade: [0.66, 0.7, 0.78], far: 4200, beam: [1, 1, 0.9], clear: true },
  emerald: { low: [0.25, 0.62, 0.45], high: [0.6, 0.9, 0.66], sun: [1.24, 1.26, 0.82], shade: [0.6, 0.8, 0.66], far: 1650, beam: [0.72, 1, 0.62] },
  dusk: { low: [0.5, 0.3, 0.2], high: [0.98, 0.7, 0.4], sun: [1.6, 1.05, 0.56], shade: [0.66, 0.5, 0.46], far: 1600, beam: [1, 0.7, 0.36] },
  azure: { low: [0.05, 0.14, 0.27], high: [0.2, 0.42, 0.62], sun: [0.62, 0.92, 1.24], shade: [0.2, 0.32, 0.5], far: 1500, beam: [0.42, 0.7, 1] },
  cavern: { low: [0.02, 0.05, 0.06], high: [0.03, 0.08, 0.09], sun: [1, 1.12, 1.12], shade: [0.52, 0.66, 0.7], far: 1900, beam: [0.4, 0.9, 0.85], clear: true },
};
let HEAD = `#version 300 es
precision highp float; precision highp sampler2D; precision highp sampler2DArray;
uniform mat4 clip; uniform vec3 eye; uniform float t, loop; uniform vec3 low, high, sun, shade; uniform float far, roof; uniform sampler2D noise;
vec3 misty(vec3 way) { return mix(low, high, smoothstep(-0.16, 0.42, way.z)); }
vec3 fogged(vec3 c, vec3 at) { vec3 way = at - eye; float d = length(way) / far, f = 1.0 - exp(-d * d * 1.5); f = max(f, smoothstep(520.0, 860.0, at.z) * roof); return mix(c, misty(way / max(1.0, length(way))), clamp(f, 0.0, 1.0)); }
// As in helpers/ambience.js, for recordings that repeat without a seam
float whole(float f) { return loop > 0.0 ? floor(f * loop + 0.5) / loop : f; }
float wave(float f) { return loop > 0.0 ? max(1.0, floor(f * loop / 6.2831853 + 0.5)) * 6.2831853 / loop : f; }
float dapple(vec2 p) { vec2 q = p / 620.0; float n = texture(noise, q + t * vec2(whole(0.004), whole(0.002))).r * 0.6 + texture(noise, q * 2.7 - vec2(t * whole(0.006), 0.0)).g * 0.4; return smoothstep(0.44, 0.68, n); }
`;
let THINGS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec3 normal; layout(location = 2) in vec2 uv; layout(location = 3) in vec2 more;
layout(location = 4) in vec4 m0; layout(location = 5) in vec4 m1; layout(location = 6) in vec4 m2; layout(location = 7) in vec4 own; layout(location = 8) in vec2 dye;
out vec3 at, facing; out vec2 on; out float light, tint; flat out vec2 dyed;
void main() {
  dyed = dye;
  vec4 p = vec4(place, 1.0); at = vec3(dot(m0, p), dot(m1, p), dot(m2, p));
  facing = normalize(vec3(dot(m0.xyz, normal), dot(m1.xyz, normal), dot(m2.xyz, normal)));
  // Along the plane of the leaves only, or else those right behind one another would take turns in front
  vec2 wind = more.x * vec2(sin(t * wave(1.1) + at.x * 0.012 + own.x * 6.0), cos(t * wave(0.9) + at.y * 0.013)) * 0.85, across = facing.xy / max(length(facing.xy), 0.001);
  at.xy += wind - across * dot(wind, across);
  on = uv;
  light = more.y; tint = own.x; gl_Position = clip * vec4(at, 1.0);
}`, HEAD + `
in vec3 at, facing; in vec2 on; in float light, tint; flat in vec2 dyed; uniform sampler2D paint; uniform int mode; out vec4 result;
${TINTED}void main() {
  vec4 c = texture(paint, on); c.rgb = tinted(c.rgb / max(c.a, 0.004), dyed);
  if (mode == 1) { c.a = clamp((c.a - 0.5) / max(fwidth(c.a), 0.0001) + 0.5, 0.0, 1.0); if (c.a < 0.1) discard; }
  vec3 n = normalize(facing); float up = n.z * 0.5 + 0.5, lit = dapple(at.xy + at.z * vec2(0.5, 0.35)) * (0.35 + 0.65 * max(0.0, dot(n, normalize(vec3(-0.4, -0.3, 0.86)))));
  vec3 k = shade * (0.66 + 0.5 * up) + sun * lit * 0.62;
  c.rgb *= k * light * (0.94 + 0.12 * fract(tint * 7.3));
  float round = length(at.xy - eye.xy); if (mode == 2) c.rgb *= 0.5 + 0.5 * smoothstep(40.0, 520.0, round); // darker at one's feet
  result = vec4(fogged(c.rgb, at), mode == 1 || mode == 2 ? c.a : 1.0);
}`];
// The ground: grass everywhere, and each room's own floor over it, running out at the edges. Also shadows under things (kind 1).
// What recolors a ground, as the CSS filters hue-rotate, saturate and brightness do one after the other. Rows of a matrix
export function toneOf({ hue = 0, color = 100, light = 100 } = {}) {
  let c = Math.cos((hue * Math.PI) / 180), n = Math.sin((hue * Math.PI) / 180), s = color / 100, l = [0.213, 0.715, 0.072];
  let turn = [[0.787, -0.213, -0.213], [-0.715, 0.285, -0.715], [-0.072, -0.072, 0.928]], lean = [[-0.213, 0.143, -0.787], [-0.715, 0.14, 0.715], [0.928, -0.283, 0.072]];
  let H = [0, 1, 2].map(i => [0, 1, 2].map(j => l[j] + c * turn[j][i] + n * lean[j][i])), A = [0, 1, 2].map(i => [0, 1, 2].map(j => l[j] * (1 - s) + (i === j ? s : 0)));
  return A.flatMap(row => [0, 1, 2].map(j => ((row[0] * H[0][j] + row[1] * H[1][j] + row[2] * H[2][j]) * light) / 100));
}
let FLOOR = [HEAD + `
layout(location = 0) in vec2 place; layout(location = 1) in float thick; out vec3 at; out float edge; out vec2 spot;
void main() { at = vec3(place, 0.0); edge = thick; spot = vec2(0.0); gl_Position = clip * vec4(at, 1.0); }`, HEAD + `
in vec3 at; in float edge; uniform sampler2D paint; uniform bool shadow, flats; uniform mat3 tone; uniform vec4 lies, size; out vec4 result;
void main() {
  if (shadow) { float a = clamp(edge, 0.0, 1.0); result = vec4(fogged(shade * vec3(0.02, 0.07, 0.05), at), a * a * 0.62); return; }
  float broad = texture(noise, at.xy / 1700.0).r, lit = dapple(at.xy), round = length(at.xy - eye.xy);
  if (flats) { // a subroom's own colors, with nothing painted over them
    vec2 p = at.xy - lies.xy; p = vec2(lies.z * p.x + lies.w * p.y, lies.z * p.y - lies.w * p.x) / size.xy + 0.5; vec4 own = texture(paint, p);
    if (own.a < 0.5) discard;
    result = vec4(fogged(own.rgb * (shade * (0.8 + broad * 0.3) + sun * lit * 0.5), at), 1.0); return;
  }
  vec3 c = max(tone * texture(paint, at.xy / 400.0).rgb, 0.0), wide = textureLod(paint, at.yx / 2300.0 + 0.37, 5.0).rgb, mean = textureLod(paint, vec2(0.5), 12.0).rgb; c *= mix(1.0, wide.g / max(mean.g, 0.05), 0.8); // its own soft patches, much larger, hide that it repeats
  c *= (shade * (0.72 + broad * 0.5) + sun * lit * 0.72) * (0.42 + 0.72 * smoothstep(20.0, 560.0, round));
  result = vec4(fogged(c, at), smoothstep(0.0, 1.0, edge * 1.4 + broad * 0.8 - 0.45));
}`];
let WATER = [FLOOR[0].replace('at = vec3(place, 0.0)', 'at = vec3(place, 3.0)'), HEAD + `
in vec3 at; in float edge; out vec4 result;
void main() {
  vec3 way = normalize(at - eye); vec2 q = at.xy / 260.0; vec2 slope = (texture(noise, q + vec2(t * whole(0.02), 0.0)).ba + texture(noise, q * 1.7 - vec2(0.0, t * whole(0.017))).ba - 1.0) * 0.5;
  vec3 n = normalize(vec3(slope * 0.5, 1.0)), back = reflect(way, n); float shine = 0.12 + 0.75 * pow(1.0 - max(0.0, dot(-way, n)), 3.0);
  vec3 deep = mix(low * 0.22, low * vec3(0.5, 0.85, 0.9), dapple(at.xy) * 0.5), sky = misty(vec3(back.xy, abs(back.z))) * (0.7 + 0.5 * texture(noise, at.xy / 300.0 + back.xy).r);
  float glint = pow(max(0.0, dot(back, normalize(vec3(-0.4, -0.3, 0.6)))), 60.0) + smoothstep(0.62, 0.7, slope.x + slope.y + 0.5) * 0.25;
  result = vec4(fogged(mix(deep, sky, shine) + sun * glint * 0.7, at), clamp(edge * 5.0, 0.0, 0.94));
}`];
let SKY = [`#version 300 es
precision highp float; uniform vec3 right, up, ahead; out vec3 way;
void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0; way = ahead + right * p.x + up * p.y; gl_Position = vec4(p, 1.0, 1.0); }`, HEAD + `
in vec3 way; out vec4 result; void main() { vec3 w = normalize(way); result = vec4(misty(w) * (1.0 + 0.12 * smoothstep(0.4, 0.8, texture(noise, w.xy / (abs(w.z) + 0.3) * 0.3).r)), 1.0); }`];
// Light in the air: soft quads, and specks that float
let LIGHTS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec2 corner; layout(location = 2) in vec4 color; out vec2 uv; out vec4 tint; out vec3 at;
void main() { uv = corner; tint = color; at = place; gl_Position = clip * vec4(place, 1.0); vec3 way = eye - place; vec4 nearer = clip * vec4(place + way * min(0.5, 70.0 / max(1.0, length(way))), 1.0); if (gl_Position.w > 0.0 && nearer.w > 0.0) gl_Position.z = nearer.z / nearer.w * gl_Position.w; } // as if it were nearer, or what it shines on would cut it off in a straight line`, HEAD + `
in vec2 uv; in vec4 tint; in vec3 at; out vec4 result;
void main() { float a = tint.a > 0.5 ? pow(max(0.0, 1.0 - length(uv)), 1.8) : pow(max(0.0, 1.0 - abs(uv.x)), 1.5) * smoothstep(-1.0, -0.7, uv.y) * smoothstep(1.0, 0.1, uv.y) * (0.7 + 0.3 * texture(noise, at.xy / 500.0 + t * whole(0.01)).r); a *= exp(-length(at - eye) / far); result = vec4(tint.rgb * a, 0.0); }`];
let MOTES = [HEAD + `
uniform float dense; out float much;
void main() {
  float i = float(gl_VertexID); vec3 s = fract(sin(vec3(i * 12.98, i * 78.23, i * 37.71)) * 43758.545), box = vec3(1500.0, 1500.0, 460.0);
  vec3 p = s * box + vec3(sin(t * wave(0.3) + i), cos(t * wave(0.23) + i * 1.7), 0.0) * 40.0 + vec3(t * 1500.0 * whole(0.006), t * 1500.0 * whole(0.0027), sin(t * wave(0.4) + i * 2.1) * 30.0);
  p.xy = eye.xy + mod(p.xy - eye.xy + 750.0, 1500.0) - 750.0; float d = distance(p, eye);
  much = (0.35 + 0.65 * abs(sin(t * wave(0.5 + s.x) + i))) * smoothstep(750.0, 250.0, d) * smoothstep(20.0, 90.0, d); gl_Position = clip * vec4(p, 1.0); gl_PointSize = clamp(dense * 3.4 / d, 1.0, 14.0);
}`, HEAD + `
in float much; out vec4 result; void main() { float a = max(0.0, 1.0 - 2.0 * length(gl_PointCoord - 0.5)); result = vec4(high * vec3(1.2, 1.15, 0.8) * a * a * much, 0.0); }`];
let MODELS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec3 normal; layout(location = 2) in vec4 look; layout(location = 4) in vec4 m0; layout(location = 5) in vec4 m1; layout(location = 6) in vec4 m2; layout(location = 8) in vec2 dye;
out vec3 at, facing; out vec2 uv; flat out float swatch; flat out vec2 dyed;
void main() { dyed = dye; vec4 p = vec4(place, 1.0); at = vec3(dot(m0, p), dot(m1, p), dot(m2, p)); facing = vec3(dot(m0.xyz, normal), dot(m1.xyz, normal), dot(m2.xyz, normal)); uv = look.xy; swatch = look.z; gl_Position = clip * vec4(at, 1.0); }`, HEAD + `
in vec3 at, facing; in vec2 uv; flat in float swatch; flat in vec2 dyed; uniform sampler2DArray swatches; uniform float across; out vec4 result;
${TINTED}void main() { vec4 c = texture(swatches, vec3(uv / across, floor(swatch + 0.5))); c.rgb = tinted(c.rgb, dyed); if (c.a < 0.5) { result = vec4(mix(c.rgb, fogged(c.rgb, at), 0.5), 1.0); return; } vec3 n = normalize(facing); c.rgb *= shade * (0.8 + 0.4 * n.z) + sun * (0.25 + 0.75 * dapple(at.xy)) * max(0.0, dot(n, normalize(vec3(-0.4, -0.3, 0.86)))) * 0.8; result = vec4(fogged(c.rgb, at), 1.0); }`];

let rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
function noisePixels(n = 256) { // two kinds, and how the first one slopes. Starts over at its edges
  let made = [1, 2].map(seed => {
    let out = new Float32Array(n * n), least = 1e9, most = -1e9;
    for (let cells = 5, k = 1; cells <= 80; cells *= 2, k *= 0.55) {
      let grid = Float32Array.from({ length: cells * cells }, (_, i) => { let s = Math.sin((i + 1) * 127.1 + cells * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); });
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, at = (p, q) => grid[((j + q) % cells) * cells + ((i + p) % cells)]; a = a * a * (3 - 2 * a), b = b * b * (3 - 2 * b); out[y * n + x] += ((at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b) * k; }
    }
    for (let v of out) least = Math.min(least, v), most = Math.max(most, v);
    return out.map(v => (v - least) / (most - least));
  }), [a, b] = made, out = new Uint8Array(n * n * 4), at = (x, y) => a[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out.set([a[y * n + x] * 255, b[y * n + x] * 255, 127.5 + (at(x - 2, y) - at(x + 2, y)) * 420, 127.5 + (at(x, y - 2) - at(x, y + 2)) * 420].map(v => Math.max(0, Math.min(255, v))), (y * n + x) * 4);
  return out;
}

let STRIDE = 10; // numbers per corner: place 3, normal 3, on the painting 2, how much it sways, light

export class MazeView {
  // swatches: from helpers/models.js. Throws without WebGL 2.
  constructor(canvas, { swatches }) {
    let gl = (this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }));
    if (!gl) throw new Error("This browser can't show 3D (WebGL 2)");
    Object.assign(this, { canvas, from: swatches, names: swatches.names, across: swatches.size, made: new Map(), models: new Map(), rooms: new Map(), boxed: new Map(), paintings: new Map(), sheets: new Map(), last: {} });
    for (let [key, source] of Object.entries({ things: THINGS, floor: FLOOR, water: WATER, sky: SKY, lights: LIGHTS, motes: MOTES, model: MODELS })) this[key] = this._program(source);
    let texture = (kind, fill) => { let x = gl.createTexture(); gl.bindTexture(kind, x); for (let [k, v] of [[gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(kind, k, v); fill(); gl.generateMipmap(kind); return x; };
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this._texture = source => texture(gl.TEXTURE_2D, () => { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true), gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source), gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); let sharp = gl.getExtension('EXT_texture_filter_anisotropic'); if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4); });
    this.noise = texture(gl.TEXTURE_2D, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels()));
    this.swatches = texture(gl.TEXTURE_2D_ARRAY, () => gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, swatches.size, swatches.size, swatches.names.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, swatches.pixels));
    this.instances = gl.createBuffer(), this.flats = gl.createBuffer(), this.flatArray = gl.createVertexArray(), this.lightBuffer = gl.createBuffer(), this.lightArray = gl.createVertexArray(), this.none = gl.createVertexArray();
    gl.bindVertexArray(this.flatArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.flats), gl.enableVertexAttribArray(0), gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0), gl.enableVertexAttribArray(1), gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
    gl.bindVertexArray(this.lightArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuffer);
    for (let [i, n, at] of [[0, 3, 0], [1, 2, 12], [2, 4, 20]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, at);
    gl.bindVertexArray(null);
  }
  close() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }

  _program([vertex, fragment]) {
    let { gl } = this, program = gl.createProgram();
    for (let [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      let shader = gl.createShader(type);
      gl.shaderSource(shader, source), gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`3D: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`3D: ${gl.getProgramInfoLog(program)}`);
    let to = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) { let { name } = gl.getActiveUniform(program, i); to[name] = gl.getUniformLocation(program, name); }
    return { program, to };
  }
  // those of models have 2 more numbers per corner: their tint
  _shape(corners, model, each = STRIDE) {
    let { gl } = this, long = each * 4, array = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(array), gl.bindBuffer(gl.ARRAY_BUFFER, buffer), gl.bufferData(gl.ARRAY_BUFFER, corners instanceof Float32Array ? corners : new Float32Array(corners), gl.STATIC_DRAW);
    for (let [i, n, at] of (model ? [[0, 3, 0], [1, 3, 12], [2, 4, 24]] : [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 2, 32]]).concat(each > STRIDE ? [[8, 2, 40]] : [])) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, long, at);
    for (let i of [4, 5, 6, 7]) gl.enableVertexAttribArray(i), gl.vertexAttribDivisor(i, 1);
    return { array, buffer, count: corners.length / each };
  }
  // The texture of a painting, or of one color, '#rrggbb'. One that isn't loaded yet has its usual color.
  _paint(name) {
    let img = name[0] !== '#' && this.from.paintings.get(name), key = img ? name : name[0] === '#' ? name : `${name}?`;
    if (!this.paintings.has(key)) {
      let i = this.names.indexOf(name) * this.across * this.across * 4, color = name[0] === '#' ? rgb(name).map(n => n * 255) : i >= 0 ? [...this.from.pixels.subarray(i, i + 3)] : [110, 114, 106];
      this.paintings.set(key, this._texture(img || new ImageData(new Uint8ClampedArray([...color, 255]), 1)));
    }
    return this.paintings.get(key);
  }
  setModels(models) { this.models = models, this.made.clear(), this.rooms.clear(); }
  _model(id, state, values) {
    let whole = this.models.get(id), from = withValues(whole, values);
    if (!from?.parts.length) return null;
    state = from.animations?.find(a => a.name === state)?.states[0] ?? state; // animations stand still here, at their first state
    let states = statesOf(from), key = `${id} ${states.includes(state) ? state : states[0] || ''}${whole.variables && values ? ` ${JSON.stringify(valuesOf(whole, values))}` : ''}`;
    if (!this.made.has(key)) {
      let model = inState(from, states.includes(state) ? state : states[0]);
      this.made.set(key, bonesOf(model).map(bone => {
        let shapes = coatsOf(meshOf(bone.model, this.names), this.names).map(({ painting, card, lying, mesh }) => {
          let count = mesh.length / LONG, each = STRIDE + 2, data = new Float32Array(count * each), water = !!painting?.endsWith('/water');
          for (let i = 0, a = 0, b = 0; i < count; i++, a += LONG, b += each) {
            data.set(mesh.subarray(a + 14, a + 16), b + 10);
            data.set(mesh.subarray(a, a + 6), b);
            if (painting) data.set([mesh[a + 9] / 64, mesh[a + 10] / 64, card && !lying ? mesh[a + 12] - CARD : 0, mesh[a + 13]], b + 6); else data.set(mesh.subarray(a + 9, a + 13), b + 6);
          }
          return water ? { water: Array.from({ length: count }, (_, i) => [...data.subarray(i * each, i * each + 3)]) } : { painting, card, lying, ...this._shape(data, !painting, each) };
        });
        return { ...bone, shapes, glows: glowsOf(bone.model).map(({ at, part }) => ({ at, radius: part.radius, height: part.height ?? part.radius, beam: part.beam, rgb: rgb(part.color || '#ffd98a'), strength: part.strength ?? 0.6, flicker: part.flicker || 0 })) };
      }));
    }
    return this.made.get(key);
  }
  // A subroom's boxes with models: [{ model, x, y, up, turn, scale, key, states }] from its middle, and its other boxes as shapes, one a color
  _boxes(type) {
    if (this.boxed.has(type)) return this.boxed.get(type);
    let { size: [w, h], tiles, colorOf } = this.look, all = settle(type.layers.filter(l => l.visible).flatMap(l => l.rects)), plain = new Map(), models = [];
    for (let r of all) {
      let model = r.model && this.models.get(r.model);
      if (model) { let s = standing(model.size, r); models.push({ model: r.model, x: s.x - w / 2, y: s.y - h / 2, up: s.z, turn: s.turn, scale: s.by, key: r.key, states: r.states, values: r.values }); continue; }
      if (!tiles) continue;
      if (!plain.has(r.color)) plain.set(r.color, []);
      for (let { points: p, normal: [nx, ny] } of facesOf(r)) for (let i of [0, 1, 2, 0, 2, 3]) plain.get(r.color).push(p[i][0] - w / 2, p[i][1] - h / 2, p[i][2] / RISE, nx, ny, nx || ny ? 0 : 1, 0, 0, 0, 1);
    }
    let out = { models, shapes: [...plain].map(([color, corners]) => ({ painting: colorOf(color), ...this._shape(corners) })) };
    this.boxed.set(type, out);
    return out;
  }

  // look: { size: [w, h] of a room's floor, tiles: whether boxes without a model show, colorOf(name) gives '#rrggbb', floors: Map of a
  // subroom's id to a canvas with its floor's colors, sheets: Map of a character's name to { img } }
  load(maze, look) { if (this.maze === maze && this.look === look) return; for (let { shapes } of this.boxed.values()) for (let s of shapes) this.gl.deleteVertexArray(s.array), this.gl.deleteBuffer(s.buffer); this.maze = maze, this.look = look, this.rooms.clear(), this.boxed.clear(); for (let x of this.own?.values() || []) this.gl.deleteTexture(x); this.own = new Map(); }

  // What a room is drawn with: numbers for each shape, and the flat things
  _room(room) {
    if (this.rooms.has(room.id)) return this.rooms.get(room.id);
    let { maze: d } = this, type = typeOf(d, room.type), lists = new Map(), shadows = [], water = [], glows = [], n = 0, c = centerOf(d, room), whole = angleOf(d, room.turn), long = longOf(d);
    let add = (shape, m, seed) => { if (!lists.has(shape)) lists.set(shape, []); lists.get(shape).push(...m, seed, 0, 0, 0); };
    let disc = (list, x, y, r, strong) => { for (let i = 0; i < 14; i++) { let [a, b] = [i, i + 1].map(k => (k / 14) * 2 * Math.PI); list.push(x, y, strong, x + Math.cos(a) * r, y + Math.sin(a) * r, 0, x + Math.cos(b) * r, y + Math.sin(b) * r, 0); } };
    let put = ({ model: id, x, y, up = 0, turn, scale, state, values }, wall) => {
      let bones = this._model(id, state, values), seed = (++n * 0.6180339) % 1;
      if (!bones) return;
      let frames = framesOf(bones, {}, placeOf(x, y, up, turn, scale)), { size, solid } = this.models.get(id), some = false;
      bones.forEach((b, i) => {
        for (let s of b.shapes) if (s.water) for (let p of s.water) water.push(...through(frames[i], p).slice(0, 2), 1); else add(s, frames[i], seed), some = true;
        for (let g of b.glows) glows.push({ ...g, at: through(frames[i], g.at), radius: g.radius * scale, height: g.height * scale, seed });
      });
      if (!wall && some && up < 70) disc(shadows, x, y, ((solid ?? Math.min(size[0], size[1]) * 0.3) * 1.9 + 24) * scale, size[2] > 35 ? 0.9 : 0.35);
    };
    // A wall's model at a place, from the middle of the wall's foot, with its front toward where `a` comes from
    let wall = (id, [x, y], a) => { let m = this.models.get(id); if (m) put({ model: id, x, y, turn: a, scale: long / m.size[0] }, true); };
    for (let i = 0; i < d.sides; i++) {
      let a = angleOf(d, i), its = wallOf(d, room, i), out = far => { let [x, y] = turned([0, -far], a); return [c[0] + x, c[1] + y]; }, nowhere = leadsNowhere(d, room, i) || (room.portals?.[i] && room.doors[i] === OPEN); // behind a portal there's nothing either
      wall(its[room.doors[i]], out(d.radius), a);
      if (nowhere) wall(its.closed, out(d.radius + 330), a); // so that one doesn't look out of the maze
      // Across a corner, two rooms side by side leave a hole on the sides of the junction where there's none
      if (isCorner(d, i) && room.doors[i] === OPEN && !nowhere) for (let k of [-1, 1]) { let [q, r] = stepOf(d, (i + k + d.sides) % d.sides), to = d.rooms.some(x => x.q === room.q + q && x.r === room.r + r); if (!to) { let b = a + k * 90, p = turned([0, -d.radius * Math.SQRT2], a), e = turned([0, -long / 2], b); wall(its.closed, [c[0] + p[0] + e[0], c[1] + p[1] + e[1]], b); } }
    }
    let { models, shapes } = this._boxes(type), m = placeOf(...c, 0, whole, 1);
    for (let s of shapes) add(s, m, 0);
    for (let o of models) { let [x, y] = toMaze(d, room, [o.x, o.y]); put({ ...o, x, y, turn: o.turn + whole, state: room.states[o.key] ?? o.states?.[0]?.name }); }
    let rim = cornersOf(d, c, d.radius + 60), core = cornersOf(d, c, d.radius - 90), edge = cornersOf(d, c), floor = [], own = [];
    for (let i = 0; i < d.sides; i++) { let j = (i + 1) % d.sides, v = ([x, y], e) => [x, y, e]; floor.push(...v(c, 1), ...v(core[i], 1), ...v(core[j], 1), ...v(core[i], 1), ...v(rim[i], 0), ...v(rim[j], 0), ...v(core[i], 1), ...v(rim[j], 0), ...v(core[j], 1)), own.push(...v(c, 1), ...v(edge[i], 1), ...v(edge[j], 1)); }
    let people = type.sprites.map(s => { let [x, y] = toMaze(d, room, [s.x - this.look.size[0] / 2, s.y - this.look.size[1] / 2]); return { x, y, high: s.height, sheet: sheetOf(s, true), turn: whole + { down: 180, left: 270, up: 0, right: 90 }[sideOf(s.dir)] }; });
    for (let p of people) disc(shadows, p.x, p.y, p.high * 0.3, 0.8);
    let out = { lists: [...lists].map(([shape, l]) => [shape, new Float32Array(l)]), shadows, water, glows, floor: type.ground ? floor : own, ground: type.ground, tone: type.tone, type: type.id, turn: whole, people, c };
    this.rooms.set(room.id, out);
    return out;
  }
  // A character stands as a picture that faces the viewer, from the side that they're seen from
  _person(sheet, row) {
    let { img, columns = 4, rows = 4, stand, tall = 1 } = this.look.sheets?.get(sheet) || {}, column = (stand?.from ?? 2) + 0.5, key = `${sheet} ${row}`;
    if (!img) return null;
    if (!this.sheets.has(key)) { let out = [], w = (img.width / columns / (img.height / rows)) * tall; for (let [x, z] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 0], [0.5, 1], [-0.5, 1]]) out.push(x * w, 0, z * tall, 0, 0.3, 0.9, (column + x * 0.98) / columns, (row + 0.99 - z * 0.98) / rows, 0, 1.05); if (!this.paintings.has(sheet)) this.paintings.set(sheet, this._texture(img)); this.sheets.set(key, { painting: sheet, card: true, person: true, ...this._shape(out) }); }
    return this.sheets.get(key);
  }

  // camera: { x, y, z, yaw, pitch, roll, fov }
  draw({ camera, t = 0 }) {
    let { gl, canvas, maze: d } = this, mood = MOODS[d.look] || MOODS.plain, { x, y, z } = camera, { ahead, right, up } = facingOf({ roll: 0, ...camera }), high = Math.tan(((camera.fov || 62) * Math.PI) / 360), wide = (high * canvas.width) / canvas.height;
    let { far } = mood, end = far * 2.6, near = 8, a = (end + near) / (end - near), b = (-2 * end * near) / (end - near), dot = v => v[0] * x + v[1] * y + v[2] * z;
    let clip = new Float32Array([0, 1, 2].flatMap(i => [right[i] / wide, up[i] / high, ahead[i] * a, ahead[i]]).concat([-dot(right) / wide, -dot(up) / high, -dot(ahead) * a + b, -dot(ahead)]));
    gl.viewport(0, 0, canvas.width, canvas.height), gl.clearColor(...mood.low, 1), gl.depthMask(true), gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let use = ({ program, to }) => {
      gl.useProgram(program), gl.uniformMatrix4fv(to.clip, false, clip), gl.uniform3f(to.eye, x, y, z), gl.uniform1f(to.t, t), gl.uniform1f(to.loop, loopOf()), gl.uniform1f(to.far, far), gl.uniform1f(to.roof, mood.clear ? 0 : 0.85);
      for (let k of ['low', 'high', 'sun', 'shade']) if (to[k]) gl.uniform3f(to[k], ...mood[k]);
      gl.activeTexture(gl.TEXTURE1), gl.bindTexture(gl.TEXTURE_2D, this.noise), gl.uniform1i(to.noise, 1), gl.uniform1i(to.paint, 0), gl.activeTexture(gl.TEXTURE0);
      return to;
    };
    let reach = d.radius * 1.75, seen = d.rooms.map(room => { let [cx, cy] = centerOf(d, room), p = [cx - x, cy - y, 250 - z], on = v => v[0] * p[0] + v[1] * p[1] + v[2] * p[2]; return { room, far: Math.hypot(...p), deep: on(ahead), side: Math.abs(on(right)) }; })
      .filter(s => s.far < end + reach && s.deep > -reach && s.side - reach * 1.4 < Math.max(0, s.deep) * wide + reach * 0.4).sort((p, q) => p.far - q.far).map(s => this._room(s.room));
    // All of the same shape together, the nearest first
    let lists = new Map(), total = 0, add = (shape, l) => { if (!lists.has(shape)) lists.set(shape, []); lists.get(shape).push(l); total += l.length; };
    for (let room of seen) for (let [shape, l] of room.lists) add(shape, l);
    for (let room of seen) for (let p of room.people) {
      let toward = (Math.atan2(x - p.x, p.y - y) * 180) / Math.PI, side = (((Math.round((p.turn - toward) / 90) % 4) + 4) % 4), shape = this._person(p.sheet, [2, 1, 0, 3][(side + 2) % 4]);
      if (shape) add(shape, [...placeOf(p.x, p.y, -p.high * 0.02, camera.yaw, p.high * 1.05), 0.5, 0, 0, 0]);
    }
    for (let shape of lists.keys()) if (shape.painting && !shape.person) this._paint(shape.painting); // before anything's bound for drawing
    let data = new Float32Array(total), at = 0;
    for (let [shape, parts] of lists) { let from = at; for (let l of parts) data.set(l, at), at += l.length; lists.set(shape, { from: from * 4, count: (at - from) / 16 }); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances), gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    let triangles = 0, put = (shape, { from, count }) => { gl.bindVertexArray(shape.array), gl.bindBuffer(gl.ARRAY_BUFFER, this.instances); for (let i of [0, 1, 2, 3]) gl.vertexAttribPointer(4 + i, 4, gl.FLOAT, false, 64, from + i * 16); gl.drawArraysInstanced(gl.TRIANGLES, 0, shape.count, count); triangles += (shape.count / 3) * count; };
    let flats = numbers => { gl.bindVertexArray(this.flatArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.flats), gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(numbers), gl.DYNAMIC_DRAW), gl.drawArrays(gl.TRIANGLES, 0, numbers.length / 3); };
    let paint = shape => gl.bindTexture(gl.TEXTURE_2D, shape.person ? this.paintings.get(shape.painting) : this._paint(shape.painting));
    gl.disable(gl.CULL_FACE), gl.disable(gl.BLEND), gl.enable(gl.DEPTH_TEST), gl.depthFunc(gl.LEQUAL);

    // Solid things, then what's cut out along its leaves
    let to = use(this.things);
    for (let pass of [0, 1]) {
      gl.uniform1i(to.mode, pass);
      if (pass) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      for (let [shape, l] of lists) if (shape.painting && !shape.lying && !!shape.card === !!pass) paint(shape), put(shape, l);
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    to = use(this.model);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.swatches), gl.uniform1i(to.swatches, 0), gl.uniform1f(to.across, this.across);
    for (let [shape, l] of lists) if (!shape.painting) put(shape, l);

    // The ground, with what lies on it
    let keyOf = (ground, tone) => JSON.stringify([ground, tone]), around = keyOf(d.ground || '#8b8f86', d.tone), grounds = new Map([[d.ground || '#8b8f86', d.tone], ...seen.filter(s => s.ground).map(s => [s.ground, s.tone])].map(([n, tone]) => [keyOf(n, tone), { texture: this._paint(n), tone: toneOf(tone) }]));
    for (let { type, ground } of seen) if (!ground && !this.own.has(type) && this.look.floors.get(type)) this.own.set(type, this._texture(this.look.floors.get(type)));
    to = use(this.floor);
    gl.uniform1i(to.shadow, 0), gl.uniform1i(to.flats, 0), gl.bindTexture(gl.TEXTURE_2D, grounds.get(around).texture), gl.uniformMatrix3fv(to.tone, true, grounds.get(around).tone);
    let e = end * 1.1; flats([[-e, -e], [e, -e], [e, e], [-e, -e], [e, e], [-e, e]].flatMap(([p, q]) => [x + p, y + q, 9]));
    gl.enable(gl.BLEND), gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE), gl.depthMask(false), gl.enable(gl.POLYGON_OFFSET_FILL), gl.polygonOffset(-1, -2);
    for (let [key, { texture, tone }] of grounds) if (key !== around) { let all = seen.filter(s => s.ground && keyOf(s.ground, s.tone) === key).flatMap(s => s.floor); if (all.length) gl.bindTexture(gl.TEXTURE_2D, texture), gl.uniformMatrix3fv(to.tone, true, tone), flats(all); }
    gl.uniform1i(to.flats, 1), gl.uniform4f(to.size, ...this.look.size, 0, 0);
    for (let s of seen) if (!s.ground && this.own.has(s.type)) { let a = (s.turn * Math.PI) / 180; gl.uniform4f(to.lies, ...s.c, Math.cos(a), Math.sin(a)), gl.bindTexture(gl.TEXTURE_2D, this.own.get(s.type)), flats(s.floor); }
    gl.uniform1i(to.flats, 0);
    let shadows = seen.flatMap(s => s.shadows); gl.uniform1i(to.shadow, 1), gl.polygonOffset(-2, -4); if (shadows.length) flats(shadows);
    let water = seen.flatMap(s => s.water); if (water.length) use(this.water), flats(water);
    to = use(this.things), gl.uniform1i(to.mode, 2), gl.polygonOffset(-3, -6);
    for (let [shape, l] of lists) if (shape.lying) paint(shape), put(shape, l);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    use(this.sky);
    for (let [key, v, k] of [['right', right, wide], ['up', up, high], ['ahead', ahead, 1]]) gl.uniform3f(this.sky.to[key], ...v.map(n => n * k));
    gl.disable(gl.BLEND), gl.bindVertexArray(this.none), gl.drawArrays(gl.TRIANGLES, 0, 3), gl.enable(gl.BLEND);

    gl.blendFunc(gl.ONE, gl.ONE);
    let quads = [], quad = (p, c) => { for (let i of [0, 1, 2, 0, 2, 3]) quads.push(...p[i], ...c); }, corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let s of seen) {
      for (let g of s.glows) { let much = g.strength * flickerAt(t, g.flicker, g.seed * 9); 
        if (g.beam) { let k = g.height / 390, now = much * (1 + 0.45 * Math.sin(t * wave(0.4) + g.at[0] * 0.05)); quad(corners.map(([p, q]) => [g.at[0] + right[0] * p * g.radius + (q + 1) * 95 * k, g.at[1] + right[1] * p * g.radius + (q + 1) * 60 * k, g.at[2] + q * g.height, p, q]), [...g.rgb.map(n => n * now), 0]); continue; }
        quad(corners.map(([p, q]) => [...g.at.map((n, i) => n + right[i] * p * g.radius + up[i] * q * g.height), p, q]), [...g.rgb.map(n => n * much), 1]);
      }
    }
    if (quads.length) use(this.lights), gl.bindVertexArray(this.lightArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuffer), gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(quads), gl.DYNAMIC_DRAW), gl.drawArrays(gl.TRIANGLES, 0, quads.length / 9);
    if (!mood.clear) to = use(this.motes), gl.uniform1f(to.dense, canvas.height), gl.bindVertexArray(this.none), gl.drawArrays(gl.POINTS, 0, 90);
    gl.depthMask(true), gl.bindVertexArray(null);
    this.last = { triangles: Math.round(triangles), things: total / 16, rooms: seen.length, error: gl.getError() };
  }
}
