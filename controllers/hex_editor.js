// The hex editor (part of pages/editor.html): any file's bytes, and what they mean by a format that the user describes (helpers/binary.js), as a tree of values
// that can be changed. Formats are files of the project too, <name>.format.yaml, and are edited here, field by field.
import { TYPES, blank, build, compile, insertItem, labelOf, leadOf, leafBytes, matches, moveItem, nodeAt, nodeUnder, parse, pathOf, readHex, removeItem, setText, show, textOf } from '../helpers/binary.js';
import { freePath, hasFile, listFiles, nameOf, readFile, readYaml, slug, writeFile, writeYaml } from '../helpers/projects.js';

let LINE = 22, TOP = 26, COLS = 16, LEFT = 92, CELL = 25, GAP = 10, TEXT_AT = LEFT + CELL * COLS + GAP + 22, LETTER = 9.5, FONT = '14px "JetBrains Mono", "Fira Code", ui-monospace, monospace', BIG = 12e6, STEPS = 60, PAGE = 200;
let HUES = [205, 25, 145, 275, 50, 330, 175, 95, 240, 0], clamp = (n, a, b) => Math.max(a, Math.min(b, n)), hex = (n, d = 2) => n.toString(16).toUpperCase().padStart(d, '0'), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
let INSPECT = [['u8', 'getUint8', 1], ['s8', 'getInt8', 1], ['u16', 'getUint16', 2], ['s16', 'getInt16', 2], ['u32', 'getUint32', 4], ['s32', 'getInt32', 4], ['u64', 'getBigUint64', 8], ['s64', 'getBigInt64', 8], ['f32', 'getFloat32', 4], ['f64', 'getFloat64', 8]];
let ORDER = ['id', 'doc', 'contents', 'type', 'size', 'size-eos', 'encoding', 'enum', 'if', 'repeat', 'repeat-expr', 'repeat-until', 'pos', 'value', 'is', 'default'];

export default class HexEditor {
  state = {
    open: false, own: false, size: 0, at: 0, count: 1, rows: [], error: '', problem: '', partial: false, side: 'values', formats: [], format: '', formatName: '', canUndo: false, canRedo: false, big: true,
    peek: [...INSPECT.map(([name]) => ({ name, text: '' })), { name: 'bits', text: '' }, { name: 'text', text: '' }], find: '', goto: '', insert: 1, row: null,
    types: [], type: '', typeTo: '', fields: [], enums: [], endian: 'le', ending: '', title: '', saving: false, typeNames: [], enumNames: [],
    where: () => (this.state.size ? `${hex(this.state.at, 6)} (${this.state.at})${this.state.count > 1 ? `, ${this.state.count} bytes` : ''} of ${this.state.size}` : 'Empty'),
  };

  _bytes = new Uint8Array();
  _spec = null; // the format, ready to use
  _plain = null; // the same as it's written in its file
  _tree = null;
  _exact = false; // whether writing what was read gives the same file, so that values can change their size
  _leaves = [];
  _rowsBy = new Map();
  _undo = [];
  _redo = [];
  _nibble = 0;
  _pane = 'hex';

  // own: a format's file by itself, without a file to read with it
  async open(path, blob, { host, format }) {
    let { state } = this;
    if (blob.size > BIG) throw new Error(`The hex editor opens files up to ${BIG / 1e6} MB, and this one has ${Math.round(blob.size / 1e6)}.`);
    Object.assign(this, { _path: path, _spec: null, _plain: null, _tree: null, _undo: [], _redo: [], _nibble: 0, _shut: new Set(), _more: new Map(), _bytes: format ? new Uint8Array() : new Uint8Array(await blob.arrayBuffer()), _written: null, _formatWritten: null, _scroll: 0 });
    Object.assign(state, { open: true, own: format, at: 0, count: 1, error: '', problem: '', row: null, side: format ? 'format' : 'values', format: '', formatName: '' });
    await this._formats();
    if (format) await this._use(path);
    else {
      let best = null;
      for (let f of state.formats) { let n = f.spec ? matches(f.spec, path, this._bytes) : 0; if (n > (best?.n || 0)) best = { n, path: f.path }; }
      if (best) await this._use(best.path); else this._read();
    }
    this._mount(host);
    this._steps();
  }
  async leave() { await this.flush(); this._view?.close(); this._view = null; this.state.open = false; }
  async _formats() {
    let list = (await listFiles()).filter(p => p.endsWith('.format.yaml')), out = [];
    for (let path of list) { let f = { path, name: nameOf(path).replace('.format.yaml', ''), spec: null }; try { f.spec = compile(await readYaml(path)); } catch { /* shows when it's picked */ } out.push(f); }
    this.state.formats = out;
  }
  async _use(path) {
    this.state.format = path, this.state.formatName = path ? nameOf(path).replace('.format.yaml', '') : '';
    this._plain = path ? (await readYaml(path)) || { seq: [] } : null;
    this.state.type = '';
    this._shape(), this._read();
  }
  // The format as it is now: ready to use, or with what's wrong in it
  _ready() { this._spec = null; this.state.problem = ''; if (this._plain) try { this._spec = compile(this._plain); } catch (err) { this.state.problem = err.message; } }

