// The page's end of bin/bridge.mjs, which lets a program on this computer work on the page. Only local pages look for
// it, so a deployed site never touches its visitors' computers.
let source = null, timer = null, run = null, runs = [], queue = Promise.resolve();

let chosen = () => new URLSearchParams(location.search).get('bridgePort');
// Which Tsukuru this is, as several can be connected: a UUID, which stays through a reload. It's in the tab's storage only while the
// page is going away, or else a duplicated tab would take the same one. load is another one each time the page loads.
let INSTANCE = 'tsukuru.instance', id = null, load = crypto.randomUUID(), since = Date.now();
function takeId() {
  try { id ||= sessionStorage.getItem(INSTANCE); sessionStorage.removeItem(INSTANCE); } catch { /* no storage here: a new one each time */ }
  return (id ||= crypto.randomUUID());
}
globalThis.addEventListener?.('pagehide', () => {
  try { if (id) sessionStorage.setItem(INSTANCE, id); } catch { /* as above */ }
  if (source) navigator.sendBeacon?.(url('/reply'), JSON.stringify({ load, bye: true }));
  clearTimeout(timer), (timer = null);
  source?.close(), (source = null);
});
// Back from the browser's cache of pages
globalThis.addEventListener?.('pageshow', ev => { if (ev.persisted) { if (id) takeId(); if (run && wanted()) retry(0); } });

// What's open here, which the bridge lists this page with. look() gives { project: { id, name } or null, file }
let look = null, told = '';
let about = () => ({ page: location.pathname.split('/').at(-1).replace(/\.html$/, '') || 'index', project: null, file: null, ...look?.() });
export function describe(fn) { look = fn; }
// Call this after any of that changes
export function tellAbout() {
  let now = JSON.stringify(about());
  if (now === told || source?.readyState !== 1) return;
  told = now;
  reply({});
}
// When the user last did something here, so that a program can tell which page they mean
let touched = 0;
for (let type of ['pointerdown', 'keydown']) globalThis.addEventListener?.(type, ev => {
  if (!ev.isTrusted || source?.readyState !== 1 || Date.now() - touched < 3000) return;
  touched = Date.now();
  reply({ touched: true });
}, { capture: true, passive: true });

let url = path => `http://127.0.0.1:${chosen() || 8830}${path}`;
let isLocal = () => ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost');
// Pages in automated tests don't take over from the user's, unless they're given a bridge of their own.
let wanted = () => isLocal() && (!navigator.webdriver || chosen());

// Text, so that the browser needn't ask for permission first.
let reply = msg => fetch(url('/reply'), { method: 'POST', body: JSON.stringify({ load, about: about(), ...msg }) }).catch(() => {});

// Browsers don't redraw pages in the background, nor in frames that don't show, but operations rely on what's on the page.
// So while one runs and no frame gets drawn, this redraws.
async function shown(fn) {
  let drawn = true, look = () => { drawn = false; requestAnimationFrame(() => (drawn = true)); };
  let draw = () => { if (document.hidden || !drawn) try { globalThis.d?.updateSync?.(); } catch (err) { console.error(err); } };
  look();
  let every = setInterval(() => { draw(); if (drawn) look(); }, 60);
  try { return await fn(); } finally { clearInterval(every), draw(); }
}

// handler(op, args) runs an operation. They run one at a time. With several, as a model's window over a room, the newest answers.
export function startBridge(handler) {
  runs = [...runs.filter(x => x !== handler), handler];
  run = handler;
  if (runs.length > 1) return; // connected already, or trying to
  if (wanted()) connect();
}

// handler: only that one, so that the one before it answers again
export function stopBridge(handler) {
  runs = handler ? runs.filter(x => x !== handler) : [];
  run = runs.at(-1) || null;
  if (run) return;
  clearTimeout(timer);
  timer = null;
  source?.close();
  source = null;
}

// Tells the bridge that something happened, if it's there.
export function emit(event, data = {}) {
  if (source?.readyState === 1) reply({ event, data });
}

function retry(wait = 4000) {
  source?.close();
  source = null;
  if (run) timer ||= setTimeout(connect, wait);
}

// Browsers only make 6 connections to a host at a time, for all tabs together, and each page keeps one open. So each has a host name of
// its own for that, or from the sixth page on no answer would get through. Where those names don't work, it's the usual address.
let plain = false;
let stream = query => (plain ? url(`/page?${query}`) : url(`/page?${query}`).replace('127.0.0.1', `${id}.localhost`));

// The addresses are new each time, so that no copy a service worker kept can answer (see bin/bridge.mjs).
async function connect() {
  timer = null;
  let there = false;
  try { there = (await fetch(url('/health?' + Date.now()))).ok; } catch { /* not running */ }
  if (!run || source) return; // stopped or connected meanwhile
  if (!there) return retry();
  takeId();
  let mine = (source = new EventSource(stream(`instance=${id}&load=${load}&since=${since}&${Date.now()}`))), opened = false;
  mine.onopen = () => { opened = true, told = ''; tellAbout(); };
  mine.onerror = () => {
    if (source !== mine) return;
    if (!opened) plain = !plain;
    retry(200); // often only a pause (see GAP in bin/bridge.mjs)
  };
  mine.onmessage = ev => {
    let { id: call, op, args, instance } = JSON.parse(ev.data);
    if (instance) return void (id = instance); // another page has the one that we said
    queue = queue.then(async () => {
      if (!run) return reply({ id: call, ok: false, error: 'The page closed.' });
      try {
        await reply({ id: call, ok: true, result: (await shown(() => run(op, args || {}))) ?? null });
      } catch (err) {
        await reply({ id: call, ok: false, error: err.message || String(err) });
      }
    });
  };
}
