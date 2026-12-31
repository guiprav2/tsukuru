export default async event => {
  let s = event.detail;
  if (!s.flags.siona_joined) {
    await s.say('siona', 'You would leave without me? Rude. Come and talk first.');
    return s.walk('hero', ['left', 40]);
  }
  await s.go('bandit_ambush', { at: [40, 492], dir: 'right' });
};
