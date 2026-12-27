#!/usr/bin/env node
// node bin/paint.mjs --prompt <file or text> --image a.png [--image b.png ...] --out x.png [--transparent] [--quality high] [--size 1536x1152]
//   Has OpenAI edit or repaint pictures, or without any --image, paint a new one. It costs money: about $0.06 each at high quality. The images go in the order given.
//   The key comes from OPENAI_API_KEY, or from ~/.tsukuru/.env. It's never printed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let opts = { image: [], quality: 'high', size: '1536x1152', model: 'gpt-image-2.6-sunburst' }, argv = process.argv.slice(2);
let fail = message => { console.error('ERROR ' + message); process.exit(1); };
while (argv.length) {
  let name = argv.shift().replace(/^--/, '');
  if (name === 'transparent') opts.transparent = true;
  else if (name === 'image') opts.image.push(argv.shift());
  else if (['prompt', 'out', 'quality', 'size', 'model'].includes(name)) opts[name] = argv.shift();
  else fail(`There's no --${name}`);
}
if (!opts.prompt || !opts.out ) fail('Give --prompt and --out');
if (fs.existsSync(opts.out)) fail(`${opts.out} exists already. Give another name, so that no picture is lost`);
let env = path.join(os.homedir(), '.tsukuru/.env');
let key = process.env.OPENAI_API_KEY || (fs.existsSync(env) && fs.readFileSync(env, 'utf8').match(/^(?:export )?OPENAI_API_KEY=["']?([^"'\s]+)/m)?.[1]);
if (!key) fail('No OPENAI_API_KEY. Put OPENAI_API_KEY=<your key> in ~/.tsukuru/.env');

let form = new FormData();
for (let [k, v] of Object.entries({ model: opts.model, quality: opts.quality, size: opts.size, output_format: 'png', background: opts.transparent ? 'transparent' : 'opaque' })) form.append(k, v);
form.append('prompt', opts.prompt.length < 500 && fs.existsSync(opts.prompt) ? fs.readFileSync(opts.prompt, 'utf8') : opts.prompt);
for (let file of opts.image) form.append('image[]', new Blob([fs.readFileSync(file)], { type: { '.webp': 'image/webp', '.jpg': 'image/jpeg' }[path.extname(file)] || 'image/png' }), path.basename(file));
let fresh = !opts.image.length, headers = { Authorization: `Bearer ${key}`, ...(fresh && { 'Content-Type': 'application/json' }) };
let res = await fetch(`https://api.openai.com/v1/images/${fresh ? 'generations' : 'edits'}`, { method: 'POST', headers, body: fresh ? JSON.stringify(Object.fromEntries(form)) : form, signal: AbortSignal.timeout(280000) }).catch(err => fail(err.message));
let json = await res.json().catch(() => fail(`Status ${res.status}`));
if (json.error) fail(`${json.error.code || res.status}: ${json.error.message}`);
fs.writeFileSync(opts.out, Buffer.from(json.data[0].b64_json, 'base64'));
console.log(JSON.stringify({ saved: opts.out, size: json.size, background: json.background, tokens: json.usage?.total_tokens }));
