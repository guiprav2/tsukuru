// The loading screen: a character walks along while everything the game uses is loaded (helpers/preload.js), and then
// `then` takes its place. The engine shows it first, with what's under `loading` in the project's config:
//   loading: { character: kael, lines: [Winding the clocks…, Counting the pies…], font: Pirata One }
import Module from './module.js';
import { preload } from '../helpers/preload.js';
import { loadCharacter, showCharacter } from '../helpers/characters.js';

let LINE = 1500, LEAST = 1600; // ms a line stays, and the whole screen at least

export default class Loading extends Module {
  part = 0; // how far along it is, from 0 to 1. Never goes back when more is found
  line = '';

  async enter() {
    let { character, lines = [] } = this.props, about = character && (await this.engine.table('characters'))[character];
    this.root = renderComponent('TsuLoading', { module: this });
    if (about) showCharacter(this.root.querySelector('[data-walker]'), await loadCharacter(about.sheet), { height: 88, dir: 'right' }, true);
    let at = Math.floor(Math.random() * lines.length), next = () => { this.line = lines[at++ % lines.length] || ''; d.update(); };
    next();
    this.setInterval(next, LINE);
    this.setTimeout(() => this.work());
    return this.root;
  }

  get percent() { return Math.floor(this.part * 100); }

  async work() {
    let least = this.wait(LEAST);
    try {
      await preload(this.engine.configPath, (done, total) => {
        this.part = Math.max(this.part, done / total * Math.min(1, done / 40)); // at first, most isn't known yet
        this.show();
      });
      this.part = 1;
      this.show();
      await least;
      await this.wait(250);
      let { module, ...props } = this.props.then;
      await this.engine.replace(module, props, this);
    } catch (err) {
      this.engine._fail(err);
    }
  }

  show() {
    for (let el of this.root.querySelectorAll('[data-bar]')) el.style.width = this.part * 100 + '%';
    this.root.querySelector('[data-place]').style.left = this.part * 100 + '%';
    d.update();
  }
}
