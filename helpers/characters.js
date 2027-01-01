// Character sheets in media/char/: 4 rows (down, right, up, left) of 4 walking frames, on an even grid.
import { loadSheet } from './spritesheet.js';
import { DIRS, WAYS, degreesOf, eighthOf, sideOf } from './ways.js';

// Pages can't list a folder, so new sheets go here.
export let SHEETS = ['hero', 'hero_iso', 'grandpa', 'grandma', 'elder', 'innkeeper', 'smith', 'armorer', 'villager_man', 'villager_woman', 'brenvel', 'tessa', 'roderic', 'acrobat', 'bandit', 'siona', 'siona_iso', 'tock'];
export { DIRS };

// Sheets for isometric rooms have names that end in _iso. Their rows face the corners instead: down-left, down-right, up-right
// and up-left. So whoever has one walks along the tiles, while others go straight down, right, up or left on the screen.
// Gives the way that a direction (helpers/ways.js) goes on the floor, for a view of helpers/view.js.
// Those that are 3D models (helpers/figures.js) have no sheet, and walk along the tiles too.
export let stepOf = (view, sheet, dir) => {
  let ways = !sheet || sheet.endsWith('_iso') ? view.tiles : view.step;
  if (ways[dir]) return ways[dir];
  let a = (degreesOf(dir) * Math.PI) / 180, { down, right } = ways;
  return [0, 1].map(i => down[i] * Math.cos(a) + right[i] * Math.sin(a));
};

export let HEIGHT = 56; // px, a frame's usual height
let ORIGIN = 10; // px from the bottom of a frame that high to the sprite's position, between its feet
export let FEET = 1 - ORIGIN / HEIGHT; // how much of a frame is above that position
let WALK = { from: 0, count: 4, ms: 480 }; // the frames of a round
let STAND = { from: 2, count: 1, ms: 0 }; // the one with the legs together

// What a character's sheet goes by once it's loaded. Models are drawn onto one for each kind of view.
// walk / stand: optional animation overrides baked into that sheet (helpers/figures.js).
export let keyOf = ({ sheet, model, walk, stand, values }, iso) => (model ? `model ${iso ? 'iso' : 'flat'} ${model}\0${walk || ''}\0${stand || ''}${values ? `\0${JSON.stringify(values)}` : ''}` : sheet);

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

// tall: how many times as high as usual its frames are, for models that reach above their size, with the feet where they always are.
// rows: 8 for those that also have the corners, in the order of WAYS.
// How to show a sprite { height, dir } from its sheet: a box around its position, and the sheet's scale and offsets in it.
let rowOf = (sheet, dir) => (sheet.rows === 8 ? WAYS.indexOf(eighthOf(dir)) : DIRS.indexOf(sideOf(dir)));
export function frameOf(sheet, { height: usual, dir }) {
  let height = usual * (sheet.tall || 1), scale = height / (sheet.img.naturalHeight / (sheet.rows || 4)), width = (sheet.img.naturalWidth / (sheet.columns || 4)) * scale;
  return {
    x: -width / 2, y: (ORIGIN * usual) / HEIGHT - height, width, height, scale,
    offsetX: f => -f * width,
    offsetY: -rowOf(sheet, dir) * height,
    still: (sheet.stand || STAND).from,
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
  let plays = walking ? sheet.walk || WALK : sheet.stand || STAND, f = frameOf(sheet, sprite), px = n => n.toFixed(3) + 'px';
  let set = (name, value) => { if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value); };
  set('left', px(f.x));
  set('top', px(f.y));
  set('width', px(f.width));
  set('height', px(f.height));
  set('background-image', `url("${sheet.url}")`);
  set('background-size', `${px(sheet.img.naturalWidth * f.scale)} ${px(sheet.img.naturalHeight * f.scale)}`);
  set('background-repeat', 'no-repeat');
  set('background-position-y', px(f.offsetY));
  set('background-position-x', px(f.offsetX(plays.count > 1 ? f.still : plays.from)));
  set('--first', px(f.offsetX(plays.from)));
  set('--after', px(f.offsetX(plays.from + plays.count)));
  set('animation-name', plays.count > 1 ? 'character-walk' : 'none');
  set('animation-duration', plays.ms + 'ms');
  set('animation-timing-function', `steps(${plays.count})`);
  set('animation-iteration-count', 'infinite');
}
