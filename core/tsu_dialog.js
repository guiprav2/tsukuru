// What someone says, a line at a time, over the module below. Props:
//   lines     [{ who, text, portrait, font }]. who is a key of game/characters.yaml, or any name, or nothing for the narrator
//   choices   after the last line, [text, ...]. Gives the index of the one picked
//   font      a family for all of it, choices too. Without it, each line has its own, or its character's, or the game's
//   cancel    what L gives instead, if it's allowed
// Scripts have it as say() and choose() (core/script.js).
import Module from './module.js';
import Menu from './menu.js';

let SPEED = 22; // ms a letter

export default class Dialog extends Module {
  at = -1;
  chars = 0; // how many show so far
  choices = (this.props.choices || []).map(label => ({ label }));
  menu = new Menu(this.engine, () => (this.choosing ? this.choices : []));

  async enter() {
    let cast = await this.engine.table('characters');
    this.lines = this.props.lines.map(({ who, text, portrait, font }) => {
      let known = cast[who] || {};
      portrait = portrait ?? known.portrait;
      return { name: known.name ?? who ?? '', text: String(text), portrait, font: font ?? this.props.font ?? known.font, blip: this.engine.hasSfx(known.blip) ? known.blip : 'text' };
    });
    this.next();
    return this.engine.over(renderComponent('TsuDialog', { module: this }));
  }

  get line() { return this.lines[this.at]; }
  get shown() { return this.line.text.slice(0, this.chars); }
  get rest() { return this.line.text.slice(this.chars); } // takes its place already, so that words don't jump
  get done() { return this.chars >= this.line.text.length; }
  get choosing() { return !!this.props.choices && this.at === this.lines.length - 1 && this.done; }

  next() {
    if (this.at === this.lines.length - 1) return this.engine.pop();
    this.at++;
    this.chars = 0;
    this.clearInterval(this.typing);
    this.typing = this.setInterval(() => {
      this.chars++;
      if (this.chars % 3 === 1 && /\S/.test(this.line.text[this.chars - 1] || '')) this.engine.sfx(this.line.blip);
      if (this.done) this.finish();
      d.update();
    }, SPEED);
  }

  finish() {
    this.clearInterval(this.typing);
    this.chars = this.line.text.length;
    if (this.choosing) this.menu.start(this.props.start || 0);
  }

  press(button, { repeat }) {
    if (this.choosing) {
      if (button === 'up') this.menu.move(-1);
      if (button === 'down') this.menu.move(1);
      if (button === 'k' && !repeat) this.pick(this.menu.at);
      if (button === 'l' && !repeat && this.props.cancel !== undefined) this.engine.sfx('back'), this.engine.pop(this.props.cancel);
      return;
    }
    if (!repeat && 'kl'.includes(button)) this.go();
  }

  go() {
    if (this.choosing) return;
    if (this.done) this.next();
    else this.finish();
  }

  point(i) { this.menu.hover(i); }

  pick(i) {
    this.engine.sfx('select');
    this.engine.pop(i);
  }
}
