// The license service with SQLite in memory, and the editor's side of it (helpers/license.js) talking to it
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { install } from '../../tests/fake_idb.mjs';
import { d1, sqlite } from '../lib/db.mjs';
import { deviceName, makeHandlers } from '../lib/handlers.mjs';
import { DAY, addLicense, cleanKey, devicesOf, licenseOf, newKey, rekey, release } from '../lib/licenses.mjs';
import { newKeys, tokensWith } from '../lib/tokens.mjs';
install();
globalThis.location = { search: '', pathname: '/editor.html', hostname: 'localhost' }, globalThis.window = globalThis, window.parent = window;
let db = await import('../../helpers/db.js'), client = await import('../../helpers/license.js');

let schema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
async function service(license) {
  let query = await sqlite(), { secret, publicKey } = await newKeys(), s = { query, publicKey, now: Math.floor(Date.now() / 1000), tokens: await tokensWith(secret) };
  query.exec(schema), query.exec(schema);
  Object.assign(s, makeHandlers({ query, tokens: s.tokens, clock: () => s.now }), await addLicense(query, s.now, license));
  s.post = async (name, body, headers) => { let res = await s[name](new Request('http://x/', { method: 'POST', body: body && JSON.stringify(body), headers })); return { status: res.status, ...(await res.json()) }; };
  s.enter = (device, license = s.key) => s.post('activate', { license, device });
  s.use = token => s.post('check', null, { Authorization: `Bearer ${token}` });
  return s;
}
let [A, B, C, D] = [0, 1, 2, 3].map(() => crypto.randomUUID());

test('keys can be typed loosely', () => {
  let key = newKey();
  assert.match(key, /^(\w{4}-){3}\w{4}$/);
  assert.equal(cleanKey(` ${key.toLowerCase().replaceAll('-', ' ')} `), key.replaceAll('-', ''));
  assert.equal(cleanKey('oil0-0000-0000-0000'), '0110000000000000');
  for (let bad of ['', null, 'abc', key + '1', 'U'.repeat(16)]) assert.equal(cleanKey(bad), null);
});

test('keys are kept salted and hashed, and found among others that start the same', async () => {
  let s = await service(), twin = s.key.slice(0, 4) + newKey().slice(4), { id } = await addLicense(s.query, s.now, { key: twin }), again = await addLicense(s.query, s.now, { key: twin });
  let rows = await s.query('SELECT * FROM licenses ORDER BY id');
  assert.notEqual(rows[1].key_hash, rows[2].key_hash), assert.match(rows[1].key_hash, /^scrypt\$16384\$/);
  for (let part of [twin, twin.replaceAll('-', ''), twin.slice(5)]) assert.ok(!JSON.stringify(rows).includes(part));
  await s.query('DELETE FROM licenses WHERE id = ?', [again.id]);
  assert.equal((await licenseOf(s.query, twin.toLowerCase())).id, id), assert.equal((await licenseOf(s.query, s.key)).id, s.id);
  assert.equal(await licenseOf(s.query, s.key.slice(0, 4) + newKey().slice(4)), undefined);
});

test('a key for three devices serves three, and each can ask again', async () => {
  let s = await service({ seats: 3 });
  for (let x of [A, B, C, A, C]) assert.equal((await s.enter(x)).status, 200);
  let no = await s.enter(D);
  assert.deepEqual([no.status, no.error, no.seats, no.idle], [409, 'seats', 3, 0]);
  assert.match(no.message, /3 devices.* support@tsukuru\.gg can replace it/);
  assert.deepEqual((await devicesOf(s.query, s.id)).map(x => x.tokens).sort(), [1, 2, 2]);
});

test('devices that ask at once share the seats there are', async () => {
  let s = await service({ seats: 2 });
  let all = await Promise.all(Array.from({ length: 8 }, () => s.enter(crypto.randomUUID())));
  assert.equal(all.filter(x => x.status === 200).length, 2);
});

test('tokens last 30 days, and the key renews them without another seat', async () => {
  let s = await service(), { token, expires } = await s.enter(A);
  assert.equal(expires, s.now + 30 * DAY);
  s.now += 10 * DAY;
  assert.equal((await s.use(token)).status, 200);
  assert.equal((await devicesOf(s.query, s.id))[0].last_used, s.now);
  s.now += 20 * DAY;
  assert.equal((await s.use(token)).error, 'expired');
  let next = await s.enter(A);
  assert.equal(next.expires, s.now + 30 * DAY);
  assert.equal((await s.use(next.token)).status, 200);
});

test('a lost device can be replaced once it was idle for 30 days', async () => {
  let s = await service(), { token } = await s.enter(A), [{ id }] = await devicesOf(s.query, s.id);
  s.now += 29 * DAY;
  await assert.rejects(release(s.query, s.now, id), /29 days ago/);
  s.now += DAY;
  let no = await s.enter(B);
  assert.equal(no.idle, 1), assert.match(no.message, /support@tsukuru\.gg can give you its place/);
  await release(s.query, s.now, id);
  assert.equal((await s.enter(B)).status, 200);
  assert.equal((await s.enter(A)).status, 409);
  s.now -= DAY; // even while its token is still good
  assert.equal((await s.use(token)).error, 'released');
  let [b] = await devicesOf(s.query, s.id);
  await release(s.query, s.now, b.id, { sure: true });
  await assert.rejects(release(s.query, s.now, b.id), /already/);
});

