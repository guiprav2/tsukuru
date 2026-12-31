// What happens to things in a room, as events that their scripts can stop, much like a browser's. A script is a module that exports a function, which gets
// one CustomEvent. event.type is what happened:
//   primary   K or Enter in front of it (onprimary). By default, a thing with several states goes on to its next one
//   touch     the hero walks onto it, or against it if it's a portal (ontouch). By default, a portal takes them through
//   look      J on it (onlook)
//   enter     the hero comes into a room (its `onenter`)
// event.preventDefault() leaves out the default, also after an await: the default waits until the script is done. event.detail is `s`, with all that a script can
// do (core/script.js), and event.target what it happened to, a Target.

export let REACH = 22, BESIDE = 10; // px from someone's feet to where they reach, and how far beside that a thing can be

// From a point to a rectangle, 0 inside of it
export let far = ({ x, y, w, h }, px, py) => Math.hypot(Math.max(x - px, 0, px - x - w), Math.max(y - py, 0, py - y - h));
// Whether the primary button switches it by default. `fixed` is for what only the story changes, such as gates and plates
export let switches = r => r.states?.length > 1 && !r.fixed;
export let nextOf = r => (r.state + 1) % r.states.length;

// Whether a bridge is between someone { x, y, up } and a rectangle at the place where that is. high: groundOf the room, places: placesOf it. at: how high it is, if known
export function apart(high, places, p, x, at) {
  if (!high?.bridges) return false;
  let up = at ?? (x.states ? places?.get(x)?.bottom || 0 : x.tall || 0), spot = x.w ? [Math.min(x.x + x.w - 1, Math.max(x.x, p.x)), Math.min(x.y + x.h - 1, Math.max(x.y, p.y))] : [x.x, x.y];
  return high.apart(p.x, p.y, p.up || 0, up) || high.apart(...spot, p.up || 0, up);
}
// The rectangles that someone who looks along [ux, uy] can reach: [{ it, far }], closest first, and topmost first if they're as close
export function reached(rects, p, [ux, uy], ok) {
  let x = p.x + ux * REACH, y = p.y + uy * REACH;
  return rects.filter(ok).reverse().map(it => ({ it, far: far(it, x, y) })).filter(r => r.far < BESIDE).sort((a, b) => a.far - b.far);
}

// What an event happened to: { name, params, portal, person, state, states, setState(name), nextState() }. Things of the same name change together
export class Target extends EventTarget {
  #it; #change;
  // it: a rectangle, or a character, a room, or one of its edges as { name, portal }. change(state): puts it, and what's called the same, in a state
  constructor(it, change) { super(), (this.#it = it), (this.#change = change); }
  get name() { return this.#it.name; }
  get params() { return this.#it.params || {}; }
  get portal() { return this.#it.portal; }
  get person() { return this.#it.figure ? this.#it : null; }
  get states() { return (this.#it.states || []).map(s => s.name); }
  get state() { return this.#it.states?.[this.#it.state].name; }
  setState(name) {
    if (!this.states.includes(name)) throw new Error(`${this.name ? `"${this.name}"` : 'This'} has no state "${name}"${this.states.length ? `, only ${this.states.join(', ')}` : ''}`);
    this.#change(name);
  }
  nextState() { if (this.states.length > 1) this.setState(this.states[nextOf(this.#it)]); }
}

// Has a script hear of it, and waits until it's done. Gives whether the default should happen
export async function fire(type, target, script, detail) {
  let event = new CustomEvent(type, { cancelable: true, detail }), done;
  if (detail) detail.event = event;
  target.addEventListener(type, e => { done = (async () => script(e))(); }, { once: true });
  target.dispatchEvent(event);
  await done;
  return !event.defaultPrevented;
}
