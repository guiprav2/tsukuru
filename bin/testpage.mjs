#!/usr/bin/env node
// node bin/testpage.mjs [--room x.zip]
//   Opens a room builder of its own in a hidden Chrome, with its own empty storage, to test in while the user is busy
//   in theirs. Runs until it's stopped (Ctrl+C or kill), and cleans up after itself. Use it with:
//   TSUKURU_BRIDGE_PORT=8831 node bin/tsukuru.mjs <op> ...
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

let root = path.resolve(import.meta.dirname, '..'), port = process.env.TSUKURU_BRIDGE_PORT || '8831', children = [], room = process.argv.indexOf('--room');
if (port === '8830') { console.error("ERROR 8830 is the user's"); process.exit(1); }
if (await fetch(`http://127.0.0.1:${port}/health`).catch(() => null)) { console.error(`ERROR Something runs on ${port} already. Set TSUKURU_BRIDGE_PORT to another one`); process.exit(1); }
let env = { ...process.env, TSUKURU_BRIDGE_PORT: port, TSUKURU_INSTANCE: '' }, profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuru-test-'));
let stop = code => {
  for (let child of children) child.kill();
  setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); process.exit(code); }, 500);
};
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

let types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
let server = http.createServer((req, res) => {
  let file = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise(done => server.on('listening', done));
children.push(spawn('node', [path.join(root, 'bin/bridge.mjs')], { env, stdio: 'ignore' }));
let chrome = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find(name => !spawnSync('which', [name]).status);
if (!chrome) { console.error('ERROR There is no Chrome or Chromium'); stop(1); }
else children.push(spawn(chrome, ['--headless=new', '--no-first-run', '--disable-component-update', '--disable-background-networking', '--disable-features=OptimizationGuideModelDownloading,OptimizationHints', '--disk-cache-size=10000000', `--user-data-dir=${profile}`, '--window-size=1400,900', `http://localhost:${server.address().port}/editor.html?bridgePort=${port}`], { stdio: 'ignore' }));

let run = (...args) => spawnSync('node', [path.join(root, 'bin/tsukuru.mjs'), ...args], { env, encoding: 'utf8' });
let ready = false;
for (let i = 0; i < 40 && !ready && chrome; i++) {
  await new Promise(done => setTimeout(done, 500));
  let health = await fetch(`http://127.0.0.1:${port}/health`).then(res => res.json()).catch(() => null);
  ready = health?.pages > 0;
}
if (!ready) { console.error("ERROR The page didn't connect"); stop(1); }
else {
  run('project.create', '{"name":"Test"}'), run('rooms.open', '{}');
  for (let i = 0; i < 40 && !run('ops').stdout.includes('room.import'); i++) await new Promise(done => setTimeout(done, 250));
  if (room > 0) console.log((({ stdout, stderr }) => stdout || stderr)(run('room.import', '{}', '--file', process.argv[room + 1])).trim().slice(0, 200));
  console.log(`Ready: TSUKURU_BRIDGE_PORT=${port} node bin/tsukuru.mjs <op>`);
}
