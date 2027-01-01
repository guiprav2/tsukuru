// The bridge with several pages at once (bin/bridge.mjs), and the page's end of it (helpers/bridge.js), without a browser.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { after, before, test } from 'node:test';

let root = path.resolve(import.meta.dirname, '..'), port, base, child, wait = ms => new Promise(done => setTimeout(done, ms));
let json = (where, body) => fetch(base + where, body && { method: 'POST', body: JSON.stringify(body) }).then(res => res.json());
let until = async fn => { for (let i = 0; i < 100; i++) { let x = await fn(); if (x) return x; await wait(50); } assert.fail('Waited too long'); };
let gone = id => until(async () => !(await json('/instances')).some(x => x.id === id));
let GAP = 1500, forgotten = () => wait(GAP + 300); // the bridge's own is longer

// Stands for a page: answers each operation with its own name and the operation's
async function page(name, { id = crypto.randomUUID(), load = crypto.randomUUID(), about, silent, query = `instance=${id}&load=${load}` } = {}) {
  let cut = new AbortController(), me = { id, load, asked: [], close: () => cut.abort(), say: msg => json('/reply', { load, ...msg }) };
  let res = await fetch(`${base}/page?${query}`, { signal: cut.signal });
  (async () => {
    let text = '', read = new TextDecoder();
    for await (let part of res.body) {
      let blocks = (text += read.decode(part, { stream: true })).split('\n\n');
      text = blocks.pop();
      for (let b of blocks) if (b.startsWith('data: ')) {
        let msg = JSON.parse(b.slice(6));
        if (msg.instance) { me.id = msg.instance; continue; }
        me.asked.push(msg.op);
        if (!silent) me.say({ id: msg.id, ok: true, result: `${name} ${msg.op}` });
      }
    }
  })().catch(() => {});
  if (about) await me.say({ about });
  return me;
}

before(async () => {
  port = await new Promise(done => { let s = net.createServer().listen(0, '127.0.0.1', () => { let { port } = s.address(); s.close(() => done(port)); }); });
  base = `http://127.0.0.1:${port}`;
  child = spawn('node', [path.join(root, 'bin/bridge.mjs')], { env: { ...process.env, TSUKURU_BRIDGE_PORT: port, TSUKURU_BRIDGE_GAP: GAP }, stdio: 'ignore' });
  await until(() => json('/health').catch(() => null));
});
after(() => child.kill());

test('pages are listed with what they have open, and get only their own operations', async () => {
  let a = await page('a', { about: { page: 'editor', project: { id: 'p1', name: 'Castle' }, file: 'rooms/hall.yaml' } }), b = await page('b', { about: { page: 'editor', project: null, file: '' } });
  let list = await json('/instances');
  assert.deepEqual(list.map(({ id, project, file }) => ({ id, project, file })), [{ id: a.id, project: { id: 'p1', name: 'Castle' }, file: 'rooms/hall.yaml' }, { id: b.id, project: null, file: null }]);
  assert.deepEqual((await json('/rpc', { op: 'instances' })).result, list);

  assert.deepEqual(await json('/rpc', { op: 'x', instance: a.id }), { ok: true, result: 'a x', instance: a.id });
  assert.equal((await json('/rpc', { op: 'y', instance: b.id.slice(0, 13).toUpperCase() })).result, 'b y');
  let which = await json('/rpc', { op: 'z' });
  assert.match(which.error, /^which_instance: 2 /);
  assert.ok(which.error.includes(a.id) && which.error.includes('"Castle", rooms/hall.yaml'));
  assert.deepEqual([a.asked, b.asked], [['x'], ['y']]);

  await a.say({ event: 'walk', data: { x: 1 } }), await b.say({ touched: true });
  assert.deepEqual((await json(`/events?instance=${a.id}`)).map(e => e.type), ['connect', 'walk']);
  assert.deepEqual((await json('/instances')).map(x => !!x.touched), [false, true]);

  let run = (args, env = {}) => new Promise(done => execFile('node', [path.join(root, 'bin/tsukuru.mjs'), ...args], { env: { ...process.env, TSUKURU_BRIDGE_PORT: port, TSUKURU_INSTANCE: '', ...env } }, (err, out, bad) => done((out || bad).trim())));
  assert.equal(await run(['--instance', b.id, 'hey']), 'b hey');
  assert.equal(await run(['hey'], { TSUKURU_INSTANCE: a.id }), 'a hey');
  assert.match(await run(['hey']), /^ERROR which_instance/);
  a.close(), b.close(), await forgotten();
});

