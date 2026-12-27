import test from 'node:test';
import assert from 'node:assert/strict';
import { fontClass, setDefaultFont } from '../helpers/fonts.js';

test('fonts', () => {
  assert.equal(fontClass(), '');
  setDefaultFont('Sonetto Regular');
  assert.equal(fontClass(), 'font-[Sonetto]');
  assert.equal(fontClass('Pirata One'), 'gfont-[Pirata_One]');
  assert.equal(fontClass('x] evil'), 'font-[Sonetto]');
  setDefaultFont('Press Start 2P');
  assert.equal(fontClass(), 'gfont-[Press_Start_2P]');
  assert.equal(fontClass('Sonetto'), 'font-[Sonetto]');
  setDefaultFont(null);
});
