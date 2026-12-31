export default async event => {
  let s = event.detail;
  await s.say(null, 'The village shrine. The crystal inside catches light that is not there.');
  if (s.has('old_amulet') && !s.flags.shrine_hum) {
    s.set('shrine_hum');
    s.sfx('magic');
    await s.say(null, 'The old amulet hums, and for a moment the crystal hums back.');
  }
};
