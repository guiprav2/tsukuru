// The Asset Library, pages/assets.html: every asset that bin/assets.mjs packed, each in a card with a view of it. Models and maps turn
// (helpers/asset_view.js), and sounds play (helpers/asset_sound.js). A ZIP is only fetched when its card comes near the viewport, or
// for a sound, when it's played.
import { assetUrl, fetchAsset, listAssets } from '../helpers/asset_files.js';
import { AssetSounds } from '../helpers/asset_sound.js';
import { Stage, panned } from '../helpers/asset_view.js';
import { isMobile } from '../helpers/device.js';
import { EFFECTS, beatAfter, namesIn } from '../helpers/footsteps.js';
import { Spectrum } from '../helpers/spectrum.js';

let NEAR = '500px 0px', KEPT = 10, AT_ONCE = 2; // cards that stay ready after they've gone out of reach, and ZIPs that load at once
let BEAT = 1000 / 12, TURNING = 280, CLOSEST = 12, SHARP = 2, MOST = 2.6e6; // ms, ms, times the usual size, canvas px per px, canvas px in all
let isSound = a => a.kind === 'music' || a.kind === 'sound';
let still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let limit = (n, least, most) => Math.min(most, Math.max(least, n));
export let sizeText = n => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
// Where the camera goes when it's dragged by some px: all the way around, also below and over the top. With land, it stays above that
export function tumbled({ yaw, pitch }, dx, dy, land) {
  let over = Math.abs(pitch) > 90 ? -1 : 1, to = pitch + dy * 0.4;
  return { yaw: yaw - dx * 0.5 * over, pitch: land ? limit(to, 4, 90) : to > 180 ? to - 360 : to <= -180 ? to + 360 : to };
}
// What steps, or sounds otherwise, in the frames of an animation that began since the last time: the names, and the frame that it's at now. seconds: how long it has played
export function treads(steps, last, seconds) {
  let { list } = steps, now = beatAfter(steps, seconds), names = [];
  if (list.length) for (let i = Math.max(last === undefined ? now : last + 1, now - 2); i <= now; i++) if (list[i % list.length]) names.push(list[i % list.length]);
  return { names, now };
}
// The next of the four usual angles, to one side
export let nextAngle = (yaw, by) => (by > 0 ? Math.floor(yaw / 90 + 0.001) + 1 : Math.ceil(yaw / 90 - 0.001) - 1) * 90;

export default class Assets {
  state = { sections: [], total: 0, loading: true, error: '', full: '' }; // full: the id of the card that fills the screen
  _cards = new Map(); // by asset id: { asset, box, canvas, near, seen, thing, eye, zoom, dirty, ... }

  _places = new Map(); // sections' elements, by id

