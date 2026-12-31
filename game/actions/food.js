export default async event => {
  let s = event.detail;
  if (await s.choose(null, 'Warm pies! Three coins.', ['Buy one', 'No, thanks']) !== 0) return;
  if (!s.pay(3)) return s.say(null, "You haven't got three coins. How sad. They smell wonderful.");
  s.rest();
  s.vars.pies = (s.vars.pies || 0) + 1;
  await s.say(null, s.vars.pies < 4 ? 'Pumpkin and honey. You feel ready for anything.' : 'You feel ready for a long nap.');
};
