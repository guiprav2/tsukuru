// The bars that dance to a sound, as on an arcade machine: blocks that light up from below, a cap on each bar that falls slowly, and a
// reflection under them.
let BARS = 28, BLOCKS = 18, LOW = 45, HIGH = 14000; // Hz
let BUTTONS = 52; // px at the bottom that the page's buttons take
let RESTING = i => 0.16 + 0.2 * Math.abs(Math.sin(i * 0.55 + 0.6)) * (1 - i / BARS / 2); // what silence looks like, so that it's plain what this is
let clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// How loud each bar is, 0 to 1. bytes: from an AnalyserNode's getByteFrequencyData. Bars are as wide as they sound, not in Hz, and
// high ones count more, since music has less there.
export function barsOf(bytes, rate, count = BARS) {
  let hz = rate / 2 / bytes.length, at = i => LOW * (HIGH / LOW) ** (i / count);
  return Array.from({ length: count }, (_, i) => {
    let from = Math.min(bytes.length - 1, Math.floor(at(i) / hz)), to = Math.min(bytes.length, Math.max(from + 1, Math.ceil(at(i + 1) / hz))), top = 0;
    for (let j = from; j < to; j++) top = Math.max(top, bytes[j]);
    return Math.min(1, (top / 255) ** 1.5 * (1.45 + (0.8 * i) / count));
  });
}

// What an AnalyserNode would hear at one spot of a sound: as many bytes as half of `size`, a power of 2
let shapes = new Map();
export function hearAt(samples, end, size = 2048, least = -85, most = -18) {
  if (!shapes.has(size)) shapes.set(size, Float64Array.from({ length: size }, (_, i) => 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / size) + 0.08 * Math.cos((4 * Math.PI * i) / size)));
  let shape = shapes.get(size), re = new Float64Array(size), im = new Float64Array(size), n = samples.length;
  for (let i = 0, j = 0; i < size; i++) {
    re[j] = samples[(((end - size + i) % n) + n) % n] * shape[i];
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
  }
  for (let half = 1; half < size; half *= 2) for (let k = 0; k < half; k++) {
    let c = Math.cos((Math.PI * k) / half), s = -Math.sin((Math.PI * k) / half);
    for (let i = k; i < size; i += half * 2) { let j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x, im[j] = im[i] - y, re[i] += x, im[i] += y; }
  }
  return Uint8Array.from({ length: size / 2 }, (_, i) => Math.max(0, Math.min(255, (255 * (20 * Math.log10(Math.hypot(re[i], im[i]) / size + 1e-12) - least)) / (most - least))));
}
// The bars of a sound that repeats, for each 60th of a second of it: [{ levels, caps }]. Measured while it plays, each round would look
// a bit different, because the screen catches a short sound at another moment every time.
export function roundOf(samples, rate, pace = 60) {
  let count = Math.max(1, Math.round((samples.length / rate) * pace)), heard = Array.from({ length: count }, (_, i) => barsOf(hearAt(samples, Math.round(((i + 1) / count) * samples.length)), rate)), s = new Spectrum(), out = [];
  for (let round = 0; round < 4; round++) out = heard.map(bars => { s.step(bars, 1 / pace); return { levels: [...s.levels], caps: [...s.caps] }; }); // the first ones start from silence
  return out;
}

export class Spectrum {
  levels = Array(BARS).fill(0); caps = Array(BARS).fill(0); held = Array(BARS).fill(0); // caps stay up for a moment, then fall
  // Shows one of roundOf's
  show({ levels, caps }) { Object.assign(this, { levels: [...levels], caps: [...caps] }), this.held.fill(0); }
  // now: from barsOf, or null for silence. dt: seconds. Gives whether anything still moves
  step(now, dt) {
    let busy = false;
    for (let i = 0; i < BARS; i++) {
      let to = now?.[i] || 0;
      this.levels[i] = Math.max(to, this.levels[i] - dt * 1.8);
      if (this.levels[i] >= this.caps[i]) this.caps[i] = this.levels[i], this.held[i] = 0.35;
      else if ((this.held[i] -= dt) < 0) this.caps[i] = Math.max(this.levels[i], this.caps[i] - dt * 0.7);
      busy ||= this.caps[i] > 0;
    }
    return busy;
  }
  // by: canvas px per px of the page. The lowest part stays free for the page's buttons, and over that is a strip for
  // time: { position, end }, in seconds, if there's any
  draw(ctx, w, h, { by = 1, time = null, idle = false } = {}) {
    let side = Math.max(16 * by, w * 0.06), top = Math.max(20 * by, h * 0.08), strip = h - BUTTONS * by - 10 * by, floor = Math.round(top + (strip - 22 * by - top) * 0.8), wide = (w - side * 2) / BARS, tall = (floor - top) / BLOCKS, gap = Math.max(1, Math.min(wide, tall) * 0.22);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < BARS; i++) {
      let x = side + i * wide + gap / 2, lit = Math.round((idle ? RESTING(i) : this.levels[i]) * BLOCKS), cap = idle ? 0 : Math.round(this.caps[i] * BLOCKS);
      for (let j = 0; j < BLOCKS; j++) {
        let on = j < lit || (j === cap - 1 && cap > 0), k = j / (BLOCKS - 1), bright = idle ? 0.3 : 1;
        ctx.globalAlpha = on ? bright : 1, (ctx.fillStyle = on ? `hsl(${200 + 130 * k} 95% ${j >= lit ? 82 : 52 + 12 * k}%)` : 'rgba(120, 160, 200, 0.05)');
        ctx.fillRect(x, floor - (j + 1) * tall + gap / 2, wide - gap, tall - gap);
        if (on && j < 7) ctx.globalAlpha = 0.24 * bright * (1 - j / 7), ctx.fillRect(x, floor + j * tall * 0.6 + gap / 2, wide - gap, Math.max(1, tall * 0.6 - gap));
      }
    }
    ctx.globalAlpha = 1;
    if (!time) return;
    let text = `${clock(time.position)} / ${clock(time.end)}`, thick = Math.max(2, Math.round(3 * by));
    ctx.font = `${Math.round(12 * by)}px Inter, sans-serif`, (ctx.textAlign = 'right'), (ctx.textBaseline = 'middle');
    let long = w - side * 2 - ctx.measureText('00:00 / 00:00').width - 12 * by;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)', ctx.fillText(text, w - side, strip);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)', ctx.fillRect(side, strip - thick / 2, long, thick);
    ctx.fillStyle = '#38b6ff', ctx.fillRect(side, strip - thick / 2, long * Math.min(1, time.position / time.end), thick);
  }
}
