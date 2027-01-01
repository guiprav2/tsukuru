// A room's or a flight zone's music (helpers/room_music.js) in their editors: picking it, and hearing it. Nothing plays by itself while one works on a room. Once it's
// turned on, it goes on until it's turned off or another file is opened, so it changes with the rooms on a walk through portals. Walking through a maze
// or flying over a zone turns it on, and off again at the end, unless it was on before.
import { freePath, hearFiles, listFiles, readFile, readYaml, writeFiles, yamlBlob } from './projects.js';
import { FADES, LONGEST, RoomMusic, SOUNDS, cleanMusic, isMusicFile } from './room_music.js';
import { roomIdOf } from './room_store.js';

export let player = new RoomMusic(path => readFile(path));
let open = new Set(); // functions that hear of [from, to] pairs of files that moved
export async function musicFiles() { let steps = p => p.startsWith(`${SOUNDS}footstep/`) || p.startsWith(`${SOUNDS}effect/`); return (await listFiles(SOUNDS.slice(0, -1))).filter(isMusicFile).sort((a, b) => steps(a) - steps(b) || a.localeCompare(b)); }
let nameOf = path => path.slice(SOUNDS.length, -4);

// After files were renamed or moved, has rooms and zones play them still
export async function followMusic(pairs) {
  let moved = new Map(pairs.filter(([a, b]) => isMusicFile(a) && isMusicFile(b))), out = {};
  if (!moved.size) return;
  for (let path of await listFiles('rooms')) {
    let room = roomIdOf(path) && (await readYaml(path).catch(() => null)), to = moved.get(room?.music?.file);
    if (to) room.music.file = to, (out[path] = yamlBlob(room));
  }
  for (let path of await listFiles('zones')) {
    if (!path.endsWith('.yaml') || !/^music:/m.test(await (await readFile(path)).text())) continue; // zones are big, so only those with music are read as YAML
    let zone = await readYaml(path).catch(() => null), to = moved.get(zone?.music?.file);
    if (to) zone.music.file = to, (out[path] = yamlBlob(zone));
  }
  if (Object.keys(out).length) await writeFiles(out);
  for (let fn of open) fn(moved);
}

// After an import: writes the sound that came with a room, unless the project has the same one there. Gives the room's music, which can have another path now
export async function keepSound(music, sound, notes) {
  let there = await readFile(music.file), bytes = async b => new Uint8Array(await b.arrayBuffer());
  if (!sound) return there || notes.push(`Its music, ${music.file}, isn't there.`), music;
  if (there && there.size === sound.size) { let [a, b] = [await bytes(there), await bytes(sound)]; if (a.every((x, i) => x === b[i])) return music; }
  let file = there ? await freePath(music.file) : music.file;
  try { await writeFiles({ [file]: sound }); } catch { notes.push("There's no room for its music."); }
  return { ...music, file };
}

export let musicState = {
  music: null, // the open room's, as its file has it
  tune: { file: '', fadeIn: FADES.fadeIn, fadeOut: FADES.fadeOut, on: false, wrong: '' }, // for the page. on: whether it's being listened to
};

// These go into the editor's class. A zone's editor (controllers/zone_editor.js) has its own _hasMusic, _moveMusic and _setMusic, since its undo steps differ
export let musicParts = {
  _hasMusic() { return !!this.state.room; }, // whether something that can have music is open
  // next(music) gives it with the file's new name, or the same object if it hasn't moved
  _moveMusic(next) {
    let { room, music } = this.state;
    for (let x of [this._now, ...this._undo, ...this._redo]) if (x) x.music = next(x.music); // those know the old name too
    if (room && next(music) !== music) this.state.music = this._now.music, this._store();
  },
  _musicEl: null, _musicFiles: [],
  _hearMusicFiles() {
    let moves = moved => {
      this._moveMusic(m => (m && moved.has(m.file) ? { ...m, file: moved.get(m.file) } : m));
      this._refreshMusic();
    };
    open.add(moves);
    let deaf = hearFiles(what => {
      let paths = what.files?.filter(p => p.startsWith(SOUNDS));
      if (!paths?.length) return;
      player.forget(paths), this._refreshMusic();
      if (this._musicEl?.isConnected) this._listMusic().catch(console.error);
    }, { own: true });
    return () => { open.delete(moves), deaf(), player.forget(); }; // the next project can have others by these names
  },
  async _listMusic() { this._musicFiles = await musicFiles(); this._fillMusic(); },
  // The list, by folder. One that isn't there any more stays picked, and says so
  _fillMusic() {
    let el = this._musicEl, { file } = this.state.tune;
    if (!el) return;
    let groups = Map.groupBy ? Map.groupBy(this._musicFiles, p => nameOf(p).split('/').slice(0, -1).join('/')) : new Map([['', this._musicFiles]]);
    let gone = file && !this._musicFiles.includes(file), key = JSON.stringify([this._musicFiles, gone && file]);
    if (el._key !== key) {
      el._key = key;
      el.replaceChildren(new Option('None', ''), ...(gone ? [new Option(`${nameOf(file)} (not there)`, file)] : []), ...[...groups].flatMap(([folder, list]) => {
        let options = list.map(p => new Option(folder ? nameOf(p).slice(folder.length + 1) : nameOf(p), p));
        if (!folder) return options;
        let group = Object.assign(document.createElement('optgroup'), { label: folder });
        return group.append(...options), [group];
      }));
    }
    el.value = file;
  },
  _refreshMusic() {
    let { music, tune } = this.state;
    Object.assign(tune, { file: music?.file || '', fadeIn: music?.fadeIn ?? FADES.fadeIn, fadeOut: music?.fadeOut ?? FADES.fadeOut });
    this._fillMusic();
    if (!this._hasMusic()) return;
    if (tune.on) this._playMusic().catch(() => {}); else if (music) player.ready(music.file).catch(() => {}); // what's wrong shows once it should play
  },
  async _playMusic() {
    let { tune, music } = this.state;
    tune.wrong = '';
    try { return await player.play(music); } catch (err) { console.warn(err); if (music === this.state.music) tune.wrong = `It can't be played: ${err.message}.`, d.update(); throw err; }
  },
  _byMode: false, // whether walking or flying turned it on
  _modeMusic(on) {
    if (!on) { if (this._byMode) this._listen(false); return; }
    if (this.state.tune.on) return;
    this._listen(true), (this._byMode = true);
    if (this._hasMusic()) this._playMusic().catch(() => {});
  },
  _listen(on) { this._byMode = false, this.state.tune.on = on, (this.state.tune.wrong = ''); if (!on) player.stop(); },
  _setMusic(music) { this.state.music = music || null, this._save(), this._refreshMusic(); },
};

