// The fonts of games' text. A family is a name as in Google Fonts, such as "Pirata One", or Sonetto Regular, the
// project's own (controllers/fonts.js), which is what there is without one. The config's `font` is a game's default.
let OWN = /^sonetto([ _-]?regular)?$/i, NAME = /^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u;
let byDefault = null; // the running game's

export let setDefaultFont = family => { byDefault = family; };
export let isFont = x => typeof x === 'string' && NAME.test(x.trim());

// The class that sets a family, or the default one: the running game's, or none outside of games
export function fontClass(family) {
  let name = [family, byDefault].find(isFont)?.trim();
  if (!name) return '';
  return OWN.test(name) ? 'font-[Sonetto]' : `gfont-[${name.replace(/ +/g, '_')}]`;
}

let kept = new Map(); // by class, an element with an invisible letter

export function dropFonts() {
  for (let el of kept.values()) el.remove();
  kept.clear();
}

// Loads a family, so that text doesn't change its looks when it's first shown. Rejects if that can't be done.
// Browsers forget fonts that nothing on the page uses whenever a style sheet changes, so a letter stays until dropFonts.
export async function loadFont(family = 'Sonetto Regular', { wait = 8000 } = {}) {
  if (!isFont(family)) throw new Error(`"${family}" isn't the name of a font`);
  if (OWN.test(family.trim())) return document.fonts.load('16px Sonetto');
  let id = fontClass(family), name = id.slice(7, -1).replace(/_/g, ' ');
  // Webfoundry fetches a family once an element has its class.
  let probe = kept.get(id), late;
  if (!probe) {
    kept.set(id, (probe = d.el('span', { class: `${id} pointer-events-none invisible fixed left-0 top-0`, 'aria-hidden': 'true' }, 'a')));
    document.body.append(probe);
  }
  try {
    let load = async () => {
      await new Promise(done => setTimeout(done));
      let link = document.getElementById(id);
      if (link && !link.sheet) await new Promise((done, fail) => { link.addEventListener('load', done); link.addEventListener('error', fail); });
      if (!(await document.fonts.load(`16px "${name}"`)).length) throw new Error();
    };
    await Promise.race([load(), new Promise((_, fail) => (late = setTimeout(fail, wait)))]);
  } catch {
    kept.delete(id);
    probe.remove();
    throw new Error(`The font "${name}" couldn't be loaded from Google Fonts`);
  } finally {
    clearTimeout(late);
  }
}
