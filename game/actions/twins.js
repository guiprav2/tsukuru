export default async event => {
  let s = event.detail;
  if (s.flags.twins_done) return s.say('zib', "No hard feelings! You're no fun to rob. You look at people.");
  if (!s.flags.saw_twins) {
    s.set('saw_twins');
    await s.say('zib', 'Behold! The Tumbling Duo! I am Zib, the handsome one!');
    await s.say('zab', "We're identical, you turnip!");
    await s.say('zib', 'And yet!');
    await s.say(null, 'They tumble around you, over you, and once, somehow, through you. The crowd loves it.');
    let n = Math.min(15, s.gold);
    s.vars.stolen = n;
    s.pay(n);
    s.sfx('back');
    await s.say('kael', n ? `Wait. My purse feels lighter. ${n} coins lighter!` : 'Wait. Were they looking for my purse? There was nothing in it.');
    if (!n) return s.set('twins_done');
  }
  let pick = await s.choose('zab', "Coins? What coins? One of us is telling the truth, and it isn't me!", ['Zib has them', 'Zab has them', 'Come back later']);
  if (pick === 2 || pick < 0) return;
  // "It isn't me" who tells the truth: if so, Zab is lying, and one of them has the coins that he denies.
  if (pick === 0) return s.say('zib', "Empty pockets! See? Fluff. And a frog. That's not yours either.");
  await s.say('zab', 'Tsk. I should never have said that out loud.');
  await s.earn(s.vars.stolen + 5);
  await s.say('zib', 'Five more, for the entertainment. You should see how most people take it!');
  s.set('twins_done');
};
