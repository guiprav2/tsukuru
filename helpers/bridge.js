// The page's end of bin/bridge.mjs, which lets a program on this computer work on the page. Only local pages look for
// it, so a deployed site never touches its visitors' computers.
let since = 0; // when the page started, not when it last connected
let source = null, timer = null, run = null, runs = [], queue = Promise.resolve();

let chosen = () => new URLSearchParams(location.search).get('bridgePort');
let url = path => `http://127.0.0.1:${chosen() || 8830}${path}`;
let isLocal = () => ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost');
// Pages in automated tests don't take over from the user's, unless they're given a bridge of their own.
let wanted = () => isLocal() && (!navigator.webdriver || chosen());

// Text, so that the browser needn't ask for permission first.
let reply = msg => fetch(url('/reply'), { method: 'POST', body: JSON.stringify(msg) }).catch(() => {});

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
  since = Date.now();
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

// The addresses are new each time, so that no copy a service worker kept can answer (see bin/bridge.mjs).
async function connect() {
  timer = null;
  let there = false;
  try { there = (await fetch(url('/health?' + Date.now()))).ok; } catch { /* not running */ }
  if (!run || source) return; // stopped or connected meanwhile
  if (!there) return retry();
  source = new EventSource(url(`/page?since=${since}&${Date.now()}`));
  source.onerror = () => retry(200); // often only a pause (see GAP in bin/bridge.mjs)
  source.onmessage = ev => {
    let { id, op, args } = JSON.parse(ev.data);
    queue = queue.then(async () => {
      if (!run) return reply({ id, ok: false, error: 'The page closed.' });
      try {
        await reply({ id, ok: true, result: (await shown(() => run(op, args || {}))) ?? null });
      } catch (err) {
        await reply({ id, ok: false, error: err.message || String(err) });
      }
    });
  };
}
