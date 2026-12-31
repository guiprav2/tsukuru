// Sin Player: plays music exported from Sin (MP3, OGG, WAV, or a ZIP of layers) the way its metadata says.
// ISC License. Copyright (c) 2026 Vessel Software. See LICENSE. How to use it: README.md.
//
// This one file is two things. A page imports it for SinPlayer, and SinPlayer loads the same file again as an audio
// worklet, where the class Deck below makes the sound.

/* The audio thread */

let inWorklet = typeof AudioWorkletProcessor !== 'undefined', songs = new Map();

// Where a song is, is a position on an endless line, in samples: 0 is the start of the file, and past the loop's end the
// line goes on into the repeats. So a loop is never a jump, at any speed: only a different place to read from.
export class Deck extends (inWorklet ? AudioWorkletProcessor : Object) {
  static get parameterDescriptors() {
    return [{ name: 'speed', defaultValue: 1, minValue: 0.05, maxValue: 8, automationRate: 'k-rate' }, { name: 'pitch', defaultValue: 0, minValue: -48, maxValue: 48, automationRate: 'k-rate' }];
  }

  constructor({ processorOptions: o }) {
    super();
    Object.assign(this, { key: o.key, start: o.start, end: o.end, preserve: o.preservePitch, pos: o.from, head: o.from, old: 0, fade: 0, left: 0, on: false, alive: true, todo: [], told: 0 });
    // Where the last pass ends and only the tail is left. A song that loops never gets there.
    this.stop = o.loop ? Infinity : o.from < o.end ? o.end : o.from;
    this.port.onmessage = e => this.hear(e.data);
  }

  hear(m) {
    if (m.do === 'kill') this.alive = false;
    else if (m.do === 'preserve') this.preserve = m.on;
    else if (m.do === 'loop') {
      if (m.on) { if (this.pos < this.stop) this.stop = Infinity; } else if (this.stop === Infinity) this.stop = this.pos < this.end ? this.end : this.end + Math.ceil((this.pos - this.end + 1) / (this.end - this.start)) * (this.end - this.start);
    } else if (m.do === 'seek') {
      this.pos = this.head = m.to;
      this.fade = this.left = 0;
      this.stop = this.stop === Infinity ? Infinity : this.end;
    } else {
      // Starting and pausing, at a sample. A new one replaces what was to happen at or after it.
      this.todo = [...this.todo.filter(x => x.at < m.at), m];
    }
  }

  // The value of a channel at a whole position on the line.
  at(x, i) {
    if (i < 0) return 0;
    if (i >= this.stop) return x[this.end + i - this.stop] || 0;
    if (i < this.end) return x[i];
    // In a repeat, with the last notes of the pass before still ringing over its start
    let k = (i - this.end) % (this.end - this.start);
    return x[this.start + k] + (x[this.end + k] || 0);
  }

  // Between two samples: a curve through the four around it.
  between(x, p) {
    let i = Math.floor(p), f = p - i, b = this.at(x, i);
    if (f < 1e-7) return b;
    let a = this.at(x, i - 1), c = this.at(x, i + 1), d = this.at(x, i + 2);
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }

  // Changing speed and pitch apart: read at the speed that gives the pitch, and every few hundredths of a second move
  // back to where the song should be by now, cross-fading. The place to move to is where the waves line up best.
  jump(layers, rate) {
    let reach = Math.round(sampleRate * 0.012), size = 512, step = 4, from = Math.floor(this.pos) - reach;
    let mix = p => { let s = 0; for (let l of layers) s += this.at(l[0], p) + this.at(l[1], p); return s; };
    let want = new Float32Array(size / step), have = new Float32Array(reach * 2 + Math.ceil(size * rate) + 4), best = 0, most = -Infinity;
    for (let i = 0; i < want.length; i++) want[i] = mix(Math.floor(this.head + i * step * rate));
    for (let i = 0; i < have.length; i++) have[i] = mix(from + i);
    let like = k => {
      let dot = 0, power = 1e-9;
      for (let i = 0; i < want.length; i++) { let v = have[k + Math.floor(i * step * rate)]; dot += v * want[i]; power += v * v; }
      return dot / Math.sqrt(power);
    };
    let look = (a, b, by) => { for (let k = a; k <= b; k += by) { let v = like(k); if (v > most) { most = v; best = k; } } };
    look(0, reach * 2, 4);
    look(Math.max(0, best - 3), Math.min(reach * 2, best + 3), 1);
    this.old = this.head;
    this.head = from + best;
    this.fade = this.fadeLength = Math.round(sampleRate * 0.015);
    this.left = Math.round(sampleRate * 0.045);
  }

