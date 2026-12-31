// A phantom, for a moment, among the trees
export default async event => {
  let s = event.detail;
  s.set('sighting');
  s.music(null);
  await s.say('siona', 'Listen. The crickets have stopped.');
  await s.add({ name: 'phantom', like: 'tessa', x: 560, y: 470, dir: 'left', filter: 'brightness(0.12) blur(1px)', alpha: 0, height: 128, float: 10, z: 300 });
  s.sfx('phantom');
  s.look({ x: 480, y: 440 });
  s.change('phantom', { alpha: 0.75 });
  await s.wait(1600);
  await s.say(null, 'Between two trunks, something tall is looking at Kael. It lifts one hand, and the hand points behind it.');
  s.change('phantom', { alpha: 0 });
  await s.wait(700);
  s.leave('phantom');
  await s.say('kael', '“Beware the hand that points backward.”');
  await s.say('siona', 'Who told you that?');
  await s.say('kael', 'Someone at the festival. I thought it was part of the show.');
  s.look(null);
  s.music('forest');
};
