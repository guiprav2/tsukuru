// A list that the direction buttons move along, for any module's menus.
export default class Menu {
  at = 0;

  // items gives the list. An item with `off` can't be on.
  constructor(engine, items) {
    this.engine = engine;
    this.get = items;
  }

  get items() { return this.get() || []; }
  get item() { return this.items[this.at]; }

  move(by) {
    let { items } = this, n = items.length, at = this.at;
    for (let i = 0; i < n; i++) {
      at = (at + by + n) % n;
      if (!items[at].off) break;
    }
    if (at === this.at || !n || items[at].off) return;
    this.at = at;
    this.engine.sfx('cursor');
  }

  // Under the mouse
  hover(i) {
    if (i === this.at || !this.items[i] || this.items[i].off) return;
    this.at = i;
    this.engine.sfx('cursor');
  }

  start(at = 0) {
    let { items } = this;
    this.at = items[at] && !items[at].off ? at : Math.max(0, items.findIndex(x => !x.off));
  }
}
