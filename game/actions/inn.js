let gossip = [
  ["They say the clock tower stopped on the very night your folks found you, dear. But they say a lot of things.", "I say most of them."],
  ['The festival brings a caravan every year. Last year a man sold my cousin a bottle of fog.'],
  ["Between us? The elder keeps an old amulet by the shrine. He's been waiting for somebody to give it to."],
];
let late = [
  ['A performer named Siona travels with the caravan. They say she can be in two places at once!', "I can't even manage one."],
  ["You didn't hear it from me, but something's been following the caravans on the forest road. Quiet things. Tall."],
];

export default async event => {
  let s = event.detail;
  let who = 'innkeeper', pick = 0;
  await s.say(who, 'Welcome, welcome! For you, dear, everything is free. Always has been.');
  while (true) {
    pick = await s.choose(who, 'What will it be?', ['Rest', 'Gossip', 'Nothing, thanks'], { start: Math.max(0, pick) });
    if (pick === 0) {
      await s.fade(true, 600);
      s.sfx('heal');
      s.rest();
      await s.wait(900);
      await s.fade(false, 600);
      await s.say(who, 'You look as fresh as my bread!');
    } else if (pick === 1) {
      let list = s.flags.clock_fixed ? late : gossip, n = s.vars.gossip || 0;
      s.vars.gossip = n + 1;
      await s.say(who, ...list[n % list.length]);
    } else return s.say(who, 'Mind the step!');
  }
};
