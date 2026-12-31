let words = {
  weapons: ["The festival caravans cleaned me out. I've got oil, though! Oil for a sword you haven't got. Ha!", 'Come back with something to sharpen.'],
  armor: ['Welcome. Stand straight, please. Hm. Yes. I have your size, whether you like it or not.', 'Do come back when something bites you.'],
};

export default async event => {
  let s = event.detail;
  let { shop, who } = s.params, [hello, bye] = words[shop];
  if (shop === 'weapons' && s.has('clock_sword')) hello = "Is that… a clock's hand? I've sold worse swords. Not many. I've got oil for it, at least.";
  await s.say(who, hello);
  await s.shop(shop);
  await s.say(who, bye);
};
