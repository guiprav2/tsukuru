// The room builder's camera: scrolls the stage, which has room around the map to pan it nearly out of view.
let MARGIN = 64; // px of the map that always stay in view
let GAP = 16; // px between the map's edges and the menus, when it follows someone there
let EASE = 90; // ms, for catching up with someone
let AXES = ['x', 'y'];

export default class Camera {
  scale = 1;
  _follow = null; // { still, behind }, by axis: where it stays if the map fits, and how far it is from where it should be
  _size = null; // the stage's, as last seen

  get _stage() {
    return document.querySelector('[data-stage]');
  }

  // Everything by axis, in screen px. `before` is the scroll position at which the map's start is at the stage's.
  _view() {
    let stage = this._stage, { x: width, y: height } = this._room, menus = stage.parentElement;
    let bar = menus.querySelector('[data-toolbar]').getBoundingClientRect(), panel = menus.querySelector('aside').getBoundingClientRect();
    let axis = (size, room, from, to) => ({ size, room: room * this.scale, before: size - MARGIN, from, to });
    return {
      x: axis(stage.clientWidth, width, GAP, panel.left - GAP),
      y: axis(stage.clientHeight, height, bar.bottom + GAP, stage.clientHeight - GAP),
    };
  }

  get _at() {
    return { x: this._stage.scrollLeft, y: this._stage.scrollTop };
  }

  _go({ x, y }) {
    this._stage.scrollTo(Math.round(x), Math.round(y));
  }

  // room: its size, { x, y } in px
  layout(room, scale = this.scale) {
    this._room = room;
    this.scale = scale;
    let canvas = this._stage.firstElementChild, el = canvas.querySelector('[data-room]');
    canvas.style.width = `calc(200% + ${room.x * scale - MARGIN * 2}px)`;
    canvas.style.height = `calc(200% + ${room.y * scale - MARGIN * 2}px)`;
    el.style.width = room.x + 'px';
    el.style.height = room.y + 'px';
    el.style.transform = scale === 1 ? '' : `scale(${scale})`;
    el.style.imageRendering = scale === 1 ? '' : 'pixelated';
  }

  // Puts a point of the room, its center if not given, in the middle of the stage.
  center({ x, y } = { x: this._room.x / 2, y: this._room.y / 2 }) {
    let view = this._view();
    this._follow = null;
    this._size = { x: view.x.size, y: view.y.size };
    this._go({ x: view.x.before + x * this.scale - view.x.size / 2, y: view.y.before + y * this.scale - view.y.size / 2 });
  }

  // The point of the room in the middle of the stage
  get middle() {
    let view = this._view(), at = this._at, of = a => (at[a] + view[a].size / 2 - view[a].before) / this.scale;
    return { x: of('x'), y: of('y') };
  }

  // Zooms on someone, or on the middle of the view.
  zoom(scale, who) {
    let middle = this.middle;
    this.layout(this._room, scale);
    this.center(middle);
    let view = this._view(), at = this._at;
    for (let a of AXES) if (this._fits(view[a])) at[a] = this._middleOf(view[a]);
    this._go(at);
    if (who) this.follow(who, true);
  }

  _fits({ room, from, to }) {
    return room <= to - from;
  }

  // The scroll position with the whole map in the middle of the stage, or between the menus if they'd cover it there
  _middleOf(axis) {
    let { size, room, before, from, to } = axis, scroll = before + room / 2 - size / 2;
    return this._shows(axis, scroll) ? scroll : before + room / 2 - (from + to) / 2;
  }

  _shows({ room, before, from, to }, scroll) {
    return before - scroll >= from && before - scroll + room <= to;
  }

  // Where it should be for someone at a point: with them in the middle, except near the map's edges, which stop it.
  _target(who) {
    let view = this._view(), out = {};
    for (let a of AXES) {
      let { room, before, from, to } = view[a];
      let scroll = before + who[a] * this.scale - (from + to) / 2;
      out[a] = this._fits(view[a]) ? this._follow.still[a] : Math.min(Math.max(scroll, before - from), before + room - to);
    }
    return out;
  }

  // Starts following someone at a point { x, y }. Then call `track` as they move.
  follow(who, now = false) {
    let view = this._view(), at = this._at, still = {};
    for (let a of AXES) still[a] = this._shows(view[a], at[a]) ? at[a] : this._middleOf(view[a]);
    this._follow = { still, behind: { x: 0, y: 0 }, time: performance.now() };
    let to = this._target(who);
    if (now) this._go(to);
    else this._follow.behind = { x: at.x - to.x, y: at.y - to.y };
  }

  // Returns whether it still has some catching up to do. Once it doesn't, it moves exactly as they do.
  track(who) {
    let follow = this._follow;
    if (!follow) return false;
    let now = performance.now(), left = Math.exp(-Math.min(now - follow.time, 50) / EASE), to = this._target(who);
    follow.time = now;
    for (let a of AXES) {
      follow.behind[a] *= left;
      if (Math.abs(follow.behind[a]) < 0.5) follow.behind[a] = 0;
      to[a] += follow.behind[a];
    }
    this._go(to);
    return !!(follow.behind.x || follow.behind.y);
  }

  // By hand, which stops following.
  pan(dx, dy) {
    this._follow = null;
    let { x, y } = this._at;
    this._go({ x: x - dx, y: y - dy });
  }

  // Keeps the middle where it was when the window changes size.
  resized() {
    let { clientWidth: x, clientHeight: y } = this._stage, was = this._size, at = this._at;
    if (was) this._go({ x: at.x + (x - was.x) / 2, y: at.y + (y - was.y) / 2 });
    this._size = { x, y };
  }
}
