export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  if (s.flags.den_chest) return s.say(null, 'Empty. It still smells of old coins.');
  if (!s.has('lockpick')) return s.say(null, "Locked, and far too sturdy to break. Something thin and patient might open it.");
  if (await s.choose(null, 'The lock is old. Try the lockpick?', ['Try it', 'Leave it']) !== 0) return;
  s.sfx('cursor');
  await s.wait(500);
  s.sfx('cursor');
  await s.wait(700);
  s.sfx('chest');
  s.take('lockpick');
  s.state('Chest', 'Open');
  s.set('den_chest');
  await s.say(null, 'Click. The lockpick snaps, but so does the lock.');
  await s.give('magic_ring');
  await s.give('trinket');
  await s.give('elixir');
  await s.earn(60);
  s.sfx('growl');
  await s.say(null, 'In the tunnel, the breathing stops.');
  await s.say('siona', 'We are leaving. Now. Quietly.');
};
