// Plays the rooms that the room builder makes, from game/rooms/<id>/room.yaml. Props: { room, at: [x, y, up], dir }.
// up is only needed under a bridge, and is how high the hero is there (0 is the floor).
// What rectangles and characters do is in their onaction, ontouch and onlook (helpers/room_extras.js): paths of modules
// that export a function, called with a script (core/script.js). A room's `game` can have:
//   title     shown when the hero comes in
//   font      the title's, if not the game's
//   music     a name from the audio file
//   onenter   the path of a module, called each time the hero comes in, before the room fades in
// Portals (helpers/portals.js) take the hero to other rooms, but not to mazes, which games can't show yet.
// From the project's config (game/game.yaml): hero { name, sheet, height }, and view, how many px of a room fit in the
// window from top to bottom. What rooms remember is in play.rooms, and play.followers walk behind the hero.
import Module from './module.js';
import Scene from './scene.js';
import { makeScript } from './script.js';
import { edgeAt, portalsAt } from '../helpers/portals.js';
import { holds } from '../helpers/room_extras.js';

let WALK = 128, RUN = 215; // px a second
let REACH = 22, NEAR = 34; // px from the hero's feet to where they reach, and how close to that someone has to be
let GAP = 44; // px between those who follow
let FADE = 260; // ms

export default class Room extends Module {
  busy = 0; // scripts running, which the player waits for
  dark = true;
  title = '';
  toast = '';
  titleFont = null;
  toastFont = null;

  async enter() {
    this.root = renderComponent('TsuRoom', { module: this });
    this.stage = this.root.querySelector('[data-stage]');
    let { room, at, dir } = this.props;
    await this.load(room, { at, dir });
    this.frame = requestAnimationFrame(this.step);
    // Not awaited: scripts may push modules, which have to wait until this one has entered.
    this.arrive();
    return this.root;
  }

  pause() {
    this.paused = true;
    this.stand();
  }

  resume() { this.paused = false; }

  exit() {
    cancelAnimationFrame(this.frame);
    this.gone = true;
  }

  save() {
    let { dir } = this.hero;
    return { module: this.path, props: { room: this.scene.id, at: this.here(), dir }, about: this.scene.room.game?.title || this.scene.room.name };
  }

  // Where the hero is, as `at` says it
  here() { let { x, y, up } = this.hero; return [x, y, ...(this.scene.high?.bridges ? [up] : [])].map(Math.round); }

  get play() { return this.engine.play; }
  get flags() { return this.play.flags; }

  async load(id, { at, dir, height } = {}) {
    let states = ((this.play.rooms ||= {})[id] ||= {}), { hero } = this.engine.config;
    let scene = await Scene.load(id, { flags: this.flags, states, root: this.engine.dataRoot });
    let start = scene.room.sprites.find(s => s.name === 'hero') || { x: scene.floor.width / 2, y: scene.floor.height / 2 };
    this.scene = scene;
    this.hero = await scene.add({ ...hero, ...(height && { height }), name: 'hero', x: at?.[0] ?? start.x, y: at?.[1] ?? start.y, up: at ? at[2] : start.up, dir: dir || start.dir || 'down' });
    this.trail = [];
    this.followers = [];
    for (let who of this.play.followers || []) await this.follow(who);
    this.inside = new Set(this.touching());
    this.landed = this.portals();
    this.stage.replaceChildren(scene.el);
    this.look();
    this.engine.music(scene.room.game?.music ?? this.engine.song);
  }

  // who is a key of game/characters.yaml
  async follow(who) {
    let about = (await this.engine.table('characters'))[who], { x, y, up, dir } = this.hero;
    this.followers.push(await this.scene.add({ sheet: about.sheet, height: about.height, name: who, follows: true, x, y, up, dir }));
  }

  // Goes to another room. at and dir are the hero's, or else where the room says.
  async go(id, { at, dir, height, fade = FADE } = {}) {
    this.busy++;
    try {
      await this.fade(true, fade);
      if (id === this.scene.id && !at) at = this.here();
      await this.load(id, { at, dir, height });
    } finally {
      this.busy--;
    }
    await this.arrive();
  }

