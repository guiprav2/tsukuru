// Tock's entrance
export default async event => {
  let s = event.detail;
  s.set('met_tock');
  s.sfx('creak');
  await s.wait(700);
  await s.say('kael', '…Hello?');
  s.look({ x: 300, y: 420 });
  await s.wait(600);
  await s.say(null, 'Against the wall sits a life-size puppet clown. Its porcelain face is cracked. Was it looking this way before?');
  await s.walk('hero', ['up', 26]);
  s.state('Tock', 'Gone');
  await s.add({ name: 'tock', x: 120, y: 352, dir: 'right' });
  s.sfx('tada');
  await s.say('tock', 'TA-DA!');
  await s.walk('hero', ['down', 34, 2]);
  s.face('hero', 'left');
  await s.walk('tock', ['right', 150, 1.4], ['down', 180, 1.4], ['right', 100, 1.4]);
  await s.say('tock', 'Welcome, esteemed guest! You are the lucky visitor number… ERROR! ERROR!', "Oh dear, the counter's broken. Let's start fresh! Welcome, visitor number ONE!");
  await s.say('kael', "You… can talk.");
  await s.say('tock', 'And sing! And juggle! And, on Thursdays, fall down the stairs!', 'I am TOCK! Your guide, your jester, your… your… what was the third thing?', "Never mind! The gate wants three weights on three plates. Weights, you see, are heavy. That's my professional advice.");
  await s.say('kael', 'Is he going to follow me around?');
  await s.say('tock', 'He IS!');
  s.leave('tock');
  s.look(null);
  await s.join('tock');
};
