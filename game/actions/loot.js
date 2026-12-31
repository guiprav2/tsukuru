// Everything that can be searched once: params.what
let LOOT = {
  wreck_chest: { state: ['Chest', 'Open'], sfx: 'chest', items: ['healing_potion', 'throwing_knife'], coins: 12, empty: 'The chest is empty now.' },
  wreck_satchel: { state: ['Satchel', 'Taken'], items: ['healing_herb', 'rope'] },
  wreck_barrel: { text: 'Apples, mostly. And, wrapped in oilcloth at the bottom:', items: ['firestarter'], empty: 'Only apples. Slightly startled apples.' },
  stump: { text: 'Something is wedged between the roots of the stump.', items: ['antidote', 'mystery_scrap'], empty: 'Just a stump, and some mushrooms you had better not eat.' },
  lantern: { text: "The lantern is rusted shut, but it still sloshes.", items: ['lamp_oil'], empty: 'The lantern hangs crooked, and dark.' },
  log_satchel: { state: ['Satchel', 'Taken'], text: 'A satchel, hidden under the log by somebody who meant to come back.', items: ['lockpick'], coins: 18 },
  grass: { text: 'Something glitters in the tall grass.', coins: 9, empty: 'Grass. Tall.' },
  grass_2: { text: 'You part the grass carefully.', items: ['healing_herb'], empty: 'Nothing else but crickets.' },
};

export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  let { what } = s.params, x = LOOT[what];
  if (s.flags[what]) return s.say(null, x.empty || 'Nothing else here.');
  s.set(what);
  if (x.state) {
    s.sfx(x.sfx);
    s.state(...x.state);
    await s.wait(250);
  }
  if (x.text) await s.say(null, x.text);
  for (let id of x.items || []) await s.give(id);
  if (x.coins) await s.earn(x.coins);
};