  // --- From the bytes to values
  _read() {
    this._ready();
    let { state } = this;
    state.size = this._bytes.length, state.at = clamp(state.at, 0, Math.max(0, this._bytes.length - 1)), state.count = clamp(state.count, 1, Math.max(1, this._bytes.length - state.at));
    this._tree = this._spec && !state.own ? parse(this._spec, this._bytes) : null;
    this._exact = false;
    if (this._tree?.error) state.problem = `${this._tree.error.where ? this._tree.error.where + ': ' : ''}${this._tree.error.message}`;
    else if (this._tree) try { this._exact = same(build(this._spec, parse(this._spec, this._bytes)), this._bytes); } catch { /* then only in place */ }
    state.partial = !!this._tree && !this._exact;
    this._leaves = [];
    let hue = 0, look = n => { if (n.kind === 'leaf') { if (n.end > n.start) this._leaves.push({ from: n.start, to: n.end, hue: HUES[hue++ % HUES.length], node: n }); } else n.kids.forEach(look); };
    if (this._tree) look(this._tree);
    this._leaves.sort((a, b) => a.from - b.from);
    this._list(), this._peek();
    this._view?.draw();
  }
  _leafAt(i) { let a = 0, b = this._leaves.length - 1; while (a <= b) { let m = (a + b) >> 1, l = this._leaves[m]; if (i < l.from) b = m - 1; else if (i >= l.to) a = m + 1; else return l; } return null; }

  // The tree as lines, and the same ones as long as their value is there
  _list() {
    let rows = [], add = (node, depth) => {
      let path = pathOf(node), key = path.join('.'), row = this._rowsBy.get(key) || {}, list = node.kind === 'list', leaf = node.kind === 'leaf', label = labelOf(this._spec, node), inList = node.parent.kind === 'list', f = node.field;
      Object.assign(row, { key, path, more: 0, leaf, list, item: inList, open: !leaf && !this._shut.has(key), name: inList ? `${node.id}` : node.id, pad: `ml-[${depth * 0.9}rem]`, about: list ? `${node.kids.length} × ${typeof f.type === 'object' ? 'depends' : f.type}` : node.how, value: leaf ? textOf(node) : '', label: label || '', enums: f.enum && leaf ? f.enum : '', fixed: !!f.bytes || f.is !== undefined, calc: f.is !== undefined ? `= ${f.is}` : '', wrong: node.wrong || '', doc: f.doc || '', at: node.start, long: Math.max(0, node.end - node.start), hue: leaf ? this._leafAt(node.start)?.hue ?? 205 : 0 });
      (row.was = row.value), row.was = row.value, this._rowsBy.set(key, row), rows.push(row);
      if (leaf || !row.open) return;
      let most = this._more.get(key) || PAGE;
      node.kids.slice(0, most).forEach(k => add(k, depth + 1));
      if (node.kids.length > most) { let id = `${key}…`, more = this._rowsBy.get(id) || {}; rows.push(Object.assign(more, { key: id, path, more: node.kids.length - most, leaf: false, list: false, item: false, open: false, name: '', pad: `ml-[${(depth + 1) * 0.9}rem]`, about: '', value: '', label: '', enums: '', fixed: true, calc: '', wrong: '', doc: '' })), this._rowsBy.set(id, more); }
    };
    if (this._tree) this._tree.kids.forEach(k => add(k, 0));
    if (this._rowsBy.size > 20000) { let used = new Set(rows); for (let [k, r] of this._rowsBy) if (!used.has(r)) this._rowsBy.delete(k); }
    this.state.rows = rows;
    this._mark();
  }
  // The line for where the cursor is
  _mark() {
    let { at } = this.state, node = this._tree && nodeUnder(this._tree, at);
    while (node && node.parent && !this.state.rows.includes(this._rowsBy.get(pathOf(node).join('.')))) node = node.parent;
    this.state.row = node?.parent ? this._rowsBy.get(pathOf(node).join('.')) : null;
  }
  _peek() {
    let { at, big, peek } = this.state, view = new DataView(this._bytes.buffer, this._bytes.byteOffset, this._bytes.length), le = !big;
    INSPECT.forEach(([, get, n], i) => { let v = at + n <= this._bytes.length && this._bytes.length ? view[get](at, le) : ''; peek[i].text = typeof v === 'number' && !Number.isInteger(v) ? String(Number(v.toPrecision(n === 4 ? 7 : 15))) : String(v); });
    peek[10].text = this._bytes.length ? this._bytes[at].toString(2).padStart(8, '0') : '';
    let part = this._bytes.subarray(at, at + Math.max(24, Math.min(200, this.state.count)));
    peek[11].text = new TextDecoder().decode(part).replace(/\0[^]*$/, '').slice(0, 60);
    for (let p of peek) p.was = p.text;
  }
  _select(at, count = 1) { let { state } = this; state.at = clamp(at, 0, Math.max(0, this._bytes.length - 1)), state.count = clamp(count, 1, Math.max(1, this._bytes.length - state.at)), this._nibble = 0; this._mark(), this._peek(); this._view?.show(state.at), this._view?.draw(); }

