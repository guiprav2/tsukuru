// A brass weight goes onto its plate only when it's pushed from the right side.
export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  let { which, push } = s.params, { dir } = s.hero;
  if (dir !== push) {
    await s.say(null, 'It must weigh more than a cow. It rocks, but it won\'t go that way.');
    if (!s.flags.weight_hint && s.flags.met_tock) {
      s.set('weight_hint');
      await s.say('tock', 'Push it TOWARD the plate! Or away from it, and walk around the world. Both work!');
    }
    return;
  }
  s.sfx('push');
  s.set('weight_' + which);
  s.state('Weight ' + which, 'Moved');
  await s.walk('hero', [dir, 14, 0.5]);
  s.state('Placed ' + which, 'Weight');
  s.state('Plate ' + which, 'Pressed');
  s.sfx('plate');
  await s.walk('hero', [{ up: 'down', down: 'up' }[dir], 14]);
  s.face('hero', dir);
  let left = ['left', 'right', 'top'].filter(x => !s.flags['weight_' + x]).length;
  if (left) return s.toast(`A rod in the floor clicks. ${left} to go.`);
  await s.wait(400);
  s.look({ x: 448, y: 260 });
  await s.wait(700);
  s.sfx('gate');
  s.state('Gate', 'Open');
  s.set('gate_1');
  await s.wait(900);
  if (s.flags.met_tock) await s.say('tock', 'Magnificent! I held my breath the whole time! I have no lungs!');
  s.look(null);
};
