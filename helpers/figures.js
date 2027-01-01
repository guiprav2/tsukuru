// Characters that are 3D models: { model: its id } in place of a sheet. In 3D rooms they're drawn as they are (Space in
// helpers/space.js). Anywhere else they're drawn from eight sides first, onto a sheet like those of helpers/characters.js, with
// rows: 8, and columns: how many frames are in a row, and stand and walk: { from, count, ms }, which of them play when.
// model: the one that's on it. steps: what's heard while walking (helpers/footsteps.js). effects in stand and walk: the sound effect of each column, if there are any
import { FEET, loadCharacter, stepOf } from './characters.js';
import { STRIDE, beatAt, beatsOf, timingOf, effectsOf, gaitOf, headingOf, inAnimation, inState, meshOf, stepsOf } from './model.js';
import { loadModel, loadSwatches } from './models.js';
import { Space } from './space.js';
import { withValues } from './variables.js';
import { viewOf } from './view.js';
import { WAYS } from './ways.js';

let HIGH = 224, WIDE = 280; // px of a frame

// A sheet for a character, of helpers/characters.js. iso: whether the room is seen from a corner.
// walk / stand: animation names to bake instead of Walking / Standing (sprite overrides).
// values: those of its variables (helpers/variables.js).
export let loadFigure = ({ sheet, model, walk, stand, values }, iso) => (model ? sheetOf(model, !!iso, walk, stand, values) : loadCharacter(sheet));

let drawn = new WeakMap(); // by model, so one that changed is drawn again
async function sheetOf(id, iso, walkAs, standAs, values) {
  let [model, swatches] = await Promise.all([loadModel(id).then(m => withValues(m, values)), loadSwatches()]), known = drawn.get(model);
  if (known?.swatches !== swatches) drawn.set(model, (known = { swatches }));
  let key = `${iso}\0${walkAs || ''}\0${standAs || ''}`;
  known[key] ||= draw(model, swatches, iso, walkAs, standAs).catch(err => { delete known[key]; throw err; });
  return known[key];
}

// How many times as high as usual the frames have to be, for hats, raised arms and tall people to be all in them
function tallOf(model, gaits, names) {
  let top = 0;
  for (let a of new Set(gaits)) { let mesh = meshOf(a ? inAnimation(model, a) : inState(model), names); for (let i = 2; i < mesh.length; i += STRIDE) top = Math.max(top, mesh[i]); }
  let over = top / model.size[2];
  return over > 1.005 ? Math.min(3, 1 + (over - 1) * FEET + 0.03) : 1;
}

async function draw(model, swatches, iso, walkAs, standAs) {
  await swatches.ready([model]);
  let still = gaitOf(model, false, standAs), moving = gaitOf(model, true, walkAs), tall = tallOf(model, [still, moving], swatches.names), high = Math.round(HIGH * tall);
  let view = viewOf({ view: 'isometric', cols: 10, rows: 10, tile: 32, headroom: high, footroom: 0 }), { width, height } = view.floor, [px, py] = view.to(width / 2, height / 2);
  // Frames that are held are there several times, since all columns show equally long
  let counts = [still, moving].map(a => (a?.holds && beatsOf(model, a) > 1 ? Math.round(timingOf(model, a).every * 12) : beatsOf(model, a))), beat = (a, i, n) => (a?.holds ? beatAt(model, a, ((i + 0.5) / n) * timingOf(model, a).every) : i), same = still === moving;
  let columns = counts[0] + (same ? 0 : counts[1]), out = Object.assign(document.createElement('canvas'), { width: WIDE * columns, height: high * WAYS.length }), ctx = out.getContext('2d');
  let flats = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), space = new Space(document.createElement('canvas'));
  try {
    space.load({ view, tile: 32, flats, rects: [], boxes: [], floorPicture: null, swatches, actors: [model] });
    WAYS.forEach((dir, row) => {
      let angle = headingOf(iso ? stepOf(view, '_iso', dir) : stepOf(view, 'flat', dir)), column = 0; // screen directions, where the floor isn't turned
      for (let walks of same ? [false] : [false, true]) for (let i = 0; i < counts[+walks]; i++, column++) {
        let plays = walks ? moving : still;
        space.draw({ camera: { yaw: 0 }, figures: [{ x: width / 2, y: height / 2, up: 0, height: HIGH, model, walks, beat: beat(plays, i, counts[+walks]), angle, plays }], now: Infinity });
        ctx.drawImage(space.canvas, px - WIDE / 2, py - HIGH * FEET - (high - HIGH), WIDE, high, column * WIDE, row * high, WIDE, high); // right away, before the browser clears it
      }
    });
  } finally { space.close(); }
  let img = new Image(), url = URL.createObjectURL(await new Promise(done => out.toBlob(done, 'image/png'))), ms = (a, n) => (a?.holds ? timingOf(model, a).every * 1000 : (n * 1000) / (a?.fps || 6));
  img.src = url;
  await img.decode();
  // Only where a held frame begins, since it's several columns
  let heard = (a, n) => { let { list } = effectsOf(model, a); return list.some(Boolean) && { effects: Array.from({ length: n }, (_, i) => (i && beat(a, i, n) === beat(a, i - 1, n) ? '' : list[beat(a, i, n)] || '')) }; };
  let stand = { ...heard(still, counts[0]), from: 0, count: counts[0], ms: ms(still, counts[0]) };
  return { url, img, model, columns, rows: WAYS.length, tall: high / HIGH, steps: stepsOf(model, moving), stand, walk: same ? stand : { ...heard(moving, counts[1]), from: counts[0], count: counts[1], ms: ms(moving, counts[1]) } };
}
