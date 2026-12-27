// A game's title, from a YAML file:
//   background: media/title/background.png    # or a video, which loops
//   logo: media/title/logo.png                # or title: some text
//   music: title                              # a name from the audio file
//   footer: text at the bottom
//   font: Pirata One                          # for all of it, and titleFont for the title alone
//   menu:                                     # each has a label, and one of:
//     - { label: New Game, launch: core/tsu_room.js, props: { room: meadow } }    # starts playing, from nothing
//     - { label: Continue, module: core/tsu_load_game.js, when: saves }           # pushes a module over the title
//     - { label: Options, menu: [...] }                                           # a submenu
//     - { label: Music, slider: music, min: 0, max: 1, step: 0.1 }                # a setting that left and right change
//     - { label: Mode, switch: mode, options: [Easy, Medium, Hard] }              # one with names
//     - { label: Credits, action: game/actions/credits.js }                       # calls what that exports
//     - { label: Other Game, game: game/other.yaml }                               # restarts the engine on that config
//   A menu's item can have a font too. `when: saves` greys an item out until there's a saved game.
// `when: games` leaves it out unless there are several games (game/games.yaml).
import Module from './module.js';
import Menu from './menu.js';
import { load } from '../helpers/data.js';
import { listSaves } from '../helpers/saves.js';

export default class Title extends Module {
  path_ = []; // the menus that are open, outermost first: { items, label, at }
  menu = new Menu(this.engine, () => this.items);

  async enter() {
    this.data = await load(this.props.file);
    this.root = renderComponent('TsuTitle', { module: this });
    await this.start();
    return this.root;
  }

  resume() { return this.start(); }

  async start() {
    this.saves = (await listSaves(this.engine.id).catch(() => [])).filter(Boolean).length;
    this.several = [].concat(await this.engine.games()).length > 1;
    this.path_ = [];
    this.items = this.list(this.data.menu);
    this.menu.start(this.saves ? this.items.findIndex(x => x.when === 'saves') : 0);
    this.engine.music(this.data.music);
    d.update();
  }

  list(items) {
    return items.filter(x => x.when !== 'games' || this.several).map(x => ({ ...x, off: x.when === 'saves' && !this.saves }));
  }

  get video() { return /\.(mp4|webm|ogv)$/i.test(this.data.background || ''); }
  get heading() { return this.path_.at(-1)?.label || ''; }

  value(item) {
    let { settings } = this.engine.state;
    if (item.slider) return settings[item.slider] ?? item.value ?? item.max ?? 1;
    if (item.switch) return settings[item.switch] ?? item.value ?? item.options[0];
  }

  // How full a slider is, as text for its bar
  dots(item) {
    let { min = 0, max = 1 } = item, full = Math.round(((this.value(item) - min) / (max - min)) * 10);
    return '■'.repeat(full) + '□'.repeat(10 - full);
  }

  change(item, by) {
    if (item.slider) {
      let { min = 0, max = 1, step = (max - min) / 10 } = item, to = +(this.value(item) + by * step).toFixed(6);
      this.engine.set(item.slider, Math.min(max, Math.max(min, to)));
    } else if (item.switch) {
      let n = item.options.length;
      this.engine.set(item.switch, item.options[(item.options.indexOf(this.value(item)) + by + n) % n]);
    } else return;
    this.engine.sfx('cursor');
  }

  press(button, { repeat }) {
    if (button === 'up') this.menu.move(-1);
    if (button === 'down') this.menu.move(1);
    if (button === 'left') this.change(this.menu.item, -1);
    if (button === 'right') this.change(this.menu.item, 1);
    if (button === 'k' && !repeat) this.pick();
    if (button === 'l' && !repeat) this.back();
  }

  back() {
    let last = this.path_.pop();
    if (!last) return;
    this.items = last.items;
    this.menu.start(last.at);
    this.engine.sfx('back');
  }

  point(i) { this.menu.hover(i); }

  async pick(i = this.menu.at) {
    let item = this.items[i], { engine } = this;
    if (!item || item.off) return engine.sfx('back');
    this.menu.at = i;
    if (item.slider || item.switch) return this.change(item, 1);
    engine.sfx('select');
    if (item.menu) {
      this.path_.push({ items: this.items, label: item.label, at: i });
      this.items = this.list(item.menu);
      this.menu.start();
      return;
    }
    try {
      if (item.game) await engine.actions.start(engine._home, item.game);
      else if (item.launch) await engine.launch(item.launch, item.props);
      else if (item.module) await engine.push(item.module, { font: this.font, ...item.props });
      else if (item.action) await (await engine.action(item.action))({ engine, module: this, params: item.params || {} });
      else this.back();
    } catch (err) {
      engine._fail(err);
    }
  }
}
