export default async event => {
  let s = event.detail;
  let looked = ['wreck_chest', 'wreck_satchel', 'wreck_barrel'].filter(x => s.flags[x]).length;
  if (looked < 3 && await s.choose('siona', "There may be more in the wreck. Are you ready to go?", ["Let's go", 'Let me look around']) !== 0) return;
  await s.say('kael', 'What were those things?');
  await s.say('siona', 'Phantoms. They have been behind my caravan for a month. I thought it was me they wanted.', 'But tonight they looked at you.');
  await s.say('kael', 'My grandfather said the same.');
  await s.say('siona', 'Then we had better be somewhere else by morning. There is a village past this forest, with warding stones. I can do small miracles, and you can hit things with a clock. We will be fine.');
  s.set('siona_joined');
  s.recruit('siona');
  s.sfx('tada');
  await s.join('siona');
  await s.say(null, 'Siona joined you!');
};
