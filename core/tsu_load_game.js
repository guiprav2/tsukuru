// The list of saved games, to go on with one. core/tsu_save_game.js is the same list, to save in.
import Module from './module.js';
import Menu from './menu.js';
import { listSaves, writeSave } from '../helpers/saves.js';

let clock = s => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;

export default class LoadGame extends Module {
  heading = 'Load Game';
  saving = false;
  slots = [];
  asking = false; // whether to write over the save that's there
  message = '';
  menu = new Menu(this.engine, () => this.slots);

  async enter() {
    await this.read();
    this.menu.start(this.saving ? this.engine.play.slot : this.slots.findIndex(x => x.latest));
    return this.engine.over((this.el = renderComponent('TsuSaves', { module: this })));
  }

  async read() {
    let saves = await listSaves(this.engine.id), newest = Math.max(...saves.map(x => x?.when || 0));
    this.slots = saves.map((x, i) => ({
      number: i + 1, save: x, off: !x && !this.saving, latest: !!x && x.when === newest,
      about: x ? x.about : 'Empty', time: x ? clock(x.play.seconds || 0) : '', date: x ? new Date(x.when).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '',
    }));
  }

  press(button, { repeat }) {
    if (this.busy) return;
    if (button === 'up') this.asking = false, this.menu.move(-1);
    if (button === 'down') this.asking = false, this.menu.move(1);
    if (repeat) return;
    if (button === 'k') this.pick();
    if (button === 'l') this.back();
  }

  back() {
    this.engine.sfx('back');
    if (this.asking) return (this.asking = false);
    this.engine.pop();
  }

  point(i) { this.menu.hover(i); }

  async pick(i = this.menu.at) {
    let slot = this.slots[i], { engine } = this;
    if (!slot || slot.off || this.busy) return;
    if (this.menu.at !== i) this.asking = false;
    this.menu.at = i;
    if (this.saving && slot.save && !this.asking && engine.play.slot !== i) {
      engine.sfx('cursor');
      return (this.asking = true);
    }
    this.busy = true;
    try {
      if (this.saving) {
        engine.play.slot = i;
        let snapshot = engine.snapshot();
        await writeSave(engine.id, i, { ...snapshot, about: snapshot.at.about || '' });
        engine.sfx('save');
        this.asking = false;
        await this.read();
        this.message = 'Saved';
        this.setTimeout(() => { this.message = ''; d.update(); }, 1500);
      } else {
        engine.sfx('select');
        let { play, at } = slot.save;
        await engine.launch(at.module, at.props, { play: structuredClone(play), from: this });
      }
    } catch (err) {
      console.error(err);
      this.message = this.saving ? "That couldn't be saved" : "That couldn't be loaded";
    } finally {
      this.busy = false;
      d.update();
    }
  }
}
