#!/usr/bin/env node
// node bin/tsukuru.mjs [--instance <id>] <op> ['<json args>' | -] [--file in.png] [--out out.png]
// node bin/tsukuru.mjs instances      lists the open pages, with their project and file. With several, --instance or TSUKURU_INSTANCE
//   says which one: its id, or the start of it
//   "-" reads the args from stdin, --file sends a file (image.add, room.import), --out saves the file or text an operation gives.
import fs from 'node:fs';
import path from 'node:path';

let words = [], files = {}, instance = process.env.TSUKURU_INSTANCE, argv = process.argv.slice(2);
let fail = message => { console.error('ERROR ' + message); process.exit(1); };
while (argv.length) {
  let word = argv.shift();
  if (word === '--file' || word === '--out') files[word.slice(2)] = argv.shift();
  else if (word === '--instance') instance = argv.shift() || fail('--instance needs an id (see: node bin/tsukuru.mjs instances)');
  else words.push(word);
}
let [op = 'ops', text = '{}'] = words;
let MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif' };

try {
  let args = JSON.parse(text === '-' ? fs.readFileSync(0, 'utf8') : text);
  if (files.file) {
    let { name, ext } = path.parse(files.file);
    args = { name, mime: MIME[ext.slice(1).toLowerCase()] || '', ...args, base64: fs.readFileSync(files.file, 'base64') };
  }
  let port = process.env.TSUKURU_BRIDGE_PORT || 8830;
  let res = await fetch(`http://127.0.0.1:${port}/rpc`, { method: 'POST', body: JSON.stringify({ op, args, instance, timeoutMs: 60000 }) })
    .catch(() => fail(`The bridge isn't running. Start it with: node bin/bridge.mjs`));
  let { ok, result, error } = await res.json();
  if (!ok) fail(error);
  if (files.out) {
    fs.writeFileSync(files.out, result.base64 ? Buffer.from(result.base64, 'base64') : typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    if (result.base64) result = { ...result, base64: undefined, saved: files.out };
    else result = { saved: files.out };
  } else if (result?.base64) fail('That gives a file: add --out <path>');
  console.log(typeof result === 'string' ? result : JSON.stringify(result));
} catch (err) {
  fail(err.message);
}
