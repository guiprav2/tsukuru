export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  let flint = s.has('firestarter'), oil = s.has('lamp_oil');
  if (!flint) {
    await s.say(null, 'The threads are as thick as fingers, and the clock hand only sticks to them.');
    if (await s.choose('siona', 'I could try a real flame. I am not good at real.', ['Try it', 'Look for another way']) !== 0) return;
    s.sfx('magic');
    await s.say('siona', 'Come on… come ON…');
  } else if (await s.choose(null, `The threads are thick, but dry. ${oil ? 'With the lamp oil and the firestarter, they would burn at once.' : 'The firestarter might do it.'}`, ['Burn the web', 'Leave it']) !== 0) return;
  if (oil) s.take('lamp_oil');
  s.sfx('fire');
  s.effect('web_fire', { kind: 'glow', x: 640, y: 290, w: 330, h: 340, color: '#fb923c', strength: 1 });
  s.effect('web_embers', { kind: 'embers', x: 680, y: 300, w: 260, h: 300 });
  await s.wait(1300);
  s.state('Cobweb', 'Burnt');
  s.set('web_burnt');
  await s.wait(900);
  s.effect('web_fire', null);
  s.effect('web_embers', null);
  await s.say(null, 'The web goes up like paper. Somewhere behind you, something large is upset about it.');
  await s.say('siona', 'Walking. We are walking now. Quickly.');
};