  play(layers, outs, from, to, speed, pitch) {
    let ratio = 2 ** (pitch / 12), rate = this.preserve ? ratio : speed * ratio, together = Math.abs(rate - speed) < 1e-6;
    for (let n = from; n < to; n++) {
      if (!together && this.left <= 0) this.jump(layers, rate);
      let mixOld = this.fade > 0 ? this.fade / this.fadeLength : 0;
      for (let l = 0; l < layers.length; l++) for (let c = 0; c < 2; c++) {
        let v = this.between(layers[l][c], this.head);
        if (mixOld) v = v * (1 - mixOld) + this.between(layers[l][c], this.old) * mixOld;
        if (outs[l]?.[c]) outs[l][c][n] = v;
      }
      this.head += rate;
      this.pos += speed;
      if (this.fade > 0) { this.fade--; this.old += rate; }
      if (!together) this.left--;
      else if (!this.fade) {
        // Back in step: the song goes on from where it's read, on whole samples at normal speed, so nothing is touched
        if (rate === 1 && this.head % 1) this.head = Math.round(this.head);
        this.pos = this.head;
        this.left = 0;
      }
    }
  }

  process(_, outs, { speed, pitch }) {
    let song = songs.get(this.key), n = outs[0]?.[0]?.length || 128, i = 0;
    if (!this.alive) return false;
    if (!song) return true; // (still on its way here)
    while (i < n) {
      let next = this.todo[0], at = next ? Math.max(i, Math.round(next.at * sampleRate) - currentFrame) : n;
      if (this.on) this.play(song, outs, i, Math.min(n, at), speed[0], pitch[0]);
      if (at >= n) break;
      i = at;
      this.on = this.todo.shift().do === 'start';
      this.told = 0;
    }
    let over = this.on && this.pos - this.stop >= song[0][0].length - this.end;
    if (over) this.on = false;
    if (over || (this.told -= n) <= 0) {
      this.told = 1024;
      this.port.postMessage({ pos: this.pos, stop: this.stop, on: this.on, time: currentTime + n / sampleRate, speed: speed[0], over });
    }
    return true;
  }
}

// Holds the songs' sound, so that starting one again doesn't send it here again.
class Store extends (inWorklet ? AudioWorkletProcessor : Object) {
  constructor() {
    super();
    this.port.onmessage = ({ data: m }) => (m.layers ? songs.set(m.key, m.layers) : songs.delete(m.key));
  }

  process() { return true; }
}

// Turns the sound down where it would clip, from just before to a moment after. It plays one block late, so that it knows
// what's coming, and leaves anything quieter exactly as it is. (Browsers' own compressor colors everything it's given.)
export class Limit extends (inWorklet ? AudioWorkletProcessor : Object) {
  constructor() {
    super();
    Object.assign(this, { held: null, need: 1, gain: 1 });
  }

  process([input], [out]) {
    let n = out[0].length, now = [0, 1].map(c => Float32Array.from(input[Math.min(c, input.length - 1)] || new Float32Array(n))), peak = 0;
    for (let x of now) for (let v of x) peak = Math.max(peak, Math.abs(v));
    let need = peak > 0.98 ? 0.98 / peak : 1, to = Math.min(need, this.need, this.gain + (1 - this.gain) * 0.03);
    if (to > 0.99999) to = 1;
    if (this.held) out.forEach((x, c) => { for (let i = 0; i < n; i++) x[i] = this.held[Math.min(c, 1)][i] * (this.gain + ((to - this.gain) * (i + 1)) / n); });
    Object.assign(this, { held: now, need, gain: to });
    return true;
  }
}

if (inWorklet) {
  registerProcessor('sin-limit', Limit);
  registerProcessor('sin-deck', Deck);
  registerProcessor('sin-store', Store);
}

/* Reading files */

let ascii = b => String.fromCharCode(...b), utf8 = b => new TextDecoder().decode(b);