test('a new key takes the place of a lost one, and devices stay', async () => {
  let s = await service(), { token } = await s.enter(A), key = await rekey(s.query, s.id);
  assert.equal((await s.use(token)).status, 200);
  assert.equal((await s.enter(A)).error, 'unknown');
  assert.equal((await s.enter(A, key)).status, 200);
  assert.equal((await devicesOf(s.query, s.id)).length, 1);
  await assert.rejects(rekey(s.query, 99), /no license/);
});

test('revoked keys and wrong ones are refused, and fewer seats take none away', async () => {
  let s = await service({ seats: 2 }), { token } = await s.enter(A);
  await s.enter(B), await s.query('UPDATE licenses SET seats = 1');
  assert.equal((await s.enter(A)).status, 200);
  assert.equal((await s.enter(C)).status, 409);
  await s.query('UPDATE licenses SET revoked_at = ?', [s.now]);
  assert.equal((await s.use(token)).status, 403);
  assert.equal((await s.enter(A)).error, 'revoked');
  assert.equal((await s.enter(A, newKey())).error, 'unknown');
  for (let body of [null, {}, { license: 5, device: A }, { license: s.key, device: 'me' }]) assert.equal((await s.post('activate', body)).status, 400);
});

test('only its own tokens count', async () => {
  let s = await service(), other = await service(), { token } = await s.enter(A), [head, claims, signature] = token.split('.');
  let b64 = x => Buffer.from(JSON.stringify(x)).toString('base64url'), more = b64({ ...JSON.parse(Buffer.from(claims, 'base64url')), exp: 9e9 });
  for (let bad of ['', 'a.b.c', `${head}.${more}.${signature}`, `${b64({ alg: 'none' })}.${more}.`, (await other.enter(A)).token]) {
    assert.equal((await s.use(bad)).error, 'token');
    client.configure({ API: 'http://x', PUBLIC_KEY: s.publicKey }), assert.equal(await client.readToken(bad), null);
  }
  assert.equal((await client.readToken(token)).sub, A);
});

test('when the database fails it says so, without details', async () => {
  let log = console.error; console.error = () => {};
  let { activate } = makeHandlers({ query: async () => { throw new Error('secret') }, tokens: null });
  let res = await activate(new Request('http://x', { method: 'POST', body: JSON.stringify({ license: newKey(), device: A }) }));
  console.error = log;
  assert.equal(res.status, 503), assert.doesNotMatch(await res.text(), /secret/);
});

test('D1 gets text parameters and gives rows', async () => {
  let sent, reply = { success: true, result: [{ results: [{ id: 1 }] }] }, query = d1({ account: 'a', database: 'b', token: 't', fetch: async (url, o) => ((sent = [url, JSON.parse(o.body)]), Response.json(reply)) });
  assert.deepEqual(await query('SELECT ?', [5]), [{ id: 1 }]);
  assert.deepEqual(sent, ['https://api.cloudflare.com/client/v4/accounts/a/d1/database/b/query', { sql: 'SELECT ?', params: ['5'] }]);
  reply = { success: false, errors: [{ message: 'no' }] };
  await assert.rejects(query('SELECT 1'), /no/);
});

test('names of devices', () => {
  assert.equal(deviceName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'), 'Firefox on Linux');
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0'), 'Edge on Windows');
});

test("the editor's side: exchange, check, offline, renewal and removal", async () => {
  let s = await service(), online = true;
  globalThis.fetch = async (url, o) => { if (!online) throw new TypeError('offline'); return s[url.split('/').at(-1)](new Request(url, { method: o.method, headers: o.headers, body: o.body })); };
  client.configure({ API: 'https://api.test/', PUBLIC_KEY: s.publicKey });
  assert.equal(await client.isLicensed(), false);
  online = false, await assert.rejects(client.activate(s.key), /reached/), online = true;
  await assert.rejects(client.activate(newKey()), /no such/);
  await client.activate(s.key), await client.activate(s.key);
  assert.equal((await devicesOf(s.query, s.id)).length, 1);
  assert.equal(await client.isLicensed(), true);
  online = false, assert.equal(await client.isLicensed(), true), online = true;

  let device = await db.get('device'), old = await s.tokens.sign({ device, license: s.id, issued: s.now - 31 * DAY, expires: s.now - DAY });
  await db.set('licenseToken', old);
  assert.equal(await client.isLicensed(), false), assert.match(await db.get('licenseNote'), /renewed/);
  await client.activate(s.key), assert.equal(await db.get('licenseNote'), undefined), assert.equal(await client.isLicensed(), true);

  await s.query('UPDATE devices SET released_at = 1');
  assert.equal(await client.isLicensed(), false), assert.equal(await db.get('licenseToken'), undefined), assert.match(await db.get('licenseNote'), /removed/);

  client.configure({ API: '', PUBLIC_KEY: null });
  await client.forget(), assert.equal(await client.isLicensed(), false);
  await client.activate('anything'), assert.equal(await client.isLicensed(), true);
  assert.equal(await db.get('device'), device);
});
