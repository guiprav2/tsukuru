// A room as elements, for core/tsu_room.js: its painting, things with states, characters and effects. It shows them the
// way the room builder does.
import { SCALE, drawAmbience, cleanEffect } from '../helpers/ambience.js';
import { autotile } from '../helpers/autotile.js';
import { loadCharacter, stepOf, showCharacter } from '../helpers/characters.js';
import { footOf, paintSolids, slide, solidMap } from '../helpers/collision.js';
import { load, urlOf } from '../helpers/data.js';
import { keepPicture } from '../helpers/pictures.js';
import { holds } from '../helpers/room-extras.js';
import { upgradeRoom } from '../helpers/room-format.js';
import { areaOfPerson, areaOfThing, arrange, baseOf, bounds, groundOf, outline, settle, viewOf } from '../helpers/view.js';
import { slug } from '../helpers/tips.js';

let COLORS = { glow: '#fbbf24', mist: '#cbd5e1', fireflies: '#d9f99d', embers: '#fb923c', smoke: '#94a3b8', leaves: '#a3a35a', eyes: '#fde047', glimmer: '#e0f2fe' }; // for effects without one

export default class Scene {
  // flags are the game's, and states what the player changed here: { [name of a rectangle]: name of its state }
  // root is the game's data folder (game/, or games/<id>/, …)
  static async load(id, { flags, states = {}, root = 'game' }) {
    let folder = `${root}/rooms/${id}`, scene = new Scene();
    let room = upgradeRoom(await load(`${folder}/room.json`));
    Object.assign(scene, { id, room, flags, states, view: viewOf(room) });
    Object.assign(scene, { width: scene.view.width, height: scene.view.height, floor: scene.view.floor }); // of the picture, and of the floor, which rectangles and people are on
    scene.images = new Map(await Promise.all(room.images.map(async x => [x.id, await keepPicture(urlOf(`${folder}/${x.file}`))])));
    scene.rects = room.layers.flatMap(l => l.rects.filter(r => r.states || r.name || r.onaction || r.ontouch || r.onlook).map(r => ({ ...r, from: r, px: { x: r.x, y: r.y, w: r.w, h: r.h }, shape: outline(scene.view, r), box: bounds(outline(scene.view, r)) })));
    for (let r of scene.rects) if (r.states && r.name in states) r.state = Math.max(0, r.states.findIndex(s => s.name === states[r.name]));
    scene.now = new Map(scene.rects.map(r => [r.from, r])); // by the room's own rectangles, which stay as they were saved
    scene.build();
    await scene.cast();
    return scene;
  }

  covers = []; // the pieces of the painting over tall rectangles, which hide who's behind them
  parts = [];
  people = []; // { ...sprite, el, figure, sheet, walking, solid }
  solids = null;
  lit = [];
  extra = new Map(); // effects that scripts add, by name

