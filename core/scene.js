// A room as elements, for core/tsu_room.js: its painting, things with states, characters and effects. It shows them the
// way the room builder does.
import { LIVING, Pace, SCALE, drawAmbience, cleanEffect } from '../helpers/ambience.js';
import { autotile } from '../helpers/autotile.js';
import { stepOf, showCharacter } from '../helpers/characters.js';
import { turnWalk } from '../helpers/ways.js';
import { footOf, passes, slide, solidMap, standAt } from '../helpers/collision.js';
import { load, urlOf } from '../helpers/data.js';
import { loadFigure } from '../helpers/figures.js';
import { Living, mountLiving, mountRising, shakeAt, shakes, shownOn, sourceOf, trace } from '../helpers/living.js';
import { keepPicture } from '../helpers/pictures.js';
import { holds } from '../helpers/room_extras.js';
import { Target, apart } from '../helpers/room_events.js';
import { upgradeRoom } from '../helpers/room_format.js';
import { areaOfPerson, areaOfThing, arrange, baseOf, bounds, cutOf, FADE, floorCut, groundOf, outline, pictureOf, placeOf, placesOf, settle, startOf, swell, viewOf } from '../helpers/view.js';
import { Leash, flatStrings, frameShown, showStrings } from '../helpers/strings.js';
import { slug } from '../helpers/tips.js';

let COLORS = { glow: '#fbbf24', mist: '#cbd5e1', fireflies: '#d9f99d', embers: '#fb923c', smoke: '#94a3b8', leaves: '#a3a35a', eyes: '#fde047', glimmer: '#e0f2fe' }; // for effects without one

export default class Scene {
  // flags are the game's, and states what the player changed here: { [name of a rectangle, or its place without one]: name of its state }
  // root is the game's data folder (game/, or games/<id>/, …)
  static async load(id, { flags, states = {}, values = {}, root = 'game' }) {
    let folder = `${root}/rooms/${id}`, scene = new Scene();
    let room = upgradeRoom(await load(`${folder}/room.yaml`));
    room.images = room.images.filter(i => !i.side); // the others are for the room in 3D, seen from other sides
    Object.assign(scene, { id, room, flags, states, values, view: viewOf(room) });
    Object.assign(scene, { width: scene.view.width, height: scene.view.height, floor: scene.view.floor }); // of the picture, and of the floor, which rectangles and people are on
    scene.images = new Map(await Promise.all(room.images.map(async x => [x.id, await keepPicture(urlOf(`${folder}/${x.file}`))])));
    scene.rects = room.layers.flatMap(l => l.rects.filter(r => r.states || r.name || r.onprimary || r.ontouch || r.onlook).map(r => ({ ...r, from: r, kept: r.name || `@${l.id}:${r.x},${r.y}`, px: { x: r.x, y: r.y, w: r.w, h: r.h }, shape: outline(scene.view, r), box: bounds(outline(scene.view, r)) })));
    for (let r of scene.rects) if (r.states && r.kept in states) r.state = Math.max(0, r.states.findIndex(s => s.name === states[r.kept]));
    scene.now = new Map(scene.rects.map(r => [r.from, r])); // by the room's own rectangles, which stay as they were saved
    scene.build();
    await scene.cast();
    return scene;
  }

  covers = []; // the pieces of the painting over tall rectangles, which hide who's behind them
  parts = [];
  shaking = [];
  pace = new Pace();
  people = []; // { ...sprite, el, figure, sheet, walking, solid }. In isometric rooms, `up` is how high they are
  solids = null;
  lit = [];
  extra = new Map(); // effects that scripts add, by name

