let sounds = new Map();
let ctx = null;
let music = null;

// Browsers only allow sound after a click or key press, so the first play creates the context.
function context() {
  ctx ||= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Downloads and decodes a project sound once (e.g. 'media/sfx/menu_open.ogg'). Works before any click.
export function loadSound(path) {
  if (!sounds.has(path)) {
    let load = async () => {
      let res = await fetch((globalThis.rootPrefix || '/').replace(/\/$/, '') + '/' + path);
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return new OfflineAudioContext(2, 1, 44100).decodeAudioData(await res.arrayBuffer());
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

function output(volume) {
  let gain = context().createGain();
  gain.gain.value = volume;
  gain.connect(ctx.destination);
  return gain;
}

export async function playSfx(name, volume = 0.6) {
  let out = output(volume);
  try {
    source(await loadSound(`media/sfx/${name}.ogg`), out).start();
  } catch {} // already reported by loadSound
}

// Loops a song forever, replacing the one playing. `length` is its musical length in seconds:
// what the file has after that (reverb, ringing notes) sounds over the start of the next round.
// `fadeIn` is in seconds too.
export async function playMusic(name, { length, volume = 0.6, fadeIn = 0 }) {
  stopMusic();
  let me = (music = { out: output(volume), nodes: [] });
  let song;
  try {
    song = await loadSound(`media/bgm/${name}.ogg`);
  } catch {
    return;
  }
  if (music !== me) return; // stopped or replaced while loading

  let frames = Math.round(length * song.sampleRate);
  let round = ctx.createBuffer(song.numberOfChannels, frames, song.sampleRate);
  for (let c = 0; c < song.numberOfChannels; c++) {
    let from = song.getChannelData(c), to = round.getChannelData(c);
    to.set(from.subarray(0, frames));
    for (let i = frames; i < from.length; i++) to[(i - frames) % frames] += from[i];
  }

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

export function stopMusic() {
  for (let node of music?.nodes || []) node.stop();
  music?.out.disconnect();
  music = null;
}
