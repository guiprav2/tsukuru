// Sin, the music sequencer, inside the editor: songs are files that end in .sin.json, in media/sound/ (helpers/projects.js), and open in Sin's own
// site, in an iframe. It keeps nothing itself: it says so after every change, and the editor saves. What's said is in Sin's README, "Inside another app".
import { nameOf, slug } from './projects.js';

let SITE = 'https://sin-music.netlify.app', VERSION = 1, PATIENCE = 20000, BARS = 4; // BARS: how many the note editor shows at first, one zoom level closer than usual
// Tsukuru's colors, by the names in Sin's lib/skin.js
let COLORS = { case: '091017', key: '1b2530', ink: 'f5f5f5', mute: 'a3a3a3', scr: '060a0f', scr2: '0b131c', line: '1c2732', dim: 'a3a3a3', red: 'e0492f', yel: '0071b2', blu: '38b6ff', ivory: 'f5f5f5', lift: '2b3743', bright: 'ffffff', paper: '091017', inkup: 'ffffff', flash: 'ffffff', pop: '060a0f', glow: '38b6ff', edge: '04070b', rule: '1c2732', off: '1b2530', grn: '2fae5a', deep: 'b3331c', logo: '38b6ff', grid: '1c2732', zero: '3a4856', faint: 'a3a3a3', idle: '3a4856', knob: '131c26', well: '060a0f', 'white-key': 'c9d1d9', 'white-edge': '7d8894', 'black-key': '060a0f', onyel: 'ffffff', yelup: '008ad9' };

// Where Sin is. ?sinPort=8780 in the editor's address has it come from this computer, to try changes to it
export function sinUrl(search = location.search) {
  let port = Number(new URLSearchParams(search).get('sinPort')), site = Number.isInteger(port) && port > 0 && port < 65536 ? `http://localhost:${port}` : SITE;
  return `${site}/app.html?embed&bars=${BARS}&${new URLSearchParams(COLORS)}`;
}

// The files that Render's go in, beside the song: night.ogg for all of it, and night_verse_a.ogg for a section. So songs in one folder don't take each
// other's names, and rendering again replaces what was there. files: [{ section, blob }]. Gives [[path, blob]]
export async function renderedFiles(path, files) {
  let base = path.replace(/\.sin\.json$/i, ''), used = new Set(), out = [];
  for (let { section, blob } of files) {
    if (!(blob instanceof Blob) || (await blob.slice(0, 4).text()) !== 'OggS') throw new Error("What Sin rendered isn't an OGG file");
    let name = section == null ? base : `${base}_${slug(String(section), 'section')}`, to = name;
    for (let n = 2; used.has(to); n++) to = `${name}_${n}`;
    used.add(to), out.push([`${to}.ogg`, new Blob([blob], { type: 'audio/ogg' })]);
  }
  return out;
}

// Shows a song in host, an element. text: what's in its file, or '' for a new one. change(json) and render(files) hear from Sin, and fail(message) if
// something's wrong. Gives { close() }
export function openSin(host, path, text, { change, render, fail }) {
  let url = sinUrl(), { origin } = new URL(url), song = text, timer;
  let box = Object.assign(document.createElement('div'), { className: 'Sin absolute inset-0' }), cover = Object.assign(document.createElement('div'), { className: 'Sin-cover absolute inset-0 flex flex-col items-center justify-center gap-5 p-8 bg-[#060a0f] text-center text-neutral-300' }), frame;
  let load = () => {
    frame?.remove();
    frame = Object.assign(document.createElement('iframe'), { className: 'Sin-frame absolute inset-0 size-full border-0', title: `Sin: ${nameOf(path)}`, allow: 'autoplay; microphone; midi; clipboard-write', src: url });
    cover.hidden = false, cover.style.display = '', cover.replaceChildren('Opening Sin…');
    box.prepend(frame);
    clearTimeout(timer), (timer = setTimeout(late, PATIENCE));
  };
  // It stays covered then, or one would work on a song that isn't saved
  let late = () => {
    let again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Try again', className: 'Sin-again h-10 px-6 rounded bg-[#0071b2] hover:bg-[#008ad9] text-white outline-none focus-visible:ring-2 ring-white', onclick: load });
    cover.replaceChildren(Object.assign(document.createElement('p'), { className: 'max-w-md', textContent: `Sin didn't answer. It comes from ${new URL(url).host}, so opening songs needs a connection. Your song is safe.` }), again);
  };
  let hear = ev => {
    let { data } = ev;
    if (ev.source !== frame?.contentWindow || ev.origin !== origin || data?.sin !== 1) return;
    if (data.type === 'ready') { // again too, if it was reloaded in there
      if (data.version !== VERSION) return clearTimeout(timer), fail('This Sin is another version than Tsukuru knows. Reload the page.');
      clearTimeout(timer), (cover.style.display = 'none');
      ev.source.postMessage({ sin: 1, type: 'open', name: nameOf(path).replace(/\.sin\.json$/i, ''), ...(song.trim() && { json: song }) }, origin);
    } else if (cover.style.display !== 'none') return; // nothing's open there
    else if (data.type === 'song' && typeof data.json === 'string') change((song = data.json));
    else if (data.type === 'render' && Array.isArray(data.files)) render(data.files);
    else if (data.type === 'error') cover.style.display = '', cover.replaceChildren(`Sin can't open this file: ${String(data.message).slice(0, 300)}`);
  };
  addEventListener('message', hear);
  box.append(cover), host.replaceChildren(box), load();
  return { close() { clearTimeout(timer), removeEventListener('message', hear), box.remove(); } };
}
