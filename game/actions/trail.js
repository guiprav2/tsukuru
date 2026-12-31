export default async event => {
  let s = event.detail;
  s.set('trail_found');
  s.sfx('open');
  s.state('Trail', 'Found');
  await s.say(null, 'Behind the ferns, the grass is pressed flat. A trail! It leads up to a cave.');
  await s.say('siona', 'A cave, in a forest of webs. What a charming idea.');
};
