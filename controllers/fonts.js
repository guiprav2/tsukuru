// Registers media/fonts/sonetto_regular.ttf as "Sonetto", used in pages as font-[Sonetto]
// (pages can't carry @font-face styles).
export default class Fonts {
  state = {};
  actions = {};

  constructor() {
    let base = (globalThis.rootPrefix || '/').replace(/\/$/, '');
    let face = new FontFace('Sonetto', `url("${base}/media/fonts/sonetto_regular.ttf")`);
    document.fonts.add(face);
    face.load().catch(err => console.warn('Sonetto failed to load', err));
  }
}
