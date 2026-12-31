// The hours in the order the paintings show: dawn, noon, dusk and the moon
let ORDER = ['V', 'XII', 'VIII', 'II'];
let ALL = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export default async event => {
  let s = event.detail;
  let { hour } = s.params, done = (s.vars.hours ||= []);
  if (done.includes(hour)) return;
  s.sfx('plate');
  s.state('Hour ' + hour, 'Pressed');
  if (hour !== ORDER[done.length]) {
    await s.wait(250);
    s.sfx('wrong');
    for (let x of ALL) s.state('Hour ' + x, 'Up');
    s.vars.hours = [];
    if (s.flags.hour_hint) return s.toast('The dial grinds back to where it was.');
    s.set('hour_hint');
    await s.say('tock', 'BZZT! Wrong hour! Look at the pictures, dear guest. The day goes from left to right, like a parade.', 'You may walk around the numbers. In the old days we danced around them.');
    return;
  }
  done.push(hour);
  s.sfx(['chime_1', 'chime_2', 'chime_3', 'chime_4'][done.length - 1]);
  if (done.length < 4) return;
  await s.wait(700);
  s.look({ x: 448, y: 150 });
  await s.wait(500);
  s.sfx('gate');
  s.state('Gate', 'Open');
  s.set('gate_3');
  await s.wait(800);
  await s.say('tock', 'Dawn, noon, dusk and the moon! A whole day, and it only took you a minute!');
  s.look(null);
};
