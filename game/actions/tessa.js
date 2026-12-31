export default async event => {
  let s = event.detail;
  let who = 'tessa';
  if (s.flags.saw_tessa) return s.say(who, 'I have nothing more to tell you. Please. Go and see the show.');
  await s.say(who, 'Do not tell me your name. Names are loud. Give me your hand.');
  if (await s.choose(who, 'Shall I read what is in it?', ['Hold out your hand', 'Maybe later']) !== 0) return;
  s.sfx('magic');
  s.effect('orb', { kind: 'glow', x: 404, y: 700, w: 160, h: 190, color: '#c084fc', strength: 0.9 });
  await s.wait(900);
  await s.say(who, 'A meadow. A ring of flowers. A child with no footprints…', 'A tall house full of teeth, all of them turning, and…');
  s.music(null);
  await s.wait(900);
  await s.say(who, 'The clock is moving again…', 'Beware the hand that points backward.');
  await s.say('kael', 'What does that mean? What hand?');
  s.effect('orb', null);
  await s.say(who, 'No more. No more today. Take your hand away.');
  s.music('festival');
  s.set('saw_tessa');
};