  // --- Changes. A step is the bytes and the format as they were
  _change(bytes, { group, plain } = {}) {
    if (group === undefined || group !== this._group) { this._undo.push({ bytes: this._bytes, plain: this._plain && structuredClone(this._was ?? this._plain), at: this.state.at }); if (this._undo.length > STEPS) this._undo.shift(); }
    this._group = group, this._redo = [], this._was = null;
    if (bytes) this._bytes = bytes;
    if (plain) this._plain = plain;
    this._save(), this._read(), this._steps();
  }
  _steps() { this.state.canUndo = this._undo.length > 0, this.state.canRedo = this._redo.length > 0; }
  _travel(from, to) { let s = from.pop(); if (!s) return false; to.push({ bytes: this._bytes, plain: this._plain && structuredClone(this._plain), at: this.state.at }); this._bytes = s.bytes; if (this._plain && s.plain) this._plain = s.plain; this._group = undefined, this.state.at = s.at; this._shape(), this._save(), this._read(), this._steps(); return true; }
  _save() { this.state.saving = true; clearTimeout(this._timer); this._timer = setTimeout(() => this.flush().then(() => d.update()).catch(err => { this.state.error = err.message; d.update(); }), 600); }
  async flush() {
    clearTimeout(this._timer);
    if (!this.state.saving) return;
    this.state.saving = false;
    try {
      if (!this.state.own && this._written !== this._bytes) await writeFile(this._path, this._bytes), (this._written = this._bytes);
      let now = this._plain && JSON.stringify(this._plain);
      if (now && this._formatWritten !== null && now !== this._formatWritten) await writeYaml(this.state.format, this._plain);
      if (now) this._formatWritten = now;
    } catch (err) { this.state.saving = true; throw err; }
  }
  // Runs something that can go wrong because of what was typed
  _try(fn) { try { this.state.error = ''; return fn(); } catch (err) { this.state.error = err.message; this._list(), this._peek(); } }

  // fn(tree) changes values, which then make the bytes. Files that the format doesn't describe in full only change in place
  _values(fn, path) {
    if (!this._tree) return;
    let tree = parse(this._spec, this._bytes), node = path && nodeAt(tree, path);
    if (this._exact) {
      let led = fn(tree, node), bytes = build(this._spec, tree, led || node);
      if (!same(bytes, this._bytes)) this._change(bytes);
      return;
    }
    if (!node || node.kind !== 'leaf') throw new Error("This file isn't fully described yet, so nothing in it can move. Single values can change");
    if (fn(tree, node) !== node) throw new Error("This file isn't fully described yet, so sizes and counts can't change");
    let part = leafBytes(node), out = this._bytes.slice();
    out.set(part, node.start), this._change(out);
  }

