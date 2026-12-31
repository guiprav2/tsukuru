// A room's music: `music` in its file, { file: an OGG in media/sound/, fadeIn, fadeOut: seconds }. fadeOut is how it goes when one leaves for a room with
// other music, or with none. Sin Player (vendor/sin-player.js) plays it, so what Sin wrote in the file counts, such as where it loops from. Files without
// that repeat whole. A maze has one for all of it.
import { SinPlayer } from '../vendor/sin-player.js';
import { musicOutput } from './audio.js';

export let SOUNDS = 'media/sound/', LONGEST = 30, FADES = { fadeIn: 0, fadeOut: 1 };
let VOLUME = 0.6; // as other music has (helpers/audio.js)
let KEEP = 3; // songs that stay decoded, with the one that plays, since each is about 23 MB a minute

export let isMusicFile = x => typeof x === 'string' && x.length < 300 && x.startsWith(SOUNDS) && /[^/]\.ogg$/i.test(x) && !/[\\:*?"<>|\x00-\x1f]|(^|\/)\.{0,2}(\/|$)/.test(x);
let secs = (x, or) => (typeof x === 'number' && x >= 0 && x <= LONGEST ? Math.round(x * 100) / 100 : or);
// Only what's right, or undefined. Files can come from anyone
export let cleanMusic = x => (x && isMusicFile(x.file) ? { file: x.file, fadeIn: secs(x.fadeIn, FADES.fadeIn), fadeOut: secs(x.fadeOut, FADES.fadeOut) } : undefined);

export class RoomMusic {
  now = null; // what was asked for last
  heard = null; // what plays, which can be another one while that loads
  known = new Map(); // by path, a promise of the file as a Blob, and of the decoded song
  // read(path) gives a file as a Blob, or null
  constructor(read, make = () => new SinPlayer(musicOutput())) { Object.assign(this, { read, make }); }

  file(path) {
    if (!this.known.has(path)) {
      let blob = Promise.resolve(this.read(path)).then(b => b || Promise.reject(new Error(`There's no ${path}`)));
      blob.catch(() => this.known.delete(path)), this.known.set(path, { blob });
    }
    return this.known.get(path);
  }
  // Has a file at hand, without decoding it yet
  preload(path) { return this.file(path).blob; }
  // Has a song decoded too, so that play() starts it at once
  async ready(path) { this.player ||= this.make(); await this.song(path); }
  // Reads files again, after they've changed
  forget(paths = [...this.known.keys()]) { if (paths.includes(this.heard?.file)) this.stop(0); for (let p of paths) { this.known.get(p)?.song?.then(s => this.player.unload(s), () => {}); this.known.delete(p); } }

  async song(path) {
    let x = this.file(path);
    x.song ||= x.blob.then(blob => this.player.load(blob));
    this.known.delete(path), this.known.set(path, x); // the newest is last
    let old = [...this.known].filter(([p, y]) => y.song && ![path, this.heard?.file].includes(p)).slice(0, 2 - KEEP);
    for (let [, y] of old) { let { song } = y; delete y.song; song.then(s => this.player.unload(s), () => {}); }
    try { return await x.song; } catch (err) { this.known.delete(path); throw err; }
  }

  // Plays a room's music, or null for a room with none, in place of what plays, which fades out first. The same file just goes on.
  // Gives whether it plays now
  async play(music) {
    if (!music) return void this.stop();
    let same = this.now?.file === music.file;
    this.now = music;
    if (this.heard?.file === music.file) { this.heard = music; if (!same) return true; } // back before the other one had loaded
    if (same) return this.loading;
    return (this.loading = (async () => {
      this.player ||= this.make();
      try {
        let song = await this.song(music.file);
        if (this.now?.file !== music.file) return false;
        let { fadeOut = 0 } = this.heard || {}, { fadeIn } = this.now;
        this.heard = this.now;
        return !!(await this.player.play(song, { fadeIn, fadeOut, loop: true, volume: VOLUME }));
      } catch (err) {
        if (this.now?.file === music.file) this.stop();
        throw err;
      }
    })());
  }
  // fade: seconds, if not those of the music itself
  stop(fade) {
    let { fadeOut = 0 } = this.heard || {};
    this.now = this.heard = null;
    this.player?.stop({ fadeOut: fade ?? fadeOut });
  }
}
