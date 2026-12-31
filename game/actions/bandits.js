export default async event => {
  let s = event.detail;
  s.set('bandits_gone');
  s.look({ x: 560, y: 330 });
  await s.say('bandit', "Stop right there! This is a robbery. Coins, jewels, and… why's he carrying a clock?");
  await s.say('siona', 'Let me guess. You two put the tree across the road.');
  await s.say('bandit', "Took us all day! So it's coins or trouble.");
  let pick = await s.choose('kael', 'Two of them, and they look tired.', ['Pay 15 coins', 'Raise the clock hand', 'Let Siona handle it']);
  if (pick === 0 && s.pay(15)) await s.say('bandit', 'Huh. Nobody ever just PAYS. Er… good evening, then.');
  else if (pick === 2) {
    s.sfx('magic');
    await s.say('siona', 'Tell me, gentlemen: how many of us are there?');
    let at = s.hero;
    for (let i = 0; i < 4; i++) await s.add({ name: 'copy_' + i, like: 'siona', x: at.x - 50 - (i % 2) * 50, y: at.y - 40 + i * 28, dir: 'right', alpha: 0.75 });
    await s.wait(800);
    await s.say('bandit', 'Six. No, seven. That one just WAVED at me. I quit!');
    for (let i = 0; i < 4; i++) s.leave('copy_' + i);
  } else {
    if (pick === 0) await s.say('kael', "We don't have fifteen coins.");
    s.sfx('clash');
    await s.say(null, 'You bring the clock hand down on a rock. It rings, deep and long, like the hour being struck. Far off in the trees, something answers.');
    await s.say('bandit', "What was THAT? No. No, no. Keep your coins!");
  }
  await Promise.all([s.walk('bandit', ['up', 60, 2.2], ['right', 260, 2.2]), s.walk('bandit_2', ['right', 280, 2.4])]);
  await s.cast();
  await s.say('siona', "And they've left the tree. Of course they have.");
  s.look(null);
};
