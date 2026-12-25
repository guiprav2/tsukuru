#!/usr/bin/env node
// Connects a program on this computer (like an AI agent) to the room builder open in the browser. No dependencies.
//   POST /rpc {op, args, timeoutMs}    run an operation (op "ops" lists them all); bin/tsukuru.mjs does this
//   GET  /events?since=<ms>            what's been happening on the page
//   GET  /health                       whether it runs, and how many pages are connected
//   GET  /page, POST /reply            the page's end (helpers/bridge.js): operations go out as server-sent events
// Only local programs and local pages may use it.
import http from 'node:http';
import crypto from 'node:crypto';

let port = Number(process.env.TSUKURU_BRIDGE_PORT || 8830), MAX = 64 * 1024 * 1024;

let local = host => host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
let localUrl = url => { try { return local(new URL(url).hostname); } catch { return false; } };
// Programs send no Origin. Browsers leave it out too when a page merely loads something, like an image, but then
// say it's for another site. Never accept the Origin "null": any website can send it, from a sandboxed frame.
let fromProgram = req => !req.headers.origin && ['none', 'same-origin', undefined].includes(req.headers['sec-fetch-site']);
// Checking Host as well stops a web page from reaching us through a DNS name that points here.
let trusted = req => localUrl('http://' + req.headers.host) && (fromProgram(req) || localUrl(req.headers.origin));

let pages = [], pending = new Map(), events = [];

function emit(type, fields = {}) {
  events.push({ ts: Date.now(), ...fields, type });
  if (events.length > 2000) events.shift();
}

// Firefox ends the page's connection every minute or so when a service worker is in between, as in Webfoundry's
// preview. The page comes back within seconds, so both a new operation and one being answered wait that long.
let GAP = 6000;

async function call({ op, args = {}, timeoutMs }) {
  for (let end = Date.now() + GAP; !pages.length && Date.now() < end; ) await new Promise(resolve => setTimeout(resolve, 100));
  let page = pages.at(-1), id = crypto.randomUUID(); // the newest page answers
  if (!page) return { ok: false, error: 'No page is connected. Open pages/room-builder.html in preview; it connects within a few seconds.' };
  return new Promise(resolve => {
    let done = out => { clearTimeout(timer); pending.delete(id); resolve(out); };
    let timer = setTimeout(() => done({ ok: false, error: 'The page took too long to answer. The operation may still finish.' }), Math.min(Math.max(+timeoutMs || 30000, 1000), 180000));
    pending.set(id, { page, done });
    page.write(`data: ${JSON.stringify({ id, op, args })}\n\n`);
  });
}

async function body(req) {
  let chunks = [], size = 0;
  for await (let c of req) {
    if ((size += c.length) > MAX) throw new Error('Too big');
    chunks.push(c);
  }
  return JSON.parse(String(Buffer.concat(chunks)));
}

let server = http.createServer(async (req, res) => {
  let json = (code, obj) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
  if (!trusted(req)) return json(403, { ok: false, error: 'Forbidden' });
  // Webfoundry's service worker is in between in its preview. It keeps a copy of any response but these, and would
  // wait for the end of /page, which has none, before passing it on.
  res.setHeader('Vary', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (req.headers.origin) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'Vary'); // or the service worker can't see it
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  let url = new URL(req.url, 'http://x');
  try {
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /health': return json(200, { ok: true, pages: pages.length });
      case 'GET /events': return json(200, events.filter(e => e.ts > (+url.searchParams.get('since') || 0)));
      case 'POST /rpc': return json(200, await call(await body(req)));
      case 'POST /reply': {
        let { id, event, data, ...out } = await body(req);
        if (event) emit(event, data);
        else pending.get(id)?.done(out);
        return json(200, { ok: true });
      }
      case 'GET /page':
        res.writeHead(200, { 'Content-Type': 'text/event-stream' }).write(': hello\n\n');
        pages.push(res);
        emit('connect');
        res.on('close', () => {
          pages = pages.filter(x => x !== res);
          emit('disconnect');
          let left = [...pending.values()].filter(p => p.page === res);
          setTimeout(() => left.forEach(p => p.done({ ok: false, error: 'The page closed before answering. The operation may have finished.' })), GAP);
        });
        return;
    }
    json(404, { ok: false, error: 'Not found' });
  } catch (err) {
    json(400, { ok: false, error: err.message });
  }
});

setInterval(() => pages.forEach(x => x.write(': still here\n\n')), 20000).unref();
server.on('error', err => { console.error(err.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => console.log(`Tsukuru bridge on http://127.0.0.1:${port}`));
