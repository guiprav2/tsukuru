// License keys and the devices that use them. Everything takes query, from db.mjs, and now, in seconds.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export let DAY = 86400, TOKEN_DAYS = 30, IDLE_DAYS = 30; // a token's life, and how long a device has to be unused before its seat can go to another
let LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // without I, L, O and U, which look like others
let KEY = new RegExp(`^[${LETTERS}]{16}$`);

// 16 characters are 80 random bits. The first 4 are kept readable, so that a key can be found, and the 60 of the others only as a hash
export let newKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => LETTERS[b % 32]).join('').match(/.{4}/g).join('-');
// As it was made, however it was typed, or null if it can't be one
export function cleanKey(key) {
  let k = String(key ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return KEY.test(k) ? k : null;
}

// Keys are kept like passwords: "scrypt$cost$salt$hash", with a new salt each time. The cost is in there so that it can be raised later
let COST = 16384, slow = (key, salt, N) => new Promise((resolve, reject) => scrypt(cleanKey(key), salt, 32, { N, r: 8, p: 1, maxmem: 256 * N * 8 }, (err, out) => (err ? reject(err) : resolve(out))));
export let startOf = key => cleanKey(key).slice(0, 4);
export async function hashKey(key) {
  let salt = randomBytes(16);
  return `scrypt$${COST}$${salt.toString('base64url')}$${(await slow(key, salt, COST)).toString('base64url')}`;
}
export async function isKey(key, hash) {
  let [, cost, salt, was] = hash.split('$');
  return timingSafeEqual(await slow(key, Buffer.from(salt, 'base64url'), +cost), Buffer.from(was, 'base64url'));
}

export async function addLicense(query, now, { key = newKey(), seats = 1, source = '', name = '', email = '', order = '', notes = '' } = {}) {
  let [row] = await query('INSERT INTO licenses (key_start, key_hash, seats, source, buyer_name, buyer_email, order_ref, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
    [startOf(key), await hashKey(key), seats, source, name, email.toLowerCase(), order, notes, now]);
  return { id: row.id, key };
}
export async function licenseOf(query, key) {
  if (cleanKey(key)) for (let row of await query('SELECT * FROM licenses WHERE key_start = ?', [startOf(key)])) if (await isKey(key, row.key_hash)) return row;
}
// A new key for a license whose key was lost or got around. The old one stops working, while devices keep their seats and their tokens
export async function rekey(query, id, key = newKey()) {
  let rows = await query('UPDATE licenses SET key_start = ?, key_hash = ? WHERE id = ? RETURNING id', [startOf(key), await hashKey(key), id]);
  if (!rows.length) throw new Error(`There's no license ${id}`);
  return key;
}
export let devicesOf = (query, license) => query('SELECT * FROM devices WHERE license_id = ? ORDER BY released_at IS NOT NULL, last_used DESC', [license]);

// Gives the device a seat, or renews the one it has. One statement, so two devices that ask at once can't both get the last seat.
// Gives nothing if all are taken. A device that has one keeps it, even if the license has fewer seats now
export async function takeSeat(query, now, { license, device, name }) {
  let expires = now + TOKEN_DAYS * DAY;
  let [row] = await query(`INSERT INTO devices (license_id, device, name, created_at, last_used, issued_at, expires_at)
    SELECT l.id, ?2, ?3, ?4, ?4, ?4, ?5 FROM licenses l WHERE l.id = CAST(?1 AS INTEGER) AND l.revoked_at IS NULL AND (
      EXISTS (SELECT 1 FROM devices WHERE license_id = l.id AND device = ?2 AND released_at IS NULL)
      OR (SELECT count(*) FROM devices WHERE license_id = l.id AND released_at IS NULL) < l.seats)
    ON CONFLICT (license_id, device) DO UPDATE SET name = excluded.name, last_used = excluded.last_used, issued_at = excluded.issued_at,
      expires_at = excluded.expires_at, tokens = tokens + 1, released_at = NULL
    RETURNING *`, [license, device, name, now, expires]);
  return row;
}

// Notes that the device is in use. Gives false if it has no seat any more, or its license was revoked
export let touch = async (query, now, { license, device }) => (await query(`UPDATE devices SET last_used = ?1 WHERE license_id = ?2 AND device = ?3 AND released_at IS NULL
  AND EXISTS (SELECT 1 FROM licenses WHERE id = devices.license_id AND revoked_at IS NULL) RETURNING id`, [now, license, device])).length > 0;

// Frees a device's seat for another one. Only if it wasn't used for IDLE_DAYS, unless sure
export async function release(query, now, id, { sure = false } = {}) {
  let [row] = await query('SELECT * FROM devices WHERE id = ?', [id]);
  if (!row) throw new Error(`There's no device ${id}`);
  if (row.released_at) throw new Error(`Device ${id} was released already`);
  let done = await query('UPDATE devices SET released_at = ?1 WHERE id = ?2 AND released_at IS NULL AND (?3 = \'1\' OR last_used <= CAST(?4 AS INTEGER)) RETURNING id', [now, id, sure ? 1 : 0, now - IDLE_DAYS * DAY]);
  if (!done.length) throw new Error(`Device ${id} was used ${Math.floor((now - row.last_used) / DAY)} days ago, less than ${IDLE_DAYS}. Add --sure to release it anyway`);
}
