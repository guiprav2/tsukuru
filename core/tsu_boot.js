// The brands and credits before a game's title, from a YAML file:
//   slides:
//     - text: Click to start      # or image: or video:, a path. A video plays once
//     - image: media/boot/logo.png
//       seconds: 3                # how long it stays. Videos stay until they end
//       skip: true                # whether K skips it
//       fade: 0.6                 # seconds
//       font: Pirata One          # of its text. font next to slides is for all of them
//       background: "#000"
//       sounds: [{ at: 0.5, sfx: chime }, { at: 1, music: title }]    # names from the audio file
//   then: { module: core/tsu_title.js, file: game/title.yaml }        # pushed at the end, with this as its props
// The first slide always waits for a click, a key or a button, as browsers allow no sound before that.
import Module from './module.js';
import { load } from '../helpers/data.js';

export default class Boot extends Module {
  slide = null;
  shown = false; // faded in
  waiting = false;

  async enter() {
    this.data = await load(this.props.file);
    this.root = renderComponent('TsuBoot', { module: this });
    this.setTimeout(() => this.play()); // once the page root is there
    return this.root;
  }

  reset() { this.setTimeout(() => this.play()); }
  resume() { this.play(); } // the title was closed

  async play() {
    for (let [i, slide] of (this.data.slides || []).entries()) await this.show(slide, !i);
    this.slide = null;
    d.update();
    let { module, ...props } = this.data.then;
    this.engine.push(module, props).catch(this.engine._fail);
  }

  async show(slide, first) {
    let fade = (slide.fade ?? 0.6) * 1000;
    this.slide = null;
    d.updateSync();
    this.slide = slide;
    this.waiting = first;
    this.shown = false;
    d.updateSync();
    let el = this.root.querySelector('[data-slide]');
    el.style.transitionDuration = fade + 'ms';
    el.style.backgroundColor = slide.background || '';
    for (let { at = 0, sfx, music } of slide.sounds || []) {
      this.setTimeout(() => { if (this.slide === slide) sfx ? this.engine.sfx(sfx) : this.engine.music(music); }, at * 1000);
    }
    await this.wait(40); // for the transition to have a start
    let video = el.querySelector('video');
    video?.play().catch(console.error);
    this.shown = true;
    d.update();
    let next = new Promise(resolve => (this.next = resolve));
    if (!first) {
      if (video) {
        video.onended = video.onerror = () => this.next();
      } else this.setTimeout(this.next, fade + (slide.seconds ?? 3) * 1000);
    }
    await next;
    this.waiting = false;
    this.shown = false;
    d.update();
    await this.wait(fade);
  }

  anyPress() {
    if (this.waiting && this.shown) this.next();
  }

  press(button, { repeat }) {
    if (button === 'k' && !repeat && !this.waiting && this.slide?.skip && this.shown) this.next();
  }
}