function id3Tags(b) {
  let out = {}, end = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]);
  for (let at = 10; at + 10 <= end && b[at];) {
    let [x, y, z, w] = b.subarray(at + 4, at + 8), size = b[3] === 4 ? (x << 21) | (y << 14) | (z << 7) | w : ((x << 24) | (y << 16) | (z << 8) | w) >>> 0;
    let body = b.subarray(at + 10, Math.min(end, at + 10 + size));
    if (ascii(b.subarray(at, at + 4)) === 'TXXX' && (body[0] === 0 || body[0] === 3)) {
      let [key, value] = utf8(body.subarray(1)).split('\0');
      out[key.toUpperCase()] = value;
    }
    at += 10 + size;
  }
  return out;
}

function oggTags(b) {
  // The second packet, put together from the pages it's cut into
  let parts = [], packet = 0;
  for (let at = 0; packet < 2 && ascii(b.subarray(at, at + 4)) === 'OggS';) {
    let count = b[at + 26], body = at + 27 + count;
    for (let i = 0; i < count && packet < 2; i++) {
      let n = b[at + 27 + i];
      if (packet === 1) parts.push(b.subarray(body, body + n));
      body += n;
      if (n < 255) packet++;
    }
    at += 27 + count + b.subarray(at + 27, at + 27 + count).reduce((x, y) => x + y, 0);
  }
  let all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)), to = 0, out = {};
  for (let p of parts) { all.set(p, to); to += p.length; }
  let v = new DataView(all.buffer), at = 7, text = () => { let n = v.getUint32(at, true); at += 4 + n; return utf8(all.subarray(at - n, at)); };
  text(); // (the encoder's name)
  for (let n = v.getUint32((at += 4) - 4, true); n > 0; n--) {
    let x = text(), cut = x.indexOf('=');
    out[x.slice(0, cut).toUpperCase()] = x.slice(cut + 1);
  }
  return out;
}

// The sample rate a file was made at, which its tags count in. Browsers convert it on the way in and don't say.
function rateOf(b) {
  let v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (starts(b, 'OggS')) return ascii(b.subarray(29, 35)) === 'vorbis' ? v.getUint32(40, true) : 48000;
  let at = starts(b, 'ID3') ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) : 0;
  while (at + 4 < b.length && !(b[at] === 0xff && (b[at + 1] & 0xe0) === 0xe0)) at++;
  let rate = [44100, 48000, 32000][(b[at + 2] >> 2) & 3], version = (b[at + 1] >> 3) & 3;
  return rate && rate / { 3: 1, 2: 2, 0: 4 }[version] || 44100;
}

let bytesOf = x => (x instanceof Uint8Array ? x : new Uint8Array(x)), starts = (b, s) => ascii(b.subarray(0, s.length)) === s;

// What an MP3 or OGG file says about itself: { title, rate, end, tail, loop: { start, end, … } | null, … }, in samples, or
// null. Files from elsewhere with LOOPSTART and LOOPLENGTH or LOOPEND work too.
export function readInfo(file) {
  let b = bytesOf(file), tags = {}, info = null;
  try { tags = starts(b, 'ID3') ? id3Tags(b) : starts(b, 'OggS') ? oggTags(b) : {}; } catch { /* damaged tags are no tags */ }
  try { info = JSON.parse(tags.SIN); } catch { /* not from Sin */ }
  if (!info && tags.LOOPSTART !== undefined) {
    let start = +tags.LOOPSTART, end = tags.LOOPLENGTH !== undefined ? start + +tags.LOOPLENGTH : +tags.LOOPEND;
    if (start >= 0 && end > start) info = { loop: { start, end } };
  }
  return info && typeof info === 'object' ? info : null;
}

// The files in a ZIP: Map of name -> bytes.
export async function readZip(file) {
  let b = bytesOf(file), v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map(), end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Damaged ZIP file');
  for (let n = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); n > 0; n--) {
    let how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), long = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
    let name = utf8(b.subarray(at + 46, at + 46 + long)), data = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), body = b.subarray(data, data + size);
    if (how === 8) body = new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (how) throw new Error(`${name} is compressed in a way that isn't supported`);
    if (!name.endsWith('/')) out.set(name, body);
    at += 46 + long + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