  // --- The format, as lines to edit
  _of() { return !this.state.type ? this._plain : (this._plain.types ||= {})[this.state.type] ||= { seq: [] }; }
  _shape() {
    let { state } = this;
    this._formatWritten ??= this._plain && JSON.stringify(this._plain);
    if (!this._plain) return void Object.assign(state, { types: [], fields: [], enums: [], typeNames: [], enumNames: [] });
    let p = this._plain, types = Object.keys(p.types || {});
    if (state.type && !types.includes(state.type)) state.type = '';
    state.typeTo = state.type;
    let of = this._of(), line = (f, where, id) => {
      let on = typeof f.type === 'object' ? f.type : null, list = Array.isArray(f.contents);
      return { where, id: f.id ?? id ?? '', type: f.contents !== undefined ? 'contents' : on ? 'depends' : f.type || 'bytes', contents: list ? f.contents.map(x => (typeof x === 'number' ? x : `'${x}'`)).join(', ') : `${f.contents ?? ''}`, size: f['size-eos'] ? 'rest' : `${f.size ?? ''}`, repeat: f.repeat || '', times: `${f['repeat-expr'] ?? f['repeat-until'] ?? ''}`, cond: `${f.if ?? ''}`, is: `${f.is ?? ''}`, enum: f.enum || '', encoding: f.encoding || '', start: `${f.default ?? ''}`, pos: `${f.pos ?? f.value ?? ''}`, on: on ? `${on['switch-on']}` : '', cases: on ? Object.entries(on.cases || {}).map(([k, t]) => `${k}: ${t}`).join('\n') : '', doc: f.doc || '', more: this._opened?.has(`${state.type}.${f.id ?? id}`) || false };
    };
    state.fields = [...(of.seq || []).map(f => line(f, 'seq')), ...Object.entries(of.instances || {}).map(([id, f]) => line(f, f.value !== undefined ? 'value' : 'pos', id))];
    state.enums = Object.entries(p.enums || {}).map(([name, list]) => ({ name, was: name, text: Object.entries(list || {}).map(([n, l]) => `${n}: ${l}`).join('\n') }));
    Object.assign(state, { types: ['', ...types], endian: p.meta?.endian || 'le', ending: [p.meta?.['file-extension'] || []].flat().join(', '), title: p.meta?.title || '', typeNames: ['contents', ...TYPES, ...['le', 'be'].filter(e => e !== (p.meta?.endian || 'le')).flatMap(e => ['u2', 'u4', 'u8', 's2', 's4', 's8', 'f4', 'f8'].map(t => t + e)), ...types, 'depends'], enumNames: ['', ...Object.keys(p.enums || {})] });
  }
  // The lines back into the format
  _fromLines() {
    let { state } = this, plain = structuredClone(this._plain), number = s => (/^\d+$/.test(s.trim()) ? Number(s) : s.trim()), pairs = text => Object.fromEntries(text.split('\n').map(l => l.trim()).filter(Boolean).map(l => { let i = l.lastIndexOf(':'); if (i < 1) throw new Error(`"${l}" should be a value, a colon and a name`); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
    let back = l => {
      let f = {}, t = l.type;
      if (l.where !== 'value') {
        if (t === 'contents') f.contents = /^\s*(\d+|0x[\da-f]+|'[^']*')(\s*,\s*(\d+|0x[\da-f]+|'[^']*'))*\s*$/i.test(l.contents) ? l.contents.split(/,(?=(?:[^']*'[^']*')*[^']*$)/).map(x => (x.trim().startsWith("'") ? x.trim().slice(1, -1) : Number(x))) : l.contents;
        else if (t === 'depends') f.type = { 'switch-on': l.on.trim() || '0', cases: pairs(l.cases) };
        else if (t !== 'bytes') f.type = t;
        if (t !== 'contents' && l.size.trim()) l.size.trim() === 'rest' ? (f['size-eos'] = true) : (f.size = number(l.size)); else if (['bytes', 'str'].includes(t)) f.size = 1;
        if (l.repeat) { f.repeat = l.repeat; if (l.repeat === 'expr') f['repeat-expr'] = number(l.times || '1'); if (l.repeat === 'until') f['repeat-until'] = l.times.trim() || '_io.eof'; }
        if (l.cond.trim()) f.if = l.cond.trim();
        if (l.is.trim()) f.is = l.is.trim();
        if (l.enum) f.enum = l.enum;
        if (l.encoding.trim()) f.encoding = l.encoding.trim();
        if (l.start.trim()) f.default = /^-?[\d.]+$/.test(l.start.trim()) ? Number(l.start) : l.start;
        if (l.where === 'pos') f.pos = number(l.pos || '0');
      } else f.value = l.pos.trim() || '0';
      if (l.doc.trim()) f.doc = l.doc.trim();
      return Object.fromEntries(ORDER.filter(k => f[k] !== undefined).map(k => [k, f[k]]));
    };
    let of = !state.type ? plain : plain.types[state.type], away = state.fields.filter(l => l.where !== 'seq');
    of.seq = state.fields.filter(l => l.where === 'seq').map(l => ({ id: l.id.trim(), ...back(l) }));
    delete of.instances;
    if (away.length) of.instances = Object.fromEntries(away.map(l => [l.id.trim(), back(l)]));
    let ends = state.ending.split(/[\s,]+/).map(e => e.replace(/^\./, '')).filter(Boolean);
    plain.meta = { ...plain.meta, endian: state.endian }, delete plain.meta['file-extension'], delete plain.meta.title;
    if (state.title.trim()) plain.meta.title = state.title.trim();
    if (ends.length) plain.meta['file-extension'] = ends.length > 1 ? ends : ends[0];
    delete plain.enums;
    if (state.enums.length) plain.enums = Object.fromEntries(state.enums.map(e => [e.name.trim() || e.was, pairs(e.text)]));
    return plain;
  }
  _reshape(plain) { let before = structuredClone(this._plain); this._was = before; this._change(null, { plain }); this._shape(); }
  _name(base, taken) { let out = base; for (let n = 2; taken.includes(out); n++) out = `${base}_${n}`; return out; }

  // --- The bytes, drawn on a canvas as big as what's seen
  _mount(host) {
    this._view?.close();
    this._view = null;
    if (this.state.own || !host) return void host?.replaceChildren();
    let box = Object.assign(document.createElement('div'), { className: 'HexEditor-bytes absolute inset-0 overflow-auto outline-none', tabIndex: 0 }), tall = document.createElement('div'), canvas = Object.assign(document.createElement('canvas'), { className: 'sticky top-0 left-0 block' }), ctx = canvas.getContext('2d');
    box.append(tall), tall.append(canvas), host.replaceChildren(box);
    let draw = () => {
      let { at, count } = this.state, n = this._bytes.length, by = devicePixelRatio || 1, w = Math.max(box.clientWidth, TEXT_AT + LETTER * COLS + 16), h = box.clientHeight, first = Math.floor(box.scrollTop / LINE), shift = box.scrollTop - first * LINE, bytes = this._bytes;
      tall.style.cssText = `height:${(Math.floor(n / COLS) + 2) * LINE + TOP}px;width:${w}px`;
      if (canvas.width !== Math.round(w * by) || canvas.height !== Math.round(h * by)) Object.assign(canvas, { width: Math.round(w * by), height: Math.round(h * by) }), Object.assign(canvas.style, { width: `${w}px`, height: `${h}px` });
      ctx.setTransform(by, 0, 0, by, 0, 0), (ctx.fillStyle = '#060a0f'), ctx.fillRect(0, 0, w, h), (ctx.font = FONT), (ctx.textBaseline = 'middle');
      for (let row = 0; row * LINE < h + LINE; row++) {
        let line = first + row, y = TOP + row * LINE - shift, start = line * COLS;
        if (start > n) break;
        ctx.fillStyle = '#4b6076', ctx.fillText(hex(start, 8), 12, y + LINE / 2);
        for (let i = 0; i < COLS && start + i < n; i++) {
          let p = start + i, b = bytes[p], x = LEFT + i * CELL + (i > 7 ? GAP : 0), tx = TEXT_AT + i * LETTER, leaf = this._leafAt(p), on = p >= at && p < at + count;
          if (leaf) { let more = p + 1 < leaf.to && i < COLS - 1 ? (i === 7 ? CELL + GAP : CELL) : CELL - 3; ctx.fillStyle = `hsl(${leaf.hue} 70% 55% / ${on ? 0 : 0.2})`, ctx.fillRect(x - 3, y + 1, more, LINE - 2), ctx.fillRect(tx, y + 1, LETTER, LINE - 2); }
          if (on) ctx.fillStyle = this._pane === 'hex' ? '#0071b2' : '#0071b280', ctx.fillRect(x - 3, y + 1, CELL - 1, LINE - 2), (ctx.fillStyle = this._pane === 'text' ? '#0071b2' : '#0071b280'), ctx.fillRect(tx, y + 1, LETTER, LINE - 2);
          ctx.fillStyle = on ? '#fff' : !b ? '#4b6076' : leaf ? `hsl(${leaf.hue} 85% 80%)` : '#c7d4e2', ctx.fillText(hex(b), x, y + LINE / 2);
          ctx.fillStyle = on ? '#fff' : b > 31 && b < 127 ? '#c7d4e2' : '#38495a', ctx.fillText(b > 31 && b < 127 ? String.fromCharCode(b) : '·', tx, y + LINE / 2);
        }
      }
      ctx.fillStyle = '#091017', ctx.fillRect(0, 0, w, TOP - 2), (ctx.fillStyle = '#6d8296');
      for (let i = 0; i < COLS; i++) ctx.fillText(hex(i), LEFT + i * CELL + (i > 7 ? GAP : 0), TOP / 2);
      ctx.fillText('Text', TEXT_AT, TOP / 2);
      if (!n) ctx.fillText('No bytes yet. Insert some, or type them here.', LEFT, TOP + 40);
    };
    let spot = ev => { let r = canvas.getBoundingClientRect(), x = ev.clientX - r.left, line = Math.floor((ev.clientY - r.top - TOP + box.scrollTop) / LINE), text = x >= TEXT_AT - 8, i = text ? (x - TEXT_AT) / LETTER : (x - LEFT - (x > LEFT + 8 * CELL ? GAP : 0) + 3) / CELL; return [clamp(line * COLS + clamp(Math.floor(i), 0, COLS - 1), 0, Math.max(0, this._bytes.length - 1)), text ? 'text' : 'hex']; };
    box.onpointerdown = ev => {
      if (ev.button || ev.clientX > canvas.getBoundingClientRect().left + box.clientWidth) return;
      let [p, pane] = spot(ev), from = ev.shiftKey ? this._from ?? this.state.at : p;
      this._pane = pane, this._from = from, this._group = undefined, box.focus({ preventScroll: true });
      let go = p => { let { state } = this; state.at = Math.min(from, p), state.count = this._bytes.length ? Math.abs(p - from) + 1 : 1, this._nibble = 0, this._mark(), this._peek(), draw(), d.update(); };
      go(p), box.setPointerCapture(ev.pointerId);
      box.onpointermove = ev => go(spot(ev)[0]), (box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; let row = this.state.row && document.querySelector('.HexEditor-now'); row?.scrollIntoView({ block: 'nearest' }); });
    };
    box.onscroll = draw;
    let sizes = new ResizeObserver(draw);
    sizes.observe(box);
    this._view = { box, draw, close: () => { sizes.disconnect(); box.remove(); }, show: at => { let y = Math.floor(at / COLS) * LINE; if (y < box.scrollTop) box.scrollTop = y; else if (y + LINE * 2 + TOP > box.scrollTop + box.clientHeight) box.scrollTop = y - box.clientHeight + LINE * 3 + TOP; } };
    draw(), box.focus({ preventScroll: true });
  }

  key(ev) {
    let ctrl = ev.ctrlKey || ev.metaKey, k = ev.key, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target?.tagName);
    if (ctrl && !typing && ['z', 'y'].includes(k.toLowerCase())) return ev.preventDefault(), k.toLowerCase() === 'y' || ev.shiftKey ? this.actions.redo() : this.actions.undo(), d.update();
    if (!this._view || document.activeElement !== this._view.box) return;
    let { at, count } = this.state, end = at + count - 1, move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS, PageUp: -COLS * 16, PageDown: COLS * 16 }[k];
    let go = to => { to = clamp(to, 0, Math.max(0, this._bytes.length - 1)); if (!ev.shiftKey) this._from = to, this._select(to); else { let from = this._from ?? at; this._select(Math.min(from, to), Math.abs(to - from) + 1); } };
    if (move) go((this._from !== undefined && ev.shiftKey && this._from > at ? at : ev.shiftKey ? end : at) + move);
    else if (k === 'Home') go(ctrl ? 0 : at - (at % COLS)); else if (k === 'End') go(ctrl ? this._bytes.length : at - (at % COLS) + COLS - 1);
    else if (k === 'Tab') this._pane = this._pane === 'hex' ? 'text' : 'hex', this._view.draw();
    else if (k === 'Delete' || k === 'Backspace') this.actions.cut();
    else if (ctrl && k.toLowerCase() === 'a') this._select(0, this._bytes.length);
    else if (ctrl && k.toLowerCase() === 'c') navigator.clipboard?.writeText(this._pane === 'text' ? new TextDecoder().decode(this._bytes.subarray(at, at + count)) : show(this._bytes.subarray(at, at + count), Infinity));
    else if (ctrl && k.toLowerCase() === 'v') navigator.clipboard?.readText().then(text => { this._try(() => this._put(at, this._pane === 'text' ? new TextEncoder().encode(text) : readHex(text))); d.update(); }).catch(() => {});
    else if (!ctrl && !ev.altKey && k.length === 1 && (this._pane === 'text' || /[\da-f]/i.test(k))) {
      if (this._pane === 'text') { let b = new TextEncoder().encode(k); this._put(at, b, 'typing'), this._select(at + b.length); this._group = 'typing'; }
      else { let was = this._bytes[at] ?? 0, n = parseInt(k, 16), half = this._nibble; this._put(at, Uint8Array.of(half ? (was & 0xf0) | n : (n << 4) | (was & 15)), 'typing'); if (half) this._select(at + 1 < this._bytes.length ? at + 1 : at), (this._nibble = 0); else this._select(at), (this._nibble = 1); this._group = 'typing'; }
    } else return;
    ev.preventDefault(), d.update();
  }
  // Writes over what's there, and goes on after the end
  _put(at, part, group) { let out = new Uint8Array(Math.max(this._bytes.length, at + part.length)); out.set(this._bytes), out.set(part, at); this._change(out, { group }); }
  _insert(at, part) { let out = new Uint8Array(this._bytes.length + part.length); out.set(this._bytes.subarray(0, at)), out.set(part, at), out.set(this._bytes.subarray(at), at + part.length); this._change(out); }

  actions = {
    undo: () => this._travel(this._undo, this._redo),
    redo: () => this._travel(this._redo, this._undo),
    dismissError: () => { this.state.error = ''; },
    pickSide: side => { this.state.side = side; },
    flipOrder: () => { this.state.big = !this.state.big; this._peek(); },

    // --- Formats
    pickFormat: async path => { await this.flush(); this._formatWritten = null; await this._use(path); this.state.side = path ? this.state.side : 'values'; },
    newFormat: async () => {
      let end = /\.([^./]+)$/.exec(this._path)?.[1] || '', path = await freePath(`formats/${slug(end || 'file')}.format.yaml`);
      await writeYaml(path, { meta: { id: (end || 'file').replace(/\W+/g, '_'), endian: 'le', ...(end && { 'file-extension': end }) }, seq: [] });
      await this._formats(), await this.actions.pickFormat(path);
      this.state.side = 'format';
    },
    // A new file by the open format, with everything in it at its start
    newFile: async () => {
      if (!this._spec) throw new Error(this.state.problem || 'Pick a format first');
      await this.flush();
      let bytes = build(this._spec, blank(this._spec)), end = [this._spec.meta['file-extension'] || 'bin'].flat()[0], path = await freePath(`data/new.${end}`);
      await writeFile(path, bytes);
      return path;
    },

    // --- Values
    pickRow: row => { if (row.more) return this._more.set(row.key.slice(0, -1), (this._more.get(row.key.slice(0, -1)) || PAGE) + PAGE * 5), this._list(); this._select(row.at, Math.max(1, row.long)); this.state.row = row; },
    toggleRow: row => { this._shut.has(row.key) ? this._shut.delete(row.key) : this._shut.add(row.key); this._list(); },
    setValue: (row, text) => { if (text !== row.was) this._try(() => this._values((tree, node) => setText(this._spec, tree, node, text), row.path)); },
    addItem: (row, after) => this._try(() => this._values((tree, node) => { let list = node.kind === 'list' ? node : node.parent; insertItem(this._spec, list, node.kind === 'list' ? list.kids.length : node.id + (after ?? 1)); return list; }, row.path)),
    removeItem: row => this._try(() => this._values((tree, node) => { let list = node.parent; removeItem(list, node.id); return list; }, row.path)),
    moveItem: (row, by) => this._try(() => this._values((tree, node) => { let list = node.parent; moveItem(list, node.id, by); return list; }, row.path)),
    setPeek: (row, text) => this._try(() => {
      let { at, big } = this.state, i = this.state.peek.indexOf(row);
      if (text === row.was) return;
      if (i === 11) return this._put(at, new TextEncoder().encode(text));
      if (i === 10) { if (!/^[01]{8}$/.test(text.trim())) throw new Error('Bits are eight 0s and 1s'); return this._put(at, Uint8Array.of(parseInt(text, 2))); }
      let [name, get, n] = INSPECT[i], part = new Uint8Array(n), view = new DataView(part.buffer), v = n === 8 && i < 8 ? BigInt(text) : Number(text);
      if (Number.isNaN(v) || text.trim() === '') throw new Error(`${name} has to be a number`);
      view[get.replace('get', 'set')](0, v, !big);
      if (i < 8 && view[get](0, !big) !== v) throw new Error(`${text} doesn't fit in ${name}`);
      this._put(at, part);
    }),

    // --- Bytes
    select: (at, count) => this._select(at, count),
    write: (at, bytes) => this._put(at, bytes),
    insertBytes: () => { let n = clamp(Math.round(Number(this.state.insert)) || 0, 0, BIG); if (n) this._insert(this._bytes.length ? this.state.at : 0, new Uint8Array(n)); },
    cut: () => { let { at, count } = this.state; if (!this._bytes.length) return; let out = new Uint8Array(this._bytes.length - count); out.set(this._bytes.subarray(0, at)), out.set(this._bytes.subarray(at + count), at); this._change(out); },
    goTo: () => this._try(() => { let t = this.state.goto.trim(), n = /^(0x)?[\da-f]+$/i.test(t) ? (/^\d+$/.test(t) ? Number(t) : parseInt(t, 16)) : NaN; if (!(n >= 0 && n < this._bytes.length)) throw new Error(`There's no byte ${t || 'without a number'}. Write 0x before hexadecimal ones`); this._select(n); }),
    // Bytes such as 0A FF, or else text. Goes on from the cursor, and around the end
    findNext: () => this._try(() => {
      let t = this.state.find, what;
      if (!t) return;
      try { what = readHex(t); } catch { what = new TextEncoder().encode(t); }
      let b = this._bytes, n = b.length - what.length + 1, hit = -1;
      for (let i = 1; i <= n && hit < 0; i++) { let at = (this.state.at + i) % n, k = 0; while (k < what.length && b[at + k] === what[k]) k++; if (k === what.length) hit = at; }
      if (hit < 0) throw new Error(`"${t}" isn't in this file`);
      this._select(hit, what.length);
    }),

    // --- The format's fields
    pickType: type => { this.state.type = type; this._shape(); },
    shaped: () => this._try(() => { let plain = this._fromLines(); if (JSON.stringify(plain) !== JSON.stringify(this._plain)) this._reshape(plain); }),
    toggleField: f => { let key = `${this.state.type}.${f.id}`; this._opened ||= new Set(); f.more = !f.more; f.more ? this._opened.add(key) : this._opened.delete(key); },
    addField: (where = 'seq') => this._try(() => { let list = this.state.fields; this.state.fields = [...list, { where, id: this._name('field', list.map(f => f.id)), type: 'u1', contents: '', size: '', repeat: '', times: '', cond: '', is: '', enum: '', encoding: '', start: '', pos: '0', on: '', cases: '', doc: '', more: false }]; this._reshape(this._fromLines()); }),
    removeField: f => this._try(() => { this.state.fields = this.state.fields.filter(x => x !== f); this._reshape(this._fromLines()); }),
    moveField: (f, by) => this._try(() => { let list = [...this.state.fields], i = list.indexOf(f), j = i + by; if (!list[j] || (list[j].where === 'seq') !== (f.where === 'seq')) return; [list[i], list[j]] = [list[j], list[i]]; this.state.fields = list; this._reshape(this._fromLines()); }),
    addType: () => { let plain = structuredClone(this._plain), name = this._name('part', Object.keys((plain.types ||= {}))); plain.types[name] = { seq: [{ id: 'field', type: 'u1' }] }; this._reshape(plain), this.actions.pickType(name); },
    renameType: to => this._try(() => {
      let from = this.state.type, plain = structuredClone(this._plain);
      to = to.trim();
      if (!from || to === from) return;
      if (plain.types[to] || !/^[a-z_]\w*$/i.test(to)) throw new Error(plain.types[to] ? `There's a ${to} already` : 'Names have letters, digits and _');
      plain.types = Object.fromEntries(Object.entries(plain.types).map(([k, t]) => [k === from ? to : k, t]));
      let each = t => { for (let f of [...(t.seq || []), ...Object.values(t.instances || {})]) { if (f.type === from) f.type = to; else if (f.type?.cases) for (let k in f.type.cases) if (f.type.cases[k] === from) f.type.cases[k] = to; } };
      each(plain), Object.values(plain.types).forEach(each), (this.state.type = to), this._reshape(plain);
    }),
    removeType: () => this._try(() => { let plain = structuredClone(this._plain); delete plain.types[this.state.type]; if (!Object.keys(plain.types).length) delete plain.types; this.state.type = ''; this._reshape(plain); }),
    addEnum: () => { let plain = structuredClone(this._plain), name = this._name('kinds', Object.keys((plain.enums ||= {}))); plain.enums[name] = { 0: 'none' }; this._reshape(plain); },
    removeEnum: e => this._try(() => { this.state.enums = this.state.enums.filter(x => x !== e); this._reshape(this._fromLines()); }),

    // Describes the selected bytes: after all that's described already, or by cutting up a field of plain bytes
    fieldHere: () => this._try(() => {
      if (!this._plain) throw new Error('Pick a format for this file first, or make a new one');
      if (!this._spec) throw new Error(this.state.problem);
      let { at, count } = this.state, plain = structuredClone(this._plain), under = nodeUnder(this._tree, at), of = plain, seq = (plain.seq ||= []), type = { 1: 'u1', 2: 'u2', 4: 'u4', 8: 'u8' }[count], made = {}, fill = {};
      if (under && !(under.kind === 'leaf' && under.how === 'bytes' && !under.field.bytes)) throw new Error('That part is described already. Change it on the list of fields');
      if (under) {
        let owner = under.parent;
        if (owner.kind === 'list' || (typeof under.field.size !== 'number' && !under.field['size-eos'])) throw new Error(`${under.id} has a size that depends on others, so it can't be cut up. Give it a type instead`);
        if (at + count > under.end) throw new Error(`The selection goes on after ${under.id}`);
        if (owner.parent) of = plain.types[owner.how], (seq = of.seq);
      } else if (at < this._tree.end) throw new Error('That part is described already. Change it on the list of fields');
      let ids = [...seq.map(f => f.id), ...Object.keys(of.instances || {})], name = base => { let n = this._name(base, ids); ids.push(n); return n; };
      Object.assign(made, { id: name('field'), ...(type ? { type } : { size: count }) });
      if (under) {
        let i = seq.findIndex(f => f.id === under.id), was = seq[i], out = [], after = under.end - at - count;
        if (at > under.start) out.push({ ...was, 'size-eos': undefined, size: at - under.start });
        out.push(made);
        if (after || was['size-eos']) out.push(was['size-eos'] ? { id: name(`${was.id}_rest`), 'size-eos': true } : { id: name(`${was.id}_rest`), size: after });
        seq.splice(i, 1, ...out);
      } else { if (at > this._tree.end) Object.assign(fill, { id: name('unknown'), size: at - this._tree.end }), seq.push(fill); seq.push(made); }
      this.state.type = under?.parent.parent ? under.parent.how : '';
      this._reshape(JSON.parse(JSON.stringify(plain))), (this.state.side = 'format');
    }),
  };
}
