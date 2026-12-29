#!/usr/bin/env node
// The seller's side of licenses, straight on the database. Settings come from the environment or ~/.tsukuru/.env. Nothing here is on the web.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1FromEnv, sqlite } from '../lib/db.mjs';
import { DAY, addLicense, devicesOf, licenseOf, rekey, release } from '../lib/licenses.mjs';
import { newKeys, tokensWith } from '../lib/tokens.mjs';

let HELP = `node api/bin/licenses.mjs <command>
  setup                            once: makes the signing key and the database, and says what to give Netlify
  make [--count 1] [--seats 1] [--source steam] [--name ..] [--email ..] [--order ..] [--notes ..] [--out keys.txt]
                                   new license keys. They can't be shown again later
  find <key, email, order or name> licenses, with their devices
  show <license>                   one license, by its number
  edit <license> [--seats n] [--source ..] [--name ..] [--email ..] [--order ..] [--notes ..]
  rekey <license>                  a new key in place of a lost one. The old one stops working, devices stay
  release <device> [--sure]        frees a lost device's seat, if it wasn't used for 30 days. --sure: even if it was
  revoke <license>                 refuses its devices from their next check on
  restore <license>                undoes that
With --local <file>, it all happens in a SQLite file (see dev.mjs).`;

let args = process.argv.slice(2), opts = {}, words = [];
let fail = message => { console.error('ERROR ' + message); process.exit(1); };
for (let i = 0; i < args.length; i++) {
  if (!args[i].startsWith('--')) { words.push(args[i]); continue; }
  let name = args[i].slice(2);
  if (name === 'sure') opts.sure = true;
  else if (!['count', 'seats', 'source', 'name', 'email', 'order', 'notes', 'out', 'local'].includes(name)) fail(`There's no --${name}`);
  else if (args[i + 1] === undefined) fail(`--${name} needs a value`);
  else opts[name] = args[++i];
}
let [command, what] = words, root = path.resolve(import.meta.dirname, '../..');
let whole = (value, name, max = 1e9) => (/^\d+$/.test(value) && +value > 0 && +value <= max ? +value : fail(`${name} has to be a whole number from 1 to ${max}`));
let envFile = path.join(os.homedir(), '.tsukuru/.env');
let env = { ...Object.fromEntries((fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '').split('\n').map(line => line.match(/^(?:export )?(\w+)=["']?([^"'\s]*)/)).filter(Boolean).map(m => [m[1], m[2]])), ...process.env };
let keep = (name, value) => {
  fs.mkdirSync(path.dirname(envFile), { recursive: true, mode: 0o700 });
  let was = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  fs.appendFileSync(envFile, `${was && !was.endsWith('\n') ? '\n' : ''}${name}=${value}\n`, { mode: 0o600 });
  env[name] = value;
};
let schema = () => fs.readFileSync(path.join(root, 'api/schema.sql'), 'utf8');
let now = Math.floor(Date.now() / 1000), day = t => new Date(t * 1000).toISOString().slice(0, 10);

async function setup() {
  for (let name of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']) if (!env[name]) fail(`Put ${name}=... in ~/.tsukuru/.env first. See api/README.md`);
  if (!env.LICENSE_SIGNING_KEY) keep('LICENSE_SIGNING_KEY', (await newKeys()).secret), console.log('Made the signing key, in ~/.tsukuru/.env. Keep a copy of that file somewhere safe');
  let { publicKey } = await tokensWith(env.LICENSE_SIGNING_KEY), config = path.join(root, 'helpers/license_config.js'), was = fs.readFileSync(config, 'utf8');
  fs.writeFileSync(config, was.replace(/export let PUBLIC_KEY = .*;/, `export let PUBLIC_KEY = ${JSON.stringify(publicKey)};`));
  console.log('Wrote its public half to helpers/license_config.js');
  if (!env.D1_DATABASE_ID) {
    let res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database`, { method: 'POST', headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'tsukuru-licenses' }) });
    let body = await res.json();
    if (!body.success) fail(`Cloudflare: ${body.errors?.map(e => e.message).join(', ')}`);
    keep('D1_DATABASE_ID', body.result.uuid), console.log('Made the database "tsukuru-licenses"');
  }
  await d1FromEnv(env)(schema());
  console.log('The database has its tables. Now give the Netlify project LICENSE_SIGNING_KEY, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN and D1_DATABASE_ID, as api/README.md says');
}

async function print(query, rows) {
  if (!rows.length) return void console.log('None');
  for (let x of rows) {
    let devices = await devicesOf(query, x.id), used = devices.filter(v => !v.released_at).length;
    console.log(`License ${x.id}  ${x.key_start}-...  ${used} of ${x.seats} seats used  made ${day(x.created_at)}${x.revoked_at ? `  REVOKED ${day(x.revoked_at)}` : ''}`);
    for (let [name, value] of [['source', x.source], ['buyer', [x.buyer_name, x.buyer_email].filter(Boolean).join(', ')], ['order', x.order_ref], ['notes', x.notes]]) if (value) console.log(`  ${name}: ${value}`);
    for (let v of devices) console.log(`  device ${v.id}: ${v.name}, since ${day(v.created_at)}, last used ${day(v.last_used)} (${Math.floor((now - v.last_used) / DAY)} days ago), ${v.tokens} token${v.tokens > 1 ? 's' : ''}, newest until ${day(v.expires_at)}${v.released_at ? `, RELEASED ${day(v.released_at)}` : ''}`);
  }
}

let COLUMNS = { seats: 'seats', source: 'source', name: 'buyer_name', email: 'buyer_email', order: 'order_ref', notes: 'notes' };
let commands = {
  make: async query => {
    let count = whole(opts.count ?? '1', '--count', 5000), seats = whole(opts.seats ?? '1', '--seats', 1000);
    if (opts.out && fs.existsSync(opts.out)) fail(`${opts.out} exists already. Give another name, so that no keys are lost`);
    if (opts.out) fs.writeFileSync(opts.out, '', { mode: 0o600 });
    // Each is written down as soon as it's in the database, so if something fails, none is there that nobody knows
    for (let i = 0; i < count; i++) { let { key } = await addLicense(query, now, { ...opts, seats }); opts.out ? fs.appendFileSync(opts.out, key + '\n') : console.log(key); }
    if (opts.out) console.log(`Wrote ${count} key${count > 1 ? 's' : ''} to ${opts.out}`);
  },
  find: async query => {
    if (!what) fail('Find what?');
    let like = what.toLowerCase();
    let byKey = await licenseOf(query, what);
    await print(query, byKey ? [byKey] : await query("SELECT * FROM licenses WHERE lower(buyer_email) = ?1 OR lower(order_ref) = ?1 OR instr(lower(buyer_name), ?1) > 0 ORDER BY id LIMIT 50", [like]));
  },
  show: async query => print(query, await query('SELECT * FROM licenses WHERE id = ?', [whole(what, 'The license')])),
  edit: async query => {
    let id = whole(what, 'The license'), names = Object.keys(COLUMNS).filter(k => opts[k] !== undefined);
    if (!names.length) fail('Edit what? Give --seats, --email, ...');
    if (opts.seats) whole(opts.seats, '--seats', 1000);
    if (opts.email) opts.email = opts.email.toLowerCase();
    await print(query, await query(`UPDATE licenses SET ${names.map(k => `${COLUMNS[k]} = ?`).join(', ')} WHERE id = ? RETURNING *`, [...names.map(k => opts[k]), id]));
  },
  rekey: async query => console.log(`License ${what} has a new key, which can't be shown again: ${await rekey(query, whole(what, 'The license'))}`),
  release: async query => { await release(query, now, whole(what, 'The device'), opts); console.log(`Released device ${what}. Its seat is free`); },
  revoke: async query => print(query, await query('UPDATE licenses SET revoked_at = coalesce(revoked_at, ?) WHERE id = ? RETURNING *', [now, whole(what, 'The license')])),
  restore: async query => print(query, await query('UPDATE licenses SET revoked_at = NULL WHERE id = ? RETURNING *', [whole(what, 'The license')])),
};

if (command === 'setup') await setup().catch(err => fail(err.message));
else if (!Object.hasOwn(commands, command)) console.log(HELP);
else {
  try {
    let query = opts.local ? await sqlite(opts.local) : d1FromEnv(env);
    if (opts.local) query.exec(schema());
    await commands[command](query);
  } catch (err) { fail(err.message); }
}
