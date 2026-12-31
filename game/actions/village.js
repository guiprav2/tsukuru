export default async event => {
  let s = event.detail;
  if (s.flags.clock_fixed && !s.flags.told_festival) {
    s.set('told_festival');
    await s.say(null, 'The tower bell rings out over the roofs. All over the village, doors are open, and people are hanging up lanterns.');
    return;
  }
  if (s.flags.first_day) return;
  s.set('first_day');
  await s.say('grandma', 'Kael! Up at last. The whole morning is gone!');
  s.face('hero', 'left');
  await s.say('kael', "There isn't much to do with a morning here, Grandma.");
  await s.say('grandma', "Then say hello to people. The innkeeper loves to gossip, and the elder was asking for you.");
  s.toast('WASD walks, K talks and acts, J looks around, I opens the menu');
};