  actions = {
    init: async () => {
      this._gone = false;
      if (this.state.sections.length) return;
      try {
        let sections = await listAssets(), ready = x => (x.zip ? { ...x, url: assetUrl(x), bytes: sizeText(x.size) } : x);
        // status: '', 'loading' or 'failed'. playing: '', 'loading' or 'on'
        this.state.sections = sections.map(s => ({ ...ready(s), assets: s.assets.map(a => ({ ...ready(a), sound: isSound(a), status: '', playing: '', animation: a.first || a.animations?.[0] || '', picked: false, heard: 0 })) }));
        this.state.total = sections.reduce((n, s) => n + s.assets.length, 0);
      } catch (err) { console.error(err), (this.state.error = "The list of assets can't be loaded right now. Try again in a moment."); }
      this.state.loading = false;
    },
    leave: () => {
      this._gone = true, clearTimeout(this._timer), cancelAnimationFrame(this._frame), (this._frame = this._timer = 0);
      this._sounds?.close(), this._stage?.end(), (this._sounds = this._stage = null);
      for (let s of this.state.sections) for (let a of s.assets) a.playing = '';
    },
    watch: (asset, box) => {
      let card = { asset, box, canvas: box.querySelector('canvas'), near: false, seen: false, thing: null, eye: null, zoom: 1, dirty: true, drawn: 0, fingers: new Map() };
      if (asset.sound) card.bars = new Spectrum();
      card.ctx = card.canvas.getContext('2d', { willReadFrequently: !asset.sound && isMobile() }), this._cards.set(asset.id, card), (box._asset = asset.id);
      this._near ??= new IntersectionObserver(list => this._moved(list, 'near'), { rootMargin: NEAR });
      this._seen ??= new IntersectionObserver(list => this._moved(list, 'seen'));
      this._sizes ??= new ResizeObserver(list => { for (let { target } of list) this._resize(this._cards.get(target._asset)); });
      for (let x of [this._near, this._seen, this._sizes]) x.observe(box);
      if (!asset.sound) this._listen(card);
    },
    forget: (asset, box) => {
      let card = this._cards.get(asset.id);
      for (let x of [this._near, this._seen, this._sizes]) x?.unobserve(box);
      if (card?.box === box) this._drop(card), this._cards.delete(asset.id);
    },
    // To the next usual angle on one side, with everything in the middle again
    turn: (asset, by) => {
      let card = this._cards.get(asset.id);
      if (!card?.thing) return;
      let from = card.eye, { home } = card.thing, yaw = nextAngle(card.turning ? card.turning.to.yaw : from.yaw, by);
      card.turning = { from, to: { yaw, pitch: 30, at: home.at }, since: performance.now() }, this._wake();
    },
    // Shows another of its animations, also where motion is reduced, because it was asked for
    animate: (asset, name) => {
      let card = this._cards.get(asset.id);
      asset.animation = name, (asset.picked = true), this._listenTo(asset);
      if (!card?.thing) return; // it starts with that one, once it's there
      try { card.thing = this._stage.animate(asset, card.thing), (card.eye = { ...card.eye, at: [...card.thing.home.at] }), (card.turning = null), (card.dirty = true), (this._walker = null); }
      catch (err) { console.error(asset.id, err), (asset.status = 'failed'), this._drop(card); }
      this._wake();
    },
    play: async asset => {
      let music = asset.kind === 'music', sounds = this._hearing(), all = this.state.sections.flatMap(s => s.assets);
      for (let a of all) if (a.kind === asset.kind) a.playing = '';
      asset.playing = 'loading', (asset.status = '');
      try {
        let on = await (music ? sounds.playMusic(asset) : sounds.playStep(asset));
        if (on && asset.playing) asset.playing = 'on'; // or it was stopped, or another was played, meanwhile
      } catch (err) { console.error(err), (asset.status = 'failed'), (asset.playing = ''); }
      this._wake();
    },
    stop: asset => { asset.playing = ''; if (asset.kind === 'music') this._sounds?.stopMusic(); else this._sounds?.stopStep(); this._wake(); },
    mark: (section, el) => { this._places.set(section.id, el); },
    goTo: section => { this._places.get(section.id)?.scrollIntoView({ behavior: still() ? 'auto' : 'smooth' }); },
    again: asset => { asset.status = ''; this._load(); },
    // Where the browser can't show it alone, as on iPhones or in some frames, it fills the page
    fill: async asset => {
      let { box } = this._cards.get(asset.id) || {};
      if (this.state.full === asset.id) return document.fullscreenElement ? document.exitFullscreen() : this._unfill();
      if (!box) return;
      this._onfull ||= () => { if (!document.fullscreenElement) this._unfill(); };
      document.addEventListener('fullscreenchange', this._onfull), this._onkey ||= ev => { if (ev.key === 'Escape') this._unfill(); };
      document.addEventListener('keydown', this._onkey), (this.state.full = asset.id);
      await box.requestFullscreen?.().catch(() => {});
      this._wake();
    },
  };

  _picks = 0;
  // Has a sprite's footsteps sound. Only once someone clicks it, because browsers allow no sound before
  _listenTo(asset) { asset.heard = ++this._picks, this._hearing().ready(); }
  _hearing() { return (this._sounds ||= new AssetSounds(() => this._wake())); }
  // The footsteps of the sprite that walks: of the one that was clicked last, or whose animation was picked
  _tread(now) {
    let { full } = this.state, [card] = [...this._cards.values()].filter(c => c.asset.heard && (c.asset.picked || !still()) && [c.thing?.steps, c.thing?.effects].some(x => x?.list.some(Boolean)) && (full ? c.asset.id === full : c.seen)).sort((a, b) => b.asset.heard - a.asset.heard);
    if (card !== this._walker) this._walker = card, (this._trod = this._rang = undefined);
    if (!card) return;
    let { names, now: at } = treads(card.thing.steps, this._trod, now / 1000);
    this._trod = at;
    // Sound effects are the same, but for their folder
    let rings = treads(card.thing.effects, this._rang, now / 1000);
    this._rang = rings.now;
    for (let name of rings.names.flatMap(namesIn)) this._sounds?.tread(name, card.thing.files, EFFECTS).catch(err => console.warn(`The effect "${name}" can't be played`, err));
    for (let name of names) this._sounds?.tread(name, card.thing.files).catch(err => console.warn(`The footstep "${name}" can't be played`, err));
  }

