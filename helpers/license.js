// This device's license. The license key is exchanged for a token that's good for 30 days (api/README.md). The token is checked here, which works offline,
// and then by the service, which also notes when the device was last used. Only a clear no from the service counts: if it can't be reached, the token is enough.
import * as config from './license_config.js';
import { get, remove, set } from './db.js';
import { turnAway } from './device.js';
import { isPane } from './pane.js';

let { API, PUBLIC_KEY } = config;
export let configure = c => ({ API, PUBLIC_KEY } = c); // for tests
export let isEnforced = () => !!(API && PUBLIC_KEY);
let bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
let ask = (path, { headers, body, wait }) => fetch(API.replace(/\/$/, '') + path, { method: 'POST', headers, body, signal: AbortSignal.timeout(wait) });

// What the token says, or null if it's not from the service or has expired
export async function readToken(token, now = Date.now() / 1000) {
  try {
    let [head, claims, signature] = token.split('.'), alg = { name: 'ECDSA', namedCurve: 'P-256' };
    if (JSON.parse(atob(head.replace(/-/g, '+').replace(/_/g, '/'))).alg !== 'ES256') return null;
    let key = await crypto.subtle.importKey('jwk', PUBLIC_KEY, alg, false, ['verify']);
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(signature), new TextEncoder().encode(`${head}.${claims}`)))) return null;
    let c = JSON.parse(new TextDecoder().decode(bytes(claims)));
    return c.iss === 'tsukuru' && c.aud === 'tsukuru-editor' && c.exp > now ? c : null;
  } catch { return null; }
}

// Exchanges a license key for a token, or renews this device's. Throws with what to tell the user
export async function activate(key) {
  if (!isEnforced()) return void (await set('license', key));
  let device = await get('device');
  if (!device) await set('device', (device = crypto.randomUUID())); // kept from before the first request on, so that asking again never takes a second seat
  let res, body;
  try {
    res = await ask('/v1/activate', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ license: key, device }), wait: 20000 });
    body = await res.json().catch(() => ({}));
  } catch { throw new Error("The license service can't be reached. Check your connection and try again."); }
  if (res.status === 429) throw new Error('Too many tries. Wait a minute, then try again.');
  if (!res.ok) throw new Error(body.message || `The license service answered with an error (${res.status}). Try again in a few minutes.`);
  if (!(await readToken(body.token))) throw new Error("The license can't be verified here. Check that this device's date and time are right.");
  await set('license', key), await set('licenseToken', body.token), await remove('licenseNote');
}

// Whether the editor may open. If not, the title screen says why
export async function isLicensed() {
  if (!isEnforced()) return !!(await get('license').catch(() => ''));
  let token = await get('licenseToken').catch(() => ''), no = async note => { await set('licenseNote', note).catch(() => {}); return false; };
  if (!token) return false;
  if (!(await readToken(token))) return no('Your license has to be renewed on this device, which happens every 30 days. Press Start.');
  if (isPane()) return true; // the editor around it has asked
  try {
    let res = await ask('/v1/check', { headers: { Authorization: `Bearer ${token}` }, wait: 5000 });
    if (![401, 403].includes(res.status)) return true;
    let { error, message } = await res.json();
    if (!error) return true; // not from the service itself
    if ((await get('licenseToken')) === token) await remove('licenseToken');
    return no(message);
  } catch { return true; }
}

export let forget = async () => { await remove('license'), await remove('licenseToken'), await remove('licenseNote'); }; // but not the device, whose seat it still has

// For the editors' pages, before anything else: gives false if it went to the title screen instead, or to the landing page on a phone. Programs that test the pages on this computer pass
export async function guard() {
  if (await turnAway()) return false;
  if (navigator.webdriver && (!isEnforced() || ['localhost', '127.0.0.1'].includes(location.hostname))) return true;
  if (await isLicensed()) return true;
  if (isPane()) return void window.parent.location.reload(), false; // its token expired since, so the editor around it goes there
  history.replaceState(null, '', location.pathname.replace(/[^/]*$/, 'title.html') + location.search); // so that Back doesn't lead here again
  dispatchEvent(new PopStateEvent('popstate'));
  return false;
}
