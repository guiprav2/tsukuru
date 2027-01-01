// Buttons from the keyboard and from gamepads, under the same names. Directions: up, left, down, right (WASD or the
// arrow keys). Actions: i, j, k and l, laid out like a gamepad's: k at the bottom confirms or skips, l on the right
// cancels. Shoulders: lb and ls (Q and E) on the left, rb and rs (O and U) on the right.
import { Steer, stickOf, wayOf } from './ways.js';

export let KEYS = {
  KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right', ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right',
  KeyI: 'i', KeyJ: 'j', KeyK: 'k', KeyL: 'l', Enter: 'k', Space: 'k', Escape: 'l',
  KeyQ: 'lb', KeyE: 'ls', KeyU: 'rs', KeyO: 'rb',
};
// By the "standard" mapping's button numbers. Start opens the menu, like I.
let PAD = ['k', 'l', 'j', 'i', 'lb', 'rb', 'ls', 'rs', null, 'i', null, null, 'up', 'down', 'left', 'right'];
export let DIRS = ['up', 'left', 'down', 'right'];
let RESET = ['lb', 'ls', 'rb', 'rs'], HOLD = 800; // ms that all the shoulders are held for a reset
let WAIT = 380, EVERY = 110; // ms before a held direction repeats, and between repeats
let DEAD = 0.45; // how far a stick goes before it counts

export default class Input {
  held = new Map(); // by button: { from: a Set of where it's pressed, at, next }
  pad = null; // the name of the gamepad being used
  frame = 0;

  // press(button, { repeat }) hears of each press. any() of any key, click or button, whatever it is.
  constructor({ press, any = () => {}, reset = () => {} }) {
    Object.assign(this, { press, any, reset });
  }

  start() {
    for (let [type, fn] of this.listeners) addEventListener(type, fn);
    this.frame = requestAnimationFrame(this.poll);
  }

  stop() {
    for (let [type, fn] of this.listeners) removeEventListener(type, fn);
    cancelAnimationFrame(this.frame);
    this.held.clear();
  }

  isHeld(button) { return this.held.has(button); }

  // The direction held now, the last pressed first, or null
  get dir() { return [...this.held.keys()].findLast(x => DIRS.includes(x)) ?? null; }

  #steer = new Steer();
  // The way held now, as in helpers/ways.js, for those who can go anywhere: where the left stick points, or what the directions mean
  // together. tiles: whether directions are along the tiles of an isometric room, where the stick still points on the screen
  way(tiles) {
    let stick = stickOf(navigator.getGamepads?.());
    if (stick !== null) return wayOf(stick + (tiles ? 45 : 0));
    let held = [...this.held].filter(([, x]) => [...x.from].some(f => !f.startsWith('stick'))).map(([button]) => button); // not what it was before it was let go
    return this.#steer.way(held, performance.now());
  }

  // Forgets what's held, until it's pressed again: for when another module takes over.
  release() {
    for (let x of this.held.values()) x.stale = true;
  }

  down(button, from) {
    let was = this.held.get(button);
    if (was) return void was.from.add(from);
    let now = performance.now();
    this.held.set(button, { from: new Set([from]), next: now + WAIT, at: now });
    this.press(button, { repeat: false });
  }

  up(button, from) {
    let was = this.held.get(button);
    if (was?.from.delete(from) && !was.from.size) this.held.delete(button);
  }

  onKeyDown = ev => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.target.closest?.('input, textarea, select, [contenteditable]')) return;
    let button = KEYS[ev.code];
    if (button) ev.preventDefault(); // arrows scroll, and Enter and Space click what has the focus
    if (ev.repeat) return;
    if (!/^(Shift|Control|Alt|Meta|Tab)/.test(ev.code)) this.any();
    if (button) this.down(button, ev.code);
  };

  onKeyUp = ev => { if (KEYS[ev.code]) this.up(KEYS[ev.code], ev.code); };
  onPointer = () => this.any();
  onBlur = ev => { if (ev.target === window) this.held.clear(); }; // the window won't hear of keys being released

  listeners = [['keydown', this.onKeyDown], ['keyup', this.onKeyUp], ['pointerdown', this.onPointer], ['blur', this.onBlur]];

  poll = now => {
    this.frame = requestAnimationFrame(this.poll);
    for (let pad of navigator.getGamepads?.() || []) if (pad?.connected) this.readPad(pad);
    for (let [button, x] of this.held) {
      if (!DIRS.includes(button) || x.stale || now < x.next) continue;
      x.next = now + EVERY;
      this.press(button, { repeat: true });
    }
    let all = RESET.every(b => this.held.has(b) && now - this.held.get(b).at > HOLD);
    if (all && !this.resetting) this.reset();
    this.resetting = all;
  };

  readPad(pad) {
    let [x = 0, y = 0] = pad.axes, on = new Set(), pushed = new Set();
    pad.buttons.forEach((b, i) => { if (PAD[i] && (b.pressed || b.value > 0.5)) on.add(PAD[i]); });
    if (Math.hypot(x, y) > DEAD) pushed.add(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up');
    for (let [from, now] of [['pad' + pad.index, on], ['stick' + pad.index, pushed]]) {
      for (let button of now) {
        if (this.held.get(button)?.from.has(from)) continue;
        this.pad = pad.id;
        this.any();
        this.down(button, from);
      }
      for (let button of new Set(PAD)) if (button && !now.has(button)) this.up(button, from);
    }
  }
}
