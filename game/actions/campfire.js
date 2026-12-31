export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  if (s.state('Campfire') === 'Out') return s.say(null, 'Cold ashes.');
  if (!s.flags.bandits_gone) return s.say(null, 'A campfire, still burning. Whoever lit it is close.');
  let pick = await s.choose(null, "The bandits' fire is still burning.", ['Rest a while', 'Put it out', 'Leave it']);
  if (pick === 0) {
    await s.fade(true, 700);
    s.rest();
    s.sfx('heal');
    await s.wait(900);
    await s.fade(false, 700);
    await s.say('siona', 'I used to know every road my caravan took. This is the first night I have not known the next one.');
    await s.say('kael', 'This is the first night I\'ve had a road.');
  }
  if (pick === 1) {
    s.sfx('lantern');
    s.state('Campfire', 'Out');
    await s.say('siona', 'Good. Now they will have to find us in the dark, like everybody else.');
  }
};