  async arrive() {
    let { onenter, title, font } = this.scene.room.game || {}, scene = this.scene;
    if (onenter) await this.script(onenter);
    if (this.gone || scene !== this.scene) return; // it led elsewhere
    if (this.dark) this.fade(false);
    if (title && title !== this.lastTitle) {
      this.title = this.lastTitle = title;
      this.titleFont = font;
      this.setTimeout(() => { this.title = ''; d.update(); }, 2600);
    }
    d.update();
  }

  async fade(dark, ms = FADE) {
    if (this.dark === dark) return;
    this.dark = dark;
    this.root.querySelector('[data-fade]').style.transitionDuration = ms + 'ms';
    d.update();
    await this.wait(ms + 40);
  }

  // Runs what a rectangle, a character or a room does. Until it's done, the player can't walk.
  async script(path, { from, params = from?.params, button } = {}) {
    this.busy++;
    this.stand();
    try {
      let fn = await this.engine.action(path);
      return await fn(makeScript(this, { from, params: params || {}, button }));
    } catch (err) {
      this.engine._fail(new Error(`${path}: ${err.message}`, { cause: err }));
    } finally {
      this.busy--;
      if (!this.gone) await this.scene.cast();
      d.update();
    }
  }

  say(text, { font } = {}) {
    this.toast = text;
    this.toastFont = font;
    this.clearTimeout(this.toasting);
    this.toasting = this.setTimeout(() => { this.toast = ''; d.update(); }, 2600);
    d.update();
  }

  press(button, { repeat }) {
    if (repeat || this.busy || this.dark) return;
    if (button === 'k') this.act();
    if (button === 'j') this.search();
    if (button === 'i' && this.engine.config.menu) {
      this.engine.sfx('open');
      let { menu } = this.engine.config, { module, ...props } = typeof menu === 'string' ? { module: menu } : menu;
      this.engine.push(module, { room: this, ...props }).catch(this.engine._fail);
    }
  }

  runs(x, action) { return x[action] && holds(x.when, this.flags); }

  // What the hero is in front of, and faces
  ahead() {
    let { hero, scene } = this, [ux, uy] = scene.step(hero, hero.dir), x = hero.x + ux * REACH, y = hero.y + uy * REACH;
    let people = scene.people.filter(p => p !== hero && this.runs(p, 'onaction') && !scene.apart(hero, p)).map(p => ({ it: p, far: Math.hypot(p.x - x, (p.y - y) * 1.2) })).filter(p => p.far < NEAR);
    let things = scene.rects.filter(r => this.runs(r, 'onaction') && !scene.apart(hero, r)).map(r => ({ it: r, far: far(r.px, x, y) })).filter(r => r.far < 10);
    return [...people, ...things].sort((a, b) => a.far - b.far)[0]?.it || null;
  }

  touching() {
    let { x, y } = this.hero;
    return this.scene.rects.filter(r => r.ontouch && !far(r.px, x, y) && !this.scene.apart(this.hero, r));
  }

  // The rectangles with portals that the hero is on, or walks against
  portals(way, blocked) {
    return portalsAt(this.scene.room.layers, this.scene.solidsFor(this.hero), this.hero, way, blocked).filter(r => r.portal.room === undefined && holds(r.when, this.flags));
  }
  // The portal that the hero goes through now, if any. One that they came out on does nothing until they've stepped off
  portal(blocked) {
    let { hero, scene } = this, way = scene.step(hero, hero.dir), on = this.portals(way, blocked), edge = scene.room.portals?.[edgeAt(scene.floor, hero, way)];
    this.landed = this.landed.filter(r => on.includes(r));
    return edge && edge.room === undefined ? edge : on.find(r => !this.landed.includes(r))?.portal;
  }

  async act() {
    let it = this.ahead();
    if (!it) return;
    let { dir } = it, person = it.el.classList.contains('Room-person');
    if (person && !it.stays) this.scene.show(Object.assign(it, { dir: { down: 'up', up: 'down', left: 'right', right: 'left' }[this.hero.dir] }));
    await this.script(it.onaction, { from: it, button: 'k' });
    if (person && !it.stays && dir && this.scene.people.includes(it) && !it.moved) this.scene.show(Object.assign(it, { dir }));
  }