  _unfill() { if (!this.state.full) return; let card = this._cards.get(this.state.full); if (card && card.zoom < 1) card.zoom = 1; if (card?.asset.fixed && card.zoom === 1 && card.thing) card.eye = { ...card.thing.home }; if (card) card.dirty = true; this.state.full = ''; document.removeEventListener('fullscreenchange', this._onfull), document.removeEventListener('keydown', this._onkey), d.update(), this._wake(); }

  _moved(list, key) {
    for (let { target, isIntersecting } of list) { let card = this._cards.get(target._asset); if (card?.box === target) card[key] = isIntersecting, (card.last = performance.now()); }
    if (key === 'near') this._load();
    this._wake();
  }

  _resize(card) {
    if (!card) return;
    let { clientWidth: w, clientHeight: h } = card.box, by = Math.min(SHARP, devicePixelRatio || 1, Math.sqrt(MOST / Math.max(1, w * h)));
    [w, h] = [w, h].map(n => Math.round(n * by));
    if (!w || !h || (card.canvas.width === w && card.canvas.height === h)) return;
    Object.assign(card.canvas, { width: w, height: h }), Object.assign(card, { dirty: true, by }), this._frame && cancelAnimationFrame(this._frame), (this._frame = 0), this._paint(performance.now());
  }

  // Loads what's near the viewport, what's in it first
  _load() {
    let waiting = [...this._cards.values()].filter(c => c.near && !c.asset.sound && !c.thing && !c.asset.status).sort((a, b) => b.seen - a.seen || a.asset.size - b.asset.size);
    for (let card of waiting.slice(0, Math.max(0, AT_ONCE - (this._loading || 0)))) this._open(card);
  }
  async _open(card) {
    let { asset } = card, stage;
    this._loading = (this._loading || 0) + 1, (asset.status = 'loading'), d.update();
    try {
      let files = await fetchAsset(asset);
      if (this._gone || !card.near) return void (asset.status = '');
      stage = this._stage ||= Object.assign(new Stage({ sure: isMobile() }), { lost: () => this._relight() });
      let thing = await stage.open(asset, files);
      asset.status = '';
      if (this._gone || this._stage !== stage || this._cards.get(asset.id) !== card) return stage.close(asset, thing);
      card.thing = thing, (card.eye ||= { ...thing.home }), (card.dirty = true), this._spare();
    } catch (err) { console.error(asset.id, err), (asset.status = 'failed'), stage?.close(asset); }
    finally { this._loading--; if (!this._gone) d.update(), this._load(), this._wake(); }
  }
  // Lets go of cards that are long out of reach. Their last picture stays.
  _spare() { let far = [...this._cards.values()].filter(c => c.thing && !c.near).sort((a, b) => b.last - a.last); for (let c of far.slice(KEPT)) this._drop(c); }
  _drop(card) { if (card.thing) this._stage?.close(card.asset, card.thing), (card.thing = null); }
  // The browser took the graphics away
  _relight() { for (let c of this._cards.values()) this._drop(c); this._stage?.end(), (this._stage = null), setTimeout(() => !this._gone && this._load(), 500); }

