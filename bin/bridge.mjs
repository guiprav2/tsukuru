#!/usr/bin/env node
// Connects programs on this computer (like AI agents) to the Tsukuru pages open in the browser. Each page is an instance, with a
// UUID of its own. No dependencies.
//   GET  /instances                    the instances: id, project, file and so on (also as the operation "instances")
//   POST /rpc {op, args, timeoutMs, instance}  run an operation (op "ops" lists them all); bin/tsukuru.mjs does this
//   GET  /events?since=<ms>            what's been happening on the pages
// instance: an instance's id, or the start of one, also as a query param of /events. Only needed when several are open.
//   GET  /health                       whether it runs, and how many pages are connected
//   GET  /files?op=list&path=game      the files in a folder of the project. POST with op=write (the body is the file) or
//                                      op=remove changes one, only in game/ and media/ (helpers/data.js)
//   GET  /page, POST /reply            the page's end (helpers/bridge.js): operations go out as server-sent events
// Only local programs and local pages may use it.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

let port = Number(process.env.TSUKURU_BRIDGE_PORT || 8830), MAX = 64 * 1024 * 1024;

let local = host => host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
let localUrl = url => { try { return local(new URL(url).hostname); } catch { return false; } };
// Programs send no Origin. Browsers leave it out too when a page merely loads something, like an image, but then
// say it's for another site. Never accept the Origin "null": any website can send it, from a sandboxed frame.
let fromProgram = req => !req.headers.origin && ['none', 'same-origin', undefined].includes(req.headers['sec-fetch-site']);
// Checking Host as well stops a web page from reaching us through a DNS name that points here.
let trusted = req => localUrl('http://' + req.headers.host) && (fromProgram(req) || localUrl(req.headers.origin));

// pages: { id, load, res, project, file, page, site, since, touched }. load is another one each time the page loads. res is its
// connection, or null for a while after that ended.
let pages = [], pending = new Map(), events = [], started = Date.now();

function emit(type, fields = {}) {
  events.push({ ts: Date.now(), ...fields, type });
  if (events.length > 2000) events.shift();
}

// Firefox ends the page's connection every minute or so when a service worker is in between, as in Webfoundry's
// preview. The page comes back within seconds, and so does one that's reloaded. Until then it still counts as open, or else an
// operation that doesn't say which page it's for could go to another one. Only tests make this shorter.
let GAP = Number(process.env.TSUKURU_BRIDGE_GAP || 6000), wait = ms => new Promise(done => setTimeout(done, ms));

let UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
let time = ms => (ms ? new Date(ms).toISOString() : null);
let instances = () => pages.filter(p => p.res).map(({ id, project, file, page, site, since, touched }) => ({ id, project, file, page, site, connected: time(since), touched: time(touched) }));
let listed = list => list.map(p => `${p.id} (${p.page === null ? 'an older page: reload it to see what it has open' : p.project ? `${JSON.stringify(p.project.name)}, ${p.file || 'no file open'}` : p.page === 'title' ? 'title screen' : 'no project open'})`).join('; ');

// The page that an operation is for. It's never guessed: with several open, the wrong project could be changed.
async function pick(want) {
  let any = want === undefined || want === null || want === '';
  for (let end = Date.now() + GAP + 500; ; await wait(100)) {
    let found = any ? pages : pages.filter(p => p.id.startsWith(String(want).toLowerCase())), there = found.filter(p => p.res);
    if (there.length > 1) throw new Error(any ? `which_instance: ${there.length} Tsukuru pages are open, so say which (--instance <id>, TSUKURU_INSTANCE or "instance"): ${listed(there)}` : `which_instance: several ids start with ${want}: ${listed(there)}`);
    // Right after the bridge starts, other pages may still be on their way
    if (there.length && found.length === 1 && (!any || Date.now() - started > GAP)) return there[0];
    if (Date.now() < end) continue;
    if (there.length) return there[0];
    let open = pages.filter(p => p.res);
    throw new Error(open.length ? `no_instance: ${want} isn't connected. Open: ${listed(open)}` : 'No page is connected. Open pages/editor.html in preview; it connects within a few seconds.');
  }
}

// Ends what a page was still asked for
let giveUp = page => { for (let p of [...pending.values()]) if (p.page === page) p.done({ ok: false, error: 'The page closed before answering. The operation may have finished.' }); };

// left: the page said that it's going, so it won't answer any more
function lose(page, left) {
  if (left) giveUp(page);
  if (!page.res) return;
  page.res.end();
  page.res = null;
  emit('disconnect', { instance: page.id });
  clearTimeout(page.timer);
  page.timer = setTimeout(() => { pages = pages.filter(p => p !== page), giveUp(page); }, GAP);
}

// A page keeps its id when it reconnects or reloads. Two never have the same: the later one gets a new id.
function join(res, { id, load, site }) {
  let page = pages.find(p => p.load === load) || pages.find(p => p.id === id && !p.res);
  if (page) {
    clearTimeout(page.timer);
    if (page.load !== load) giveUp(page), Object.assign(page, { load, project: null, file: null, page: null }); // reloaded
    let old = page.res;
    page.res = res;
    old?.end();
  } else {
    page = { id: UUID.test(id) && !pages.some(p => p.id === id) ? id : crypto.randomUUID(), load, res, project: null, file: null, page: null, touched: 0 };
    pages.push(page);
  }
  Object.assign(page, { site, since: Date.now() });
  res.on('close', () => page.res === res && lose(page));
  if (id && page.id !== id) res.write(`data: ${JSON.stringify({ instance: page.id })}\n\n`);
  emit('connect', { instance: page.id });
}

