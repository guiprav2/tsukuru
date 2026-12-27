// The stack of core modules (core/module.js) and their page roots. Only the top one runs.
// make(spec, props) gives a module instance, and show(root) puts a page root in place of the one there is.
// Everything takes its turn, so that two pushes at once can't mix. All results come as promises.
export default class Stack {
  list = []; // bottom to top
  roots = new Map(); // by module instance
  ends = new Map(); // by module instance, what to call with its result once it's gone
  busy = false;
  queue = Promise.resolve();

  constructor({ make, show, changed = () => {} }) {
    Object.assign(this, { make, show, changed });
  }

  get top() { return this.list.at(-1); }

  _turn(fn) {
    let mine = this.queue.then(async () => {
      this.busy = true;
      try {
        return await fn();
      } finally {
        this.busy = false;
        this.changed();
      }
    });
    this.queue = mine.catch(() => {});
    return mine;
  }

  async _pause(module) {
    module._timers?.pause();
    await module.pause?.();
  }

  async _resume(module) {
    this.show(this.roots.get(module));
    await module.resume?.();
    module._timers?.resume();
  }

  async _exit(module) {
    module._timers?.end();
    try {
      await module.exit?.();
    } catch (err) {
      console.error(err); // it's gone all the same
    }
    this.list = this.list.filter(x => x !== module);
    this.roots.delete(module);
  }

  _finish(module, result) {
    this.ends.get(module)?.(result);
    this.ends.delete(module);
  }

  async _enter(module, end) {
    this.list.push(module);
    try {
      let root = await module.enter();
      if (!root) throw new Error(`${module.constructor.name}: enter() has to give a page root`);
      this.roots.set(module, root);
      if (end) this.ends.set(module, end);
      this.show(root);
    } catch (err) {
      await this._exit(module);
      if (this.top) await this._resume(this.top);
      throw err;
    }
    return module;
  }

  _push(spec, props, end) {
    return this._turn(async () => {
      let module = await this.make(spec, props);
      if (this.top) await this._pause(this.top);
      return this._enter(module, end);
    });
  }

  // Done once the module has entered. Gives it.
  push(spec, props) { return this._push(spec, props); }

  // Done once the module is gone again. Gives what it passed to pop.
  run(spec, props) { return new Promise((resolve, reject) => this._push(spec, props, resolve).catch(reject)); }

  // Takes the top module off, or if it's told which one, that one with everything on top of it.
  pop(result, module) {
    module ??= this.top;
    return this._turn(async () => {
      if (!module || !this.list.includes(module)) return; // gone meanwhile
      if (module === this.list[0]) throw new Error("The first module can't be popped. Use reset");
      let gone = [];
      while (!gone.includes(module)) {
        gone.push(this.top);
        await this._exit(this.top);
      }
      await this._resume(this.top);
      for (let x of gone) this._finish(x, x === module ? result : undefined);
    });
  }

  // Puts another module in the place of the top one, or of the given one with everything on top of it, without
  // resuming the one below. Whoever waits for the old one's result (run) gets nothing.
  replace(spec, props, module) {
    module ??= this.top;
    return this._turn(async () => {
      let next = await this.make(spec, props), gone = [];
      if (this.list.includes(module)) {
        while (!gone.includes(module)) {
          gone.push(this.top);
          await this._exit(this.top);
        }
      } else if (this.top) await this._pause(this.top);
      await this._enter(next);
      for (let x of gone) this._finish(x);
    });
  }

  // Exits everything but the first module, which starts over.
  reset() {
    return this._turn(async () => {
      let first = this.list[0], gone = [];
      if (!first) return;
      while (this.top !== first) {
        gone.push(this.top);
        await this._exit(this.top);
      }
      first._timers?.end();
      if (first._timers) first._timers = new first._timers.constructor();
      let root = await first.reset?.();
      if (root) this.roots.set(first, root);
      this.show(this.roots.get(first));
      for (let x of gone) this._finish(x);
    });
  }

  // Exits everything.
  clear() {
    return this._turn(async () => {
      while (this.top) await this._exit(this.top);
      this.ends.clear();
    });
  }
}