  build() {
    let { room, width, height } = this;
    this.el = d.el('div', { class: `Room-scene Room-scene--${slug(this.id)} absolute left-0 top-0 origin-top-left isolate will-change-transform` });
    Object.assign(this.el.style, { width: width + 'px', height: height + 'px' });
    let used = new Set(room.layers.flatMap(l => l.rects).flatMap(r => (r.states || []).flatMap(s => [s.image, ...(s.frames || [])])));
    for (let { id, visible } of room.images) {
      if (!visible || used.has(id)) continue;
      let img = d.el('img', { class: 'absolute inset-0 size-full max-w-none object-cover select-none', alt: '', draggable: false });
      img.src = this.images.get(id).src;
      this.el.append(img);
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
      let shown = room.images.filter(i => i.visible && !used.has(i.id)).map(i => this.images.get(i.id));
      for (let rect of settle(room.layers.filter(l => l.visible).flatMap(l => l.rects)).filter(r => !r.states)) {
        let shape = outline(this.view, rect), box = bounds(shape), el = d.el('div', { class: 'Room-cover absolute overflow-hidden pointer-events-none' });
        Object.assign(el.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px', clipPath: `polygon(${shape.map(([x, y]) => `${x - box.x}px ${y - box.y}px`).join(', ')})` });
        for (let img of shown) {
          let canvas = d.el('canvas', { class: 'absolute max-w-none' });
          el.append(canvas);
          this.draw({ canvas, box }, img);
        }
        this.el.append(el);
        this.covers.push({ el, area: rect });
      }
    }
    this.sky = d.el('canvas', { class: 'Room-effects absolute inset-0 size-full mix-blend-screen pointer-events-none [image-rendering:pixelated]' });
    Object.assign(this.sky, { width: width * SCALE, height: height * SCALE });
    this.sky.style.zIndex = 100000;
    this.el.append(this.sky);
    this.refresh();
  }

  // The effects that show in the states there are now, and things' depth
  refresh() {
    let on = new Set(this.rects.filter(r => r.states).map(r => r.states[r.state].name));
    this.lit = [...(this.room.effects || []).filter(e => !e.when || on.has(e.when)), ...this.extra.values()];
    for (let r of this.rects) if (r.states) {
      let s = r.states[r.state];
      r.frames = [s.image, ...(s.frames || [])].map(id => this.images.get(id)).filter(Boolean);
      r.shown = null;
      r.base = s.solid > 0 ? baseOf(this.view.iso, r.px, s.solid) : null; // who's behind it is hidden by it
      r.area = areaOfThing(r, s.solid);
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

  // Brings in the characters whose conditions hold, and takes the others away. Those there already stay as they are.
  async cast() {
    for (let s of this.room.sprites) {
      let there = this.people.find(p => p.id === s.id), here = holds(s.when, this.flags) && s.name !== 'hero'; // that one only says where the hero starts
      if (there && !here) this.leave(there);
      if (!there && here) await this.add({ solid: true, ...s });
    }
  }

  async add({ sheet, x, y, dir = 'down', height = 88, ...rest }) {
    let person = { ...rest, sheet, x, y, dir, height, walking: false, look: await loadCharacter(sheet) };
    person.el = d.el('div', { class: `Room-person${person.name ? ` Room-person--${slug(person.name)}` : ''} absolute size-0` });
    person.figure = d.el('div', { class: 'absolute' });
    person.el.append(person.figure);
    this.people.push(person);
    this.el.append(person.el);
    this.show(person);
    this.solids = null;
    return person;
  }

  leave(person) {
    person.el.remove();
    this.people = this.people.filter(p => p !== person);
    this.solids = null;
  }

  person(name) { return this.people.find(p => p.name === name); }

  // How high the ground is somewhere on the floor, and where that is on the picture
  heightAt(x, y) { return this.high?.(x, y) || 0; }
  spot(x, y) {
    let [left, top] = this.view.to(x, y);
    return [left, top - this.heightAt(x, y)];
  }

  show(p) {
    let [left, top] = this.spot(p.x, p.y);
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
    let areaOf = x => x.area || areaOfPerson(x.x - (x.follows ? 1 : 0), x.y - (x.follows ? 1 : 0), this.heightAt(x.x, x.y));
    arrange([...this.covers, ...this.rects.filter(r => r.states), ...this.people], areaOf).forEach((x, i) => { x.el.style.zIndex = x.z ?? i + 1; });
  }

  // Where nobody can walk. Everyone who's `solid` blocks the others, so it's one map for each who walks.
  solidsFor(walker) {
    if (!this.solids) {
      this.solids = new Map();
      let shapes = new Map(), shapesOf = l => shapes.get(l) || shapes.set(l, autotile(l.rects, this.floor.width, this.floor.height, this.room.tile)).get(l);
      let layers = this.room.layers.filter(l => l.visible).map(l => ({ ...l, rects: l.rects.map(r => (r.states ? { ...r, state: this.now.get(r).state } : r)) }));
      this.ground = solidMap(this.floor, { ...this.view, ground: this.high }, ctx => paintSolids(ctx, { layers, solid: this.room.solid, shapesOf, iso: this.view.iso }));
    }
    let key = this.people.filter(p => p.solid && p !== walker).map(p => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '), had = this.solids.get(walker);
    if (had?.key === key) return had.map;
    let solid = this.ground.solid.slice(), { width, height } = this.floor, { iso } = this.view;
    for (let p of this.people) {
      if (!p.solid || p === walker) continue;
      let foot = footOf(iso, p.height), rx = foot.x * 1.2, ry = foot.y * (iso ? 1.2 : 1.6);
      for (let y = Math.max(0, Math.floor(p.y - ry)); y < Math.min(height, p.y + ry); y++) {
        for (let x = Math.max(0, Math.floor(p.x - rx)); x < Math.min(width, p.x + rx); x++) if (((x - p.x) / rx) ** 2 + ((y - p.y) / ry) ** 2 <= 1) solid[y * width + x] = 255;
      }
    }
    let map = { width, height, solid, iso, ground: this.high };
    this.solids.set(walker, { key, map });
    return map;
  }

  // Which way a direction goes on the floor, for someone
  step(p, dir) { return stepOf(this.view, p.sheet, dir); }

  // Moves someone up to `far` px, or less along what's in the way. Gives how far they came.
  move(p, dir, far, { through = false } = {}) {
    let [ux, uy] = this.step(p, dir), { x, y } = p;
    if (dir !== p.dir) p.side = p.straight = 0;
    p.dir = dir;
    if (through) (p.x += ux * far), (p.y += uy * far);
    else slide(this.solidsFor(p), p, p.height, ux, uy, far);
    p.x = Math.min(this.floor.width, Math.max(0, p.x));
    p.y = Math.min(this.floor.height, Math.max(0, p.y));
    return Math.hypot(p.x - x, p.y - y);
  }

  // What moves by itself, at a time in seconds
  animate(t) {
    for (let r of this.rects) {
      if (!r.frames?.length) continue;
      let img = r.frames[Math.floor(t * (r.states[r.state].fps || 6)) % r.frames.length];
      if (img !== r.shown) this.draw(r, (r.shown = img));
    }
    let tick = Math.floor(t * 15);
    if (tick === this.tick) return;
    this.tick = tick;
    drawAmbience(this.sky, this.lit, t);
  }

  // The part of an image under a rectangle. The image covers the room, centered.
  draw({ canvas, box }, img) {
    let by = Math.max(this.width / img.naturalWidth, this.height / img.naturalHeight);
    let left = (img.naturalWidth - this.width / by) / 2 + box.x / by, top = (img.naturalHeight - this.height / by) / 2 + box.y / by;
    let x = Math.floor(left), y = Math.floor(top), w = Math.ceil(left + box.w / by) - x, h = Math.ceil(top + box.h / by) - y;
    Object.assign(canvas, { width: w, height: h });
    canvas.getContext('2d').drawImage(img, -x, -y);
    Object.assign(canvas.style, { left: (x - left) * by + 'px', top: (y - top) * by + 'px', width: w * by + 'px', height: h * by + 'px' });
  }
}
