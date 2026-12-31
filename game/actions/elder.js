export default async event => {
  let s = event.detail;
  let who = 'elder';
  if (s.flags.clock_fixed) return s.say(who, 'I heard the bell, Kael. I had hoped not to hear it again in my lifetime.', 'Go to the festival. Laugh. There will be time for old stories later. I hope.');
  if (s.flags.sword) return s.say(who, 'That is no sword. That is the hour hand.', '…Whatever you do now, finish it.');
  if (!s.flags.blessing) {
    await s.say(who, 'Ah, Kael. Come closer. You have the look of someone about to do something foolish.', 'I was young too, some four or five hundred festivals ago. Hold still.');
    s.sfx('magic');
    s.effect('blessing', { kind: 'glow', x: s.hero.x - 90, y: s.hero.y - 130, w: 180, h: 180, color: '#7dd3fc', strength: 0.8 });
    await s.wait(1400);
    s.effect('blessing', null);
    s.set('blessing');
    await s.say(null, 'The Blessing of the Spirits settles on you like a warm coat.');
  }
  if (!s.has('old_amulet')) return s.say(who, 'There is an old amulet on the stand there. Take it. It has waited long enough.');
  await s.say(who, "I don't know what the amulet does. It has never told me. Perhaps it will tell you.");
};
