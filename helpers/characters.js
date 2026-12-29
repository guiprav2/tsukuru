// Character sheets in media/char/: 4 rows (down, right, up, left) of 4 walking frames, on an even grid.
import { loadSheet } from './spritesheet.js';

// Pages can't list a folder, so new sheets go here.
export let SHEETS = ['hero', 'hero_iso', 'grandpa', 'grandma', 'elder', 'innkeeper', 'smith', 'armorer', 'villager_man', 'villager_woman', 'brenvel', 'tessa', 'roderic', 'acrobat', 'bandit', 'siona', 'siona_iso', 'tock'];
export let DIRS = ['down', 'right', 'up', 'left'];

// Sheets for isometric rooms have names that end in _iso. Their rows face the corners instead: down-left, down-right, up-right
// and up-left. So whoever has one walks along the tiles, while others go straight down, right, up or left on the screen.
// Gives the way that a direction goes on the floor, for a view of helpers/view.js.
export let stepOf = (view, sheet, dir) => (sheet.endsWith('_iso') ? view.tiles : view.step)[dir];

export let HEIGHT = 56; // px, a frame's usual height
let ORIGIN = 10; // px from the bottom of a frame that high to the sprite's position, between its feet
let CYCLE = 480; // ms for the 4 frames
let STILL = 2; // the frame with the legs together, for standing

let sheets = new Map();

export function loadCharacter(name) {
  if (!sheets.has(name)) {
    sheets.set(name, loadSheet(`media/char/${name}.png`).then(async url => {
      let img = new Image();
      img.src = url;
      await img.decode();
      return { url, img };
    }));
    sheets.get(name).catch(() => sheets.delete(name));
  }
  return sheets.get(name);
}

// How to show a sprite { height, dir } from its sheet: a box around its position, and the sheet's scale and offsets in it.
export function frameOf(sheet, { height, dir }) {
  let scale = height / (sheet.img.naturalHeight / 4), width = (sheet.img.naturalWidth / 4) * scale;
  return {
    x: -width / 2, y: (ORIGIN * height) / HEIGHT - height, width, height, scale,
    offsetX: f => -f * width,
    offsetY: -DIRS.indexOf(dir) * height,
    still: STILL,
  };
}

let keyframes = false;

// Styles an element to show a sprite, relative to its position, walking or standing.
export function showCharacter(el, sheet, sprite, walking) {
  if (!keyframes) {
    let css = new CSSStyleSheet();
    css.replaceSync('@keyframes character-walk { from { background-position-x: var(--first) } to { background-position-x: var(--after) } }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
    keyframes = true;
  }
  let f = frameOf(sheet, sprite), px = n => n.toFixed(3) + 'px';
  let set = (name, value) => { if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value); };
  set('left', px(f.x));
  set('top', px(f.y));
  set('width', px(f.width));
  set('height', px(f.height));
  set('background-image', `url("${sheet.url}")`);
  set('background-size', `${px(sheet.img.naturalWidth * f.scale)} ${px(sheet.img.naturalHeight * f.scale)}`);
  set('background-repeat', 'no-repeat');
  set('background-position-y', px(f.offsetY));
  set('background-position-x', px(f.offsetX(f.still)));
  set('--first', px(f.offsetX(0)));
  set('--after', px(f.offsetX(4)));
  set('animation-name', walking ? 'character-walk' : 'none');
  set('animation-duration', CYCLE + 'ms');
  set('animation-timing-function', 'steps(4)');
  set('animation-iteration-count', 'infinite');
}
