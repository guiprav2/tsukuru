// What the functions answer, apart from Netlify: makeHandlers({ query, tokens }) gives activate(request) and check(request).
import { DAY, IDLE_DAYS, devicesOf, licenseOf, takeSeat, touch } from './licenses.mjs';

// Any page may ask, since nothing here goes by cookies: what counts is the license key or the token
let HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400', 'Cache-Control': 'no-store' };
let answer = (status, body) => Response.json(body, { status, headers: HEADERS });
let refuse = (status, error, message, more) => answer(status, { error, message, ...more });
let SUPPORT = 'support@tsukuru.gg';
let UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Enough to tell one's own devices apart
export function deviceName(agent = '') {
  let find = list => list.find(([, re]) => re.test(agent))?.[0];
  let browser = find([['Edge', /Edg\//], ['Opera', /OPR\//], ['Firefox', /Firefox\//], ['Chrome', /Chrome\//], ['Safari', /Safari\//]]) || 'Unknown browser';
  let system = find([['Android', /Android/], ['iOS', /iPhone|iPad/], ['Windows', /Windows/], ['macOS', /Mac OS X/], ['ChromeOS', /CrOS/], ['Linux', /Linux/]]);
  return system ? `${browser} on ${system}` : browser;
}

export function makeHandlers({ query, tokens, clock = () => Math.floor(Date.now() / 1000) }) {
  let guard = fn => async request => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    if (request.method !== 'POST') return refuse(405, 'method', 'Only POST works here.');
    try { return await fn(request); } catch (err) {
      console.error(err);
      return refuse(503, 'unavailable', "The license service isn't working right now. Try again in a few minutes.");
    }
  };
  return {
    // { license, device } -> { token, expires }. For the first token, for new ones when that has expired, and to have it again if the answer got lost
    activate: guard(async request => {
      let text = await request.text(), body = null;
      if (text.length < 2000) try { body = JSON.parse(text); } catch {}
      if (typeof body?.license !== 'string' || !UUID.test(body.device)) return refuse(400, 'request', 'It takes a license key and a device id.');
      let now = clock(), license = await licenseOf(query, body.license);
      if (!license) return refuse(404, 'unknown', "There's no such license key. Check it for typing mistakes.");
      if (license.revoked_at) return refuse(403, 'revoked', "This license key isn't valid any more.");
      let seat = await takeSeat(query, now, { license: license.id, device: body.device, name: deviceName(request.headers.get('user-agent') || '') });
      if (!seat) {
        let n = license.seats, idle = (await devicesOf(query, license.id)).filter(x => !x.released_at && x.last_used <= now - IDLE_DAYS * DAY).length;
        let taken = n === 1 ? 'This key is in use on another device, and it allows only one.' : `This key is in use on ${n} devices, as many as it allows.`;
        let next = idle ? `${n === 1 ? 'It' : 'At least one of them'} hasn't been used for ${IDLE_DAYS} days, so ${SUPPORT} can give you its place.` : `Once ${n === 1 ? 'it' : 'one of them'} hasn't been used for ${IDLE_DAYS} days, ${SUPPORT} can replace it.`;
        return refuse(409, 'seats', `${taken} ${next}`, { seats: n, idle });
      }
      return answer(200, { token: await tokens.sign({ device: body.device, license: license.id, issued: now, expires: seat.expires_at }), expires: seat.expires_at });
    }),

    // With a token as "Authorization: Bearer ..." -> { ok, expires }, and notes that its device is in use
    check: guard(async request => {
      let now = clock(), claims = await tokens.read((request.headers.get('authorization') || '').replace(/^Bearer /i, ''));
      if (!claims) return refuse(401, 'token', "This device's license isn't valid. Enter your license key again.");
      if (claims.exp <= now) return refuse(401, 'expired', "This device's license has to be renewed. Enter your license key again.");
      if (!(await touch(query, now, { license: claims.lic, device: claims.sub }))) return refuse(403, 'released', 'This device was removed from its license. Enter a license key to go on.');
      return answer(200, { ok: true, expires: claims.exp });
    }),
  };
}

// For Netlify's functions: made once for each running copy, at the first request
let made;
export let handle = name => async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
  try {
    made ||= (async () => makeHandlers({ query: (await import('./db.mjs')).d1FromEnv(process.env), tokens: await (await import('./tokens.mjs')).tokensWith(process.env.LICENSE_SIGNING_KEY) }))();
    return (await made)[name](request);
  } catch (err) {
    made = null, console.error(err);
    return refuse(503, 'unavailable', "The license service isn't working right now. Try again in a few minutes.");
  }
};
