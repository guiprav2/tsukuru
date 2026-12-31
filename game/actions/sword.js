export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  await s.say(null, 'The missing hand of the great clock stands in a block of stone, brown with rust.');
  if (await s.choose('kael', 'It looks almost like a sword.', ['Pull it out', 'Leave it']) !== 0) return;
  s.sfx('push');
  await s.wait(700);
  s.sfx('tada');
  s.state('Sword', 'Taken');
  s.set('sword');
  await s.give('clock_sword');
  s.play.rpg.worn.kael = { ...s.play.rpg.worn.kael, weapon: 'clock_sword' };
  s.music(null);
  await s.wait(500);
  await s.say('tock', 'That sword… Oh. Oh dear.', 'The big hand has moved again. This means…');
  s.sfx('creak');
  await s.say('kael', 'Means what?');
  s.music('tower');
  await s.say('tock', 'Never mind that! Congratulations, brave hero! You have won… a slightly terrible sword! TA-DA!');
};
