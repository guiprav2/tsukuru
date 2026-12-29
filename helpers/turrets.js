// What the joints of a zone's objects do by themselves (joint in helpers/model.js): standing still in a pose, idling, following a
// target, and firing at it. No page or graphics here, so a game can use the same.
import { isLooping, rounds } from './ambience.js';
import { withinRange } from './model.js';

export let REACH = 12000; // px, how far they fire
let AIMED = 5; // degrees off a target that still count as pointing at it
let rad = Math.PI / 180, turned = n => ((((n + 180) % 360) + 360) % 360) - 180;

// Moves an object's joints on. bones: from bonesOf. was: { pose, spin, firing } from the last time, or nothing yet. t and dt are in
// seconds. target: [x, y, z] from the object's own place, in px, or nothing. Gives the same kind of thing back.
export function stepJoints({ act = 'still', turn = 0, scale = 1, pose: fixed = {} }, bones, was, { t = 0, dt = 0, target, seed = 0 } = {}) {
  let pose = {}, spin = was?.spin || 0, aimed = !!target && Math.hypot(...target) < REACH, aims = false, turns = [0]; // each bone's turn around z, with those before it
  let to = target && [Math.cos(-turn * rad) * target[0] - Math.sin(-turn * rad) * target[1], Math.sin(-turn * rad) * target[0] + Math.cos(-turn * rad) * target[1], target[2]].map(n => n / scale);
  let chases = (act === 'track' || act === 'fire') && to;
  bones.forEach(({ joint, parent, pivot }, i) => {
    if (!joint) return;
    let { name, axis = 'z', speed = 60, idle, every = 12, range } = joint, before = turns[parent], now = was?.pose[name] ?? withinRange(joint, fixed[name] || 0), goal = withinRange(joint, fixed[name] || 0);
    if (chases && joint.aim) {
      let [cos, sin] = [Math.cos(before * rad), Math.sin(before * rad)], dx = to[0] - (cos * pivot[0] - sin * pivot[1]), dy = to[1] - (sin * pivot[0] + cos * pivot[1]), dz = to[2] - pivot[2];
      let want = joint.aim === 'turn' ? turned(Math.atan2(-dx, dy) / rad - before) : Math.atan2(dz, Math.hypot(dx, dy)) / rad;
      goal = withinRange(joint, want);
      aims = true;
      if (Math.abs(range ? want - now : turned(want - now)) > AIMED) aimed = false;
    } else if (act !== 'still' && idle === 'sweep') {
      let [a, b] = range || [goal - 60, goal + 60], wave = 0.5 - 0.5 * Math.cos((t * rounds(1 / every) + seed / every) * 2 * Math.PI);
      goal = joint.aim === 'tilt' ? a + (b - a) * 0.45 * wave : a + (b - a) * wave;
    }
    if (joint.fires) return void (turns[i] = before); // below, once it's known whether it's aimed
    if (idle === 'spin' && act !== 'still') now = isLooping() ? (t * rounds(speed / 360) * 360) % 360 : (now + speed * dt) % 360;
    else if (act === 'still') now = goal;
    else { let left = range || joint.slide || joint.stretch ? goal - now : turned(goal - now); now += Math.sign(left) * Math.min(Math.abs(left), speed * dt); if (!range && !joint.slide && !joint.stretch) now = turned(now); }
    pose[name] = now;
    turns[i] = before + (axis === 'z' && !joint.slide && !joint.stretch ? now : 0);
  });
  let firing = act === 'fire' && aims && aimed;
  spin = Math.min(1, Math.max(0, spin + (firing ? dt / 0.7 : -dt / 1.6)));
  for (let { joint } of bones) if (joint?.fires) pose[joint.name] = act === 'still' ? fixed[joint.name] || 0 : isLooping() ? (firing ? t * rounds((joint.speed || 720) / 360) * 360 : 0) % 360 : ((was?.pose[joint.name] ?? 0) + (joint.speed || 720) * spin * dt) % 360;
  return { pose, spin, firing: firing && spin > 0.6 };
}

// Where bones are, each as three rows of four numbers. place: the same for the whole object
export function framesOf(bones, pose, place) {
  let out = [];
  for (let { joint, parent, pivot } of bones) {
    if (!joint) { out.push(place); continue; }
    let { axis = 'z', slide, stretch, name } = joint, n = pose[name] || 0, i = 'xyz'.indexOf(axis), m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    if (slide) m[i * 4 + 3] = n;
    else if (stretch) m[i * 5] = Math.max(0.001, n / 100), m[i * 4 + 3] = pivot[i] * (1 - m[i * 5]);
    else {
      let [j, k] = [(i + 1) % 3, (i + 2) % 3], c = Math.cos(n * rad), s = Math.sin(n * rad);
      m[j * 4 + j] = c, m[j * 4 + k] = -s, m[k * 4 + j] = s, m[k * 4 + k] = c;
      for (let a of [0, 1, 2]) m[a * 4 + 3] = pivot[a] - m[a * 4] * pivot[0] - m[a * 4 + 1] * pivot[1] - m[a * 4 + 2] * pivot[2];
    }
    out.push(times(out[parent], m));
  }
  return out;
}
export function times(a, b) {
  let out = new Array(12);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) out[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0);
  return out;
}
export let placeOf = (x, y, z, turn = 0, scale = 1) => { let c = Math.cos(turn * rad) * scale, s = Math.sin(turn * rad) * scale; return [c, -s, 0, x, s, c, 0, y, 0, 0, scale, z]; };
export let through = (m, [x, y, z], way = 1) => [0, 4, 8].map(i => m[i] * x + m[i + 1] * y + m[i + 2] * z + way * m[i + 3]);
