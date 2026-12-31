export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  if (s.state('Amulet') === 'Taken') return s.say(null, 'An empty stand, with a clean circle in the dust.');
  if (!s.flags.blessing) return s.say('elder', 'Ah-ah. Talk to me first, before you touch the shiny things.');
  s.state('Amulet', 'Taken');
  await s.give('old_amulet');
  await s.say('elder', 'Good. It suits you, or you suit it.');
};
