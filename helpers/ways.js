// The ways that someone can go and face: `dir`. It's one of WAYS by name, or any other as whole degrees from "down" through "right",
// so 90 would be right and 180 up. They're along the tiles for 3D models in isometric rooms: see stepOf in helpers/characters.js.
// Drawn sheets only have DIRS, and show the nearest of those.
export let DIRS = ['down', 'right', 'up', 'left'];
export let WAYS = [...DIRS, 'down-right', 'up-right', 'up-left', 'down-left'];
let DEGREES = { down: 0, 'down-right': 45, right: 90, 'up-right': 135, up: 180, 'up-left': 225, left: 270, 'down-left': 315 };
let round = n => ((n % 360) + 360) % 360;

export let degreesOf = dir => DEGREES[dir] ?? dir;
export let wayOf = degrees => { let n = round(Math.round(degrees)); return WAYS.find(w => DEGREES[w] === n) || n; };
export let isWay = x => WAYS.includes(x) || (Number.isInteger(x) && x >= 0 && x < 360);
export let turnWay = (dir, by) => wayOf(degreesOf(dir) + by);
// How many degrees are between two, 0 to 180
export let offBy = (a, b) => Math.abs(round(degreesOf(a) - degreesOf(b) + 180) - 180);
// The nearest of DIRS, or of WAYS. Between two of DIRS, it's the one to the side
export let sideOf = dir => (DIRS.includes(dir) ? dir : ['right', 'left', 'down', 'up'].reduce((a, b) => (offBy(dir, b) < offBy(dir, a) ? b : a)));
export let eighthOf = dir => wayOf(Math.round(degreesOf(dir) / 45) * 45);

let SLIDES = 20; // degrees that one can turn and still slide along the same way, as with a stick that's never quite still
// Before a step of a walk of helpers/collision.js: has it choose anew which way to slide after a real turn
export function turnWalk(walk, dir) {
  if (walk.turned !== undefined && offBy(dir, walk.turned) <= SLIDES) return;
  walk.turned = dir, (walk.side = walk.straight = 0);
}

let DEAD = 0.45; // how far a stick goes before it counts
// Where the first left stick that's pushed points, in degrees, or null
export function stickOf(pads) {
  for (let pad of pads || []) {
    let [x = 0, y = 0] = pad?.connected ? pad.axes : [];
    if (Math.hypot(x, y) > DEAD) return round((Math.atan2(x, y) * 180) / Math.PI);
  }
  return null;
}

let LET_GO = 80; // ms that two keys may be released apart, or nobody could ever stop facing a corner
// Which of WAYS the direction keys mean together
export class Steer {
  was = null; // the last one between two
  until = 0;
  // held: those of DIRS that are held, the last pressed last, which counts more than its opposite. Gives null without any
  way(held, now) {
    let last = (...two) => held.findLast(x => two.includes(x)), up = last('up', 'down'), side = last('left', 'right'), way = up && side ? `${up}-${side}` : up || side;
    if (!way) return (this.was = null);
    if (up && side) return (this.until = now + LET_GO), (this.was = way);
    if (now < this.until && this.was?.split('-').includes(way)) return this.was;
    this.was = null;
    return way;
  }
}
