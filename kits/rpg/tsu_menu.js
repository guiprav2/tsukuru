// The menu that I opens: the party, items, the current goal, saving, and leaving for the title. In the config, it's
// `menu: kits/rpg/tsu_menu.js`, or `menu: { module: kits/rpg/tsu_menu.js, font: Pirata One }`, which is for what it opens too.
import Module from '../../core/module.js';
import Menu from '../../core/menu.js';
import { items, stats } from './index.js';
import { holds } from '../../helpers/room-extras.js';

export default class RpgMenu extends Module {
  at = 'main'; // or 'items'
  message = '';
  main = [{ id: 'items', label: 'Items' }, { id: 'save', label: 'Save' }, { id: 'load', label: 'Load' }, { id: 'title', label: 'Quit to title' }];
  bag = [];
  party = [];
  menu = new Menu(this.engine, () => this.main);
  bagMenu = new Menu(this.engine, () => this.bag);

  async enter() {
    await this.read();
    let goals = [].concat(await this.engine.table('goals'));
    this.goal = goals.find(g => holds(g.when, this.engine.play.flags))?.text || '';
    return this.engine.over(renderComponent('RpgMenu', { module: this }));
  }

  get rpg() { return this.engine.play.rpg; }
  get list() { return this.at === 'items' ? this.bagMenu : this.menu; }
  get about() { return this.message || (this.at === 'items' ? this.bagMenu.item?.about || 'Nothing in the bag.' : this.goal); }

  async read() {
    let all = await items(this.engine), cast = await this.engine.table('characters'), worn = Object.values(this.rpg.worn).flatMap(x => Object.values(x));
    this.bag = Object.entries(this.rpg.items).map(([id, count]) => ({ id, ...all[id], count, mark: worn.includes(id) ? 'E' : '' }));
    this.party = await Promise.all(this.rpg.party.map(async who => ({ who, ...cast[who], ...(await stats(this.engine, who)) })));
  }

  press(button, { repeat }) {
    if (button === 'up' || button === 'down') this.message = '', this.list.move(button === 'up' ? -1 : 1);
    if (repeat || this.busy) return;
    if (button === 'k') this.at === 'items' ? this.use() : this.pick();
    if (button === 'l' || button === 'i') this.back();
  }

  point(i) { this.at = 'main'; this.menu.hover(i); }
  pointItem(i) { this.at = 'items'; this.message = ''; this.bagMenu.hover(i); }

  back() {
    this.engine.sfx('back');
    this.message = '';
    if (this.at === 'items') this.at = 'main';
    else this.engine.pop();
  }

  async pick(i = this.menu.at) {
    let { id } = this.main[i], { engine, font } = this;
    this.at = 'main';
    this.menu.at = i;
    engine.sfx('select');
    if (id === 'items') {
      this.at = 'items';
      this.bagMenu.start();
    }
    if (id === 'save') engine.push('core/tsu_save_game.js', { font });
    if (id === 'load') engine.push('core/tsu_load_game.js', { font });
    if (id === 'title') {
      let sure = await engine.run('core/tsu_dialog.js', { lines: [{ text: 'Leave for the title? What isn\'t saved will be lost.' }], choices: ['Stay', 'Leave'], font, cancel: 0 });
      if (sure === 1) await engine.leaveGame();
    }
  }

  // Wears, takes off or uses an item, on whoever needs it the most.
  async use(i = this.bagMenu.at) {
    let x = this.bag[i], { rpg } = this, [first] = this.party;
    if (!x) return this.back();
    this.at = 'items';
    this.bagMenu.at = i;
    this.busy = true;
    try {
      if (x.slot) {
        let who = this.party.find(p => rpg.worn[p.who]?.[x.slot] === x.id)?.who;
        if (who) delete rpg.worn[who][x.slot];
        else (rpg.worn[first.who] ||= {})[x.slot] = x.id;
        this.message = who ? `${first.name} takes it off.` : `${first.name} puts it on.`;
        this.engine.sfx('select');
      } else if (x.heals || x.restores) {
        let kind = x.heals ? 'hurt' : 'spent', needs = this.party.toSorted((a, b) => (rpg[kind][b.who] || 0) - (rpg[kind][a.who] || 0))[0];
        if (!rpg[kind][needs.who]) {
          this.message = 'Nobody needs that now.';
          return this.engine.sfx('back');
        }
        rpg[kind][needs.who] = Math.max(0, rpg[kind][needs.who] - (x.heals || x.restores));
        if (!(rpg.items[x.id] -= 1)) delete rpg.items[x.id];
        this.message = `${needs.name} feels better.`;
        this.engine.sfx('heal');
      } else {
        this.message = `${x.about || x.name} It can't be used here.`;
        return this.engine.sfx('back');
      }
      await this.read();
      this.bagMenu.start(Math.min(i, this.bag.length - 1));
    } finally {
      this.busy = false;
      d.update();
    }
  }
}
