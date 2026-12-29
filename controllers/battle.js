import { flashWhite } from '../helpers/flash.js';
import { loadSheet, playSpritesheet } from '../helpers/spritesheet.js';
import { loadSound, playSfx, playMusic, stopMusic } from '../helpers/audio.js';

let slash = {
  src: 'media/effect/purple_slash.png',
  frames: 15,
  width: 307,
  height: 340,
  duration: 375, // 15 frames at 40 fps
  blend: 'plus-lighter',
  hit: 225, // ms in, just past the slash's brightest frames: when the enemy flashes
};

// Everything that gets loaded up front.
let sounds = [
  'media/sfx/menu_cursor.ogg',
  'media/sfx/menu_select.ogg',
  'media/sfx/menu_back.ogg',
  'media/sfx/menu_open.ogg',
  'media/bgm/battle_01.ogg',
  'media/bgm/fanfare_01.ogg',
];

// Used in the page as animate-[saturation-pulse_...] and animate-[hand-bob_...]
// (pages can't carry @keyframes styles). hand-bob moves along the direction the
// hand points, so it goes up and down on a hand with rotate-90.
let keyframes = `
@keyframes saturation-pulse {
  from { filter: saturate(1.2); }
  to { filter: saturate(0.8); }
}
@keyframes hand-bob {
  from { transform: translateX(-5px); }
  to { transform: translateX(5px); }
}`;

export default class Battle {
  constructor() {
    let style = document.createElement('style');
    style.textContent = keyframes;
    document.head.append(style);
  }

  state = {
    party: [
      { name: 'Alex', portrait: 'media/portrait/hero.png', hp: 248, maxHp: 320, mp: 54, maxMp: 90 },
    ],
    commands: [
      { id: 'attack', label: 'Attack' },
      { id: 'guard', label: 'Guard' },
      { id: 'magic', label: 'Magic' },
      { id: 'item', label: 'Item' },
      { id: 'flee', label: 'Flee' },
    ],
    command: 'attack',
    enemies: ['greenSlime', 'minotaur', 'blueSlime'], // left to right, as placed on the page
    target: null,
    overlay: 'shown', // the start screen: shown → fading → gone
    phase: 'start', // start → command → target → attack → command
  };

  _step(list, current, by) {
    let i = list.indexOf(current);
    if (i < 0) return by > 0 ? list[0] : list[list.length - 1]; // nothing selected yet
    return list[(i + by + list.length) % list.length];
  }

  // Moves the menu cursor ('command') or the enemy cursor ('target').
  _moveTo(cursor, id) {
    if (this.state[cursor] === id) return;
    this.state[cursor] = id;
    playSfx('menu_cursor');
  }

  // Set on key presses until the mouse really moves: when the menu reappears under a
  // resting pointer, the browser fires mouseenter, which would steal the selection.
  _ignoreHover = false;

  _pointer = '';

  // mouseover comes before mouseenter, and may come before the pointermove that caused it.
  _onPointer = ev => {
    let at = ev.screenX + ',' + ev.screenY;
    if (at !== this._pointer) this._ignoreHover = false;
    this._pointer = at;
  };

  _onKeyDown = ev => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    let key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    let handled = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ', 'z', 'Escape', 'x'];
    if (!handled.includes(key)) return;
    // Also keeps Enter / Space from clicking whichever button has DOM focus.
    ev.preventDefault();
    this._ignoreHover = true;
    if (!ev.repeat) post('battle.press', key);
  };

  actions = {
    init: () => {
      this.state.phase = 'start';
      this.state.overlay = 'shown';
      this.state.command = 'attack';
      this.state.target = null;
      window.addEventListener('keydown', this._onKeyDown);
      for (let x of ['pointermove', 'mouseover']) window.addEventListener(x, this._onPointer, true);
      window.focus(); // the IDE preview is an iframe, which gets no keys until focused
      for (let x of sounds) loadSound(x);
      loadSheet(slash.src).catch(err => console.warn('Slash effect failed to load', err));
    },

    destroy: () => {
      window.removeEventListener('keydown', this._onKeyDown);
      for (let x of ['pointermove', 'mouseover']) window.removeEventListener(x, this._onPointer, true);
      stopMusic();
    },

    start: () => {
      if (this.state.phase !== 'start') return;
      this.state.phase = 'command';
      this.state.overlay = 'fading';
      playSfx('menu_select');
      playMusic('battle_01', { length: 24, fadeIn: 0.5 }); // 16 bars at 160 bpm
    },

    // On the overlay's transitionend.
    overlayGone: () => {
      if (this.state.overlay === 'fading') this.state.overlay = 'gone';
    },

    press: key => {
      let s = this.state;
      let confirm = ['Enter', ' ', 'z'].includes(key);
      if (s.phase === 'start') {
        if (confirm) return this.actions.start();
      } else if (s.phase === 'command') {
        let ids = s.commands.map(x => x.id);
        if (key === 'ArrowUp') this._moveTo('command', this._step(ids, s.command, -1));
        if (key === 'ArrowDown') this._moveTo('command', this._step(ids, s.command, 1));
        if (confirm) return this.actions.pick(s.command, s.target || s.enemies[0]);
      } else if (s.phase === 'target') {
        if (key === 'ArrowLeft') this._moveTo('target', this._step(s.enemies, s.target, -1));
        if (key === 'ArrowRight') this._moveTo('target', this._step(s.enemies, s.target, 1));
        if (key === 'Escape' || key === 'x') {
          s.phase = 'command';
          playSfx('menu_back');
        }
        if (confirm && s.target) return this.actions.attack(s.target);
      }
    },

    hover: id => {
      if (this.state.phase === 'command' && !this._ignoreHover) this._moveTo('command', id);
    },

    // Only Attack does anything so far; the other commands just take the cursor.
    // Clicks pass no target, so targeting starts with no enemy selected; the keyboard passes one.
    pick: (id, target = null) => {
      if (this.state.phase === 'attack') return;
      this.state.command = id;
      this.state.target = target;
      this.state.phase = id === 'attack' ? 'target' : 'command';
      playSfx('menu_select');
    },

    aim: id => {
      if (this.state.phase === 'target' && !this._ignoreHover) this._moveTo('target', id);
    },

    attack: async id => {
      if (this.state.phase !== 'target') return;
      this.state.target = id;
      this.state.phase = 'attack';
      playSfx('menu_select');
      try {
        let el = document.querySelector(`[data-enemy="${id}"]`);
        // Native size on big targets, smaller on small ones.
        let scale = Math.min(1, (Math.max(el.offsetWidth, el.offsetHeight) * 1.5) / slash.height);
        let flash = async () => {
          await new Promise(resolve => setTimeout(resolve, slash.hit));
          await flashWhite(el.querySelector('img'));
        };
        await Promise.all([playSpritesheet(el, { ...slash, scale }), flash()]);
      } finally {
        this.state.phase = 'command';
        playSfx('menu_open');
      }
    },
  };
}