test('a page that is away for a moment is waited for, and another one never gets its operations', async () => {
  let a = await page('a'), b = await page('b');
  a.close(), await gone(a.id);
  let named = json('/rpc', { op: 'x', instance: a.id }), any = json('/rpc', { op: 'y' });
  await wait(300);
  let again = await page('a', { id: a.id, load: a.load });
  assert.equal((await named).result, 'a x');
  assert.match((await any).error, /^which_instance/);
  assert.deepEqual(b.asked, []);

  // Reloaded: what the old one was asked ends, and the id stays
  b.close();
  let slow = await page('slow', { silent: true }), asked = json('/rpc', { op: 'x', instance: slow.id });
  await until(() => slow.asked.length), await slow.say({ bye: true });
  assert.match((await asked).error, /closed before answering/);
  let back = await page('back', { id: slow.id });
  assert.equal((await json('/rpc', { op: 'x', instance: slow.id })).result, 'back x');

  // Once one is really gone, its operations fail, and the one that's left needs no id
  back.close(), await gone(back.id), await forgotten();
  assert.equal((await json('/rpc', { op: 'x' })).result, 'a x');
  assert.match((await json('/rpc', { op: 'x', instance: back.id })).error, /^no_instance/);
  again.close(), await forgotten();
});

test('two pages never have the same id, and older pages get one', async () => {
  let a = await page('a'), twin = await page('twin', { id: a.id }), old = await page('old', { query: 'since=123' });
  await until(() => twin.id !== a.id);
  assert.equal(new Set((await json('/instances')).map(x => x.id)).size, 3);
  assert.equal((await json('/rpc', { op: 'x', instance: twin.id })).result, 'twin x');
  a.close(), twin.close(), old.close(), await forgotten();
});

test("the page's end says what's open, and keeps its id through a reload", async () => {
  let kept = new Map(), heard = {}, streams = [];
  Object.assign(globalThis, {
    location: new URL(`http://localhost:1/editor.html?bridgePort=${port}`),
    document: { hidden: false },
    requestAnimationFrame: fn => setTimeout(fn, 5),
    sessionStorage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) },
    addEventListener: (type, fn) => (heard[type] ||= []).push(fn),
    EventSource: class {
      constructor(url) {
        streams.push(new URL(url).hostname);
        this.readyState = 0, this.cut = new AbortController();
        // Node may not know names such as x.localhost. Then this fails as it would in a browser
        fetch(url, { signal: this.cut.signal }).then(async res => {
          this.readyState = 1, this.onopen?.();
          let text = '', read = new TextDecoder();
          for await (let part of res.body) { let list = (text += read.decode(part)).split('\n\n'); text = list.pop(); for (let b of list) if (b.startsWith('data: ')) this.onmessage?.({ data: b.slice(6) }); }
        }).catch(() => this.readyState !== 2 && ((this.readyState = 0), this.onerror?.()));
      }
      close() { this.readyState = 2, this.cut.abort(); }
    },
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { sendBeacon: (url, body) => void fetch(url, { method: 'POST', body }) } });

  let file = 'rooms/a.yaml', one = await import('../helpers/bridge.js?1');
  one.describe(() => ({ project: { id: 'p', name: 'Castle' }, file }));
  one.startBridge(async op => { if (op === 'open') file = 'rooms/b.yaml'; return op; });
  let first = await until(async () => (await json('/instances')).find(x => x.file));
  assert.deepEqual([first.page, first.project.name, first.file], ['editor', 'Castle', 'rooms/a.yaml']);
  assert.equal(streams[0], `${first.id}.localhost`);
  assert.equal((await json('/rpc', { op: 'open' })).result, 'open');
  assert.equal((await json('/instances'))[0].file, 'rooms/b.yaml', 'an answer brings along what is open now');
  file = null, one.tellAbout();
  await until(async () => (await json('/instances'))[0].file === null);

  for (let fn of heard.pagehide) fn({});
  assert.equal(kept.get('tsukuru.instance'), first.id);
  one.stopBridge(), heard = {};
  let two = await import('../helpers/bridge.js?2');
  two.startBridge(async op => `two ${op}`);
  assert.equal((await json('/rpc', { op: 'x', instance: first.id })).result, 'two x');
  assert.equal(kept.size, 0, 'a duplicated tab finds no id');
  two.stopBridge();
});
