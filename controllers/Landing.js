// The landing page's videos: each one loads when it comes near the viewport, plays while it's seen, and stands still otherwise.
import { isMobile } from '../helpers/device.js';

let NEAR = '300px 0px', TRIES = 4;
let url = path => window.wfProjectUrl ? window.wfProjectUrl(path.replace(/^(\.\.\/)+/, '')) : path;

export default class Landing {
  state = { mobile: isMobile() }; // hides what opens the editor
  _videos = new Map(); // element: { near, seen, loaded, tries, timer }

  actions = {
    watch: el => {
      if (this._videos.has(el)) return;
      // As attributes, neither works on elements that scripts make: browsers would refuse to play it, and the picture's path would be wrong in previews
      el.muted = true;
      let poster = el.getAttribute('poster'), last = el.querySelector('source:last-of-type');
      if (poster?.startsWith('../')) el.setAttribute('poster', url(poster));
      this._videos.set(el, { near: false, seen: false, loaded: false, tries: 0, timer: 0 });
      last?.addEventListener('error', () => this._again(el));
      el.addEventListener('error', () => this._again(el));
      this._near ??= new IntersectionObserver(list => this._moved(list, 'near'), { rootMargin: NEAR });
      this._seen ??= new IntersectionObserver(list => this._moved(list, 'seen'), { threshold: 0.05 });
      this._near.observe(el), this._seen.observe(el);
    },
    forget: el => {
      let v = this._videos.get(el);
      if (!v) return;
      clearTimeout(v.timer), this._near.unobserve(el), this._seen.unobserve(el), this._videos.delete(el), el.pause();
    },
  };

  _moved(list, key) {
    for (let { target, isIntersecting } of list) {
      let v = this._videos.get(target);
      if (v) v[key] = isIntersecting, this._update(target, v);
    }
  }

  _update(el, v) {
    if ((v.near || v.seen) && !v.loaded && !v.timer) v.loaded = true, el.preload = 'auto', el.load();
    if (v.seen && v.loaded) el.play()?.catch(() => {}); // refused, or paused again before it began
    else if (!el.paused) el.pause();
  }

  // Tries a video again that didn't load, a bit later each time
  _again(el) {
    let v = this._videos.get(el);
    if (!v || v.timer || v.tries >= TRIES) return;
    v.loaded = false;
    v.timer = setTimeout(() => { v.timer = 0, this._update(el, v); }, 1000 * 2 ** v.tries++);
  }
}
