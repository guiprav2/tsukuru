// The RPG kit: a party with numbers, items, money and shops. Listed under `kits` in game/game.yaml, which can also say
// rpg: { gold, party: [names], items: { id: count } } for how a new game starts.
// Data: game/items.yaml, game/shops.yaml, game/party.yaml and game/goals.yaml.
// play.rpg is all of it, so it's saved with the game
export function newPlay(play, { rpg: start = {} }) {
  play.rpg = { gold: start.gold || 0, items: { ...start.items }, party: [...(start.party || [])], hurt: {}, spent: {}, worn: {} };
}

export let items = engine => engine.table('items');

// Someone's numbers now, with what they wear
export async function stats(engine, who) {
  let about = (await engine.table('party'))[who], all = await items(engine), { rpg } = engine.play;
  let out = { hp: about.hp, mp: about.mp, atk: about.atk, def: about.def };
  for (let id of Object.values(rpg.worn[who] || {})) for (let k of Object.keys(out)) out[k] += all[id]?.[k] || 0;
  return { ...about, ...out, now: { hp: Math.max(1, out.hp - (rpg.hurt[who] || 0)), mp: Math.max(0, out.mp - (rpg.spent[who] || 0)) } };
}

// Adds to scripts (core/script.js):
//   await s.give(item, count = 1, { quiet, font })   s.take(item, count = 1)   s.has(item)
//   s.gold                    how much there is. await s.earn(n, { quiet, font }), and s.pay(n), which is false without enough
//   await s.shop(name, { font })   opens a shop from game/shops.yaml, which can have a font too
//   s.rest()                  the party is as good as new.   s.recruit(who), s.dismiss(who)
export function script(s) {
  let rpg = () => s.engine.play.rpg;
  Object.defineProperty(s, 'gold', { get: () => rpg().gold });
  Object.assign(s, {
    has: id => (rpg().items[id] || 0) > 0,
    give: async (id, count = 1, { quiet = false, font } = {}) => {
      let item = (await items(s.engine))[id];
      if (!item) throw new Error(`There's no item "${id}" in game/items.yaml`);
      rpg().items[id] = (rpg().items[id] || 0) + count;
      s.sfx('item');
      if (!quiet) await s.say(null, `Got ${count > 1 ? `${count} × ` : ''}${item.name}!${item.about ? `\n${item.about}` : ''}`, { font });
    },
    take: (id, count = 1) => {
      let { items } = rpg();
      if (!((items[id] || 0) >= count)) return false;
      if (!(items[id] -= count)) delete items[id];
      return true;
    },
    earn: async (n, { quiet = false, font } = {}) => {
      rpg().gold += n;
      s.sfx('coin');
      if (!quiet) await s.say(null, `Got ${n} coins.`, { font });
    },
    pay: n => rpg().gold >= n && ((rpg().gold -= n), s.sfx('coin'), true),
    shop: (name, { font } = {}) => s.engine.run('kits/rpg/tsu_shop.js', { shop: name, font }),
    rest: () => { rpg().hurt = {}; rpg().spent = {}; },
    recruit: who => { if (!rpg().party.includes(who)) rpg().party.push(who); },
    dismiss: who => { rpg().party = rpg().party.filter(x => x !== who); },
  });
}