let short = (x, max = 300) => (typeof x === 'string' && x ? x.slice(0, max) : null);
function describe(page, { project, file, page: name }) {
  Object.assign(page, { project: project ? { id: short(project.id), name: short(project.name) } : null, file: short(file, 1000), page: short(name) });
}

async function call({ op, args = {}, timeoutMs, instance }) {
  if (op === 'instances') return { ok: true, result: instances() };
  let page, id = crypto.randomUUID();
  try { page = await pick(instance); } catch (err) { return { ok: false, error: err.message }; }
  return new Promise(resolve => {
    let done = out => { clearTimeout(timer); pending.delete(id); resolve({ ...out, instance: page.id }); };
    let timer = setTimeout(() => done({ ok: false, error: 'The page took too long to answer. The operation may still finish.' }), Math.min(Math.max(+timeoutMs || 30000, 1000), 180000));
    pending.set(id, { page, done });
    page.res.write(`data: ${JSON.stringify({ id, op, args })}\n\n`);
  });
}

let body = async req => JSON.parse(String(await bytes(req)));

async function bytes(req) {
  let chunks = [], size = 0;
  for await (let c of req) {
    if ((size += c.length) > MAX) throw new Error('Too big');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

// The project's files. Links could lead out of its folder, so it goes by where paths really are.
let root = await fs.realpath(path.resolve(import.meta.dirname, '..'));

async function place(name) {
  if (!/^(game|media)(\/|$)/.test(name) || /\\|\0|(^|\/)\.|\/\//.test(name)) throw new Error('Only files in game/ and media/');
  let full = path.join(root, name), there = full;
  // The closest folder that exists already
  for (;;) {
    try { there = await fs.realpath(there); break; } catch { there = path.dirname(there); }
  }
  let top = path.join(root, name.split('/')[0]);
  if (there !== root && there !== top && !there.startsWith(top + path.sep)) throw new Error('That leads out of the project');
  return full;
}

async function listFiles(name) {
  let full = await place(name), out = [];
  for (let x of await fs.readdir(full, { withFileTypes: true, recursive: true }).catch(() => [])) {
    if (!x.isFile() || x.name.startsWith('.')) continue;
    let file = path.join(x.parentPath, x.name), { mtimeMs, size } = await fs.stat(file);
    out.push({ path: path.relative(root, file).split(path.sep).join('/'), changed: mtimeMs, size });
  }
  return out;
}

// A half-written file never takes the place of a good one.
async function writeFile(name, data) {
  let full = await place(name), draft = `${full}.${crypto.randomUUID()}.part`;
  await fs.mkdir(path.dirname(full), { recursive: true });
  try {
    await fs.writeFile(draft, data);
    await fs.rename(draft, full);
  } catch (err) {
    await fs.rm(draft, { force: true });
    throw err;
  }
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
      case 'GET /health': return json(200, { ok: true, pages: instances().length });
      case 'GET /instances': return json(200, instances());
      case 'GET /events': {
        let want = (url.searchParams.get('instance') || '').toLowerCase();
        return json(200, events.filter(e => e.ts > (+url.searchParams.get('since') || 0) && (!want || e.instance?.startsWith(want))));
      }
      case 'POST /rpc': return json(200, await call(await body(req)));
      case 'POST /reply': {
        let { id, event, data, load, about, touched, bye, ...out } = await body(req), page = pages.find(p => p.load === load);
        if (page && about) describe(page, about);
        if (page && touched) page.touched = Date.now();
        if (page && bye) lose(page, true);
        if (event) emit(event, { ...data, ...(page && { instance: page.id }) });
        else pending.get(id)?.done(out);
        return json(200, { ok: true });
      }
      case 'GET /files': return json(200, { ok: true, result: await listFiles(url.searchParams.get('path') || '') });
      case 'POST /files': {
        let name = url.searchParams.get('path') || '', op = url.searchParams.get('op');
        if (op === 'write') await writeFile(name, await bytes(req));
        else if (op === 'remove') await fs.rm(await place(name));
        else throw new Error('op is write or remove');
        emit('file', { op, path: name });
        return json(200, { ok: true, result: null });
      }
      case 'GET /page':
        res.writeHead(200, { 'Content-Type': 'text/event-stream' }).write(': hello\n\n');
        // Pages from before there were instances only say since when they're open
        join(res, { id: url.searchParams.get('instance'), load: url.searchParams.get('load') || `since ${url.searchParams.get('since')}`, site: req.headers.origin || null });
        return;
    }
    json(404, { ok: false, error: 'Not found' });
  } catch (err) {
    json(400, { ok: false, error: err.message });
  }
});

setInterval(() => pages.forEach(p => p.res?.write(': still here\n\n')), 20000).unref();
server.on('error', err => { console.error(err.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => console.log(`Tsukuru bridge on http://127.0.0.1:${port}`));
