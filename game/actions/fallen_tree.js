export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  if (!s.flags.bandits_gone) return s.say(null, 'A great tree lies across the road. The cut at its foot is fresh.');
  let options = ['Push it together', ...(s.has('rope') ? ['Use the rope'] : []), 'Leave it'];
  let pick = options[await s.choose('siona', 'It is lying on a slope. It only needs persuading.', options)];
  if (!pick || pick === 'Leave it') return;
  await s.say(null, pick === 'Use the rope' ? 'You loop the rope around a branch, and the two of you pull. The trunk groans, turns…' : 'You both lean on it until your boots sink into the ground. The trunk groans, tips…');
  s.sfx('crash');
  await s.fade(true, 250);
  s.state('Fallen tree', 'Cleared');
  s.set('tree_cleared');
  await s.wait(500);
  await s.fade(false, 400);
  await s.say(null, '…and rolls away into the dark. The road is open.');
};
