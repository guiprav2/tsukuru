let sounds = new Map();
let ctx = null;
let music = null;
let masters = {}, volumes = { music: 1, sfx: 1 };

// Browsers only allow sound after a click or key press, so the first play creates the context.
function context() {
  ctx ||= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// A file's sound. Works before any click
export let decode = bytes => new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes);
// Plays such a sound once
export function playBuffer(buffer, { volume = 0.6, rate = 1, kind = 'sfx' } = {}) {
  let node = source(buffer, output(volume, kind));
  node.playbackRate.value = rate;
  node.start();
}
// Downloads and decodes a project sound once (e.g. 'media/sfx/menu_open.ogg'). Works before any click.
export function loadSound(path) {
  if (!sounds.has(path)) {
    let load = async () => {
      let res = await fetch((globalThis.rootPrefix || '/').replace(/\/$/, '') + '/' + path);
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return decode(await res.arrayBuffer());
    };
    sounds.set(path, load());
    sounds.get(path).catch(err => {
      sounds.delete(path);
      console.warn('Sound failed to load', err);
    });
  }
  return sounds.get(path);
}

function source(buffer, output) {
  let node = ctx.createBufferSource();
  node.buffer = buffer;
  node.connect(output);
  return node;
}

function output(volume, kind) {
  let gain = context().createGain();
  gain.gain.value = volume;
  if (!masters[kind]) {
    masters[kind] = ctx.createGain();
    masters[kind].gain.value = volumes[kind];
    masters[kind].connect(ctx.destination);
  }
  gain.connect(masters[kind]);
  return gain;
}

// Where another player's music goes, so that the volume below counts for it: { context, destination }
export let musicOutput = () => { let destination = output(1, 'music'); return { context: ctx, destination }; };

// The player's volume, from 0 to 1, for all 'music' or 'sfx'
export function setVolume(kind, volume) {
  volumes[kind] = volume;
  if (masters[kind]) masters[kind].gain.value = volume;
}

export async function playSfx(name, volume = 0.6) {
  let out = output(volume, 'sfx');
  try {
    source(await loadSound(`media/sfx/${name}.ogg`), out).start();
  } catch {} // already reported by loadSound
}

// The song's later rounds, with what rings on after its end over the start. Made once.
let loops = new Map();
function loopOf(name, song, length) {
  let key = `${name} ${length}`;
  if (loops.has(key)) return loops.get(key);
  let frames = Math.round(length * song.sampleRate);
  let round = ctx.createBuffer(song.numberOfChannels, frames, song.sampleRate);
  for (let c = 0; c < song.numberOfChannels; c++) {
    let from = song.getChannelData(c), to = round.getChannelData(c);
    to.set(from.subarray(0, frames));
    for (let i = frames; i < from.length; i++) to[(i - frames) % frames] += from[i];
  }
  loops.set(key, round);
  return round;
}

// Loops a song forever, replacing the one playing. `length` is its musical length in seconds:
// what the file has after that (reverb, ringing notes) sounds over the start of the next round.
// `fadeIn` is in seconds too.
export async function playMusic(name, { length, volume = 0.6, fadeIn = 0 }) {
  stopMusic();
  let me = (music = { out: output(volume, 'music'), nodes: [] });
  let song;
  try {
    song = await loadSound(`media/bgm/${name}.ogg`);
  } catch {
    return;
  }
  if (music !== me) return; // stopped or replaced while loading

  let round = loopOf(name, song, length);

  // The first round has no tail before it, so it plays from the file itself.
  let at = ctx.currentTime + 0.05;
  let first = source(song, me.out), rest = source(round, me.out);
  if (fadeIn) {
    me.out.gain.setValueAtTime(0, at);
    me.out.gain.linearRampToValueAtTime(volume, at + fadeIn);
  }
  first.start(at, 0, length);
  rest.loop = true;
  rest.start(at + length);
  me.nodes = [first, rest];
}

// Stops the song, fading out over `fade` seconds.
export function stopMusic(fade = 0) {
  if (!music) return;
  let { out, nodes } = music, end = ctx.currentTime + fade;
  music = null;
  if (!fade) {
    for (let node of nodes) node.stop();
    return out.disconnect();
  }
  out.gain.cancelScheduledValues(ctx.currentTime);
  out.gain.setValueAtTime(out.gain.value, ctx.currentTime);
  out.gain.linearRampToValueAtTime(0, end);
  for (let node of nodes) node.stop(end);
  setTimeout(() => out.disconnect(), fade * 1000 + 200);
}