async function fetched(x) {
  if (x instanceof Blob) return new Uint8Array(await x.arrayBuffer());
  if (x instanceof ArrayBuffer || ArrayBuffer.isView(x)) return x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  let r = await fetch(x);
  if (!r.ok) throw new Error(`Couldn't load ${x} (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/* The page's side */

// A value that can slide, and always knows where it is, so a slide can take over from another halfway. (Firefox doesn't tell
// where a sliding AudioParam is.)
class Slider {
  constructor(ctx, param, value) {
    this.ctx = ctx;
    this.param = param;
    param.value = value;
    this.fades = [{ from: 0, to: 0, a: value, b: value }];
  }

  at(t) { return this.#on(this.fades.findLast(f => f.from <= t) || this.fades[0], t); }

  get value() { return this.at(this.ctx.currentTime); }

  // What it's going to, once the fades are over
  get goal() { return this.fades.at(-1).b; }

  // curve: 'linear', or 'power', which keeps the loudness even as one sound takes over from another.
  to(value, secs = 0, { at = 0, curve = 'linear' } = {}) {
    let gain = this.param, now = this.ctx.currentTime, from = Math.max(now, at), a = this.at(from);
    this.fades = [...this.fades.filter(f => f.from < from), { from, to: from + Math.max(0.005, secs || 0), a, b: value, curve }];
    while (this.fades.length > 1 && this.fades[1].from <= now) this.fades.shift();
    // Written out again from here on, as short straight lines
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(this.at(now), now);
    for (let [i, f] of this.fades.entries()) {
      let end = Math.min(f.to, this.fades[i + 1]?.from ?? Infinity), begin = Math.max(now, f.from), steps = f.curve === 'power' ? 32 : 1;
      if (end <= begin) continue;
      gain.setValueAtTime(this.at(begin), begin);
      for (let k = 1; k <= steps; k++) { let t = begin + ((end - begin) * k) / steps; gain.linearRampToValueAtTime(this.#on(f, t), t); }
    }
    return from + Math.max(0.005, secs || 0);
  }

  #on(f, t) {
    let x = t >= f.to ? 1 : Math.max(0, (t - f.from) / (f.to - f.from));
    return f.curve === 'power' ? Math.sqrt(f.a ** 2 + (f.b ** 2 - f.a ** 2) * x) : f.a + (f.b - f.a) * x;
  }
}

class Fader extends Slider {
  constructor(ctx, value = 1) {
    let node = ctx.createGain();
    super(ctx, node.gain, value);
    this.node = node;
  }

  to(value, ...rest) {
    if (!(value >= 0 && value < Infinity)) throw new RangeError('A volume is a number from 0 up');
    return super.to(value, ...rest);
  }
}

// A song ready to play, from player.load(). Times are in seconds.
class Song {
  constructor(o) { Object.assign(this, o); }
}

// A song that's playing (or paused, or over), from player.play() or player.interject().
class Playback {
  #player; #node; #last; #finish; #speed; #pitch;

  constructor(player, song, { loop = !!song.loop, from = 0, volume = 1, speed = 1, pitch = 0, preservePitch = true, layers = {} }) {
    let ctx = player.context, hz = ctx.sampleRate, turn = song.loop || { start: 0, end: song.end };
    this.#player = player;
    this.song = song;
    this.finished = new Promise(r => { this.#finish = r; }); // When it's over or has been stopped
    this.state = 'waiting'; // then playing, paused or over
    this.frames = { start: Math.round(turn.start * hz), end: Math.round((loop ? turn.end : song.end) * hz) };
    let options = { key: song.key, ...this.frames, loop, preservePitch, from: Math.round(Math.max(0, Math.min(from, song.duration)) * hz) };
    this.#node = new AudioWorkletNode(ctx, 'sin-deck', { numberOfInputs: 0, numberOfOutputs: song.layers.length, outputChannelCount: song.layers.map(() => 2), processorOptions: options });
    this.fader = new Fader(ctx, 0); // Fades in, out and for pauses
    this.level = new Fader(ctx, volume);
    this.fader.node.connect(this.level.node).connect(player.input);
    this.layers = Object.fromEntries(song.layers.map((name, i) => {
      let f = new Fader(ctx, layers[name] ?? 1);
      this.#node.connect(f.node, i);
      f.node.connect(this.fader.node);
      return [name, f];
    }));
    for (let name of Object.keys(layers)) if (!this.layers[name]) throw new Error(`There's no layer "${name}". There's ${song.layers.join(', ')}`);
    this.#last = { pos: options.from, stop: loop ? Infinity : this.frames.end, on: false, time: 0, speed };
    this.looping = loop;
    this.#speed = new Slider(ctx, this.#node.parameters.get('speed'), Playback.#fine('speed', speed));
    this.#pitch = new Slider(ctx, this.#node.parameters.get('pitch'), Playback.#fine('pitch', pitch));
    this.keepsPitch = preservePitch;
    this.#node.port.onmessage = ({ data }) => {
      this.#last = data;
      this.onreport?.();
      if (data.over) this.end();
    };
  }

  static #fine(name, x) {
    let [least, most] = { speed: [0.05, 8], pitch: [-48, 48] }[name];
    if (!(x >= least && x <= most)) throw new RangeError(`${name} goes from ${least} to ${most}, not ${x}`);
    return +x;
  }

  // How fast it plays: 1 is normal, 2 twice as fast.
  get speed() { return this.#speed.value; }
  set speed(x) { this.slideSpeed(x); }
  // The pitch bend, in semitones. The speed stays.
  get pitch() { return this.#pitch.value; }
  set pitch(x) { this.slidePitch(x); }
  slideSpeed(x, secs) { this.#speed.to(Playback.#fine('speed', x), secs); }
  slidePitch(x, secs) { this.#pitch.to(Playback.#fine('pitch', x), secs); }
  // Whether the pitch stays when the speed changes. Without, it goes up and down with it, like a tape.
  get preservePitch() { return this.keepsPitch; }
  set preservePitch(on) { this.keepsPitch = !!on; this.#node.port.postMessage({ do: 'preserve', on: !!on }); }

  get volume() { return this.level.value; }
  set volume(x) { this.level.to(x); }
  fadeVolume(to, secs) { this.level.to(to, secs); }

  // A layer's volume, now or over some seconds.
  setLayer(name, volume, fade = 0) {
    let f = this.layers[name];
    if (!f) throw new Error(`There's no layer "${name}". There's ${this.song.layers.join(', ')}`);
    f.to(volume, fade, { curve: 'power' });
  }

  get loop() { return this.looping; }
  // Turned off, the song plays on to its end and rings out.
  set loop(on) { this.looping = !!on; this.#node.port.postMessage({ do: 'loop', on: !!on }); }

  #pos() {
    let { pos, on, time, speed } = this.#last;
    return on && this.state === 'playing' ? pos + Math.max(0, Math.min(0.1, this.#player.context.currentTime - time)) * this.#player.context.sampleRate * speed : pos;
  }

  // Where it is in the song, in seconds
  get position() {
    let { start, end } = this.frames, p = this.#pos(), { stop } = this.#last;
    return (p >= stop ? end + p - stop : p < end ? p : start + ((p - end) % (end - start))) / this.#player.context.sampleRate;
  }

  set position(secs) {
    let to = Math.round(Math.max(0, Math.min(secs, this.song.end)) * this.#player.context.sampleRate);
    this.#last = { ...this.#last, pos: to };
    this.#node.port.postMessage({ do: 'seek', to });
  }

  // When its music ends and only its tail is left, in the context's time, going by its speed now. Infinity while it loops or waits.
  get musicEnds() {
    let { pos, stop, time, speed, on } = this.#last;
    if (!on) return Infinity;
    return time + (stop - pos) / this.#player.context.sampleRate / speed;
  }

  /* For the player */

  startAt(at, fadeIn, curve) {
    this.state = 'playing';
    this.fader.to(1, fadeIn, { at, curve });
    this.#node.port.postMessage({ do: 'start', at });
  }

  pauseAt(at, fadeOut, curve) {
    this.state = 'paused';
    let done = this.fader.to(0, fadeOut, { at, curve });
    this.#node.port.postMessage({ do: 'pause', at: done });
    return done;
  }

  stopAt(at, fadeOut, curve) {
    if (this.state === 'over') return;
    let done = this.pauseAt(at, fadeOut, curve);
    this.state = 'over';
    setTimeout(() => this.end(), Math.max(0, done - this.#player.context.currentTime) * 1000 + 100);
  }

  end() {
    this.state = 'over';
    this.onover?.();
    this.#node.port.postMessage({ do: 'kill' });
    this.#node.port.onmessage = null;
    this.#node.disconnect();
    this.level.node.disconnect();
    this.#finish();
  }
}

let SOON = 0.02; // Seconds ahead that things are set to happen, so the audio thread hears of them in time
let keys = 0;

export class SinPlayer {
  #ready; #store; #master; #out; #turn = 0; #loaded = new Map();
  // What's playing: the music, and over it the one-off songs that interrupted it, each waiting for the next to be over.
  #stack = [];

  // context: your AudioContext, or the player makes one. destination: where the sound goes, its speakers unless given.
  // limiter: keeps layers and cross-fades from clipping. workletUrl: where this file is, if a bundler has moved it.
  constructor({ context, destination, volume = 1, limiter = true, workletUrl } = {}) {
    this.context = context || new AudioContext();
    this.input = this.context.createGain();
    this.#master = new Fader(this.context, volume);
    this.input.connect(this.#master.node);
    this.#out = { limiter, to: destination || this.context.destination };
    this.workletUrl = workletUrl || import.meta.url;
  }

  #start() {
    return (this.#ready ||= (async () => {
      if (!this.context.audioWorklet) throw new Error('Sin Player needs a secure page: https, or localhost');
      await this.context.audioWorklet.addModule(this.workletUrl);
      this.#store = new AudioWorkletNode(this.context, 'sin-store', { numberOfInputs: 0, numberOfOutputs: 1 });
      let last = this.#master.node, { limiter, to } = this.#out;
      if (limiter) last = last.connect(new AudioWorkletNode(this.context, 'sin-limit', { outputChannelCount: [2] }));
      last.connect(to);
    })().catch(err => { this.#ready = null; throw err; }));
  }

  // Loads a song: the URL, Blob or bytes of an MP3, OGG or WAV file, or of a ZIP of layers from Sin. Or layers as separate
  // files: { base: 'a.ogg', danger: 'b.ogg' }. A URL is loaded once.
  load(source) {
    if (source instanceof Song) return Promise.resolve(source);
    let known = typeof source === 'string' || source instanceof URL ? String(source) : null;
    if (known && this.#loaded.has(known)) return this.#loaded.get(known);
    let song = this.#load(source, known);
    if (known) {
      this.#loaded.set(known, song);
      song.catch(() => this.#loaded.delete(known));
    }
    return song;
  }

  async #load(source, url) {
    await this.#start();
    let files, info = null, plain = source && typeof source === 'object' && Object.getPrototypeOf(source) === Object.prototype;
    if (plain) files = await Promise.all(Object.entries(source).map(async ([name, x]) => [name, await fetched(x)]));
    else {
      let bytes = await fetched(source);
      if (starts(bytes, 'PK\x03\x04')) {
        let zip = await readZip(bytes), list = zip.get('layers.json');
        if (list) info = JSON.parse(utf8(list));
        files = info ? info.layers.map(l => [l.name, zip.get(l.file) || (() => { throw new Error(`The ZIP has no ${l.file}`); })()])
          : [...zip].filter(([name]) => /\.(mp3|ogg|wav)$/i.test(name)).map(([name, x]) => [name.replace(/^.*\/|\.\w+$/g, ''), x]);
      } else files = [['base', bytes]];
    }
    if (!files.length) throw new Error('No music in there');
    info ||= readInfo(files[0][1]) || {};
    // (decoding takes the bytes away, so it gets a copy)
    let hz = this.context.sampleRate, sounds = await Promise.all(files.map(([, b]) => this.context.decodeAudioData(b.slice().buffer)));
    let length = Math.max(...sounds.map(s => s.length)), rate = info.rate || info.loop?.rate || rateOf(files[0][1]), secs = n => n / rate;
    let layers = sounds.map(s => [0, 1].map(c => { let x = new Float32Array(length); x.set(s.getChannelData(Math.min(c, s.numberOfChannels - 1))); return x; }));
    let duration = length / hz, end = info.end > 0 ? secs(info.end) : info.loop ? secs(info.loop.end) : duration, key = ++keys, { loop } = info;
    loop = loop && loop.start >= 0 && loop.end - loop.start > 0 && secs(loop.end) <= duration ? { start: secs(loop.start), end: secs(loop.end) } : null;
    this.#store.port.postMessage({ key, layers }, layers.flat().map(x => x.buffer));
    return new Song({ key, url, title: info.title || '', layers: files.map(([name]) => name), loop, end: Math.min(end, duration), duration, info });
  }

  // Lets go of a song's memory. It has to be loaded again to be played again.
  unload(song) {
    if (song.url) this.#loaded.delete(song.url);
    this.#store.port.postMessage({ key: song.key });
  }

  // What's heard now: the music, or a one-off song over it. null when there's nothing.
  get current() { return this.#stack.at(-1) || null; }
  // The music, even while a one-off song interrupts it
  get music() { return this.#stack[0] || null; }

  get volume() { return this.#master.value; }
  set volume(x) { this.#master.to(x); }
  fadeVolume(to, secs) { this.#master.to(to, secs); }

  // A layer of the music, whether or not something interrupts it.
  setLayer(name, volume, fade = 0) { this.music?.setLayer(name, volume, fade); }

  // Plays a song in place of what's playing, which fades out over fadeOut seconds. gap: the silence from the end of that to
  // the new song's start, in seconds, or if negative, how long they overlap. The new one fades in over fadeIn seconds.
  // curve: 'linear', or 'power' (the usual one when they overlap). And its loop, from, volume, speed, pitch, preservePitch
  // and layers ({ name: volume }) to start with. Gives its Playback.
  async play(source, { fadeIn = 0, fadeOut = 0, gap = 0, curve = gap < 0 ? 'power' : 'linear', ...how } = {}) {
    let turn = ++this.#turn, song = await this.load(source);
    await this.#awake();
    if (turn !== this.#turn) return null; // Something else was asked for meanwhile
    let next = new Playback(this, song, how), now = this.context.currentTime + SOON, was = this.#stack, heard = was.at(-1)?.state === 'playing';
    this.#stack = [next];
    for (let x of was) { x.onreport = null; x.onover = null; x.stopAt(now, x.state === 'playing' ? fadeOut : 0, curve); }
    next.startAt(heard ? Math.max(now, now + fadeOut + gap) : now, fadeIn, curve);
    this.#watch(next);
    return next;
  }

  // Plays a one-off song over the music: a fanfare, a "ta-da!". The music fades out over fadeOut seconds and waits where it
  // got to. When the one-off's own music is over (its last notes may still ring), the music goes on from there, fading in
  // over fadeIn seconds. gap: the silence before the one-off, and gapAfter after it, in seconds, or an overlap if negative.
  // Gives the one-off's Playback, whose resumed promise says when the music is back.
  async interject(source, { fadeIn = 0, fadeOut = 0, gap = 0, gapAfter = gap, curve = 'linear', ...how } = {}) {
    let turn = this.#turn, song = await this.load(source);
    await this.#awake();
    if (turn !== this.#turn) return null;
    let under = this.current, next = new Playback(this, song, { ...how, loop: false }), now = this.context.currentTime + SOON, heard = under?.state === 'playing', back;
    next.resumed = new Promise(r => { back = r; });
    next.finished.then(back);
    this.#stack.push(next);
    if (heard) { under.onreport = null; under.pauseAt(now, fadeOut, curve); }
    next.startAt(heard ? Math.max(now, now + fadeOut + gap) : now, 0);
    let goBack = at => {
      if (!next.onreport) return;
      next.onreport = null;
      this.#stack = this.#stack.filter(x => x !== next);
      // Music that was paused already stays that way
      if (heard && this.#stack.includes(under)) { under.startAt(Math.max(this.context.currentTime + SOON / 2, at), fadeIn, curve); under.onreport = under.watch || null; }
      back();
    };
    next.onreport = next.watch = () => { if (next.state === 'playing' && next.musicEnds + gapAfter - this.context.currentTime < 0.1) goBack(next.musicEnds + gapAfter); };
    next.onover = () => goBack(0);
    // Ends the one-off early, for the music to come back now.
    next.skip = ({ fadeOut = 0.1 } = {}) => { let at = this.context.currentTime + SOON; next.stopAt(at, fadeOut); goBack(at + Math.max(0, fadeOut + Math.min(0, gapAfter))); };
    return next;
  }

  #watch(x) { x.onover = () => { this.#stack = this.#stack.filter(y => y !== x); }; }

  async #awake() {
    // Browsers keep a page silent until the user has clicked or pressed something: call play() from there.
    if (this.context.state !== 'running') await this.context.resume();
  }

  pause({ fadeOut = 0 } = {}) {
    let x = this.current;
    if (x?.state === 'playing') x.pauseAt(this.context.currentTime + SOON, fadeOut);
  }

  resume({ fadeIn = 0 } = {}) {
    let x = this.current;
    if (x?.state === 'paused') x.startAt(this.context.currentTime + SOON, fadeIn);
  }

  // Stops everything.
  stop({ fadeOut = 0 } = {}) {
    this.#turn++;
    let was = this.#stack, now = this.context.currentTime + SOON;
    this.#stack = [];
    for (let x of was) { x.onreport = null; x.onover = null; x.stopAt(now, x.state === 'playing' ? fadeOut : 0); }
  }
}
