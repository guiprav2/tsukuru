// Draws a flight zone (helpers/zone.js), with plain WebGL 2: land and sea around the camera, what stands there, and the sky.
//
// The land is a set of square grids, one around the other, each with tiles twice as big as the one inside it. They move along with the
// camera and read their heights from a texture that has the whole zone and starts over at its end, so a zone that repeats costs
// nothing more, and has no seam. Towards its edge, each grid takes on the shape of the next one, so nothing pops up or leaves a crack.
// Where the land is under 0, the grid is flat and shows the sea. Everything is drawn from the camera's place, not from the zone's
// corner, which keeps numbers small, however far one flies.
import { DESTROYED, bonesOf, glowsOf, inState, isThere, meshOf, statesOf, STRIDE, TINTED } from './model.js';
import { again, isLooping, loopOf, rounds } from './ambience.js';
import { placeInAir } from './flight.js';
import { flickerAt } from './space.js';
import { framesOf, placeOf, stepJoints, through } from './turrets.js';
import { BUILT, CELL, CELLS, SEA, families, meetings, pieces as places } from './cells.js';
import { DEEP, GROUNDS, PIECES, PLANTS, TILE, facingOf, landAt, surfaceAt, wrap } from './zone.js';

// How far the sea's pattern has drifted. In a recording that repeats, it goes around in a circle just as fast, as a whole pattern takes minutes
let driftAt = t => { let long = loopOf(), a = (t * 2 * Math.PI) / long, r = (0.0096 * long) / (2 * Math.PI); return long ? [r + r * Math.cos(a), r + r * Math.sin(a)] : [(t * 0.008) % 1, (t * 0.0053) % 1]; };

let ACROSS = 96, LEVELS = 4; // tiles across each grid, which has to be a multiple of 4
export let FARTHEST = 360; // tiles
let SMALLEST = { object: 1.5, plant: 5 }; // px on the screen: what's smaller isn't drawn
let CLOUDS = 16000; // px, how high up they are

// sun: where from, and its color. top, low: the sky's colors, straight up and at the horizon. sea: far down, and near the shore
let rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), unit = v => { let n = Math.hypot(...v); return v.map(x => x / n); };
export let LOOKS = {
  day: { sun: unit([-0.55, -0.35, 0.72]), light: [1.12, 1.06, 0.94], shade: [0.42, 0.48, 0.58], top: rgb('#3f6ea8'), low: rgb('#c3d3dc'), deep: rgb('#173f5f'), shallow: rgb('#3f8f92'), cloud: rgb('#ffffff'), clouds: 0.46 },
  dusk: { sun: unit([-0.86, 0.2, 0.2]), light: [1.25, 0.74, 0.42], shade: [0.4, 0.33, 0.47], top: rgb('#3a3f7d'), low: rgb('#f3a267'), deep: rgb('#2b3560'), shallow: rgb('#5f7f8d'), cloud: rgb('#ffb58a'), clouds: 0.5 },
  overcast: { sun: unit([-0.3, -0.3, 0.9]), light: [0.62, 0.64, 0.66], shade: [0.5, 0.53, 0.57], top: rgb('#8795a3'), low: rgb('#b9c2c8'), deep: rgb('#36505f'), shallow: rgb('#5f8a8c'), cloud: rgb('#dfe5ea'), clouds: 0.78 },
  night: { sun: unit([0.4, -0.5, 0.6]), light: [0.24, 0.3, 0.46], shade: [0.11, 0.14, 0.24], top: rgb('#070b1c'), low: rgb('#1c2a48'), deep: rgb('#07142a'), shallow: rgb('#143a4c'), cloud: rgb('#3a4868'), clouds: 0.42 },
  // Those of old games: a plain sky with a band of clouds along the horizon, and one tone over everything. mist: what's far away turns into it
  'sea air': { sun: unit([-0.55, -0.35, 0.72]), light: [1.0, 0.98, 0.92], shade: [0.3, 0.32, 0.3], top: rgb('#6f9a9c'), low: rgb('#a3c0ac'), deep: rgb('#355f66'), shallow: rgb('#497575'), cloud: rgb('#d3dfc8'), clouds: 0.5, band: 1, mist: rgb('#5d8583') },
  'city haze': { sun: unit([-0.6, -0.3, 0.6]), light: [1.12, 1.08, 0.84], shade: [0.33, 0.33, 0.28], top: rgb('#5f665b'), low: rgb('#94937a'), deep: rgb('#2d352a'), shallow: rgb('#414b3a'), cloud: rgb('#a8a57f'), clouds: 0.5, band: 1, mist: rgb('#4d5344') },
};

let HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp usampler2D;
uniform mat4 clip;
uniform vec3 sun, light, shade, top, low;
uniform float far, size, tile, time, retro, band;
uniform vec3 mist;
uniform bool repeats;
vec3 skyAt(vec3 d) {
  float up = max(d.z, 0.0), near = max(dot(d, sun), 0.0);
  return mix(low, top, pow(up, 0.55)) + light * (0.22 * pow(near, 6.0) + 0.25 * pow(near, 60.0)) * (1.0 - 0.5 * up);
}
// The 32 768 colors that games had then, with a pattern of dots in between them
vec3 old(vec3 color, vec2 spot) {
  if (retro < 0.5) return color;
  ivec2 p = ivec2(spot) & 3; int dots[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return floor(clamp(color, 0.0, 1.0) * 31.0 + (float(dots[p.y * 4 + p.x]) + 0.5) / 16.0) / 31.0;
}
vec3 fogged(vec3 color, vec3 from) {
  if (band > 0.5) return mix(color, mist, pow(smoothstep(0.12, 1.05, length(from) / far), 1.5) * 0.95);
  float d = length(from), much = smoothstep(0.25, 1.0, d / far);
  return mix(color, skyAt(normalize(vec3(from.xy, max(from.z, 0.0) + d * 0.01))), much * much * (3.0 - 2.0 * much) * 0.4 + much * 0.6);
}
`;
let DOTS = 128; // how many px a cell of land gets
let SHARED = `float dots(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 19.19); return fract(p.x * p.y * 43.7); }
float rough(vec2 p) { vec2 i = floor(p), f = fract(p); return mix(mix(dots(i), dots(i + vec2(1, 0)), f.x), mix(dots(i + vec2(0, 1)), dots(i + 1.0), f.x), f.y); }
float cut(vec2 f, float x, float y) { return 0.5 - abs(f.x - x) - abs(f.y - y); }
float inland(bvec4 a, vec2 f) { // as in helpers/cells.js
  int many = int(a.x) + int(a.y) + int(a.z) + int(a.w);
  if (many == 4) return 1.0;
  if (many == 0) return -1.0;
  if (many == 1) return a.x ? cut(f, 0.0, 0.0) : a.y ? cut(f, 1.0, 0.0) : a.z ? cut(f, 0.0, 1.0) : cut(f, 1.0, 1.0);
  if (many == 3) return -(!a.x ? cut(f, 0.0, 0.0) : !a.y ? cut(f, 1.0, 0.0) : !a.z ? cut(f, 0.0, 1.0) : cut(f, 1.0, 1.0));
  if (a.x && a.y) return 0.5 - f.y;
  if (a.z && a.w) return f.y - 0.5;
  if (a.x && a.z) return 0.5 - f.x;
  if (a.y && a.w) return f.x - 0.5;
  return a.x ? max(cut(f, 0.0, 0.0), cut(f, 1.0, 1.0)) : max(cut(f, 1.0, 0.0), cut(f, 0.0, 1.0));
}
`;
// Paints cells of land into one picture, from which they're drawn: every kind of ground, the paintings for where they meet, coasts and roads
let BAKE = [`#version 300 es
uniform vec4 spot; out vec2 c;
void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1); c = spot.xy + p * spot.zw; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`, `#version 300 es
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2DArray;
in vec2 c; out vec4 result; uniform float size, cell; uniform usampler2D cells, pieces; uniform sampler2DArray blocks, borders, ground;
const int FAMILY[${CELLS.length}] = int[${CELLS.length}](${families.join(', ')}), MEET[${meetings.length}] = int[${meetings.length}](${meetings.join(', ')}), PLACE[16] = int[16](${places.join(', ')});
${SHARED}
// Crisper than it was painted: roofs and streets get hard edges
vec3 crisp(sampler2DArray from, vec3 at, float lod, float more) { vec3 a = textureLod(from, at, lod).rgb; return clamp(a + (a - textureLod(from, at, lod + 2.2).rgb) * more, 0.0, 1.0); }
uvec2 cellAt(vec2 at) { return texelFetch(cells, ivec2(mod(at, vec2(size / cell))), 0).rg; }
bool paved(uint k) { k &= 63u; return k == ${CELLS.indexOf('concrete')}u || k == ${CELLS.indexOf('port')}u; }
bool built(uint k) { k &= 63u; return ${BUILT.map(k => `k == ${CELLS.indexOf(k)}u`).join(' || ')}; }
vec3 groundOf(uint k) {
  uint kind = k & 63u, q = k >> 6; bool small = kind == ${CELLS.indexOf('town')}u || kind == ${CELLS.indexOf('suburb')}u; // the others are 2 cells wide
  vec2 p = c * (small ? 1.0 : 0.5);
  p = q == 1u ? vec2(p.y, -p.x) : q == 2u ? -p : q == 3u ? vec2(-p.y, p.x) : p;
  return crisp(blocks, vec3(p, float(kind)), small ? 0.6 : 0.0, built(k) ? 0.4 : 0.25);
}
// The ground at c as the four cells around a corner have it, with the painting for the two kinds that are nearest. With a third kind, it counts as the second one
vec3 around(vec2 four, uint own) {
  vec2 in4 = c - 0.5 - four; uint ks[4]; int fs[4]; float ds[4]; int fa = -1, fb = -1; float da = 9.0, db = 9.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1), away = abs(in4 - o); uvec2 it = cellAt(four + o);
    ks[i] = it.r; fs[i] = (it.g & 2u) > 0u && !paved(it.r) ? FAMILY[it.r & 63u] : -1; ds[i] = max(away.x, away.y);
    if (fs[i] >= 0 && ds[i] < da) da = ds[i], fa = fs[i];
  }
  for (int i = 0; i < 4; i++) if (fs[i] >= 0 && fs[i] != fa && ds[i] < db) db = ds[i], fb = fs[i];
  int meet = fa >= 0 && fb >= 0 ? MEET[fa * 8 + fb] : -1;
  if (meet < 0) return groundOf(own);
  int first = meet >= 8 ? fb : fa, mask = 0; meet &= 7;
  for (int i = 0; i < 4; i++) if (fs[i] == first || (first == fa && fs[i] < 0)) mask |= 1 << i;
  int place = PLACE[mask]; vec2 at = vec2(place & 3, place >> 2) + in4;
  vec4 told = texelFetch(borders, ivec3(ivec2(mod(floor(at * 128.0), 512.0)), meet + 8), 0); float best = 9.0;
  for (int i = 0; i < 4; i++) if (((mask >> i) & 1) == (told.g > 0.5 ? 1 : 0) && fs[i] >= 0 && ds[i] < best) best = ds[i], own = ks[i];
  return mix(groundOf(own), crisp(borders, vec3(at / 4.0, float(meet)), 0.0, built(own) ? 0.4 : 0.25), smoothstep(0.1, 0.9, told.r));
}
void main() {
  vec2 at = floor(c), f = fract(c), dot1 = floor(c * ${DOTS}.0); uvec2 mine = cellAt(at); uint own = mine.r; vec3 paint;
  if (paved(own)) paint = groundOf(own);
  else {
    // Kinds without a painting reach into each other in rough lines
    vec2 off = (vec2(rough(dot1 / 26.0), rough(dot1 / 26.0 + 37.0)) - 0.5) * 0.6 + (vec2(rough(dot1 / 7.0 + 11.0), rough(dot1 / 7.0 + 71.0)) - 0.5) * 0.22;
    uvec2 near = cellAt(floor(c + off)); if ((near.g & 2u) > 0u && !paved(near.r)) own = near.r;
    // Paintings of neighboring corners blend into each other
    vec2 q = c - 0.5, edge = floor(q + 0.5), more = smoothstep(-0.05, 0.05, q - edge); paint = vec3(0.0);
    for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1), w = mix(1.0 - more, more, o); if (w.x * w.y > 0.0) paint += around(edge - 1.0 + o, own) * w.x * w.y; }
  }
  bvec4 dry = bvec4(mine.g & 1u, cellAt(at + vec2(1, 0)).g & 1u, cellAt(at + vec2(0, 1)).g & 1u, cellAt(at + 1.0).g & 1u); float s = inland(dry, f);
  if (built(own) ? s < 0.02 : s < 0.026) paint = built(own) ? vec3(0.53, 0.52, 0.44) : textureLod(blocks, vec3(c * 0.5, ${CELLS.indexOf('sand')}.0), 0.0).rgb * (s < 0.009 ? 0.8 : 1.0);
  vec2 tileAt = c * cell; uint piece = texelFetch(pieces, ivec2(mod(floor(tileAt), size)), 0).r, what = piece & 63u;
  if (what > ${PIECES.indexOf('road')}u && what <= ${PIECES.indexOf('road end') + 1}u) {
    vec2 t = fract(tileAt); uint q = piece >> 6; t = q == 1u ? vec2(t.y, 1.0 - t.x) : q == 2u ? 1.0 - t : q == 3u ? vec2(1.0 - t.y, t.x) : t;
    vec4 over = textureLod(ground, vec3(t, float(what) - 1.0), 4.0); paint = mix(paint, over.rgb * vec3(1.12, 1.1, 0.98), over.a * 0.85);
  }
  result = vec4(paint, 1.0);
}`];
let LAND = [HEAD + `
layout(location = 0) in vec2 cell;
uniform vec2 base, middle, start; uniform float step, height; uniform sampler2D heights;
out vec2 at; out vec3 from;
float highAt(vec2 c) {
  vec2 whole = middle + c;
  if (!repeats && (whole.x < 0.0 || whole.y < 0.0 || whole.x > size || whole.y > size)) return 0.0;
  return max(0.0, texelFetch(heights, ivec2(mod(base + c, size)), 0).r);
}
void main() {
  vec2 c = cell * step, odd = mod(cell, 2.0) * step, away = abs(c * tile + start) / (step * tile);
  float turn = clamp((max(away.x, away.y) - ${ACROSS / 2 - 14}.0) / 10.0, 0.0, 1.0), h = highAt(c);
  if (turn > 0.0 && (odd.x > 0.0 || odd.y > 0.0)) h = mix(h, (highAt(c - odd) + highAt(c + odd)) * 0.5, turn);
  at = c; from = vec3(c * tile + start, h - height);
  gl_Position = clip * vec4(from, 1.0);
}`, HEAD + `
in vec2 at; in vec3 from; out vec4 result;
uniform vec2 base, middle, drift; uniform float height; uniform sampler2D heights, slopes, noise; uniform usampler2D kinds, pieces; uniform sampler2DArray ground, wide;
uniform vec3 deep, shallow; uniform float gridded, cell; uniform usampler2D cells; uniform sampler2DArray blocks; uniform sampler2D baked;
${SHARED}vec3 landOf(uint kind, vec2 map, vec2 dx, vec2 dy) {
  // About 32 tiles for each picture, or 21 for a town, as many as fit around the zone without a gap. Wild land is moved here and there, so that it isn't seen to repeat
  float often = max(1.0, floor(size / (kind < ${GROUNDS.indexOf('town')}u ? 32.0 : 21.0) + 0.5)) / size;
  vec2 at = map * often + (kind < ${GROUNDS.indexOf('farmland')}u && texture(noise, map / 67.0).g + (texture(noise, map * 0.31).r - 0.5) * 0.12 > 0.5 ? vec2(0.37, 0.61) : vec2(0.0));
  return textureGrad(wide, vec3(at, float(kind)), dx * often, dy * often).rgb;
}
uint kindAt(ivec2 c) { return texelFetch(kinds, ivec2(mod(vec2(c), size)), 0).r; }
void main() {
  vec2 whole = middle + at, map = base + at, dx = dFdx(at), dy = dFdy(at), uv = (map + 0.5) / size;
  bool off = !repeats && (whole.x < 0.0 || whole.y < 0.0 || whole.x > size || whole.y > size);
  float h = off ? ${DEEP}.0 : texture(heights, uv).r, d = length(from);
  // Land and sea in big cells: pictures laid side by side, coasts in straight lines, and a sea that's only a picture too
  if (cell > 0.0) {
    vec2 c = map / cell, f = (floor(fract(c) * ${DOTS}.0) + 0.5) / ${DOTS}.0; ivec2 at = ivec2(floor(c)), many = ivec2(size / cell + 0.5);
    #define CELL_AT(a, b) (texelFetch(cells, ivec2(mod(vec2(at + ivec2(a, b)), vec2(many))), 0).g & 1u)
    bvec4 dry = bvec4(CELL_AT(0, 0), CELL_AT(1, 0), CELL_AT(0, 1), CELL_AT(1, 1));
    float s = off ? -1.0 : inland(dry, f);
    vec3 paint = textureGrad(blocks, vec3(c * 2.0, ${CELLS.length}.0), dx / cell * 2.0, dy / cell * 2.0).rgb * 2.0 * deep;
    if (s > 0.0) {
      // Hardly smoothed, not even far away, as games of the time couldn't
      float longer = max(length(dx), length(dy)), thin = min(length(dx), length(dy));
      paint = textureLod(baked, c / vec2(many), max(0.0, log2(max(thin, longer * 0.3) / cell * ${DOTS}.0))).rgb;
      uint piece = texelFetch(pieces, ivec2(mod(floor(map), size)), 0).r, what = piece & 63u;
      if (piece > 0u && !(what > ${PIECES.indexOf('road')}u && what <= ${PIECES.indexOf('road end') + 1}u)) {
        vec2 t = (floor(fract(map) * 16.0) + 0.5) / 16.0; uint q = piece >> 6;
        t = q == 1u ? vec2(t.y, 1.0 - t.x) : q == 2u ? 1.0 - t : q == 3u ? vec2(1.0 - t.y, t.x) : t;
        vec4 over = textureLod(ground, vec3(t, float(what) - 1.0), max(3.0, log2(longer * 90.0)));
        paint = mix(paint, over.rgb * vec3(0.94, 0.94, 0.88), over.a);
      }
      vec3 n = vec3(0.0, 0.0, 1.0);
      if (all(dry)) { // the same two triangles as in foldLand
        #define HIGH_AT(a, b) texelFetch(heights, ivec2(mod(vec2(at + ivec2(a, b)) * cell, size)), 0).r
        float a = HIGH_AT(0, 0), b = HIGH_AT(1, 0), e = HIGH_AT(0, 1), g = HIGH_AT(1, 1); vec2 w = fract(c);
        vec2 up = abs(a - g) > abs(b - e) ? (w.x + w.y < 1.0 ? vec2(b - a, e - a) : vec2(g - e, g - b)) : (w.x > w.y ? vec2(b - a, g - b) : vec2(g - e, e - a));
        n = normalize(vec3(-up / (cell * tile), 1.0));
      }
      paint *= shade + light * max(0.0, dot(n, sun));
    } else if (s > -0.012 && s > -1.0) paint *= 0.72;
    if (gridded > 0.0 && d < 40000.0) { vec2 g = abs(fract(c - 0.5) - 0.5) / max(fwidth(c), 1e-5); paint = mix(paint, vec3(1.0), (1.0 - smoothstep(0.6, 1.6, min(g.x, g.y))) * gridded); }
    result = vec4(old(fogged(paint, from), gl_FragCoord.xy), 1.0); return;
  }
  vec4 slope = off ? vec4(0.5, 0.5, 1.0, 1.0) : texture(slopes, uv);
  vec3 toward = from / d, color;
  if (h > 0.0 || h > -260.0) {
    // Kinds of ground wind into each other, and mix where they meet
    vec2 q = map - 0.5 + (texture(noise, map * 0.045).rg - 0.5) * 2.2 + (texture(noise, map * 0.31).rg - 0.5) * 0.7, f = fract(q); ivec2 i = ivec2(floor(q)), side = ivec2(f.x < 0.5 ? 0 : 1, f.y < 0.5 ? 0 : 1);
    vec2 close = abs(f - 0.5); ivec2 other = close.x < close.y ? ivec2(1 - side.x, side.y) : ivec2(side.x, 1 - side.y);
    uint kind = kindAt(i + side), next = kindAt(i + other);
    color = landOf(kind, map, dx, dy);
    float mixed = 0.5 - 0.5 * smoothstep(0.0, 0.3, min(close.x, close.y));
    if (next != kind && mixed > 0.0) color = mix(color, landOf(next, map, dx, dy), mixed);
    color *= 0.86 + 0.28 * texture(noise, map / 53.0).r;
    // Close up there's more to see than the pictures have
    float near = 1.0 - smoothstep(500.0, 3800.0, d);
    if (near > 0.0) color *= 1.0 + (texture(noise, map * 0.83).r - 0.5) * 0.5 * near + (texture(noise, map * 0.21).g - 0.5) * 0.3 * near;
    uint piece = texelFetch(pieces, ivec2(mod(floor(map), size)), 0).r;
    if (piece > 0u) {
      vec2 p = fract(map); uint q4 = piece >> 6;
      if (q4 == 1u) p = vec2(p.y, 1.0 - p.x), dx = vec2(dx.y, -dx.x), dy = vec2(dy.y, -dy.x);
      else if (q4 == 2u) p = 1.0 - p, dx = -dx, dy = -dy;
      else if (q4 == 3u) p = vec2(1.0 - p.y, p.x), dx = vec2(-dx.y, dx.x), dy = vec2(-dy.y, dy.x);
      vec4 paint = textureGrad(ground, vec3(p, float(piece & 63u) - 1.0), dx, dy);
      paint.rgb *= 0.80 + 0.36 * texture(noise, map / 7.3).r + 0.1 * texture(noise, map * 0.9).g; // stains, so that slabs don't all look the same
      color = mix(color, paint.rgb, paint.a);
    }
    vec3 n = normalize(vec3(slope.xy * 2.0 - 1.0, 0.0) + vec3(0.0, 0.0, 1.0) * sqrt(max(0.05, 1.0 - dot(slope.xy * 2.0 - 1.0, slope.xy * 2.0 - 1.0))));
    color *= shade + light * max(0.0, dot(n, sun)) * slope.b;
  }
  if (h <= 0.0) {
    vec2 w = map * tile;
    vec2 a = texture(noise, w / 2900.0 + drift).ba, b = texture(noise, w / 1130.0 - drift.yx * 1.7).ba, c = texture(noise, w / 9000.0 + drift * 0.4).ba;
    vec2 wave = ((a - 0.5) + (b - 0.5) * 0.8 + (c - 0.5) * 0.8);
    float calm = 1.0 / (1.0 + d / 9000.0);
    vec3 n = normalize(vec3(wave * (0.35 + 0.5 * calm), 1.0));
    float down = -h, open = smoothstep(30.0, 520.0, down);
    vec3 water = mix(shallow, deep, smoothstep(0.0, 460.0, down)) * (shade + light * 0.72);
    water = mix(water, color * mix(vec3(1.0), shallow * 1.6, 0.6), (1.0 - smoothstep(10.0, 230.0, down)) * 0.62);
    vec3 back = reflect(toward, n);
    float shine = 0.03 + 0.72 * pow(1.0 - max(0.0, dot(-toward, n)), 4.0);
    water = mix(water, skyAt(normalize(vec3(back.xy, abs(back.z) + 0.05))), clamp(shine, 0.0, 0.7));
    water += light * smoothstep(0.35, 0.9, pow(max(0.0, dot(back, sun)), 90.0)) * 0.75;
    float crest = texture(noise, vec2(w.x + w.y * 0.35, w.y * 2.6) / 1500.0 + drift * 1.5).g * 0.62 + texture(noise, vec2(w.x, w.y * 2.2) / 420.0 - drift).r * 0.38;
    water = mix(water, light * 0.8 + 0.1, smoothstep(0.70, 0.84, crest) * 0.30 * open * calm); // whitecaps
    float surf = down / 58.0 + (texture(noise, w / 700.0 + drift).r - 0.5) * 1.1, roll = fract(surf * 0.9 + time * 0.13);
    float foam = max(smoothstep(0.42, 0.18, surf), smoothstep(0.80, 0.95, roll) * smoothstep(2.1, 0.6, surf) * 0.7);
    color = mix(water, shade + light * 0.85, foam * 0.85);
  }
  if (gridded > 0.0 && d < 9000.0 && !off) { vec2 g = abs(fract(map - 0.5) - 0.5) / max(fwidth(map), 1e-5); color = mix(color, vec3(1.0), (1.0 - smoothstep(0.6, 1.4, min(g.x, g.y))) * gridded * (1.0 - d / 9000.0)); }
  result = vec4(fogged(color, from), 1.0);
}`];
let SKY = [HEAD + `
layout(location = 0) in vec2 corner; uniform vec3 right, up, ahead; out vec3 way;
void main() { way = ahead + right * corner.x + up * corner.y; gl_Position = vec4(corner, 1.0, 1.0); }`, HEAD + `
in vec3 way; out vec4 result; uniform sampler2D noise; uniform vec2 clouds; uniform float height, cover; uniform vec3 cloud;
float puff(vec2 p) { return texture(noise, p).r * 0.62 + texture(noise, p * 3.1 + 0.37).g * 0.38; }
void main() {
  vec3 d = normalize(way), color = skyAt(vec3(d.xy, max(d.z, 0.01)));
  if (band > 0.5) {
    if (d.z < 0.0) { result = vec4(old(mist, gl_FragCoord.xy), 1.0); return; }
    float around = atan(d.y, d.x) / 6.28319, puffs = texture(noise, vec2(around * 4.0 + clouds.x, d.z * 5.0)).r * 0.6 + texture(noise, vec2(around * 11.0, d.z * 15.0)).g * 0.4;
    color = mix(low, top, smoothstep(0.0, 0.42, d.z));
    color = mix(color, cloud, smoothstep(0.44, 0.62, puffs) * smoothstep(0.012, 0.035, d.z) * smoothstep(0.15, 0.075, d.z) * 0.8);
    result = vec4(old(color, gl_FragCoord.xy), 1.0); return;
  }
  float disc = dot(d, sun);
  color += light * smoothstep(0.9990, 0.9994, disc) * 1.4;
  if (max(light.r, light.b) < 0.6) { vec3 s = floor(d * 170.0); float star = fract(sin(dot(s, vec3(12.99, 78.23, 37.72))) * 43758.55); color += step(0.9975, star) * smoothstep(0.02, 0.3, d.z) * 0.8; }
  if (d.z > 0.015) {
    vec2 p = clouds + d.xy / d.z * height / 90000.0;
    float much = puff(p), thick = smoothstep(1.0 - cover, 1.0 - cover + 0.16, much), lit = clamp(0.5 + (much - puff(p + sun.xy * 0.012)) * 5.0, 0.0, 1.0);
    vec3 white = mix(cloud * (shade + 0.25), cloud * (light * 0.55 + shade * 0.75), floor(lit * 5.0 + 0.5) / 5.0);
    color = mix(color, white, thick * 0.92 * smoothstep(0.015, 0.16, d.z));
  }
  result = vec4(color, 1.0);
}`];
let THINGS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec3 normal; layout(location = 2) in vec4 look;
layout(location = 3) in vec4 m0; layout(location = 4) in vec4 m1; layout(location = 5) in vec4 m2; layout(location = 6) in vec2 dye;
out vec3 facing, from; out vec2 uv; flat out float swatch; out float shine; flat out vec2 tint;
void main() {
  tint = dye;
  vec4 p = vec4(place, 1.0); from = vec3(dot(m0, p), dot(m1, p), dot(m2, p));
  facing = vec3(dot(m0.xyz, normal), dot(m1.xyz, normal), dot(m2.xyz, normal)); uv = look.xy; swatch = look.z; shine = look.w;
  gl_Position = clip * vec4(from, 1.0);
}`, HEAD + `
in vec3 facing, from; in vec2 uv; flat in float swatch; in float shine; flat in vec2 tint; out vec4 result;
uniform sampler2DArray swatches; uniform float across;
${TINTED}void main() {
  vec4 paint = texture(swatches, vec3(uv / across, floor(swatch + 0.5))); paint.rgb = tinted(paint.rgb, tint);
  if (paint.a < 0.5) { result = vec4(fogged(paint.rgb, from * 0.6), 1.0); return; }
  vec3 n = normalize(facing); float lit = max(0.0, dot(n, sun)), gloss = pow(max(0.0, dot(n, normalize(sun - normalize(from)))), 24.0);
  float steps = floor(lit * 8.0 + 0.5) / 8.0;
  vec3 color = paint.rgb * (shade * (0.82 + 0.28 * n.z) + light * steps) + light * (gloss * 0.16 + shine * lit * 0.12);
  if (band > 0.5) color = mix(color, vec3(dot(color, vec3(0.3, 0.59, 0.11))), 0.3);
  result = vec4(old(fogged(color, from), gl_FragCoord.xy), 1.0);
}`];
// Shadows are the things themselves, laid down on whatever is under them, away from the sun.
let SHADOWS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 3) in vec4 m0; layout(location = 4) in vec4 m1; layout(location = 5) in vec4 m2;
uniform vec2 eye; uniform float height; uniform sampler2D heights; out vec3 from;
float highAt(vec2 p) { return max(0.0, texture(heights, (eye + p / tile + 0.5) / size).r) - height; }
void main() {
  vec4 at = vec4(place, 1.0); vec3 p = vec3(dot(m0, at), dot(m1, at), dot(m2, at)); vec2 lean = sun.xy / max(sun.z, 0.22); float z = highAt(p.xy); vec2 q = p.xy;
  for (int i = 0; i < 3; i++) q = p.xy - lean * max(0.0, p.z - z), z = highAt(q);
  from = vec3(q, z + 3.0 + length(p) * 0.0025);
  gl_Position = clip * vec4(from, 1.0);
}`, HEAD + `
in vec3 from; out vec4 result; void main() { result = vec4(shade * 0.10, 0.46 * (1.0 - smoothstep(0.1, 0.28, length(from) / far))); }`];
let LIGHTS = [HEAD + `
layout(location = 0) in vec3 place; layout(location = 1) in vec2 corner; layout(location = 2) in vec4 color; out vec2 uv; out vec4 tint; out vec3 from;
void main() { uv = corner; tint = color; from = place; gl_Position = clip * vec4(place, 1.0); }`, HEAD + `
in vec2 uv; in vec4 tint; in vec3 from; out vec4 result; uniform bool plain;
void main() {
  if (plain) { result = tint; return; }
  float left = max(0.0, 1.0 - length(uv)); result = tint * floor(left * left * (3.0 - 2.0 * left) * 12.0 + 0.5) / 12.0 * (1.0 - smoothstep(0.5, 1.0, length(from) / far));
}`];

// Burnt ground under a wreck, laid on the land. No buffer for its shape: 8 x 8 squares, by number
let BURNS = [HEAD + `
layout(location = 0) in vec4 spot; uniform vec2 eye; uniform float height; uniform sampler2D heights; out vec2 on; out vec3 from; flat out float seed;
void main() {
  int cell = gl_VertexID / 6, k = gl_VertexID % 6; vec2 c = vec2(cell % 8, cell / 8) + vec2(k == 1 || k == 2 || k == 4 ? 1 : 0, k == 2 || k == 4 || k == 5 ? 1 : 0);
  on = c / 4.0 - 1.0; seed = spot.w; vec2 p = spot.xy + on * spot.z;
  from = vec3(p, max(0.0, texture(heights, (eye + p / tile + 0.5) / size).r) - height); from.z += 2.0 + length(from) * 0.0022;
  gl_Position = clip * vec4(from, 1.0);
}`, HEAD + `
in vec2 on; in vec3 from; flat in float seed; out vec4 result; uniform sampler2D noise;
void main() {
  float n = texture(noise, on * 0.16 + seed).r * 0.6 + texture(noise, on * 0.5 + seed).g * 0.4, d = length(on) + (n - 0.5) * 0.9;
  result = vec4(vec3(0.07, 0.06, 0.05) * (shade + light), floor((1.0 - smoothstep(0.25, 0.85, d)) * 5.0 + 0.5) / 5.0 * 0.85 * (1.0 - smoothstep(0.6, 1.0, length(from) / far)));
}`];
// Flames and smoke: soft round things that face the camera. heat: over 0 for flames, or how much fire shines on smoke, under 0
let PUFFS = [HEAD + `
layout(location = 0) in vec4 spot; layout(location = 1) in vec4 look; layout(location = 2) in float seeds; uniform vec3 right, up; out vec2 uv; out vec3 from; flat out vec4 looks; flat out float seed;
void main() {
  int k = gl_VertexID % 6; uv = vec2(k == 1 || k == 2 || k == 4 ? 1 : -1, k == 2 || k == 4 || k == 5 ? 1 : -1); looks = look; seed = seeds;
  from = spot.xyz + (right * uv.x + up * uv.y) * spot.w; gl_Position = clip * vec4(from, 1.0);
}`, HEAD + `
in vec2 uv; in vec3 from; flat in vec4 looks; flat in float seed; out vec4 result; uniform sampler2D noise; uniform vec3 sunSeen;
void main() {
  float r = length(uv), c = cos(looks.x), s = sin(looks.x), heat = looks.y; if (r > 1.0) discard;
  vec2 q = mat2(c, s, -s, c) * uv; float n = texture(noise, q * 0.13 + seed).r * 0.6 + texture(noise, q * 0.34 + seed * 1.7).g * 0.4, body = 1.0 - r;
  float a = floor(smoothstep(0.02, 0.42, body + (n - 0.5) * 0.85 * min(1.0, body * 5.0)) * 5.0 + 0.5) / 5.0 * looks.z;
  if (heat > 0.0) {
    float k = heat * (0.45 + 0.75 * body) + (n - 0.5) * 0.8;
    vec3 fire = k > 0.72 ? vec3(1.0, 0.95, 0.66) : k > 0.5 ? vec3(1.0, 0.74, 0.24) : k > 0.27 ? vec3(0.98, 0.42, 0.09) : vec3(0.62, 0.16, 0.05);
    result = vec4(fire * a, a * 0.7) * (1.0 - smoothstep(0.6, 1.0, length(from) / far));
  } else {
    float lit = 0.5 + 0.5 * dot(normalize(vec3(uv + (n - 0.5) * 0.9, sqrt(max(0.0, 1.0 - r * r)) + 0.15)), sunSeen);
    vec3 smoke = looks.w * (shade * 1.1 + light * floor(lit * 6.0 + 0.5) / 6.0) * (0.75 + 0.5 * n) + vec3(0.95, 0.32, 0.06) * -heat * max(0.0, 0.9 - uv.y - n);
    result = vec4(fogged(smoke, from) * a, a);
  }
}`];
let WIND = [0.82, -0.4]; // which way smoke drifts
let chance = (a, b) => { let n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };

// Noise that starts over at its edges: two kinds of it, and how the first one slopes
function noisePixels(n = 256) {
  let made = [1, 2].map(seed => {
    let out = new Float32Array(n * n), least = 1e9, most = -1e9;
    for (let cells = 4, k = 1; cells <= 128; cells *= 2, k *= 0.55) {
      let grid = Float32Array.from({ length: cells * cells }, (_, i) => { let s = Math.sin((i + 1) * 127.1 + cells * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); });
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        let u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
        a = a * a * (3 - 2 * a), b = b * b * (3 - 2 * b);
        let at = (p, q) => grid[((j + q) % cells) * cells + ((i + p) % cells)];
        out[y * n + x] += ((at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b) * k;
      }
    }
    for (let v of out) least = Math.min(least, v), most = Math.max(most, v);
    return out.map(v => (v - least) / (most - least));
  }), out = new Uint8Array(n * n * 4), [a, b] = made, at = (x, y) => a[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out.set([a[y * n + x] * 255, b[y * n + x] * 255, 127.5 + (at(x - 2, y) - at(x + 2, y)) * 420, 127.5 + (at(x, y - 2) - at(x, y + 2)) * 420].map(v => Math.max(0, Math.min(255, v))), (y * n + x) * 4);
  return out;
}

export class ZoneView {
  // ground: { land, pieces }, from loadGround in helpers/zones.js. swatches: from helpers/models.js. Throws without WebGL 2.
  constructor(canvas, { ground, swatches, smooth = true }) {
    let gl = (this.gl = canvas.getContext('webgl2', { antialias: smooth, stencil: true, alpha: false, powerPreference: 'high-performance' }));
    if (!gl) throw new Error("This browser can't show 3D (WebGL 2)");
    this.canvas = canvas;
    this.land = this._program(LAND), this.bake = this._program(BAKE), this.sky = this._program(SKY), this.things = this._program(THINGS), this.shadows = this._program(SHADOWS), this.lights = this._program(LIGHTS), this.burns = this._program(BURNS), this.puffs = this._program(PUFFS);
    this.blasts = new Map(); // by object id, when it blew up, in the seconds that draw gets
    this.kinds = new Map(); // by model and state
    this.models = new Map();
    this.joints = new Map(); // by object id, what stepJoints gave last
    this.names = swatches.names, this.across = swatches.size;
    this._grid();
    this.noise = this._texture(gl.TEXTURE_2D, { wrap: gl.REPEAT, min: gl.LINEAR_MIPMAP_LINEAR, mag: gl.LINEAR });
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels());
    gl.generateMipmap(gl.TEXTURE_2D);
    let layers = (side, count, source) => {
      let texture = this._texture(gl.TEXTURE_2D_ARRAY, { wrap: gl.REPEAT, min: gl.LINEAR_MIPMAP_LINEAR, mag: gl.NEAREST }), more = gl.getExtension('EXT_texture_filter_anisotropic');
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, side, side, count, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      if (more) gl.texParameteri(gl.TEXTURE_2D_ARRAY, more.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(12, gl.getParameter(more.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      return texture;
    };
    // One square at a time, so that big pictures don't need all that memory at once
    let squares = img => {
      let side = img.naturalWidth, count = img.naturalHeight / side, page = Object.assign(document.createElement('canvas'), { width: side, height: side }).getContext('2d', { willReadFrequently: true });
      let texture = layers(side, count, null);
      for (let i = 0; i < count; i++) page.clearRect(0, 0, side, side), page.drawImage(img, 0, -i * side), gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, side, side, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(page.getImageData(0, 0, side, side).data.buffer));
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      return texture;
    };
    this.ground = squares(ground.pieces), this.wide = squares(ground.land), this.blocks = squares(ground.cells), this.borders = squares(ground.borders);
    this.cellMap = this._texture(gl.TEXTURE_2D, { wrap: gl.REPEAT, min: gl.NEAREST, mag: gl.NEAREST });
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8UI, 1, 1, 0, gl.RG_INTEGER, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.swatches = layers(swatches.size, swatches.names.length, swatches.pixels);
    this.instances = gl.createBuffer();
    for (let [name, stride, parts] of [['puff', 36, [[4, 0], [4, 16], [1, 32]]], ['burn', 16, [[4, 0]]]]) {
      this[`${name}Array`] = gl.createVertexArray(), this[`${name}Buffer`] = gl.createBuffer();
      gl.bindVertexArray(this[`${name}Array`]), gl.bindBuffer(gl.ARRAY_BUFFER, this[`${name}Buffer`]);
      parts.forEach(([n, from], i) => { gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, from), gl.vertexAttribDivisor(i, 1); });
    }
    this.lightBuffer = gl.createBuffer(), this.lightArray = gl.createVertexArray();
    gl.bindVertexArray(this.lightArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuffer);
    for (let [i, n, from] of [[0, 3, 0], [1, 2, 12], [2, 4, 20]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, from);
  }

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

  _texture(kind, { wrap: edge, min, mag }) {
    let { gl } = this, texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0), gl.bindTexture(kind, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1), gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (let [name, value] of [[gl.TEXTURE_WRAP_S, edge], [gl.TEXTURE_WRAP_T, edge], [gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, mag]]) gl.texParameteri(kind, name, value);
    return texture;
  }

  // The grids share their corners. All but the innermost have a hole where the next one is, which can be at four places.
  _grid() {
    let { gl } = this, n = ACROSS + 1, corners = new Float32Array(n * n * 2), half = ACROSS / 2, list = [], parts = [];
    for (let i = 0; i < n * n; i++) corners[i * 2] = (i % n) - half, corners[i * 2 + 1] = Math.floor(i / n) - half;
    for (let hole of [null, [0, 0], [1, 0], [0, 1], [1, 1]]) {
      let from = list.length;
      for (let y = 0; y < ACROSS; y++) for (let x = 0; x < ACROSS; x++) {
        if (hole && x >= half / 2 + hole[0] && x < half * 1.5 + hole[0] && y >= half / 2 + hole[1] && y < half * 1.5 + hole[1]) continue;
        let a = y * n + x;
        list.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
      }
      parts.push({ from: from * 2, count: list.length - from });
    }
    this.gridArray = gl.createVertexArray(), this.gridParts = parts;
    gl.bindVertexArray(this.gridArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()), gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0), gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()), gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(list), gl.STATIC_DRAW);
    this.skyArray = gl.createVertexArray();
    gl.bindVertexArray(this.skyArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()), gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0), gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  // Takes a zone's land as it is now. quick: without its shadows, for while it's being shaped
  load(zone, quick = false) {
    let { gl } = this, { size, heights, ground, pieces, sky } = zone, was = this.loaded || {}, put = (key, make, inside, format, type, data) => {
      this[key] ||= make();
      gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D, this[key]), gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, inside, size, size, 0, format, type, data);
    };
    let soft = () => this._texture(gl.TEXTURE_2D, { wrap: gl.REPEAT, min: gl.LINEAR, mag: gl.LINEAR }), hard = () => this._texture(gl.TEXTURE_2D, { wrap: gl.REPEAT, min: gl.NEAREST, mag: gl.NEAREST });
    if (quick || was.heights !== heights || was.sky !== sky || was.quick) {
      put('heightMap', soft, gl.R16F, gl.RED, gl.FLOAT, Float32Array.from(heights));
      put('slopeMap', soft, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this._slopes(zone, quick));
    }
    if (quick || was.ground !== ground) put('kindMap', hard, gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, ground);
    if (quick || was.pieces !== pieces) put('pieceMap', hard, gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, pieces);
    if (zone.cells && was.cells !== zone.cells) {
      let n = size / CELL, { kinds, corners } = zone.cells;
      gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D, this.cellMap), gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8UI, n, n, 0, gl.RG_INTEGER, gl.UNSIGNED_BYTE, Uint8Array.from(kinds.flatMap((k, i) => [k, (corners[i] === SEA ? 0 : 1) + ([0, 1].some(b => [0, 1].some(a => corners[((Math.floor(i / n) + b) % n) * n + (i + a) % n] !== SEA)) ? 2 : 0)])));
    }
    if (zone.cells) this._bake(zone);
    this.loaded = { heights, ground, pieces, sky, quick, cells: zone.cells };
    this.zone = zone;
  }

  // Paints the land's picture again where something changed
  _bake({ size, cells: { kinds, corners }, pieces }) {
    let { gl } = this, n = size / CELL, was = this.painted, fresh = was?.n !== n, side = Math.min(DOTS, Math.floor(gl.getParameter(gl.MAX_TEXTURE_SIZE) / n)), stale = new Uint8Array(n * n);
    if (fresh) {
      if (this.baked) gl.deleteTexture(this.baked);
      this.baked = this._texture(gl.TEXTURE_2D, { wrap: gl.REPEAT, min: gl.NEAREST_MIPMAP_NEAREST, mag: gl.NEAREST });
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(n * side)) + 1, gl.RGB565, n * side, n * side);
      this.bakery ||= gl.createFramebuffer(), stale.fill(1);
    } else {
      let around = k => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) stale[wrap(Math.floor(k / n) + b, n) * n + wrap((k % n) + a, n)] = 1; };
      for (let k = 0; k < n * n; k++) if (kinds[k] !== was.kinds[k] || (corners[k] === SEA) !== (was.corners[k] === SEA)) around(k);
      for (let k = 0; k < size * size; k++) if (pieces[k] !== was.pieces[k]) stale[Math.floor(Math.floor(k / size) / CELL) * n + Math.floor((k % size) / CELL)] = 1;
    }
    let sea = k => [0, 1].every(b => [0, 1].every(a => corners[((Math.floor(k / n) + b) % n) * n + (((k % n) + a) % n)] === SEA)), any = false, { program, to } = this.bake;
    this.painted = { n, kinds, corners, pieces: pieces.slice() };
    gl.useProgram(program), gl.bindVertexArray(null), gl.bindFramebuffer(gl.FRAMEBUFFER, this.bakery), gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.baked, 0);
    gl.disable(gl.DEPTH_TEST), gl.disable(gl.BLEND), gl.disable(gl.STENCIL_TEST), gl.disable(gl.CULL_FACE), gl.disable(gl.DITHER);
    gl.uniform1f(to.size, size), gl.uniform1f(to.cell, CELL);
    [['cells', gl.TEXTURE_2D, this.cellMap], ['pieces', gl.TEXTURE_2D, this.pieceMap], ['blocks', gl.TEXTURE_2D_ARRAY, this.blocks], ['borders', gl.TEXTURE_2D_ARRAY, this.borders], ['ground', gl.TEXTURE_2D_ARRAY, this.ground]].forEach(([key, kind, texture], i) => { gl.activeTexture(gl.TEXTURE0 + i), gl.bindTexture(kind, texture), gl.uniform1i(to[key], i); });
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let long = 0;
      while (i + long < n && stale[j * n + i + long] && !sea(j * n + i + long)) long++;
      if (!long) continue;
      gl.viewport(i * side, j * side, long * side, side), gl.uniform4f(to.spot, i, j, long, 1), gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      i += long, any = true;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (any) gl.activeTexture(gl.TEXTURE0), gl.bindTexture(gl.TEXTURE_2D, this.baked), gl.generateMipmap(gl.TEXTURE_2D);
  }

  // Which way the land faces, and whether the sun gets there
  _slopes({ size, heights, sky }, quick) {
    let out = new Uint8Array(size * size * 4), { sun } = LOOKS[sky], flat = Math.hypot(sun[0], sun[1]), [sx, sy] = [sun[0] / flat, sun[1] / flat], rise = (Math.max(sun[2], 0.16) / flat) * TILE, tallest = 0;
    for (let h of heights) tallest = Math.max(tallest, h);
    for (let j = 0, n = 0; j < size; j++) for (let i = 0; i < size; i++, n++) {
      let row = j * size, h = heights[n], x = heights[row + ((i + 1) % size)] - heights[row + ((i - 1 + size) % size)], y = heights[((j + 1) % size) * size + i] - heights[((j - 1 + size) % size) * size + i];
      let nx = -x / (2 * TILE), ny = -y / (2 * TILE), long = Math.hypot(nx, ny, 1), lit = 1;
      if (!quick && h > -200) for (let k = 1, z = Math.max(0, h) + rise; z < tallest && k < 60; k++, z += rise) {
        let over = heights[((Math.round(j + sy * k) % size + size) % size) * size + ((Math.round(i + sx * k) % size + size) % size)] - z;
        if (over > 0) { lit = Math.max(0, lit - over / 60); if (!lit) break; }
      }
      out[n * 4] = 127.5 + (nx / long) * 127, out[n * 4 + 1] = 127.5 + (ny / long) * 127, out[n * 4 + 2] = lit * 255, out[n * 4 + 3] = 255;
    }
    return out;
  }

  // models: Map of id to model. Those that changed are made again.
  setModels(models) {
    for (let [key, kind] of this.kinds) if (models.get(kind.id) !== kind.from) { for (let b of kind.bones) if (b.array) this.gl.deleteVertexArray(b.array), this.gl.deleteBuffer(b.buffer); this.kinds.delete(key); }
    this.models = models;
  }

  _kind(id, state) {
    let model = this.models.get(id);
    if (!model) return null;
    let states = (this.states ||= new WeakMap()).get(model) || this.states.set(model, statesOf(model)).get(model), key = `${id} ${states.includes(state) ? state : states[0] || ''}`;
    if (!this.kinds.has(key)) this.kinds.set(key, this._make(id, model, inState(model, states.includes(state) ? state : states[0])));
    return this.kinds.get(key);
  }

  _make(id, from, model) {
    let { gl } = this, least = [1e9, 1e9, 1e9], most = [-1e9, -1e9, -1e9], bones = bonesOf(model).map(bone => {
      let mesh = meshOf(bone.model, this.names), count = mesh.length / STRIDE, data = new Float32Array(count * 12);
      for (let i = 0; i < count; i++) {
        data.set(mesh.subarray(i * STRIDE, i * STRIDE + 6), i * 12), data.set(mesh.subarray(i * STRIDE + 9, i * STRIDE + 13), i * 12 + 6), data.set(mesh.subarray(i * STRIDE + 14, i * STRIDE + 16), i * 12 + 10);
        for (let k of [0, 1, 2]) least[k] = Math.min(least[k], mesh[i * STRIDE + k]), most[k] = Math.max(most[k], mesh[i * STRIDE + k]);
      }
      let out = { joint: bone.joint, parent: bone.parent, pivot: bone.pivot, count, glows: glowsOf(bone.model).map(({ at, part }) => ({ at, radius: part.radius, tall: part.height || part.radius, rgb: rgb(part.color || '#ffd98a'), strength: part.strength ?? 0.6, flames: part.flames || 0, smoke: part.smoke || 0, flicker: part.flicker || 0, blink: part.blink, muzzle: part.when === 'Firing' && /^Muzzle flash$/.test(part.name || '') })) };
      if (!count) return out;
      out.array = gl.createVertexArray(), out.buffer = gl.createBuffer();
      gl.bindVertexArray(out.array), gl.bindBuffer(gl.ARRAY_BUFFER, out.buffer), gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      for (let [i, n, at] of [[0, 3, 0], [1, 3, 12], [2, 4, 24], [6, 2, 40]]) gl.enableVertexAttribArray(i), gl.vertexAttribPointer(i, n, gl.FLOAT, false, 48, at);
      for (let i of [3, 4, 5]) gl.enableVertexAttribArray(i), gl.vertexAttribDivisor(i, 1);
      return out;
    });
    let flat = bones.length === 1 && !bones[0].glows.length;
    let fires = bones.flatMap(b => b.glows).filter(g => g.flames || g.smoke), smoky = Math.max(0, ...fires.map(g => (g.smoke ? g.radius * 18 : g.radius * 2)));
    return { id, from, bones, flat, least, most, smoky, burnt: fires.length ? Math.sqrt((most[0] - least[0]) * (most[1] - least[1])) * 0.85 : 0, radius: Math.hypot(...[0, 1, 2].map(k => Math.max(Math.abs(least[k]), Math.abs(most[k])))), tall: Math.max(...most.map((n, k) => n - least[k])) };
  }

  // How a camera sees: see facingOf, and the size of its picture's half at a distance of 1
  _lens({ fov, ...camera }) { let high = Math.tan((fov * Math.PI) / 360); return { ...facingOf(camera), high, wide: (high * this.canvas.width) / this.canvas.height }; }

  // Where a spot of the canvas is looking, from 0 to 1 across and down
  wayAt(camera, u, v) { let { ahead, right, up, high, wide } = this._lens(camera), a = (u * 2 - 1) * wide, b = (1 - v * 2) * high; return unit(ahead.map((n, i) => n + right[i] * a + up[i] * b)); }
  // The other way around: [u, v, how far ahead], or null if it's behind the camera
  spotOf(camera, [x, y, z]) { let { ahead, right, up, high, wide } = this._lens(camera), p = [x - camera.x, y - camera.y, z - camera.z], on = v => v[0] * p[0] + v[1] * p[1] + v[2] * p[2], far = on(ahead); return far > 1 ? [(on(right) / far / wide + 1) / 2, (1 - on(up) / far / high) / 2, far] : null; }

  // The object that a line of sight meets first: { id, far }, or null
  pick(camera, way) {
    let best = null, { zone } = this, all = zone.size * TILE;
    for (let o of zone.objects) {
      let kind = this._kind(o.model, o.state);
      if (!kind) continue;
      let scale = o.scale || 1, near = (n, to) => (zone.repeat ? wrap(n - to + all / 2, all) - all / 2 : n - to), p = [near(o.x, camera.x), near(o.y, camera.y), surfaceAt(zone, o.x, o.y) + (o.up || 0) - camera.z], c = Math.cos((-o.turn * Math.PI) / 180), s = Math.sin((-o.turn * Math.PI) / 180);
      let turn = ([x, y, z]) => [(c * x - s * y) / scale, (s * x + c * y) / scale, z / scale], from = turn(p.map(n => -n)), to = turn(way), enter = 0, leave = Infinity;
      for (let k of [0, 1, 2]) { let [a, b] = [(kind.least[k] - 6 - from[k]) / to[k], (kind.most[k] + 6 - from[k]) / to[k]]; enter = Math.max(enter, Math.min(a, b)), leave = Math.min(leave, Math.max(a, b)); }
      if (enter <= leave && (!best || enter < best.far)) best = { id: o.id, far: enter };
    }
    return best;
  }

  _step(o, kind, { x, y, z }, t, dt) {
    let { zone } = this, all = zone.size * TILE, near = (n, m) => (zone.repeat ? wrap(n - m + all / 2, all) - all / 2 : n - m);
    return stepJoints(o, kind.bones, this.joints.get(o.id), { t, dt, seed: (o.id * 7.3) % 31, target: [near(x, o.x), near(y, o.y), z - surfaceAt(zone, o.x, o.y) - (o.up || 0)] });
  }
  // Has guns and the like move for some seconds, without drawing, until time t
  settle(camera, t, seconds) {
    for (let o of this.zone.objects) { let kind = this._kind(o.model, o.state); if (kind?.bones.length > 1) for (let i = seconds * 10; i > 0; i--) this.joints.set(o.id, this._step(o, kind, camera, t - i / 10, 0.1)); }
  }

  // Draws it all. t: seconds. dt: since the last time. lines: [{ points: [[x, y, z], ...], color: [r, g, b, a] }], over everything.
  // extra: one more object, such as where one would be placed. With `way` { yaw, pitch, roll }, it's in the air, at its own z. grid: 0 to 1
  draw({ camera, t = 0, dt = 0, lines = [], grid = 0, extra }) {
    let { gl, zone, canvas } = this, look = LOOKS[zone.sky], { x, y, z } = camera, lens = this._lens(camera), { ahead, right, up, high, wide } = lens, all = zone.size * TILE, far = Math.min(FARTHEST, zone.view) * TILE;
    let near = Math.max(4, Math.min(60, (z - surfaceAt(zone, x, y)) * 0.1)), a = (far * 1.4 + near) / (far * 1.4 - near), b = (-2 * far * 1.4 * near) / (far * 1.4 - near);
    let clip = new Float32Array([0, 1, 2].flatMap(i => [right[i] / wide, up[i] / high, ahead[i] * a, ahead[i]]).concat([0, 0, b, 0]));
    let use = ({ program, to }) => {
      gl.useProgram(program);
      gl.uniformMatrix4fv(to.clip, false, clip);
      for (let key of ['sun', 'light', 'shade', 'top', 'low', 'deep', 'shallow', 'cloud', 'mist']) if (to[key]) gl.uniform3f(to[key], ...(look[key] || look.low));
      for (let [key, n] of [['far', far], ['size', zone.size], ['tile', TILE], ['time', (t * rounds(0.13)) / 0.13], ['height', z], ['cover', look.clouds], ['across', this.across], ['gridded', grid], ['cell', zone.cells ? CELL : 0], ['retro', zone.cells ? 1 : 0], ['band', look.band || 0]]) if (to[key]) gl.uniform1f(to[key], n);
      if (to.repeats) gl.uniform1i(to.repeats, zone.repeat ? 1 : 0);
      if (to.drift) gl.uniform2f(to.drift, ...driftAt(t));
      let unitAt = 0;
      for (let [key, kind, texture] of [['heights', gl.TEXTURE_2D, this.heightMap], ['slopes', gl.TEXTURE_2D, this.slopeMap], ['noise', gl.TEXTURE_2D, this.noise], ['kinds', gl.TEXTURE_2D, this.kindMap], ['pieces', gl.TEXTURE_2D, this.pieceMap], ['ground', gl.TEXTURE_2D_ARRAY, this.ground], ['wide', gl.TEXTURE_2D_ARRAY, this.wide], ['blocks', gl.TEXTURE_2D_ARRAY, this.blocks], ['baked', gl.TEXTURE_2D, this.baked], ['cells', gl.TEXTURE_2D, this.cellMap], ['swatches', gl.TEXTURE_2D_ARRAY, this.swatches]]) {
        if (!to[key]) continue;
        gl.activeTexture(gl.TEXTURE0 + unitAt), gl.bindTexture(kind, texture), gl.uniform1i(to[key], unitAt++);
      }
      return to;
    };
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.BLEND), gl.depthMask(true), gl.clearStencil(0), gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST), gl.depthFunc(gl.LEQUAL), gl.disable(gl.CULL_FACE), gl.frontFace(gl.CW);

    // Land and sea, the smallest grid first, so that little is drawn twice
    let to = use(this.land), [u, v] = [x / TILE, y / TILE], inner = null;
    gl.bindVertexArray(this.gridArray);
    for (let level = 0; level < LEVELS; level++) {
      let step = 2 ** level, [cx, cy] = [u, v].map(n => Math.floor(n / (step * 2)) * step * 2), hole = inner ? 1 + (inner[0] - cx) / step + ((inner[1] - cy) / step) * 2 : 0, { from, count } = this.gridParts[hole];
      gl.uniform1f(to.step, step), gl.uniform2f(to.middle, cx, cy), gl.uniform2f(to.base, wrap(cx, zone.size), wrap(cy, zone.size)), gl.uniform2f(to.start, cx * TILE - x, cy * TILE - y);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, from);
      inner = [cx, cy];
    }

    // What stands there: every copy of it that can be seen
    let lists = new Map(), glows = [], fires = [], burns = [], bangs = [], reach = zone.repeat ? Math.ceil(far / all) : 0, scale = canvas.height / 2 / high, [sideWide, sideHigh] = [Math.hypot(1, wide), Math.hypot(1, high)];
    let seen = (px, py, pz, r, smallest, fn) => {
      let ox = zone.repeat ? Math.round((x - px) / all) : 0, oy = zone.repeat ? Math.round((y - py) / all) : 0;
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
        let dx = px + (ox + i) * all - x, dy = py + (oy + j) * all - y, dz = pz - z, d = Math.hypot(dx, dy, dz);
        if (d - r > far) continue;
        let on = w => w[0] * dx + w[1] * dy + w[2] * dz, deep = on(ahead);
        if (deep < -r || Math.abs(on(right)) > deep * wide + r * sideWide || Math.abs(on(up)) > deep * high + r * sideHigh || (r / Math.max(d, r)) * scale < smallest) continue;
        fn(dx, dy, dz, d);
      }
    };
    let add = (bone, frame, d) => { if (!bone.array) return; let list = lists.get(bone); if (!list) lists.set(bone, (list = { data: [], near: [] })); (d < far * 0.28 ? list.near : list.data).push(...frame); };
    for (let [id, px, py, turn, size] of zone.plants) {
      let kind = this._kind(PLANTS[id]);
      if (kind) seen(px, py, landAt(zone, px, py), kind.radius * size, SMALLEST.plant, (dx, dy, dz, d) => add(kind.bones[0], placeOf(dx, dy, dz, turn, size), d));
    }
    for (let o of extra ? [...zone.objects, extra] : zone.objects) {
      let kind = this._kind(o.model, o.state !== DESTROYED && o.act === 'fire' && this.joints.get(o.id)?.firing ? 'Firing' : o.state);
      if (!kind) continue;
      let size = o.scale || 1, base = o.way ? o.z : surfaceAt(zone, o.x, o.y) + (o.up || 0), joints = null;
      if (kind.bones.length > 1) {
        this.joints.set(o.id, (joints = this._step(o, kind, camera, t, dt)));
      }
      let bang = this.blasts.has(o.id) ? t - this.blasts.get(o.id) : -1;
      if (bang > 6 || (bang < 0 && this.blasts.has(o.id))) this.blasts.delete(o.id), bang = -1;
      seen(o.x, o.y, base, (kind.radius + kind.smoky) * size, SMALLEST.object, (dx, dy, dz, d) => {
        if (kind.burnt && !o.up && landAt(zone, o.x, o.y) > 0) burns.push(dx, dy, kind.burnt * size, chance(o.id, 1));
        if (bang >= 0) bangs.push({ at: [dx, dy, dz + kind.most[2] * size * 0.3], radius: Math.min(300, Math.max(40, Math.sqrt((kind.most[0] - kind.least[0]) * (kind.most[1] - kind.least[1])) * size * 0.5)), age: bang, seed: o.id, d });
        let frames = framesOf(kind.bones, joints?.pose || {}, o.way ? placeInAir(dx, dy, dz, o.way, o.pivot) : placeOf(dx, dy, dz, o.turn, size));
        kind.bones.forEach((bone, i) => {
          let much = bone.joint?.stretch ? Math.max(0, (joints?.pose[bone.joint.name] || 0) / 100) : 1; // how strong what stretches is
          if (!much) return;
          add(bone, frames[i], d);
          for (let g of much === 1 ? bone.glows : bone.glows.map(g => ({ ...g, strength: Math.min(1, g.strength * much), radius: g.radius * Math.sqrt(much), tall: g.tall * Math.sqrt(much) }))) if (g.flames || g.smoke) fires.push({ ...g, at: through(frames[i], g.at), radius: g.radius * size, seed: chance(o.id, g.at[0] + g.at[1] * 3), d }), g.flames && g.strength && glows.push({ ...g, at: through(frames[i], g.at), radius: g.radius * 3 * size, tall: g.radius * 3 * size, strength: g.strength * 0.4, seed: o.id });
          else if (isThere(g.blink, t + (o.id % 5) * 0.4)) glows.push({ ...g, at: through(frames[i], g.at), radius: g.radius * size, tall: g.tall * size, seed: o.id }), g.muzzle && this._tracers(glows, frames[i], g, t, o.id);
        });
      });
    }
    let total = 0, data;
    for (let l of lists.values()) l.from = total, l.count = (l.near.length + l.data.length) / 12, l.close = l.near.length / 12, total += l.near.length + l.data.length;
    data = new Float32Array(total);
    for (let l of lists.values()) data.set(l.near, l.from), data.set(l.data, l.from + l.near.length);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances), gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    let triangles = 0, each = key => { for (let [bone, l] of lists) {
      if (!l[key]) continue;
      gl.bindVertexArray(bone.array), gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      for (let i of [0, 1, 2]) gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 48, l.from * 4 + i * 16);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, bone.count, l[key]);
      triangles += (bone.count / 3) * l[key];
    } };
    gl.enable(gl.CULL_FACE);
    use(this.things), each('count');
    gl.disable(gl.CULL_FACE);

    use(this.sky);
    let sky = this.sky.to;
    for (let [key, w, k] of [['right', right, wide], ['up', up, high], ['ahead', ahead, 1]]) gl.uniform3f(sky[key], ...w.map(n => n * k));
    gl.uniform2f(sky.clouds, wrap(x / 90000 + (isLooping() ? 0 : t * 0.0004), 1), wrap(y / 90000, 1)), gl.uniform1f(sky.height, Math.max(2500, CLOUDS - z));
    gl.bindVertexArray(this.skyArray), gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND), gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA), gl.depthMask(false);
    if (burns.length) {
      gl.uniform2f(use(this.burns).eye, wrap(u, zone.size), wrap(v, zone.size));
      gl.bindVertexArray(this.burnArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.burnBuffer), gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(burns), gl.DYNAMIC_DRAW), gl.drawArraysInstanced(gl.TRIANGLES, 0, 384, burns.length / 4);
    }
    gl.enable(gl.STENCIL_TEST), gl.stencilFunc(gl.EQUAL, 0, 255), gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); // once each, however many lie there
    gl.uniform2f(use(this.shadows).eye, wrap(u, zone.size), wrap(v, zone.size)), each('close');
    gl.disable(gl.STENCIL_TEST);

    // Fire and smoke, the farthest first
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let puffs = [];
    for (let f of [...fires, ...bangs].sort((a, b) => b.d - a.d)) f.age === undefined ? this._burn(puffs, f, t, scale) : this._bang(puffs, glows, f);
    if (puffs.length) {
      to = use(this.puffs);
      gl.uniform3f(to.right, ...right), gl.uniform3f(to.up, ...up), gl.uniform3f(to.sunSeen, ...[right, up, ahead.map(n => -n)].map(w => w.reduce((n, q, i) => n + q * look.sun[i], 0)));
      gl.bindVertexArray(this.puffArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.puffBuffer), gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(puffs), gl.DYNAMIC_DRAW), gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, puffs.length / 9);
    }

    // Light in the air, and lines
    let quads = [], quad = (corners, c) => { for (let i of [0, 1, 2, 0, 2, 3]) quads.push(...corners[i], ...c); };
    for (let g of glows) {
      let much = g.strength * flickerAt(t, g.flicker, g.seed), c = [...g.rgb.map(n => n * much), much * 0.25];
      if (g.to) { let w = unit([ahead[1] * g.way[2] - ahead[2] * g.way[1], ahead[2] * g.way[0] - ahead[0] * g.way[2], ahead[0] * g.way[1] - ahead[1] * g.way[0]].map(n => n + 1e-6)).map(n => n * g.radius); quad([[...g.at.map((n, i) => n - w[i]), 0, -1], [...g.to.map((n, i) => n - w[i]), 0, -1], [...g.to.map((n, i) => n + w[i]), 0, 1], [...g.at.map((n, i) => n + w[i]), 0, 1]], c); continue; }
      let toward = unit(g.at).map(n => n * Math.min(g.radius * 0.7, 40)); // a little nearer, or what shines hides half of it
      quad([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [...g.at.map((n, i) => n - toward[i] + right[i] * p * g.radius + up[i] * q * g.tall), p, q]), c);
    }
    let count = quads.length / 9;
    for (let { points, color } of lines) for (let i = 1; i < points.length; i++) for (let p of [points[i - 1], points[i]]) quads.push(p[0] - x, p[1] - y, p[2] - z, 0, 0, ...color.slice(0, 3).map(n => n * color[3]), color[3]);
    if (quads.length) {
      to = use(this.lights);
      gl.bindVertexArray(this.lightArray), gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuffer), gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(quads), gl.DYNAMIC_DRAW);
      gl.uniform1i(to.plain, 0), gl.drawArrays(gl.TRIANGLES, 0, count);
      gl.disable(gl.DEPTH_TEST), gl.uniform1i(to.plain, 1), gl.drawArrays(gl.LINES, count, quads.length / 9 - count);
    }
    gl.depthMask(true);
    this.last = { triangles: Math.round(triangles), things: data.length / 12, puffs: puffs.length / 9, error: gl.getError() };
  }

  // Where a fire's flames and smoke are at a time. Each one's way is always the same, so nothing has to be kept between frames, and any
  // number of fires can start in the middle. Those that are small on the screen get fewer.
  _burn(puffs, { at: [x, y, z], radius: r, flames, smoke, seed, d }, t, scale) {
    let px = (r / Math.max(d, r)) * scale, many = px > 9 ? 26 : px > 3 ? 16 : 9;
    if (smoke) for (let i = many - 1; i >= 0; i--) { // the oldest ones first
      let life = 9, turn = t * rounds(many / life) + seed * many, k = (i + (turn % 1)) / many, own = again(Math.floor(turn) - i, many / life), a = chance(own, seed), b = chance(own, seed + 3), rise = r * 16 * smoke ** 0.5 * k ** 0.85, drift = r * 7 * k ** 1.5, sway = r * (0.25 + 1.5 * k);
      puffs.push(x + WIND[0] * drift + (a - 0.5) * sway, y + WIND[1] * drift + (b - 0.5) * sway, z + r * 0.5 + rise, r * (0.5 + 2.3 * k) * (0.8 + 0.4 * a), a * 6 + k * life * (b - 0.5) * 0.6, -Math.max(0, 1 - k * 7) * flames, Math.min(1, k * 14) * (1 - k) ** 1.1 * 0.88 * (0.5 + 0.5 * smoke), 0.07 + 0.36 * k, a * 7 + b);
    }
    many = px > 9 ? 18 : px > 3 ? 10 : 5;
    if (flames) for (let i = many - 1; i >= 0; i--) {
      let life = 0.95, turn = t * rounds(many / life) + seed * 7 * many, k = (i + (turn % 1)) / many, own = again(Math.floor(turn) - i, many / life), a = chance(own, seed + 1), b = chance(own, seed + 5), wide = r * 1.3 * (1 - k * 0.65);
      puffs.push(x + (a - 0.5) * wide + WIND[0] * r * 0.35 * k * k, y + (b - 0.5) * wide + WIND[1] * r * 0.35 * k * k, z + r * (0.1 + 1.9 * k * flames), r * (0.62 - 0.42 * k) * (0.75 + 0.5 * b), a * 6 + k * life * (b - 0.5) * 3, 1.05 - k * 0.85, Math.min(1, k * 8) * (1 - k ** 3), 0, a * 5 + b * 3);
    }
  }
  // Something blowing up, some seconds ago: a flash, a ball of fire that turns into smoke, and pieces that fly off
  _bang(puffs, glows, { at: [x, y, z], radius: r, age, seed }) {
    if (age < 0.35) glows.push({ at: [x, y, z + r * 0.5], radius: r * 7, tall: r * 7, rgb: [1, 0.86, 0.6], strength: 1 - age / 0.35, flicker: 0, seed });
    let out = r * 1.7 * (1 - Math.exp(-age * 3.6));
    for (let i = 0; i < 34; i++) {
      let a = chance(i, seed) * 6.283, up = chance(i, seed + 1), far = out * (0.35 + 0.65 * chance(i, seed + 2)), flat = Math.sqrt(1 - up * up * 0.9), heat = 1.15 - age / (0.7 + 0.8 * chance(i, seed + 3)), left = Math.max(0, 1 - age / 5.5);
      if (left) puffs.push(x + Math.cos(a) * flat * far + WIND[0] * r * 0.5 * age, y + Math.sin(a) * flat * far + WIND[1] * r * 0.5 * age, z + up * far * 1.2 + r * 0.3 * age, r * (0.45 + 0.5 * (1 - Math.exp(-age * 2.5)) + age * 0.12), a + age * (up - 0.5), heat > 0.12 ? heat : 0, heat > 0.12 ? 1 : left * 0.85, 0.1 + age * 0.05, up * 9 + i);
    }
    for (let i = 0; i < 26; i++) {
      let a = chance(i, seed + 7) * 6.283, fast = r * (2.2 + 3.4 * chance(i, seed + 8)), lift = r * (3.5 + 4.5 * chance(i, seed + 9)), fall = Math.max(260, r * 4);
      for (let k = 9; k >= 0; k--) { // a burning piece, and the smoke that it draws behind it
        let s = age - k * 0.05, high = lift * s - (fall * s * s) / 2;
        if (s > (k < 4 ? 0 : 0.3) && high > -r * 0.3) puffs.push(x + Math.cos(a) * fast * s, y + Math.sin(a) * fast * s, z + high, r * (0.045 + k * 0.014), a + s * 3, Math.max(0, 1 - k * 0.22 - age * 0.3), (k < 4 ? 1 : 0.4) * (1 - k / 11) * Math.max(0, 1 - age / 3), 0.12 + k * 0.02, i + k * 0.3);
      }
    }
  }

  // Shots on their way from a barrel, along its model's front
  _tracers(glows, frame, { at }, t, seed) {
    let from = through(frame, at), way = unit(through(frame, [0, 1, 0], 0));
    for (let k = 0; k < 14; k++) { let d = (t * rounds(6500 / 8960) * 8960 + k * 640 + seed * 91) % 8960; glows.push({ at: from.map((n, i) => n + way[i] * d), to: from.map((n, i) => n + way[i] * (d + 190)), way, radius: 5 + d / 900, rgb: [1, 0.72, 0.3], strength: 0.95 * (1 - d / 9200), flicker: 0, seed }); }
  }

  close() { this.closed = true; this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
