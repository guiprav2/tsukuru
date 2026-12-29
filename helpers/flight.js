// Flying a jet over a zone (helpers/zone.js), seen from behind, with the controls of Ace Combat 2's novice setting: left and right bank
// and turn at once, and the wings level by themselves. Up on the stick puts the nose down, and down pulls it up. No page or
// graphics here, so a game can use the same.
import { CEILING, JET, facingOf, wrap } from './zone.js';

export let METER = 14; // px, by the jet's own size
export let CRUISE = 250, FASTEST = 450; // km/h
export let pxOf = speed => (speed / 3.6) * METER; // px a second
let GAP = 350, UNDER = 34; // px from the camera to the jet, ahead and down
let LOW = 46, EYE = 84; // px over the ground, for the jet's middle and the camera
let BANK = 58, TURN = 40, CLIMB = 36, STEEPEST = 75; // degrees, and degrees a second
let PIVOT = 35; // px, how high the jet's middle is in its model
let clamp = (n, a, b) => Math.max(a, Math.min(b, n)), turned = n => wrap(n + 180, 360) - 180, deg = 180 / Math.PI;
let ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

// yaw, pitch and roll are the jet's. view has the camera's, which follow a little later.
export let takeOff = ({ x, y, z, yaw, pitch }) => ({ x, y, z, yaw, pitch: clamp(pitch, -STEEPEST, STEEPEST), roll: 0, rise: 0, speed: 0, gap: GAP, exhaust: 0, low: false, view: { yaw, pitch: clamp(pitch, -STEEPEST, STEEPEST), roll: 0 } });

// Goes on by dt seconds, in place. stick: { up, down, left, right, fast }. ground(x, y): how high it is there, in px
export function fly(f, stick, dt, ground) {
  let { view } = f, side = (stick.right ? 1 : 0) - (stick.left ? 1 : 0), pull = (stick.down ? 1 : 0) - (stick.up ? 1 : 0), goal = stick.fast ? FASTEST : CRUISE, was = f.speed;
  // The nearer to the speed it's going for, the less it gains.
  f.speed = ease(f.speed, goal, f.speed < CRUISE - 5 ? 2.4 : 0.7, dt);
  let push = dt ? clamp((f.speed - was) / dt / 120, -1, 1) : 0; // how hard it speeds up, or slows down under 0
  f.gap = ease(f.gap, GAP + (push > 0 ? 90 : 55) * push, 3, dt);
  f.exhaust = ease(f.exhaust, clamp(70 + push * (push > 0 ? 110 : 60) + (stick.fast ? 30 : 0), 10, 200), 6, dt);

  f.roll = ease(f.roll, side * BANK, side ? 4.5 : 3.2, dt);
  f.yaw = turned(f.yaw + TURN * (Math.sin(f.roll / deg) / Math.sin(BANK / deg)) * dt);
  f.rise = ease(f.rise, pull * CLIMB, 6, dt);
  if (f.low && pull < 1) f.rise = 0;
  f.pitch = clamp(f.pitch + f.rise * dt, -STEEPEST, STEEPEST);
  view.yaw = turned(view.yaw + turned(f.yaw - view.yaw) * (1 - Math.exp(-3.6 * dt)));
  view.pitch = ease(view.pitch, f.pitch, 5, dt);
  view.roll = ease(view.roll, f.roll * 0.5, 3.2, dt);

  let { ahead } = facingOf(view), far = pxOf(f.speed) * dt;
  f.x += ahead[0] * far, f.y += ahead[1] * far, f.z += ahead[2] * far;
  if (f.z > CEILING - 100) f.z = CEILING - 100, f.pitch = Math.min(f.pitch, 0), view.pitch = Math.min(view.pitch, 0);

  // The ground: from the first touch on, it flies along it, until the nose is pulled up.
  let [ux, uy] = [Math.sin(view.yaw / deg), -Math.cos(view.yaw / deg)], under = d => ground(f.x + ux * d, f.y + uy * d), jet = jetOf(f);
  let least = Math.max(under(0) + EYE, under(f.gap / 2) + EYE - UNDER / 2, f.z + ground(jet.x, jet.y) + LOW - jet.z), slope = Math.atan2(under(f.gap + 260) - under(0), f.gap + 260) * deg;
  if (f.low && pull > 0 && f.pitch > slope + 1) f.low = false;
  if (f.z <= least) {
    if (!f.low && f.pitch <= slope + 1) f.low = true, f.pitch = view.pitch = slope, f.rise = 0;
    f.z = least;
  }
  if (f.low) f.pitch = ease(f.pitch, Math.max(slope, pull > 0 ? f.pitch : -STEEPEST), 9, dt), view.pitch = ease(view.pitch, f.pitch, 9, dt), f.z = Math.max(least, ease(f.z, least, 7, dt));
  return f;
}

// What the camera is then
export let cameraOf = ({ x, y, z, view }) => ({ x, y, z, yaw: view.yaw, pitch: view.pitch, roll: view.roll });

// The jet, as ZoneView's `extra`: ahead of the camera, on the side that it turns to
export function jetOf(f, model = JET) {
  let { ahead, right, up } = facingOf(f.view), aside = clamp(turned(f.yaw - f.view.yaw), -30, 30) * 2.2, over = clamp(f.pitch - f.view.pitch, -20, 20) * 1.6 - UNDER, at = [f.x, f.y, f.z].map((n, i) => n + ahead[i] * f.gap + right[i] * aside + up[i] * over);
  return { id: -2, model, state: 'Flying', x: at[0], y: at[1], z: at[2], turn: 0, way: { yaw: f.yaw, pitch: f.pitch, roll: f.roll }, pivot: PIVOT, pose: { Exhaust: f.exhaust } };
}

// Three rows of four numbers, as placeOf in helpers/turrets.js, for something that's turned any way. Its front, y+, goes ahead, and
// the middle that it turns around is `pivot` px over its floor.
export function placeInAir(x, y, z, way, pivot = 0) {
  let { ahead, right, up } = facingOf(way);
  return [x, y, z].flatMap((n, i) => [-right[i], ahead[i], up[i], n - up[i] * pivot]);
}