  build() {
    let { room, width, height } = this;
    this.el = d.el('div', { class: `Room-scene Room-scene--${slug(this.id)} absolute left-0 top-0 origin-top-left isolate will-change-transform` });
    Object.assign(this.el.style, { width: width + 'px', height: height + 'px' });
    let used = new Set(room.layers.flatMap(l => l.rects).flatMap(r => (r.states || []).flatMap(s => [s.image, ...(s.frames || [])])));
    // Upper floors of a building have pictures of their own, which show on the boxes that begin that high (see pictureOf).
    this.floors = room.images.filter(i => i.from && i.visible);
    this.at = new Map(room.images.map(i => [this.images.get(i.id), i.at]));
    for (let { id, visible, from, at } of room.images) {
      if (!visible || from || used.has(id)) continue;
      let img = d.el('img', { class: 'absolute inset-0 size-full max-w-none object-cover select-none', alt: '', draggable: false });
      img.src = this.images.get(id).src;
      if (at) Object.assign(img.style, { inset: 'auto', left: at.x + 'px', top: at.y + 'px', width: at.w + 'px', height: at.h + 'px', objectFit: 'fill' });
      this.el.append(img);
      this.light(this.el, id);
    }
    for (let r of this.rects) {
      // Also an element for things that only have a name, so that tips can point at them
      let el = d.el('div', { class: `Room-thing${r.name ? ` Room-thing--${slug(r.name)}` : ''} absolute overflow-hidden pointer-events-none` });
      Object.assign(el.style, { left: r.box.x + 'px', top: r.box.y + 'px', width: r.box.w + 'px', height: r.box.h + 'px' });
      if (this.view.iso) el.style.clipPath = `polygon(${r.shape.map(([x, y]) => `${x - r.box.x}px ${y - r.box.y}px`).join(', ')})`;
      this.el.append((r.el = el));
      if (r.states) el.append((r.canvas = d.el('canvas', { class: 'absolute max-w-none' })));
    }
    if (this.view.iso) {
      this.high = groundOf(room.layers);
      this.places = placesOf(room.layers.filter(l => l.visible).flatMap(l => l.rects));
      let shown = room.images.filter(i => i.visible && !i.from && !used.has(i.id)).map(i => this.images.get(i.id));
      this.boxes = settle(room.layers.filter(l => l.visible).flatMap(l => l.rects));
      for (let rect of this.boxes.filter(r => !r.states)) {
        let own = pictureOf(this.floors, rect), shape = own ? swell(outline(this.view, rect)) : outline(this.view, rect), box = bounds(shape), el = d.el('div', { class: 'Room-cover absolute overflow-hidden pointer-events-none' });
        Object.assign(el.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
        for (let img of own ? [this.images.get(own.id)] : shown) {
          let canvas = d.el('canvas', { class: 'absolute max-w-none' });
          el.append(canvas);
          this.draw({ canvas, box, cut: shape }, img); // cut out once, not by the browser each time that it draws them
        }
        for (let id of own ? [own.id] : room.images.filter(i => shown.includes(this.images.get(i.id))).map(i => i.id)) this.light(el, id, box, shape);
        this.el.append(el);
        this.covers.push({ el, area: rect, own, shape: outline(this.view, rect) });
      }
    }
    for (let effect of room.effects || []) if (effect.image && !LIVING.includes(effect.kind)) {
      let el = d.el('canvas', { class: 'Room-rising absolute max-w-none pointer-events-none' });
      this.moving.push({ el, effect, rises: true, show: mountRising(el, effect) });
      this.el.append(el);
    }
    this.sky = d.el('canvas', { class: 'Room-effects absolute inset-0 size-full mix-blend-screen pointer-events-none [image-rendering:pixelated]' });
    Object.assign(this.sky, { width: width * SCALE, height: height * SCALE });
    this.sky.style.zIndex = 100000;
    this.el.append(this.sky);
    this.refresh();
  }

  moving = []; // { el, effect, show(t), rises } for each effect that belongs to a picture (helpers/living.js)
  living = new Map(); // by effect

  // Puts the effects that change an image over it, or over a part of it
  light(parent, id, box, shape) {
    for (let effect of this.room.effects || []) {
      if (effect.image !== id || !LIVING.includes(effect.kind) || effect.kind === 'shake' || !shownOn(effect, box)) continue;
      let img = this.images.get(id), el = d.el('canvas', { class: 'Room-light absolute max-w-none pointer-events-none' });
      if (!this.living.has(effect)) this.living.set(effect, new Living(effect, img, this.at.get(img), this));
      parent.append(el);
      this.moving.push({ el, effect, parent: box && parent, show: mountLiving(el, this.living.get(effect), box, shape) });
    }
  }

  // The effects that show in the states there are now, and things' depth
  refresh() {
    let on = new Set(this.rects.filter(r => r.states).map(r => r.states[r.state].name));
    let now = (this.room.effects || []).filter(e => !e.when || on.has(e.when));
    for (let x of this.moving) x.el.style.display = now.includes(x.effect) ? '' : 'none';
    this.shaking = now.filter(e => e.kind === 'shake');
    this.lit = [...now.filter(e => !e.image), ...this.extra.values()];
    for (let r of this.rects) if (r.states) {
      let s = r.states[r.state];
      r.frames = [s.image, ...(s.frames || [])].map(id => this.images.get(id)).filter(Boolean);
      r.shown = null;
      r.base = s.solid > 0 ? baseOf(this.view.iso, r.px, s.solid) : null; // who's behind it is hidden by it
      r.area = areaOfThing(r, s.solid, this.places?.get(r.from));
      r.el.style.zIndex = r.base ? Math.round(r.px.y + r.px.h) : 0; // unless isometric: see arrange
      if (!r.frames.length) r.canvas.width = r.canvas.width; // clears it
    }
    this.solids = null;
    this.tick = -1;
    this.arrange();
  }

  effect(name, effect) {
    if (effect) {
      // Cut off at the room's edges
      let [x, y, w, h] = ['x', 'y', 'w', 'h'].map(k => Math.round(effect[k])), left = Math.max(0, x), top = Math.max(0, y);
      let box = { x: left, y: top, w: Math.min(this.width, x + w) - left, h: Math.min(this.height, y + h) - top };
      let whole = cleanEffect({ color: COLORS[effect.kind], strength: 1, ...effect, ...box }, this.width, this.height);
      if (!whole) throw new Error(`${this.id}: the effect "${name}" can't be right (see helpers/ambience.js)`);
      this.extra.set(name, whole);
    }
    else this.extra.delete(name);
    this.refresh();
  }

  named(name) { return this.rects.filter(r => r.name === name); }
  stateOf(name) { let r = this.named(name).find(r => r.states); return r?.states[r.state].name; }

  setState(name, state) {
    let list = this.named(name).filter(r => r.states);
    if (!list.length) throw new Error(`${this.id}: nothing with states is called "${name}"`);
    for (let r of list) {
      let i = r.states.findIndex(s => s.name === state);
      if (i < 0) throw new Error(`${this.id}: "${name}" has no state "${state}", only ${r.states.map(s => s.name).join(', ')}`);
      r.state = i;
    }
    this.states[name] = state;
    this.refresh();
  }

  // What an event of a rectangle or a character has as its target (helpers/room_events.js)
  targetOf(it) {
    return new Target(it, state => {
      if (it.name) return this.setState(it.name, state);
      it.state = it.states.findIndex(s => s.name === state), (this.states[it.kept] = state), this.refresh();
    });
  }

  // Brings in the characters whose conditions hold, and takes the others away. Those there already stay as they are.
  async cast() {
    for (let s of this.room.sprites) {
      let there = this.people.find(p => p.id === s.id), here = holds(s.when, this.flags) && s.name !== 'hero'; // that one only says where the hero starts
      if (there && !here) this.leave(there);
      if (!there && here) await this.add({ solid: true, ...s });
    }
  }

  async add({ sheet, model, x, y, dir = 'down', height = 88, ...rest }) {
    if (model && this.values[rest.name]) rest.values = { ...rest.values, ...this.values[rest.name] }; // what scripts changed, by name
    let person = { ...rest, ...(model ? { model } : { sheet }), x, y, dir, height, walking: false, look: await loadFigure({ sheet, model, values: rest.values }, this.view.iso) };
    person.el = d.el('div', { class: `Room-person${person.name ? ` Room-person--${slug(person.name)}` : ''} absolute size-0` });
    person.figure = d.el('div', { class: 'absolute' });
    person.el.append(person.figure);
    this.people.push(person);
    this.el.append(person.el);
    this.show(person);
    this.solids = null;
    return person;
  }

  // Changes variables of someone's 3D model (helpers/variables.js), such as what they hold
  async vary(person, values) {
    let now = { ...person.values, ...values };
    person.look = await loadFigure({ model: person.model, values: now }, this.view.iso);
    person.values = now;
    this.show(person);
  }

  leave(person) {
    person.el.remove();
    this.people = this.people.filter(p => p !== person);
    this.solids = null;
  }

  person(name) { return this.people.find(p => p.name === name); }

  // How high the ground is somewhere on the floor, and where that is on the picture. Where there's a bridge, that's on top
  // of it, or with `up`, where someone would stand who's that high.
  heightAt(x, y, up) { return standAt({ ground: this.high }, x, y, 0, up); }
  spot(x, y, up) {
    let [left, top] = this.view.to(x, y);
    return [left, top - this.heightAt(x, y, up)];
  }

  // Whether a bridge is between someone and a rectangle, or someone else, at the place where that is
  apart(p, x) { return apart(this.high, this.places, p, x.from || x, x.figure ? x.up || 0 : undefined); }

  show(p) {
    if (this.high) p.up = this.heightAt(p.x, p.y, p.up);
    let [left, top] = this.spot(p.x, p.y, p.up);
    p.el.style.left = Math.round(left) + 'px';
    p.el.style.top = Math.round(top) + 'px';
    if (!this.view.iso) p.el.style.zIndex = p.z ?? Math.round(p.y) - (p.follows ? 1 : 0);
    else this.arrange();
    Object.assign(p.figure.style, { transform: `${p.float ? `translateY(${-p.float}px)` : ''} ${p.lying ? `translateY(${-p.height * 0.18}px) rotate(-90deg)` : ''}`, filter: p.filter || '', opacity: p.alpha ?? 1, transition: 'opacity 0.5s, transform 0.4s' });
    showCharacter(p.figure, p.look, p, p.walking);
  }

  // Who and what is in front of whom, where the floor isn't seen from the top
  arrange() {
    if (!this.view.iso) return;
    let areaOf = x => x.area || areaOfPerson(x.x - (x.follows ? 1 : 0), x.y - (x.follows ? 1 : 0), x.up || 0, this.high?.over(x.x, x.y, x.up || 0));
    arrange([...this.covers, ...this.rects.filter(r => r.states), ...this.people], areaOf).forEach((x, i) => { x.el.style.zIndex = x.z ?? i + 1; });
    if (this.floors.length) this.openUp(areaOf);
    // What rises is right in front of the box that it comes from.
    for (let x of this.moving) if (x.rises) {
      let from = this.covers.filter(c => (c.own ? c.own.id === x.effect.image : !this.floors.some(f => f.id === x.effect.image))).sort((a, b) => a.el.style.zIndex - b.el.style.zIndex), source = sourceOf(x.effect, this.view, from.map(c => c.area)), cover = from.find(c => c.area === source);
      Object.assign(x.el.style, { zIndex: cover?.el.style.zIndex ?? 0, transition: FADE, opacity: cover?.el.style.opacity ?? '' });
    }
  }

  openUp(areaOf) {
    // Floors over the hero that hide them come off, with everything on those.
    let hero = this.person('hero'), cut = hero && floorCut(this.floors, cutOf({ x: hero.x, y: hero.y, z: hero.up || 0 }, hero.height, this.boxes), hero.up || 0);
    for (let x of [...this.covers, ...this.rects.filter(r => r.states), ...this.people]) {
      let off = !(this.covers.includes(x) && !x.own) && startOf(areaOf(x)) >= cut;
      Object.assign(x.el.style, { transition: FADE, opacity: off ? 0 : '' });
    }
  }

  // Where nobody can walk. Everyone who's `solid` blocks the others, so it's one map for each who walks.
  solidsFor(walker) {
    if (!this.solids) {
      this.solids = new Map();
      let shapes = new Map(), shapesOf = l => shapes.get(l) || shapes.set(l, autotile(l.rects, this.floor.width, this.floor.height, this.room.tile)).get(l);
      let layers = this.room.layers.filter(l => l.visible).map(l => ({ ...l, rects: l.rects.map(r => (r.states ? { ...r, state: this.now.get(r).state } : r)) }));
      this.ground = solidMap(this.floor, { ...this.view, ground: this.high }, { layers, solid: this.room.solid, shapesOf });
    }
    let others = this.people.filter(p => p.solid && p !== walker && !passes(p, walker)), key = others.map(p => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '), had = this.solids.get(walker);
    if (had?.key === key) return had.map;
    let storeys = this.ground.storeys.map(s => ({ ...s, solid: s.solid.slice() })), { width, height } = this.floor, { iso } = this.view;
    for (let p of others) {
      let foot = footOf(iso, p.height), rx = foot.x * 1.2, ry = foot.y * (iso ? 1.2 : 1.6);
      for (let y = Math.max(0, Math.floor(p.y - ry)); y < Math.min(height, p.y + ry); y++) {
        for (let x = Math.max(0, Math.floor(p.x - rx)); x < Math.min(width, p.x + rx); x++) if (((x - p.x) / rx) ** 2 + ((y - p.y) / ry) ** 2 <= 1) for (let { solid } of storeys) solid[y * width + x] = 255;
      }
    }
    let map = { width, height, solid: storeys[0].solid, storeys, iso, ground: this.high };
    this.solids.set(walker, { key, map });
    return map;
  }

  // Which way a direction goes on the floor, for someone
  step(p, dir) { return stepOf(this.view, p.sheet, dir); }

  // Moves someone up to `far` px, or less along what's in the way. Gives how far they came.
  move(p, dir, far, { through = false } = {}) {
    let [ux, uy] = this.step(p, dir), { x, y } = p;
    turnWalk(p, dir);
    p.dir = dir;
    let leash = new Leash({
      view: this.view, sprites: this.people, taut: this.taut, body: q => q, modelOf: q => q.look?.model,
      go: (q, at, vx, vy, more) => {
        let from = [q.x, q.y];
        if (through) (q.x += vx * more), (q.y += vy * more); else slide(this.solidsFor(q), q, q.height, vx, vy, more);
        q.x = Math.min(this.floor.width, Math.max(0, q.x)), q.y = Math.min(this.floor.height, Math.max(0, q.y));
        if (Math.hypot(q.x - from[0], q.y - from[1]) > more / 20) this.towed.set(q, performance.now()), (q.walking = true);
        this.show(q);
      },
    }, p);
    if (through) (p.x += ux * far), (p.y += uy * far);
    else slide(this.solidsFor(p), p, p.height, ux, uy, far);
    p.x = Math.min(this.floor.width, Math.max(0, p.x));
    p.y = Math.min(this.floor.height, Math.max(0, p.y));
    leash.pull(far);
    if (through && this.high) p.up = this.heightAt(p.x, p.y, p.up);
    return Math.hypot(p.x - x, p.y - y);
  }

  // Strings between the hands of those that are 3D models
  strings = new Map();
  taut = new Set();
  towed = new Map(); // those pulled along on a string, and when they last moved
  tie() {
    for (let [p, at] of this.towed) if (performance.now() - at > 100) this.towed.delete(p), (p.walking = false), this.people.includes(p) && this.show(p);
    if (!this.towed.size) this.taut.clear();
    if (!this.strings.size && !this.people.some(p => p.string)) return;
    let list = flatStrings(this.people, p => ({ sheet: p.look, walks: p.walking, beat: frameShown(p.figure, p.look, p.walking) }), this.view, this.high && ((x, y, up) => this.heightAt(x, y, up)), this.taut);
    showStrings(list, p => [p.el, p.figure], this.strings);
  }

  // What moves by itself, at a time in seconds
  animate(t) {
    this.tie();
    for (let r of this.rects) {
      if (!r.frames?.length) continue;
      let img = r.frames[Math.floor(t * (r.states[r.state].fps || 6)) % r.frames.length];
      if (img !== r.shown) this.draw(r, (r.shown = img));
    }
    if (!this.pace.due(performance.now()) && this.tick !== -1) return;
    this.tick = 0;
    for (let x of this.moving) if (x.el.style.display !== 'none' && (x.parent || x.el).style.opacity !== '0') x.show(t);
    for (let e of this.shaking) for (let c of this.covers) if ((!c.own || c.own.id === e.image) && shakes(e, c.shape)) c.el.style.translate = shakeAt(e, t).map(n => n + 'px').join(' ');
    this.sky.style.display = this.lit.length ? '' : 'none'; // blending takes long, even with nothing in it
    if (this.lit.length) drawAmbience(this.sky, this.lit, t);
  }

  // The part of an image under a rectangle
  draw({ canvas, box, cut }, img) {
    let place = placeOf(img, this, this.at.get(img)), byX = place.w / img.naturalWidth, byY = place.h / img.naturalHeight;
    let left = (box.x - place.x) / byX, top = (box.y - place.y) / byY;
    let x = Math.floor(left), y = Math.floor(top), w = Math.ceil(left + box.w / byX) - x, h = Math.ceil(top + box.h / byY) - y;
    Object.assign(canvas, { width: w, height: h });
    let ctx = canvas.getContext('2d');
    if (cut) trace(ctx, cut.map(p => [(p[0] - place.x) / byX - x, (p[1] - place.y) / byY - y])), ctx.clip();
    ctx.drawImage(img, -x, -y);
    Object.assign(canvas.style, { left: (x - left) * byX + 'px', top: (y - top) * byY + 'px', width: w * byX + 'px', height: h * byY + 'px' });
  }
}
