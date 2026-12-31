export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  if (s.state('Tower door') !== 'Open') {
    await s.say(null, 'The door hangs ajar. Cold air comes out, and a smell of old oil.');
    if (await s.choose('kael', "Everyone says to stay away. Which is why nobody knows what's in there.", ['Push it open', 'Leave it']) !== 0) return;
    s.sfx('gate');
    s.state('Tower door', 'Open');
    await s.wait(500);
  }
  await s.walk('hero', ['up', 22]);
  s.sfx('stairs');
  await s.go('clock_tower_1', { at: [448, 636], dir: 'up' });
};
