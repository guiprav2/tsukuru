export default async event => {
  let s = event.detail;
  let who = 'brenvel';
  if (!s.flags.saw_brenvel) await s.say(who, 'Ah, young man! You have the eyes of a buyer! Brenvel the Silver-Tongued, at your service, and at your purse.', "This pendant? Why, it's blessed by the gods themselves! Or at least, by a rather convincing priest.");
  else await s.say(who, 'Back again! I knew it. I told the pendant so.');
  s.set('saw_brenvel');
  await s.shop('brenvel');
  await s.say(who, 'A pleasure! No refunds, no returns, no questions!');
};
