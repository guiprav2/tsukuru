import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraOf, fly, jetOf, placeInAir, pxOf, takeOff } from '../helpers/flight.js';

let start = more => takeOff({ x: 0, y: 0, z: 3000, yaw: 0, pitch: 0, ...more }), sea = () => 0;
let go = (f, stick, seconds, ground = sea) => { for (let i = 0; i < Math.round(seconds * 60); i++) fly(f, stick, 1 / 60, ground); return f; };

test('it quickly gets to 250 km/h, and goes on straight at that speed', () => {
  let f = go(start({ yaw: 90, pitch: 10 }), {}, 2);
  assert.ok(f.speed > 240 && f.speed <= 250, `${f.speed}`);
  go(f, {}, 6);
  let was = { ...f };
  go(f, {}, 1);
  assert.ok(Math.abs(f.speed - 250) < 1);
  assert.ok(Math.abs(Math.hypot(f.x - was.x, f.y - was.y, f.z - was.z) - pxOf(250)) < 5);
  assert.deepEqual([f.yaw, f.pitch, f.roll].map(Math.round), [90, 10, 0]);
  assert.ok(Math.abs(f.y) < 1 && f.x > 0);
});

test('fast goes up to 450 km/h, slower and slower, with the jet further ahead, and nearer while it slows down', () => {
  let f = go(start(), {}, 10), usual = f.gap, speeds = [0, 1, 2, 3].map(() => go(f, { fast: true }, 1).speed), gains = speeds.map((n, i) => n - (speeds[i - 1] ?? 250));
  assert.ok(gains.every((n, i) => n > 0 && (!i || n < gains[i - 1])), `${gains}`);
  let g = go(go(start(), {}, 10), { fast: true }, 0.8);
  assert.ok(g.gap > usual + 30, `${g.gap}`);
  go(f, { fast: true }, 10);
  assert.ok(f.speed > 445 && f.speed <= 450);
  assert.ok(Math.abs(f.gap - usual) < 3);
  assert.ok(go(f, {}, 0.8).gap < usual - 15, `${f.gap}`);
  assert.ok(Math.abs(go(f, {}, 12).speed - 250) < 1);
});

test('left and right turn the jet first and the camera after it, and the wings level by themselves', () => {
  let f = go(go(start(), {}, 3), { right: true }, 0.7);
  assert.ok(f.roll > 30 && f.yaw > f.view.yaw && f.view.yaw > 0 && f.roll > f.view.roll);
  go(f, { right: true }, 2);
  let yaw = f.yaw;
  assert.ok(yaw > 60);
  go(f, {}, 4);
  assert.ok(Math.abs(f.roll) < 1 && Math.abs(f.yaw - f.view.yaw) < 1 && f.yaw - yaw < 25);
  assert.ok(go(start(), { left: true }, 1).yaw < 0);
  assert.ok(go(start(), { up: true }, 1).pitch < -15 && go(start(), { down: true }, 1).pitch > 15);
});

test('at the ground it levels at once, flies along it, hills too, and leaves when the nose is pulled up', () => {
  let f = start({ z: 400, pitch: -30 }), steps = 0;
  while (!f.low && steps++ < 600) fly(f, {}, 1 / 60, sea);
  assert.ok(f.low && Math.abs(f.pitch) < 0.01 && Math.abs(cameraOf(f).pitch) < 0.01);
  go(f, { up: true }, 2);
  assert.ok(f.z > 60 && f.z < 140 && Math.abs(f.pitch) < 2, `${f.z} ${f.pitch}`);
  let hill = (x, y) => Math.max(0, 900 - Math.abs(y - f0) * 0.5), f0 = f.y - 4000;
  for (let i = 0; i < 600; i++) { fly(f, {}, 1 / 60, hill); let j = jetOf(f); assert.ok(j.z >= hill(j.x, j.y) + 40 && f.z >= hill(f.x, f.y) + 60, `${i}: ${j.z}`); }
  assert.ok(f.z < 200, `${f.z}`);
  go(f, { down: true }, 1.5);
  assert.ok(!f.low && f.pitch > 20 && f.z > 200);
});

test('its nose points ahead, its right wing is on the right, and it turns around its middle', () => {
  let place = placeInAir(10, 20, 30, { yaw: 0, pitch: 0, roll: 0 }, 5), at = ([x, y, z]) => [0, 4, 8].map(i => Math.round(place[i] * x + place[i + 1] * y + place[i + 2] * z + place[i + 3]));
  assert.deepEqual(at([0, 0, 5]), [10, 20, 30]);
  assert.deepEqual(at([0, 100, 5]), [10, -80, 30]); // yaw 0 is north, y-
  assert.deepEqual(at([-50, 0, 5]), [60, 20, 30]);
  let banked = placeInAir(0, 0, 0, { yaw: 0, pitch: 0, roll: 40 }), wing = side => banked[8] * side * 50;
  assert.ok(wing(-1) < -20 && wing(1) > 20); // rolling right puts the right wing down
  let camera = cameraOf(start()), jet = jetOf(start());
  assert.ok(jet.y < camera.y - 300 && jet.z < camera.z);
});
