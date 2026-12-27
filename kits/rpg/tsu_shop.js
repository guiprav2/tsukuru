// A shop, over the module below. Props: { shop, font }. shop is a name in game/shops.yaml: { title, hello, font, items: [{ id, price, stock }] }.
// stock is how many there are in all, and 0 shows it as sold out. What's been bought is kept in play.rpg.sold.
import Module from '../../core/module.js';
import Menu from '../../core/menu.js';
import { items } from './index.js';

export default class Shop extends Module {
  menu = new Menu(this.engine, () => this.wares);
  message = '';

  async enter() {
    this.data = (await this.engine.table('shops'))[this.props.shop];
    this.all = await items(this.engine);
    this.message = this.data.hello || '';
    this.wares = this.data.items.map(x => ({ ...x, ...this.all[x.id], price: x.price ?? this.all[x.id].price }));
    this.count();
    this.menu.start();
    return this.engine.over(renderComponent('RpgShop', { module: this }));
  }

  get rpg() { return this.engine.play.rpg; }
  get gold() { return this.rpg.gold; }

  count() {
    let sold = ((this.rpg.sold ||= {})[this.props.shop] ||= {});
    for (let x of this.wares) {
      x.left = x.stock === undefined ? Infinity : x.stock - (sold[x.id] || 0);
      x.label = x.left > 0 ? `${x.price}` : 'Sold out';
      x.dim = x.left <= 0 || x.price > this.gold;
      x.owned = this.rpg.items[x.id] || 0;
    }
  }

  press(button, { repeat }) {
    if (button === 'up') this.menu.move(-1);
    if (button === 'down') this.menu.move(1);
    if (repeat) return;
    if (button === 'k') this.pick();
    if (button === 'l') this.engine.sfx('back'), this.engine.pop();
  }

  point(i) { this.menu.hover(i); }

  pick(i = this.menu.at) {
    let x = this.wares[i];
    this.menu.at = i;
    if (x.left <= 0) return this.tell('Out of stock, sorry!', 'back');
    if (x.price > this.gold) return this.tell("You can't afford that.", 'back');
    this.rpg.gold -= x.price;
    this.rpg.items[x.id] = (this.rpg.items[x.id] || 0) + 1;
    this.rpg.sold[this.props.shop][x.id] = (this.rpg.sold[this.props.shop][x.id] || 0) + 1;
    this.count();
    this.tell(`Bought: ${x.name}`, 'coin');
  }

  tell(text, sfx) {
    this.message = text;
    this.engine.sfx(sfx);
  }
}
