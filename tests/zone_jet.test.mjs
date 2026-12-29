import test from 'node:test'; import assert from 'node:assert/strict';
import { JET, cleanZone, newZone, packZone, unpackZone } from '../helpers/zone.js'; import { jetOf, takeOff } from '../helpers/flight.js';
test('a zone keeps the jet that flies in it', async () => {
  let zone = newZone({ name: 'A', size: 32 }); assert.equal(cleanZone({ ...zone, jet: JET }).jet, undefined);
  assert.equal(cleanZone({ ...zone, jet: 'nightjar' }).jet, 'nightjar'); assert.equal(cleanZone({ ...zone, jet: '../x' }).jet, undefined);
  assert.equal((await unpackZone(await packZone({ ...zone, jet: 'nightjar' }))).jet, 'nightjar');
  let f = takeOff({ x: 0, y: 0, z: 3000, yaw: 0, pitch: 0 }); assert.equal(jetOf(f).model, JET); assert.equal(jetOf(f, 'nightjar').model, 'nightjar');
});
