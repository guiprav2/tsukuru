export default async event => {
  let s = event.detail;
  if (s.flags.at_sprint) return;
  s.set('at_sprint');
  await s.say('siona', "Lights! There, up the hill. Those are the warding stones. They can't follow us past them.");
  s.sfx('phantom');
  await s.say(null, 'Behind you, the dark stands up.');
  s.toast('Run! Hold L while you walk');
};