  async search() {
    let { x, y } = this.hero, found = this.scene.rects.filter(r => this.runs(r, 'onlook') && !far(r.px, x, y) && !this.scene.apart(this.hero, r));
    if (found.length) await this.script(found[0].onlook, { from: found[0], button: 'j' });
    else this.say('Nothing catches your eye.');
  }

  stand() {
    for (let p of [this.hero, ...(this.followers || [])]) if (p?.walking) (p.walking = false), this.scene.show(p);
  }

  step = now => {
    if (this.gone) return;
    this.frame = requestAnimationFrame(this.step);
    let ms = Math.min(50, now - (this.last || now));
    this.last = now;
    if (!this.scene || !this.root.isConnected) return;
    this.scene.animate(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : now / 1000);
    this.walkers = this.walkers.filter(w => !w(ms));
    if (!this.paused) {
      this.play.seconds = (this.play.seconds || 0) + ms / 1000;
      if (!this.busy && !this.dark) this.steer(ms);
    }
    this.look();
  };

  walkers = []; // functions that move those whom scripts walk, called with ms. Done once they give true

  steer(ms) {
    let { hero, scene, engine } = this, { dir } = engine.input;
    if (!dir) return this.stand();
    let want = ((engine.input.isHeld('l') ? RUN : WALK) * ms) / 1000, came = scene.move(hero, dir, want);
    let walking = came > want / 20 || ms < 2;
    hero.walking = walking;
    scene.show(hero);
    this.lead(ms);
    let now = this.touching(), hit = now.find(r => !this.inside.has(r) && this.runs(r, 'ontouch'));
    this.inside = new Set(now);
    if (hit) return this.script(hit.ontouch, { from: hit, button: null });
    let portal = this.portal(came < want / 2);
    if (!portal) return;
    this.stand();
    this.go(portal.to, { at: [portal.x, portal.y, portal.up], dir: portal.dir, height: portal.height }).catch(err => this.engine._fail(new Error(`The portal to ${portal.to}: ${err.message}`, { cause: err })));
  }

  // Those who follow take the hero's way, a bit behind.
  lead(ms) {
    let { hero, trail, scene } = this, last = trail.at(-1);
    if (!this.followers.length) return;
    if (!last || Math.hypot(hero.x - last.x, hero.y - last.y) >= 2) trail.push({ x: hero.x, y: hero.y, up: hero.up, dir: hero.dir });
    if (trail.length > 400) trail.splice(0, 100);
    this.followers.forEach((p, i) => {
      let left = GAP * (i + 1), at = trail.length - 1;
      while (at > 0 && left > 0) left -= Math.hypot(trail[at].x - trail[at - 1].x, trail[at].y - trail[at - 1].y), at--;
      let to = left > 0 ? null : trail[at];
      p.walking = !!to && hero.walking && Math.hypot(to.x - p.x, to.y - p.y) > 0.1;
      if (to) Object.assign(p, to);
      scene.show(p);
    });
  }

  // The camera: the hero in the middle, but no further than the room's edges
  look() {
    let W = this.stage.clientWidth || innerWidth, H = this.stage.clientHeight || innerHeight, { width, height, el } = this.scene;
    let zoom = Math.max(H / (this.engine.config.view || 560), Math.min(W / width, H / height)), at = this.focus || this.hero, [x, y] = this.scene.spot(at.x, at.y, at.up);
    let place = (at, size, view) => (size * zoom <= view ? (view - size * zoom) / 2 : Math.min(0, Math.max(view - size * zoom, view / 2 - at * zoom)));
    let left = Math.round(place(x, width, W)), top = Math.round(place(y - 30, height, H)), key = [left, top, zoom].join();
    if (key === this.seen) return;
    this.seen = key;
    el.style.transform = `translate(${left}px, ${top}px) scale(${zoom})`;
  }
}

// From a point to a rectangle, 0 inside of it
let far = ({ x, y, w, h }, px, py) => Math.hypot(Math.max(x - px, 0, px - x - w), Math.max(y - py, 0, py - y - h));