  _listen(card) {
    let { canvas, fingers } = card, px = () => card.by || 1, full = () => this.state.full === card.asset.id;
    if (card.asset.animations) card.box.addEventListener('click', () => { this._listenTo(card.asset), this._wake(); });
    let spread = () => { let [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    canvas.addEventListener('pointerdown', ev => { if (!card.thing || ev.button > 0) return; canvas.setPointerCapture(ev.pointerId), fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }), (card.turning = null); });
    canvas.addEventListener('pointermove', ev => {
      let was = fingers.get(ev.pointerId);
      if (!was || !card.thing) return;
      let two = fingers.size === 2, before = two && spread(), dx = ev.clientX - was.x, dy = ev.clientY - was.y;
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (two) this._zoom(card, spread() / Math.max(1, before));
      else if (card.asset.fixed && card.zoom <= 1) return; // it's all there already
      else if (ev.shiftKey || card.asset.fixed) card.eye = { ...card.eye, at: panned({ ...card.eye, scale: this._scale(card) }, dx * px(), dy * px()) };
      else card.eye = { ...card.eye, ...tumbled(card.eye, dx, dy, card.thing.kind === 'zone') };
      card.dirty = true, this._wake();
    });
    for (let kind of ['pointerup', 'pointercancel']) canvas.addEventListener(kind, ev => fingers.delete(ev.pointerId));
    // A scroll of the page that passes over a card goes on, and so does one away from a card at its usual size
    this._onscroll ||= document.addEventListener('scroll', () => { this._scrolled = performance.now(); }, { capture: true, passive: true }) || true;
    canvas.addEventListener('wheel', ev => {
      let now = performance.now(), busy = now - (this._scrolled ?? -1e9) < 250 && now - (card.zoomed ?? -1e9) > 250;
      if (!card.thing || ev.ctrlKey || (!full() && (busy || (ev.deltaY > 0 && card.zoom <= 1)))) return;
      ev.preventDefault(), (card.zoomed = now);
      this._zoom(card, Math.exp(-limit(ev.deltaY * (ev.deltaMode ? 30 : 1), -150, 150) * 0.0018));
    }, { passive: false });
  }
  _zoom(card, by) { card.zoom = limit(card.zoom * by, this.state.full === card.asset.id ? 0.4 : 1, CLOSEST), (card.dirty = true); if (card.asset.fixed && card.zoom <= 1 && card.eye) card.eye = { ...card.thing.home }; if (card.asset.fixed) card.canvas.style.touchAction = card.zoom > 1 ? 'none' : ''; this._wake(); }
  _scale(card) { return this._stage.fit(card.thing, card.canvas.width, card.canvas.height) * card.zoom; }

  _wake() { if (!this._gone && !this._frame) clearTimeout(this._timer), (this._timer = 0), (this._frame = requestAnimationFrame(t => { this._frame = 0; this._paint(t); })); }

  // Draws every card that needs it, and only goes on by itself while something moves
  _paint(now) {
    if (this._gone) return;
    let { full } = this.state, soon = false, later = false, calm = still();
    for (let card of this._cards.values()) {
      if (full ? card.asset.id !== full : !card.seen && !card.near) continue;
      if (card.bars) { if (this._hear(card, now)) soon = true; continue; }
      if (!card.thing || !card.canvas.width) continue;
      if (card.turning) {
        let { from, to, since } = card.turning, k = calm ? 1 : limit((now - since) / TURNING, 0, 1), e = 1 - (1 - k) ** 3, mix = (a, b) => a + (b - a) * e;
        card.eye = { yaw: mix(from.yaw, to.yaw), pitch: mix(from.pitch, to.pitch), at: from.at.map((n, i) => mix(n, to.at[i])) }, (card.dirty = true);
        if (k === 1) card.turning = null, (card.eye.yaw = ((to.yaw % 360) + 360) % 360); else soon = true;
      }
      let moves = card.seen && (!calm || card.asset.picked) && (card.thing.moves || (full && card.thing.kind === 'zone'));
      if (moves && now - card.drawn >= BEAT - 4) card.dirty = true;
      later ||= moves;
      if (!card.dirty) continue;
      try {
        this._stage.paint(card.ctx, card.thing, { ...card.eye, scale: this._scale(card) }, now / 1000), Object.assign(card, { dirty: false, drawn: now });
      } catch (err) { console.error(card.asset.id, err), (card.asset.status = 'failed'), this._drop(card), d.update(); }
    }
    this._tread(now);
    if (soon) this._wake();
    else if (later && !this._timer) this._timer = setTimeout(() => { this._timer = 0; this._wake(); }, BEAT);
  }
  // Gives whether its bars still move
  _hear(card, now) {
    let { asset, bars, canvas, ctx } = card, beat = this._sounds?.beat(asset), on = this._sounds?.bars(asset), dt = Math.min(0.1, (now - (card.drawn || now)) / 1000), busy = beat ? (bars.show(beat), true) : bars.step(on, dt) || !!on || (asset.kind === 'sound' && asset.playing === 'on');
    if (canvas.width && (busy || card.busy || card.dirty)) bars.draw(ctx, canvas.width, canvas.height, { by: card.by, time: on && this._sounds.time(asset), idle: !busy });
    return Object.assign(card, { dirty: false, drawn: now, busy }), busy;
  }
}
