// The page's end of bin/bridge.mjs, which lets a program on this computer work on the page. Only local pages look for
// it, so a deployed site never touches its visitors' computers.
let source = null, timer = null, run = null, queue = Promise.resolve();

let chosen = () => new URLSearchParams(location.search).get('bridgePort');
let url = path => `http://127.0.0.1:${chosen() || 8830}${path}`;
let isLocal = () => ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.localhost');
// Pages in automated tests don't take over from the user's, unless they're given a bridge of their own.
let wanted = () => isLocal() && (!navigator.webdriver || chosen());

// Text, so that the browser needn't ask for permission first.
let reply = msg => fetch(url('/reply'), { method: 'POST', body: JSON.stringify(msg) }).catch(() => {});

// handler(op, args) runs an operation. They run one at a time.
export function startBridge(handler) {
  stopBridge();
  run = handler;
  if (wanted()) connect();
}

export function stopBridge() {
  run = null;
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
  let handler = run, there = false;
  try { there = (await fetch(url('/health?' + Date.now()))).ok; } catch { /* not running */ }
  if (run !== handler || source) return; // stopped or restarted meanwhile
  if (!there) return retry();
  source = new EventSource(url('/page?' + Date.now()));
  source.onerror = () => retry(200); // often only a pause (see GAP in bin/bridge.mjs)
  source.onmessage = ev => {
    let { id, op, args } = JSON.parse(ev.data);
    queue = queue.then(async () => {
      if (!run) return reply({ id, ok: false, error: 'The page closed.' });
      try {
        await reply({ id, ok: true, result: (await run(op, args || {})) ?? null });
      } catch (err) {
        await reply({ id, ok: false, error: err.message || String(err) });
      }
    });
  };
}
