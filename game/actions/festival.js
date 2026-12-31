export default async event => {
  let s = event.detail;
  if (s.flags.festival_begun) return;
  s.set('festival_begun');
  await s.say(null, 'The Festival of Harvest! Lanterns, pies, music, and more strangers than Kael has seen in his whole life.');
  await s.say('grandma', 'Go on, dear! There are traders, acrobats, a fortune teller, and the show on the big stage tonight.');
  if (s.gold < 60) {
    await s.say('grandpa', "And here. A man can't go to a festival with empty pockets.");
    await s.earn(30);
  }
};
