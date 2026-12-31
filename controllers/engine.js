// Runs games: a stack of core modules (core/), each with a page root of its own that takes the place of the page's.
// It knows nothing about any genre: that's for core modules and kits (kits/).
import Stack from '../core/stack.js';
import Input from '../helpers/input.js';
import { check, forget, load, urlOf } from '../helpers/data.js';
import { dropPictures } from '../helpers/pictures.js';
import { dropFonts, fontClass, loadFont, setDefaultFont } from '../helpers/fonts.js';
import { get, set } from '../helpers/db.js';
import { playMusic, playSfx, setVolume, stopMusic } from '../helpers/audio.js';
import { roomMusic } from '../core/room_music.js';

// Gives what a project's module exports by default, such as 'core/tsu_title.js' or 'game/actions/door.js'.
let loadModule = async path => {
  let found = (await import(urlOf(check(path)))).default;
  if (typeof found !== 'function') throw new Error(`${path} should export a class or a function by default`);
  return found;
};

export default class Engine {
  state = {
    play: {}, // the game's flags, variables and whatever else it remembers. All of it gets saved, so plain values only
    running: false,
    modules: [], // the paths of those on the stack, bottom to top
    settings: {}, // the player's, kept in this browser: music and sfx are volumes, and games add their own
    error: '',
    gamepad: false,
  };

  _config = {};
  _kits = [];
  _stack = null;
  _root = null; // the page root that shows
  _anchor = null; // what page roots come after, in body
  _song = null;
  _tables = new Map(); // by name, a promise of game/<name>.yaml
  _game = null; // the module that the title, or a saved game, launched

  _start = async (root, path) => {
    await this._quit();
    // Module roots replace the page root in the DOM; switching games reuses the
    // detached page root, so put it back before reading its anchor.
    if (root && !root.isConnected) {
      if (this._anchor?.isConnected) this._anchor.after(root);
      else document.body.prepend(root);
    }
    this._root = this._home = root;
    this._anchor = root.previousSibling;
    this._stack = new Stack({ make: this._make, show: this._show, changed: this._changed });
    // The router puts another page right after the anchor when the address changes. That ends the game.
    this._watch = new MutationObserver(list => {
      for (let x of list.flatMap(m => [...m.addedNodes])) if (x.parentNode === document.body && x.previousSibling === this._anchor && x !== this._root) return this._quit();
    });
    this._watch.observe(document.body, { childList: true });
    this._input = new Input({ press: this._press, any: () => this._stack.top?.anyPress?.(), reset: () => this.actions.reset() });
    this._input.start();
    window.focus(); // the IDE's preview is an iframe, which gets no keys until focused
    this.state.running = true;
    this.state.error = '';
    this._tables.clear();
    forget(); // files may have changed since the last time
    dropPictures();
    this.configPath = path;
    this._game = null;
    try {
      this._config = await load(path);
      setDefaultFont(this._config.font ?? 'Sonetto Regular');
      await loadFont(this._config.font, { wait: 4000 }).catch(err => console.warn(err.message)); // plain text is better than none
      this._audio = await load(this._config.audio || 'game/audio.yaml', { or: {} });
      this._kits = await Promise.all((this._config.kits || []).map(x => import(urlOf(x))));
      this.state.settings = { music: 1, sfx: 1, ...this._config.settings, ...(await get(this._key('settings')).catch(() => null)) };
      for (let kind of ['music', 'sfx']) setVolume(kind, this.state.settings[kind]);
      this.state.play = this._newPlay();
      let { first, loading } = this._config, { module, ...props } = loading ? { module: 'core/tsu_loading.js', ...loading, then: first } : first;
      await this._stack.push(module, props);
    } catch (err) {
      this._fail(err);
    }
  };

  _quit = async () => {
    if (!this._stack) return;
    let stack = this._stack, root = this._root;
    this._watch.disconnect();
    this._input.stop();
    this._notice?.remove();
    this._stack = null;
    this.music(null);
    await stack.clear();
    setDefaultFont(null);
    dropFonts();
    if (root !== this._home || root.previousSibling !== this._anchor) root.remove();
    Object.assign(this.state, { running: false, modules: [], play: {} });
  };

  _fail = err => {
    console.error(err);
    this.state.error = err.message;
    this._notice?.remove();
    this._notice = d.el('div', { class: `Engine-error ${fontClass()} fixed inset-x-0 bottom-0 z-[900] cursor-pointer bg-red-900 px-4 py-2 text-white`, title: 'Close', onclick: () => this.actions.dismissError() }, err.message);
    document.body.append(this._notice);
    d.update();
  };

  _make = async (spec, props) => {
    let Kind = typeof spec === 'string' ? await loadModule(spec) : spec;
    let module = new Kind(this, props);
    module.path = typeof spec === 'string' ? spec : Kind.name;
    return module;
  };

  _show = root => {
    if (root === this._root && root.previousSibling === this._anchor) return;
    let was = this._root;
    this._root = root;
    if (was.parentNode === document.body) was.remove(); // unless the new one holds it (see over)
    this._anchor.after(root);
    d.update();
  };

  _changed = () => {
    this.state.modules = this._stack?.list.map(x => x.path) || [];
    this._input?.release(); // a key held since before doesn't go on in the next module's menus
    d.update();
  };

