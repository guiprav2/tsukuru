export default async event => {
  let s = event.detail;
  s.sfx('organ');
  await s.say(null, 'You press a key. Somewhere in the pipes, something sneezes.');
  if (!s.flags.organ) {
    s.set('organ');
    await s.say('tock', 'Our star attraction! She only knows the one song, and she has forgotten it.');
  }
};