export let musicActions = app => {
  let { state } = app;
  return {
    mountMusic: el => { app._musicEl = el; return app._listMusic(); },
    listMusic: () => app._listMusic(),
    pickMusic: file => app._setMusic(file ? cleanMusic({ ...(state.music || FADES), file }) : null),
    // key: fadeIn or fadeOut, in seconds
    setMusicFade: (key, value) => {
      let n = Number(value);
      if (state.music && key in FADES && String(value).trim() && n >= 0 && n <= LONGEST) app._setMusic(cleanMusic({ ...state.music, [key]: n })); else app._refreshMusic();
    },
    toggleMusic: () => { app._listen(!state.tune.on); if (state.tune.on) return app._playMusic().catch(() => { let { wrong } = state.tune; app._listen(false), (state.tune.wrong = wrong); }); },
  };
};

// what: room, or zone
export function musicOps(app, { fail, what = 'room' }) {
  let { state } = app, room = () => app._hasMusic() || fail(`No ${what} is open`), about = () => ({ music: state.music, on: state.tune.on, playing: player.heard?.file || null, ...(player.player?.music && { at: Math.round(player.player.music.position * 100) / 100, loop: player.player.music.song.loop, length: player.player.music.song.duration }) });
  return {
    'music.list': [`() the OGG files in ${SOUNDS} that can be a ${what}'s music, what the open one has, and what plays now: at which second, and where its file says it loops (null: it repeats whole)`, async () => ({ files: await musicFiles(), ...about() })],
    'music.set': [`{file?: a path in ${SOUNDS}, or null for none, fadeIn?, fadeOut?: seconds, up to ${LONGEST}} the open ${what}'s music${what === 'room' ? ' (for all of a maze)' : ''}. It fades in (${FADES.fadeIn} s if not given) when one comes in, and out (${FADES.fadeOut} s) when one goes to where there's other music, or none`, async a => {
      room();
      if (a.file === null) return app._setMusic(null), about();
      let file = a.file ?? state.music?.file ?? fail('Give a file'), next = { ...(state.music || FADES), file };
      if (!(await musicFiles()).includes(file)) fail(`There's no ${file}. See music.list`);
      for (let k of Object.keys(FADES)) if (a[k] !== undefined) next[k] = typeof a[k] === 'number' && a[k] >= 0 && a[k] <= LONGEST ? a[k] : fail(`${k} is seconds, from 0 to ${LONGEST}`);
      app._setMusic(cleanMusic(next));
      return about();
    }],
    'music.play': [`() plays the open ${what}'s music, until music.stop, or until another file is opened. ${what === 'room' ? 'On a walk through portals, it changes with the rooms. ' : ''}The user has to have clicked the page once`, async () => {
      room(), state.music || fail(`This ${what} has no music`);
      app._listen(true);
      let started = await Promise.race([app._playMusic(), new Promise(done => setTimeout(done, 6000, 'late'))]);
      return { ...about(), ...(started === 'late' && { note: "It hasn't started. Browsers only allow sound after a click on the page" }) };
    }],
    'music.stop': ['() stops it, with its fade', () => { app._listen(false); return about(); }],
  };
}
