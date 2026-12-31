export default async event => {
  let s = event.detail;
  s.state('Spikes', 'Spikes out');
  s.sfx('spikes');
  let back = { up: 'down', down: 'up', left: 'right', right: 'left' }[s.hero.dir], facing = s.hero.dir;
  await s.walk('hero', [back, 34, 2.4]);
  s.face('hero', facing);
  if (s.flags.met_tock && !s.flags.spike_joke) {
    s.set('spike_joke');
    await s.say('tock', 'Oh, watch out for the spiky trap up ahead!');
    await s.say('kael', '…');
    await s.say('tock', 'You are glaring. I can hear it. Look, I can spin my head all the way around! There. All better.');
  }
  s.state('Spikes', 'Spikes in');
};
