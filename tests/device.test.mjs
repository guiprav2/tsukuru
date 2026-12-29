import test from 'node:test'; import assert from 'node:assert/strict';
import { isMobile, turnAway } from '../helpers/device.js';
let mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', is = (userAgent, more) => isMobile({ userAgent, maxTouchPoints: 0, ...more });
let phone = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';
test('phones and tablets are mobile, computers are not', () => {
  assert.ok(is(phone)); assert.ok(is('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/130.0 Safari/537.36'));
  assert.ok(is('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')); assert.ok(is(mac, { maxTouchPoints: 5 }));
  assert.ok(!is(mac)); assert.ok(!is('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'));
  assert.ok(!is('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', { maxTouchPoints: 10, userAgentData: { mobile: false } }), 'a laptop with a touch screen');
});
test('the editors and the title screen go to the landing page on a phone', async () => {
  let went = [], as = userAgent => Object.defineProperty(globalThis, 'navigator', { value: { userAgent, maxTouchPoints: 0 }, configurable: true });
  Object.assign(globalThis, { window: globalThis, location: { pathname: '/zone_editor.html', search: '?file=zones/a.yaml' }, history: { replaceState: (a, b, url) => went.push(url) }, PopStateEvent: class { constructor(type) { this.type = type; } }, dispatchEvent: e => went.push(e.type) });
  let { guard } = await import('../helpers/license.js'), { default: Title } = await import('../controllers/title.js');
  as('Mozilla/5.0 (X11; Linux x86_64)'); assert.equal(await turnAway(), false); assert.deepEqual(went, []);
  as(phone); assert.equal(await guard(), false); assert.deepEqual(went.splice(0), ['/', 'popstate']);
  let t = new Title(); await t.actions.init(); assert.deepEqual(went.splice(0), ['/', 'popstate']); assert.equal(t._bridge, undefined);
  globalThis.rootPrefix = '/preview/tab/game'; location.pathname = '/preview/tab/game/editor.html'; await turnAway(); assert.equal(went[0], '/preview/tab/game/index.html');
});