  _press = (button, how) => {
    if (this.state.gamepad !== !!this._input.pad) this.state.gamepad = !!this._input.pad;
    if (this._stack.busy) return;
    try {
      this._stack.top?.press?.(button, how);
    } catch (err) {
      this._fail(err);
    }
    d.update();
  };

  _newPlay() {
    let play = { flags: {}, vars: {} };
    for (let kit of this._kits) kit.newPlay?.(play, this._config);
    return play;
  }

  // For modules, as this.engine

  get config() { return this._config; }
  get kits() { return this._kits; }
  get play() { return this.state.play; }
  get input() { return this._input; }
  get top() { return this._stack?.top; }

  push(spec, props) { return this._stack.push(spec, props); }
  run(spec, props) { return this._stack.run(spec, props); }
  pop(result, module) { return this._stack.pop(result, module); }
  replace(spec, props, module) { return this._stack.replace(spec, props, module); }
  find(path) { return this._stack.list.findLast(x => x.path === path); }

  // Starts a new game's state, or goes on with a saved one.
  begin(play = this._newPlay()) { return (this.state.play = play); }

  // Starts playing in a module, from a new game's state or with a saved one, in the place of whatever is being played,
  // or of the module that asks (like a list of saved games).
  async launch(spec, props, { play, from } = {}) {
    this.begin(play);
    let list = this._stack.list, place = list.includes(this._game) ? this._game : from;
    if (place) await this.replace(spec, props, place);
    else await this.push(spec, props);
    this._game = this.top;
  }

  // Leaves what's being played, for what launched it.
  async leaveGame() {
    let game = this._game;
    this._game = null;
    await this.pop(undefined, game);
    this.begin();
  }

  // What saving now would keep, or null where it isn't possible
  snapshot() {
    let module = this._stack.list.findLast(x => x.save), at = module?.save();
    return at && structuredClone({ play: this.state.play, at });
  }

  _key = name => `${name}.${this._config.id || 'game'}`;
  get id() { return this._config.id || 'game'; }

  set(name, value) {
    this.state.settings[name] = value;
    if (name === 'music' || name === 'sfx') setVolume(name, value);
    set(this._key('settings'), { ...this.state.settings }).catch(console.error);
  }

  // Folder for rooms and tables (game/, or games/<id>/ when config.root is set)
  get dataRoot() { return this._config.root || 'game'; }

  // A project's data, from <dataRoot>/<name>.yaml
  table(name) {
    if (!this._tables.has(name)) this._tables.set(name, load(`${this.dataRoot}/${name}.yaml`, { or: {} }));
    return this._tables.get(name);
  }

  // The project's games, whichever is running: see core/tsu_games.js
  games() { return load('game/games.yaml', { or: [] }); }

  // A page root that shows `el` over the module below, which stays visible. For modules like dialogs.
  over(el) {
    let below = this._stack.roots.get(this._stack.list.at(-2)), root = d.el('div', { class: 'Engine-over relative flex flex-col overflow-hidden' });
    if (below) root.append(below), below.classList.add('flex-1');
    root.append(el);
    return root;
  }

  action(path) { return loadModule(path); }

  sfx(name) {
    if (!name) return;
    let { file = name, volume } = this._audio.sfx?.[name] || {};
    playSfx(file, volume);
  }

  hasSfx(name) { return !!this._audio.sfx?.[name]; }

  // Loops a song from the project's audio.yaml, or with null, stops the one playing. The same one just goes on.
  // It also takes the place of a room's own, which fades out as that room says, or over `fade`.
  music(name, { fade: over } = {}) {
    let fade = over ?? 0.8;
    if (roomMusic.now) roomMusic.stop(over);
    if ((name || null) === this._song) return;
    this._song = name || null;
    let song = name && this._audio.music?.[name];
    stopMusic(fade);
    if (name && !song) return console.warn(`There's no song "${name}" in the audio file`);
    if (song) playMusic(song.file || name, { length: song.length, volume: song.volume, fadeIn: fade / 2 });
  }

  // A room's own music, { file, fadeIn, fadeOut }, in place of what plays. The same file just goes on
  roomMusic(music) {
    if (this._song) stopMusic(0.8), (this._song = null);
    roomMusic.play(music).catch(err => console.warn(`${music.file} can't be played`, err));
  }

  get song() { return this._song; }

  // The class for text in a font family (helpers/fonts.js), or in the config's `font` without one
  fontClass(family) { return fontClass(family); }

  actions = {
    // On the attach of the page's root: post('engine.start', _1, 'game/game.yaml')
    // Also used by the title's `game:` items to switch configs (awaited).
    start: (root, path = 'game/game.yaml') => this._start(root, path),
    push: (spec, props) => this.push(spec, props),
    pop: result => this.pop(result),
    // Exits everything but the first module, which starts over
    reset: async () => {
      if (!this._stack) return;
      this.music(null, { fade: 0.2 });
      this.begin();
      this.state.error = '';
      await this._stack.reset();
    },
    press: button => this._press(button, { repeat: false }), // for buttons on the page
    // For handlers in modules' markup: post('engine.call', module, 'pick', 2). Does nothing unless it's on top.
    call: (module, method, ...args) => (module === this._stack?.top && !this._stack.busy ? module[method](...args) : undefined),
    dismissError: () => { this.state.error = ''; this._notice?.remove(); },
  };
}
