// Points at parts of the page for the user: a box of text with an arrow, and a ring around the part. The harness uses it
// (ui.tip), and so can tours. Every part of the pages has a semantic class to find it by, Block-element--modifiers, such
// as Room-thing--fountain. Names in modifiers are snake_case: see slug.
import { fontClass } from './fonts.js';

let NAME = /^[A-Z][A-Za-z0-9]*-[a-z]/, SIDES = ['top', 'bottom', 'right', 'left'];
export let slug = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || '_';

let visible = el => {
  let r = el.getBoundingClientRect();
  return (r.width > 0 || r.height > 0) && el.checkVisibility({ visibilityProperty: true });
};

function find(target) {
  let sel = NAME.test(target) ? '.' + CSS.escape(target) : target;
  try {
    return [...document.querySelectorAll(sel)].find(el => !el.closest('.Tips') && visible(el)) || null;
  } catch {
    throw new Error(`"${target}" is neither a semantic class nor a CSS selector`);
  }
}

// Every semantic class that shows now, optionally only those starting with prefix
export function targets(prefix = '') {
  let out = new Set();
  for (let el of document.querySelectorAll('[class]')) {
    if (el.closest('.Tips') || !visible(el)) continue;
    for (let c of el.classList) if (NAME.test(c) && c.startsWith(prefix)) out.add(c);
  }
  return [...out].sort();
}

// What the user pressed: the most specific semantic class of the element, or of the nearest one around it that has any
export function touched(el) {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.closest?.('.Tips')) return null;
    let names = [...(el.classList || [])].filter(c => NAME.test(c));
    if (!names.length) continue;
    let text = (el.innerText || el.getAttribute('title') || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return { target: names.find(c => c.includes('--')) || names[0], ...(text && { text }) };
  }
  return null;
}

let last = null;
addEventListener('pointerdown', ev => { let hit = touched(ev.target); if (hit) last = { ...hit, at: Date.now() }; }, true);
export let lastTouched = () => last && { target: last.target, text: last.text, secondsAgo: Math.round((Date.now() - last.at) / 1000) };

let tips = [], next = 1, layer = null, frame = 0;

// Shows a tip until untip, or for `duration` seconds. With an id that's showing, takes its place. reveal(target) can
// bring a part that isn't on the page yet into it first, like one in a closed menu. With wait, it's done once it's gone.
export async function tip({ target, text = '', title = '', duration, side = 'auto', id, wait, font }, reveal) {
  if (!target) throw new Error('Say what to point at: a semantic class (see ui.targets) or a CSS selector');
  if (side !== 'auto' && !SIDES.includes(side)) throw new Error(`side is auto, ${SIDES.join(', ')}`);
  await reveal?.(target);
  let el = find(target);
  if (!el) {
    let near = NAME.test(target) ? targets(target.split('--')[0]) : [];
    if (!near.length && NAME.test(target)) near = targets(target.split('-')[0] + '-');
    throw new Error(`Can't find ${target} on the page.${near.length ? ` There's ${near.slice(0, 12).join(', ')}` : ' Try ui.targets'}`);
  }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  if (id !== undefined) untip(id);
  id ??= next++;
  if (!layer) {
    layer = d.el('div', { class: 'Tips fixed inset-0 z-[1000] pointer-events-none overflow-hidden', 'aria-live': 'polite' });
    (document.querySelector('dialog[open]') || document.body).append(layer);
  }
  let ring = d.el('div', { class: 'absolute rounded-lg ring-4 ring-amber-400 shadow-[0_0_24px_4px_rgba(251,191,36,0.6)] animate-pulse' });
  let arrow = d.el('span', { class: 'absolute size-3 rotate-45 bg-stone-900' });
  let box = d.el('div', { class: `${fontClass(font)} absolute w-max max-w-sm rounded-lg bg-stone-900 px-4 py-3 text-base leading-snug text-white shadow-2xl` }, [
    arrow, title && d.el('strong', { class: 'relative mb-1 block text-lg font-semibold' }, String(title)),
    d.el('span', { class: 'relative block whitespace-pre-line' }, String(text)),
  ].filter(Boolean));
  let mine = { id, target, side, ring, box, arrow };
  tips.push(mine);
  layer.append(ring, box);
  frame ||= requestAnimationFrame(follow);
  if (duration) {
    let gone = new Promise(done => (mine.timer = setTimeout(() => { untip(id); done(); }, Math.max(0.2, +duration || 0) * 1000)));
    if (wait) await gone;
  }
  return { id, target };
}

// Hides a tip, or all of them.
export function untip(id) {
  let gone = tips.filter(x => id === undefined || String(x.id) === String(id));
  for (let x of gone) clearTimeout(x.timer), x.ring.remove(), x.box.remove();
  tips = tips.filter(x => !gone.includes(x));
  if (!tips.length) layer?.remove(), (layer = null);
  return { hidden: gone.length };
}

function follow() {
  frame = tips.length ? requestAnimationFrame(follow) : 0;
  for (let x of tips) place(x);
}

function place({ target, side, ring, box, arrow }) {
  let el = find(target), r = el?.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  let off = !r || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W;
  ring.style.visibility = box.style.visibility = off ? 'hidden' : 'visible';
  if (off) return;
  let px = n => n + 'px', clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  Object.assign(ring.style, { left: px(r.left - 4), top: px(r.top - 4), width: px(r.width + 8), height: px(r.height + 8) });
  let w = box.offsetWidth, h = box.offsetHeight, gap = 16, cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
  let room = { top: r.top - gap - h, bottom: H - r.bottom - gap - h, right: W - r.right - gap - w, left: r.left - gap - w };
  if (side === 'auto') side = SIDES.find(s => room[s] >= 8) || 'bottom';
  let flat = side === 'top' || side === 'bottom';
  let x = clamp(flat ? cx - w / 2 : side === 'left' ? r.left - gap - w : r.right + gap, 8, Math.max(8, W - w - 8));
  let y = clamp(flat ? (side === 'top' ? r.top - gap - h : r.bottom + gap) : cy - h / 2, 8, Math.max(8, H - h - 8));
  Object.assign(box.style, { left: px(x), top: px(y) });
  Object.assign(arrow.style, flat
    ? { left: px(clamp(cx - x, 14, w - 14) - 6), top: px(side === 'top' ? h - 6 : -6) }
    : { top: px(clamp(cy - y, 14, h - 14) - 6), left: px(side === 'left' ? w - 6 : -6) });
}
