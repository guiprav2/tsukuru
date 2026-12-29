// What core modules extend. A core module is a class whose instances the engine (controllers/engine.js) stacks:
//   enter()   starts it, and gives the page root to show: the whole div that goes right under body
//   exit()    ends it for good. Its result, if any, was given to engine.pop(result)
//   pause()   another module was pushed on top. resume() that one is gone, and this one's page root is back
//   reset()   only for the first module: start over from scratch. It may give a new page root
//   press(button, { repeat })   a button was pressed while it's on top (helpers/input.js)
//   save()    gives { module, props } that would bring the player back here, for saved games
// Every one may be async, and all but enter are optional. Don't await engine.push, pop or run inside of enter, exit,
// pause or resume: they wait for their turn, which only comes once those are done.
export default class Module {
  constructor(engine, props = {}) {
    this.engine = engine;
    this.props = props;
  }

  // The font of its text: a family (helpers/fonts.js) from whoever pushed it, or from its data. Without one, the game's.
  // Its markup has wf-class="{{this.props.module.fontClass}}".
  get font() { return this.props.font ?? this.data?.font; }
  get fontClass() { return this.engine.fontClass(this.font); }

  // Instead of the global ones: these stand still while the module is paused, and are gone once it exits.
  setTimeout(fn, ms = 0, ...args) { return this._timers.add(() => fn(...args), ms, false); }
  setInterval(fn, ms = 0, ...args) { return this._timers.add(() => fn(...args), ms, true); }
  clearTimeout(id) { this._timers.remove(id); }
  clearInterval(id) { this._timers.remove(id); }
  wait(ms) { return new Promise(resolve => this.setTimeout(resolve, ms)); }

  _timers = new Timers();
}

export class Timers {
  list = new Map(); // by id: { fn, ms, repeat, left, at, handle }
  next = 1;
  running = true;

  add(fn, ms, repeat) {
    if (this.dead) return 0;
    ms = Math.max(repeat ? 4 : 0, +ms || 0);
    let id = this.next++, timer = { fn, ms, repeat, left: ms };
    this.list.set(id, timer);
    if (this.running) this.start(id, timer);
    return id;
  }

  start(id, timer) {
    timer.at = performance.now();
    timer.handle = setTimeout(() => {
      if (timer.repeat) {
        timer.left = timer.ms;
        this.start(id, timer);
      } else this.list.delete(id);
      timer.fn();
    }, timer.left);
  }

  remove(id) {
    clearTimeout(this.list.get(id)?.handle);
    this.list.delete(id);
  }

  pause() {
    if (!this.running) return;
    this.running = false;
    for (let timer of this.list.values()) {
      clearTimeout(timer.handle);
      timer.left = Math.max(0, timer.left - (performance.now() - timer.at));
    }
  }

  resume() {
    if (this.running || this.dead) return;
    this.running = true;
    for (let [id, timer] of this.list) this.start(id, timer);
  }

  end() {
    this.dead = true;
    for (let id of [...this.list.keys()]) this.remove(id);
  }
}
