// Siona's show, and what ends the festival
let tricks = [
  ['She closes one hand on nothing, and opens it on a small blue flame. It bows.'],
  ['The flame becomes a bird, the bird becomes a scarf, and the scarf ties itself around the elder\'s neck.'],
  ['She walks to the left side of the stage. She also walks to the right side. Both of her wave.'],
  ['“Think of somebody you miss,” she says, and for one breath the whole square smells of a different kitchen for everyone.'],
  ['“And for my last trick,” says Siona, “the stars.” She pulls them down like a curtain, and they hang among the lanterns.'],
];

export default async event => {
  let s = event.detail;
  let seen = ['saw_brenvel', 'saw_tessa', 'saw_roderic', 'saw_twins'].filter(x => s.flags[x]).length;
  let pick = await s.choose(null, seen < 4 ? 'The show is about to start. There is still more festival to see. Watch it now?' : 'The show is about to start. Find a good spot?', ['Watch the show', 'Not yet']);
  if (pick !== 0) return;
  await s.fade(true, 700);
  s.change('hero', { x: 636, y: 440, dir: 'up' });
  s.look({ x: 640, y: 350 });
  await s.add({ name: 'siona', x: 640, y: 318, z: 900, dir: 'down' });
  await s.wait(300);
  await s.fade(false, 700);
  await s.say('siona', 'Good evening! I am Siona. Nothing you see tonight is real. Please enjoy it anyway.');
  for (let [i, [text]] of tricks.entries()) {
    s.sfx('magic');
    let colors = ['#60a5fa', '#f472b6', '#a78bfa', '#fbbf24', '#e0f2fe'];
    s.effect('trick', { kind: i === 4 ? 'glimmer' : 'glow', x: 480, y: 170, w: 320, h: 220, color: colors[i], strength: 1 });
    if (i === 2) await s.add({ name: 'siona_2', like: 'siona', x: 720, y: 318, z: 900, dir: 'down', alpha: 0.85 });
    await s.say(null, text);
    if (i === 2) s.leave('siona_2');
  }
  await s.say(null, 'The applause goes on and on. Then, one after another, the lanterns go out.');
  s.effect('trick', null);
  s.music(null);
  s.sfx('lantern');
  await s.wait(900);
  await s.say('siona', '…That is not me.');
  let dark = 'brightness(0.12) blur(1px)', spots = [[300, 620], [960, 640], [640, 760]];
  for (let [i, [x, y]] of spots.entries()) await s.add({ name: 'phantom_' + i, like: 'tessa', x, y, dir: 'up', filter: dark, alpha: 0.8, height: 128, float: 10 });
  s.sfx('phantom');
  s.music('phantoms');
  s.look({ x: 640, y: 560 });
  await s.wait(1200);
  await s.say(null, 'Three tall shapes stand in the square, where nobody was standing. Nobody saw them come.');
  await s.say('villager_woman', 'Is this… part of it?');
  await s.walk('phantom_2', ['up', 90, 0.5]);
  await s.say('siona', "They're here for me. RUN! All of you!");
  s.look({ x: 640, y: 350 });
  s.sfx('magic');
  s.change('siona', { alpha: 0 });
  await s.wait(500);
  s.leave('siona');
  await s.say(null, 'The square breaks apart into screaming. The caravan horses bolt for the north road.');
  s.state('Wagons', 'Gone');
  s.set('show');
  s.set('phantoms');
  await s.cast();
  await s.add({ name: 'grandpa', x: 560, y: 470, dir: 'right' });
  await s.say('grandpa', "Kael! They're looking at you, boy. Not at us. At YOU.", "Get on that last wagon! We'll be all right. Go! GO!");
  await s.say('kael', "I'll come back. I promise.");
  s.sfx('push');
  await s.fade(true, 900);
  await s.wait(500);
  s.look(null);
  await s.tell('The wagon flies down the forest road, through branches and dark. Something keeps up with it, without a sound.', 'Then a wheel hits a root.');
  s.sfx('crash');
  await s.wait(1200);
  s.set('wreck');
  await s.go('caravan_wreck', { at: [470, 380], dir: 'down' });
};
