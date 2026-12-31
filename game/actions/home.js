export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  if (s.flags.festival) return s.say(null, "Home. But who'd go to bed now?");
  if (!s.flags.clock_fixed) return s.say(null, 'Home. It smells of bread and wood smoke. Bed can wait until tonight.');
  let pick = await s.choose(null, 'Go to bed, and sleep until the festival?', ['Sleep', 'Not yet']);
  if (pick !== 0) return;
  await s.fade(true, 900);
  s.music(null);
  s.rest();
  await s.wait(900);
  s.set('festival');
  await s.go('festival_square', { at: [985, 878], dir: 'down' });
};
