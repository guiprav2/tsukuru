// The sounds of pages/assets.html. Music goes through the same RoomMusic as in games: another song has the one that plays fade out
// first, and then starts at once. Footsteps repeat, about as fast as someone walks. Both can sound together, as they do in a game.
import { SinPlayer } from '../vendor/sin-player.js';
import { fetchAsset } from './asset_files.js';
import { FOLDER } from './footsteps.js';
import { RoomMusic } from './room_music.js';
import { barsOf, roundOf } from './spectrum.js';

let LATE = 150; // ms after which a sprite's footstep that had to be read first is left out
export let FADE = 2, STEP = 0.5; // seconds: how long songs fade out, and from one step to the next

// A sound with silence after it, so that it can repeat at that pace
export function paced(ctx, sound, every = STEP) {
  let length = Math.ceil(Math.max(every, Math.ceil(sound.duration / every) * every) * sound.sampleRate), out = ctx.createBuffer(sound.numberOfChannels, length, sound.sampleRate);
  for (let c = 0; c < sound.numberOfChannels; c++) out.getChannelData(c).set(sound.getChannelData(c));
  return out;
}

export class AssetSounds {
  assets = new Map(); // music, by the path of its file
  song = null; // the one that was started last, until it's stopped
  heard = null; // the song's asset that's heard, which is still the old one while that fades out
  step = null; // the footstep that repeats: { asset, source, gain, round: from roundOf, since }
  treads = new Map(); // sprites' footsteps, by name
  turn = 0;
  // changed() is called when another song is heard, or none
  constructor(changed) { this.changed = changed; }

  _open() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.songs = Object.assign(this.ctx.createAnalyser(), { fftSize: 4096, smoothingTimeConstant: 0.72, minDecibels: -85, maxDecibels: -18 }), this.songs.connect(this.ctx.destination);
      this.music = new RoomMusic(async path => new Blob([(await fetchAsset(this.assets.get(path))).get(path)], { type: 'audio/ogg' }), () => new SinPlayer({ context: this.ctx, destination: this.songs }));
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  _hear(asset, after) { clearTimeout(this.timer); let now = () => { this.heard = asset; this.changed(); }; if (after) this.timer = setTimeout(now, after * 1000); else now(); }

  // Gives whether it plays now: not if something else was asked for while it loaded
  async playMusic(asset) {
    this._open(), this.assets.set(asset.file, asset);
    let on = await this.music.play({ file: asset.file, fadeIn: 0, fadeOut: FADE }), was = this.song;
    if (on && was !== asset) this.song = asset, this._hear(asset, was ? FADE : 0); // the old one fades out first
    return on;
  }
  stopMusic() { this.music?.stop(), (this.song = null); if (this.heard) this._hear(null, FADE); }

  async playStep(asset) {
    this._open(), this.stopStep();
    let turn = this.turn, sound = await this.ctx.decodeAudioData((await fetchAsset(asset)).get(asset.file).slice().buffer);
    if (turn !== this.turn) return false;
    let buffer = paced(this.ctx, sound), source = Object.assign(this.ctx.createBufferSource(), { buffer, loop: true }), gain = this.ctx.createGain(), round = roundOf(buffer.getChannelData(0), buffer.sampleRate), since = this.ctx.currentTime + 0.02;
    source.connect(gain).connect(this.ctx.destination), source.start(since), (this.step = { asset, source, gain, round, since });
    return true;
  }
  stopStep() {
    this.turn++;
    if (!this.step) return;
    let { source, gain } = this.step, { currentTime: t } = this.ctx;
    gain.gain.setValueAtTime(1, t), gain.gain.linearRampToValueAtTime(0, t + 0.03), source.stop(t + 0.04), (this.step = null);
  }

  // Has sound allowed: browsers only do that while someone clicks
  ready() { this._open(); }
  // One footstep of a sprite, by its name, such as boots, or a sound effect, from its ZIP's files. Each is a bit different, as in games
  async tread(name, files, folder = FOLDER) {
    let { ctx } = this, path = `${folder}${name}.ogg`, vary = folder === FOLDER ? 0.12 : 0.04;
    if (!ctx || ctx.state !== 'running' || !files.has(path)) return false;
    if (!this.treads.has(path)) this.treads.set(path, ctx.decodeAudioData(files.get(path).slice().buffer));
    let asked = performance.now(), buffer = await this.treads.get(path);
    if (ctx !== this.ctx || performance.now() - asked > LATE) return false;
    let source = Object.assign(ctx.createBufferSource(), { buffer }), gain = ctx.createGain();
    source.playbackRate.value = 1 + (Math.random() - 0.5) * vary, gain.gain.value = 0.6 * (0.85 + Math.random() * 0.15);
    source.connect(gain).connect(ctx.destination), source.start();
    return true;
  }

  // What the bars of a song show, or null if it isn't heard
  bars(asset) {
    if (asset !== this.heard) return null;
    this.bytes ||= new Uint8Array(this.songs.frequencyBinCount), this.songs.getByteFrequencyData(this.bytes);
    return barsOf(this.bytes, this.ctx.sampleRate);
  }
  // The same for a footstep: every round of it looks alike
  beat(asset) {
    if (asset !== this.step?.asset) return null;
    let { round, since, source } = this.step, { duration } = source.buffer, at = this.ctx.currentTime - (this.ctx.outputLatency || 0) - since;
    return at < 0 ? null : round[Math.min(round.length - 1, Math.floor(((at % duration) / duration) * round.length))];
  }
  // { position, end } of the song that's heard, in seconds
  time(asset) { let now = asset === this.heard && this.music.heard?.file === asset.file && this.music.player.music; return now ? { position: now.position, end: now.song.end } : null; }

  close() { clearTimeout(this.timer), this.turn++; let { ctx } = this; this.music?.stop(0), Object.assign(this, { ctx: null, music: null, song: null, heard: null, step: null, bytes: null }), this.treads.clear(), ctx?.close(); }
}
