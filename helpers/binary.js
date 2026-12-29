// Reads and writes binary files by a description of their format, which looks like Kaitai Struct's (https://doc.kaitai.io/user_guide.html) but can also
// make files: change any value, and what follows from it does too. Formats are YAML files, <name>.format.yaml:
//   meta: {id, title, endian: le | be, file-extension: [spk]}
//   seq: fields, one after the other. types: { [name]: {seq, instances, doc} }. enums: { [name]: { [number]: label } }
//   instances: { [name]: field }, with `pos` for one that's elsewhere in the file, or `value` for one that's only calculated
// A field: { id, type, size, contents, enum, encoding, if, repeat: expr | until | eos, repeat-expr, repeat-until, size-eos, pos, is, default, doc }
//   type: u1 u2 u4 u8 s1 s2 s4 s8 f4 f8, with le or be after it for its own order; b1 to b32 for bits; str with a size, or strz up to a 0; a name in types;
//         { switch-on: expression, cases: { [value]: type } }; none for bytes
//   contents: always these bytes, as text or a list of numbers.   is: calculated from the rest, such as crc32(type, data), size(data) or len(items)
// Sizes and counts that are just another field, such as size: length, make that field follow what's really there, so it needs no `is`.
// Expressions: numbers, 'text', field names, a.b, a[0], + - * / % & | ^ << >>, == != < <= > >=, and or not, a ? b : c, enum::label, _ (the last item, in
// repeat-until), _index, _parent, _root, _io.size, _io.pos, _io.eof, and len(), size(), offset(), crc32(), sum(), min(), max(), align(n, to).
let NUMBER = /^([us])([1248])(le|be)?$|^f([48])(le|be)?$/, BITS = /^b([1-9]|[12]\d|3[0-2])$/, NAME = /^[a-z_][a-z0-9_]*$/i, MOST = 200000; // items in all
export let TYPES = ['u1', 'u2', 'u4', 'u8', 's1', 's2', 's4', 's8', 'f4', 'f8', 'str', 'strz', 'bytes', 'b1', 'b4'];
let tidy = n => (typeof n === 'bigint' && n >= Number.MIN_SAFE_INTEGER && n <= Number.MAX_SAFE_INTEGER ? Number(n) : n);

// --- Expressions
let asts = new Map();
export function parseExpression(text) {
  if (asts.has(text)) return asts.get(text);
  let tokens = [], re = /\s*(?:(0x[\da-f]+|0b[01]+|\d+(?:\.\d+)?)|'([^']*)'|"([^"]*)"|([a-z_]\w*(?:::\w+)?)|(<<|>>|==|!=|<=|>=|[-+*/%&|^<>?:().,[\]]))/iy, at = 0, src = String(text);
  while (src.slice(at).trim()) {
    re.lastIndex = at;
    let m = re.exec(src);
    if (!m) throw new Error(`"${src}" has something that can't be read at "${src.slice(at).trim().slice(0, 10)}"`);
    at = re.lastIndex;
    tokens.push(m[1] !== undefined ? { n: Number(m[1]) } : m[2] !== undefined || m[3] !== undefined ? { s: m[2] ?? m[3] } : m[4] !== undefined ? { id: m[4] } : { op: m[5] });
  }
  let i = 0, is = op => tokens[i]?.op === op || (tokens[i]?.id === op && ['and', 'or', 'not'].includes(op)), take = op => is(op) && ++i, need = op => { if (!take(op)) throw new Error(`"${src}" needs a ${op}`); };
  let LEVELS = [['or'], ['and'], ['==', '!='], ['<', '<=', '>', '>='], ['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  let level = k => { if (k === LEVELS.length) return unary(); let a = level(k + 1), op; while ((op = LEVELS[k].find(is))) { i++; a = { op, a, b: level(k + 1) }; } return a; };
  let whole = () => { let a = level(0); if (!take('?')) return a; let b = whole(); need(':'); return { op: '?', a, b, c: whole() }; };
  let unary = () => (take('-') ? { op: 'neg', a: unary() } : take('not') ? { op: 'not', a: unary() } : after(first()));
  let first = () => {
    let t = tokens[i++];
    if (!t) throw new Error(`"${src}" isn't finished`);
    if (t.n !== undefined || t.s !== undefined) return { value: t.n ?? t.s };
    if (t.op === '(') { let a = whole(); need(')'); return a; }
    if (!t.id) throw new Error(`"${src}" has a ${t.op} too many`);
    if (t.id === 'true' || t.id === 'false') return { value: t.id === 'true' };
    if (t.id.includes('::')) return { label: t.id.split('::') };
    if (!take('(')) return { name: t.id };
    let args = [];
    if (!take(')')) { do args.push(whole()); while (take(',')); need(')'); }
    return { call: t.id, args };
  };
  let after = a => { for (;;) { if (take('.')) { let t = tokens[i++]; if (!t?.id) throw new Error(`"${src}" needs a name after the point`); a = { of: a, name: t.id }; } else if (take('[')) { a = { of: a, at: whole() }; need(']'); } else return a; } };
  if (!tokens.length) throw new Error('An expression is empty');
  let ast = whole();
  if (i < tokens.length) throw new Error(`"${src}" goes on after its end`);
  asts.set(text, ast);
  return ast;
}
let isPath = ast => !!ast.name && (!ast.of || isPath(ast.of)) && !['_io', '_index', '_'].includes(ast.name);
let names = (ast, out = []) => { if (ast.name && !ast.of) out.push(ast.name); for (let k of ['a', 'b', 'c', 'of', 'at']) if (ast[k]) names(ast[k], out); ast.args?.forEach(x => names(x, out)); return out; };

let TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export let crc32 = bytes => { let c = 0xffffffff; for (let b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
let plain = x => (x?.isNode ? (x.kind === 'leaf' ? x.value : x) : x);
let longOf = x => { let v = plain(x); return v?.isNode ? v.kids.length : v?.length ?? 0; };

// scope: { node: the struct whose fields it's in, spec, out: the bytes so far, io: { size, pos }, it, index }
function run(ast, scope) {
  let go = a => plain(find(a)), find = a => evaluate(a), num = v => { if (typeof v === 'boolean') return Number(v); if (typeof v !== 'number' && typeof v !== 'bigint') throw new Error("Only numbers can be calculated with"); return v; };
  let both = (a, b, fn) => { [a, b] = [num(a), num(b)]; return typeof a === 'bigint' || typeof b === 'bigint' ? tidy(fn(BigInt(a), BigInt(b))) : fn(a, b); };
  let bytesOf = x => { if (x?.isNode) return scope.out ? scope.out.subarray(x.start, x.end) : new Uint8Array(); return typeof x === 'string' ? new TextEncoder().encode(x) : x; };
  let CALLS = {
    len: x => longOf(x), size: x => (x?.isNode ? x.end - x.start || 0 : bytesOf(x).length), offset: x => x?.start || 0, crc32: (...x) => crc32(Uint8Array.from(x.flatMap(y => [...bytesOf(y)]))), sum: x => bytesOf(x).reduce((a, b) => a + b, 0),
    min: (...x) => Math.min(...x.map(plain)), max: (...x) => Math.max(...x.map(plain)), align: (n, to) => Math.ceil(plain(n) / plain(to)) * plain(to),
  };
  let evaluate = a => {
    if ('value' in a) return a.value;
    if (a.label) { let [e, l] = a.label, hit = Object.entries(scope.spec.enums[e] || {}).find(([, x]) => x === l); if (!hit) throw new Error(`There's no ${e}::${l}`); return Number(hit[0]); }
    if (a.call) { if (!Object.hasOwn(CALLS, a.call)) throw new Error(`There's no ${a.call}()`); return CALLS[a.call](...a.args.map(find)); }
    if (a.at) { let list = go(a.of), i = Number(go(a.at)), x = list?.isNode ? list.kids[i] : list?.[i]; if (x === undefined) throw new Error(`There's no item ${i}`); return x; }
    if (a.name) {
      if (!a.of) {
        if (a.name === '_') return scope.it;
        if (a.name === '_index') return scope.index;
        if (a.name === '_io') return scope.io;
        if (a.name === '_root') return rootOf(scope.node);
        if (a.name === '_parent') { let p = structOver(scope.node); if (!p) throw new Error("There's no _parent here"); return p; }
      }
      let of = a.of ? find(a.of) : scope.node;
      if (a.of && a.name === '_parent') return structOver(of);
      if (of && !of.isNode && Object.hasOwn(Object(of), a.name)) return of[a.name];
      let kid = of?.kids?.find(k => k.id === a.name);
      if (kid) return kid;
      if (of?.type?.instances?.[a.name]?.value !== undefined) return run(parseExpression(of.type.instances[a.name].value), { ...scope, node: of });
      if (of?.kind === 'list' && ['size', 'length'].includes(a.name)) return of.kids.length;
      if (of?.kind === 'list' && ['first', 'last'].includes(a.name)) return of.kids.at(a.name === 'first' ? 0 : -1);
      throw new Error(`There's no ${a.name}${of?.id ? ` in ${of.id}` : ' here'}`);
    }
    if (a.op === '?') return go(a.a) ? find(a.b) : find(a.c);
    if (a.op === 'and') return !!go(a.a) && !!go(a.b);
    if (a.op === 'or') return !!go(a.a) || !!go(a.b);
    if (a.op === 'not') return !go(a.a);
    if (a.op === 'neg') return -num(go(a.a));
    let x = go(a.a), y = go(a.b);
    if (['==', '!='].includes(a.op)) { let same = x instanceof Uint8Array && y instanceof Uint8Array ? x.length === y.length && x.every((b, i) => b === y[i]) : x == y; return a.op === '==' ? same : !same; } // eslint-disable-line eqeqeq
    switch (a.op) {
      case '<': return x < y; case '<=': return x <= y; case '>': return x > y; case '>=': return x >= y;
      case '+': return typeof x === 'string' || typeof y === 'string' ? `${x}${y}` : both(x, y, (p, q) => p + q);
      case '-': return both(x, y, (p, q) => p - q); case '*': return both(x, y, (p, q) => p * q);
      case '/': if (Number(y) === 0) throw new Error('Something is divided by 0'); return both(x, y, (p, q) => (typeof p === 'bigint' ? p / q : Number.isInteger(p) && Number.isInteger(q) ? Math.floor(p / q) : p / q));
      case '%': if (Number(y) === 0) throw new Error('Something is divided by 0'); return both(x, y, (p, q) => (typeof p === 'bigint' ? p % q : ((p % q) + q) % q));
      case '&': return tidy(BigInt(num(x)) & BigInt(num(y))); case '|': return tidy(BigInt(num(x)) | BigInt(num(y))); case '^': return tidy(BigInt(num(x)) ^ BigInt(num(y)));
      case '<<': return tidy(BigInt(num(x)) << BigInt(num(y))); case '>>': return tidy(BigInt(num(x)) >> BigInt(num(y)));
    }
  };
  return evaluate(ast);
}
let structOver = n => { for (n = n?.parent; n; n = n.parent) if (n.kind === 'struct') return n; return null; };
let rootOf = n => { while (n.parent) n = n.parent; return n; };
let value = (text, scope) => (typeof text === 'number' ? text : plain(run(parseExpression(text), scope)));

// --- Formats
let contentsOf = c => (typeof c === 'string' ? new TextEncoder().encode(c) : Uint8Array.from((Array.isArray(c) ? c : [c]).flatMap(x => (typeof x === 'string' ? [...new TextEncoder().encode(x)] : [x]))));
let EXPRESSIONS = ['size', 'if', 'repeat-expr', 'repeat-until', 'pos', 'is', 'value'];
// Checks a format, and gives it in the way that the rest wants. Errors say where, for whoever writes it.
export function compile(format) {
  if (!format || typeof format !== 'object' || Array.isArray(format)) throw new Error('A format needs a list of fields under seq');
  let types = { ...format.types }, enums = format.enums || {}, endian = format.meta?.endian === 'be' ? 'be' : 'le';
  let typeOf = (t, where) => { if (typeof t !== 'string' || !(NUMBER.test(t) || BITS.test(t) || ['str', 'strz', 'bytes'].includes(t) || Object.hasOwn(types, t))) throw new Error(`${where}: there's no type ${typeof t === 'string' ? t : JSON.stringify(t)}`); };
  let field = (f, where, id) => {
    if (!f || typeof f !== 'object') throw new Error(`${where} has a field that isn't one`);
    f = { ...f, id: f.id ?? id };
    if (!NAME.test(f.id || '')) throw new Error(`${where}: a field needs an id of letters, digits and _, not "${f.id ?? ''}"`);
    where += `.${f.id}`;
    if (f.value !== undefined && id) { parseExpression(f.value); return f; }
    if (f.contents !== undefined) { f.bytes = contentsOf(f.contents); f.type = 'bytes'; } else f.type ??= 'bytes';
    if (typeof f.type === 'object') { if (f.type['switch-on'] === undefined || !f.type.cases) throw new Error(`${where}: a type that depends needs switch-on and cases`); parseExpression(f.type['switch-on']); for (let [k, t] of Object.entries(f.type.cases)) { if (k !== '_') parseExpression(k); typeOf(t, where); } } else typeOf(f.type, where);
    for (let k of EXPRESSIONS) if (f[k] !== undefined) try { parseExpression(f[k]); } catch (err) { throw new Error(`${where}, ${k}: ${err.message}`); }
    if (['bytes', 'str'].includes(f.type) && !f.bytes && f.size === undefined && !f['size-eos']) throw new Error(`${where} needs a size, or size-eos: true for all that's left`);
    if (f.repeat && !['expr', 'until', 'eos'].includes(f.repeat)) throw new Error(`${where}: repeat is expr, until or eos`);
    if (f.repeat === 'expr' && f['repeat-expr'] === undefined) throw new Error(`${where} needs a repeat-expr`);
    if (f.repeat === 'until' && f['repeat-until'] === undefined) throw new Error(`${where} needs a repeat-until`);
    if (f.enum && !Object.hasOwn(enums, f.enum)) throw new Error(`${where}: there's no enum ${f.enum}`);
    try { if (f.encoding) new TextDecoder(f.encoding); } catch { throw new Error(`${where}: there's no encoding ${f.encoding}`); }
    return f;
  };
  let whole = (t, where) => {
    if (t.seq !== undefined && !Array.isArray(t.seq)) throw new Error(`${where}: seq has to be a list`);
    let seq = (t.seq || []).map(f => field(f, where)), instances = Object.fromEntries(Object.entries(t.instances || {}).map(([id, f]) => [id, field(f, where, id)])), all = [...seq.map(f => f.id), ...Object.keys(instances)], twice = all.find((x, i) => all.indexOf(x) !== i);
    if (twice) throw new Error(`${where} has two fields called ${twice}`);
    return { name: where, seq, instances, endian: t.meta?.endian || t.endian || endian };
  };
  let spec = { meta: format.meta || {}, enums, types: {}, endian };
  for (let [name, t] of Object.entries(types)) { if (!NAME.test(name) || NUMBER.test(name) || BITS.test(name) || TYPES.includes(name)) throw new Error(`A type can't be called ${name}`); spec.types[name] = whole(t || {}, name); }
  spec.root = whole(format, 'seq');
  return spec;
}

// --- Reading. Nodes are { isNode, id, field, kind: leaf | struct | list, how: the type's name, start, end, parent }, with value or kids
let pick = (spec, field, scope) => {
  let t = field.type;
  if (typeof t === 'object') { let on = value(t['switch-on'], scope), hit = Object.entries(t.cases).find(([k]) => k !== '_' && plain(run(parseExpression(k), scope)) == on); t = hit?.[1] ?? t.cases._ ?? 'bytes'; } // eslint-disable-line eqeqeq
  return t;
};
class Cursor {
  constructor(bytes, pos, end) { Object.assign(this, { bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), pos, from: pos, end, bit: 0 }); }
  align() { if (this.bit) this.bit = 0, this.pos++; }
  need(n) { if (!(n >= 0)) throw new Error(`a size of ${n}`); if (this.pos + n > this.end) throw new Error(`the file ends ${this.pos + n - this.end} bytes too early`); }
  get io() { return { size: this.end - this.from, pos: this.pos - this.from, eof: this.pos >= this.end && !this.bit }; }
}
let decode = (bytes, encoding) => new TextDecoder(encoding || 'utf-8').decode(bytes);

export function parse(spec, bytes) {
  let count = 0, cur = new Cursor(bytes, 0, bytes.length), root = { isNode: true, id: '', kind: 'struct', type: spec.root, how: 'seq', start: 0, kids: [], parent: null };
  let one = (field, parent, cur, scope, id = field.id) => {
    if (++count > MOST) throw new Error('there are too many values in it');
    let how = pick(spec, field, scope), node = { isNode: true, id, field, how, kind: 'leaf', parent, start: cur.pos };
    let bits = BITS.exec(how), num = NUMBER.exec(how), le = (num?.[3] || num?.[5] || scope.node.type.endian) !== 'be';
    if (!bits) cur.align(), (node.start = cur.pos);
    if (bits) {
      let n = Number(bits[1]), v = 0;
      node.bit = cur.bit, node.bits = n;
      for (let i = 0; i < n; i++) { cur.need(1); v = v * 2 + ((bytes[cur.pos] >> (7 - cur.bit)) & 1); if (++cur.bit === 8) cur.bit = 0, cur.pos++; }
      node.value = v, node.end = cur.pos + (cur.bit ? 1 : 0);
      return node;
    }
    if (num) {
      let n = Number(num[2] || num[4]), at = cur.pos;
      cur.need(n);
      let v = cur.view;
      node.value = num[4] ? v[`getFloat${n * 8}`](at, le) : tidy(n === 8 ? v[num[1] === 'u' ? 'getBigUint64' : 'getBigInt64'](at, le) : v[`get${num[1] === 'u' ? 'Uint' : 'Int'}${n * 8}`](at, le));
      cur.pos += n;
    } else if (how === 'strz') {
      let to = bytes.indexOf(0, cur.pos);
      if (to < 0 || to >= cur.end) throw new Error('no 0 comes at the end of the text');
      node.value = decode(bytes.subarray(cur.pos, to), field.encoding), cur.pos = to + 1;
    } else if (how === 'str' || how === 'bytes') {
      let n = field.bytes ? field.bytes.length : field.size !== undefined ? Number(value(field.size, scope)) : cur.end - cur.pos;
      cur.need(n);
      let got = bytes.subarray(cur.pos, cur.pos + n);
      if (field.bytes && !field.bytes.every((b, i) => b === got[i])) node.wrong = 'This should be ' + show(field.bytes);
      // Text of a fixed size ends at its first 0, and the rest is only there to fill it up
      node.value = how === 'str' ? decode(got, field.encoding).replace(/\0[^]*$/, '') : got.slice(), cur.pos += n;
    } else {
      Object.assign(node, { kind: 'struct', type: spec.types[how], kids: [] });
      let inside = cur;
      if (field.size !== undefined || field['size-eos']) { let n = field.size !== undefined ? Number(value(field.size, scope)) : cur.end - cur.pos; cur.need(n); inside = new Cursor(bytes, cur.pos, cur.pos + n); }
      parent.kids?.push(node); // so that its fields can look up from it
      try { struct(node, inside); } finally { parent.kids?.pop(); }
      if (inside !== cur) { inside.align(); if (inside.pos < inside.end) node.rest = bytes.slice(inside.pos, inside.end); cur.pos = inside.end; }
    }
    node.end = cur.pos;
    return node;
  };
  let field = (f, node, cur) => {
    let scope = { node, spec, out: bytes, io: cur.io };
    if (f.if !== undefined && !value(f.if, scope)) return;
    if (!f.repeat) { node.kids.push(one(f, node, cur, scope)); return; }
    cur.align();
    let list = { isNode: true, id: f.id, field: f, how: 'list', kind: 'list', parent: node, start: cur.pos, kids: [] }, n = f.repeat === 'expr' ? Number(value(f['repeat-expr'], scope)) : Infinity;
    node.kids.push(list);
    if (n < 0) throw new Error(`a count of ${n}`);
    try {
      for (let i = 0; i < n; i++) {
        if (f.repeat === 'eos' && cur.io.eof) break;
        let before = cur.pos + cur.bit / 8, inner = { ...scope, io: cur.io, index: i }, item = one({ ...f, repeat: undefined }, list, cur, inner, i);
        list.kids.push(item);
        if (f.repeat === 'until' && value(f['repeat-until'], { ...inner, it: item, io: cur.io })) break;
        if (f.repeat !== 'expr' && cur.pos + cur.bit / 8 === before) throw new Error('its items have no size, so it would never end');
      }
    } finally { list.end = cur.pos + (cur.bit ? 1 : 0); }
  };
  let struct = (node, cur) => {
    let where = '';
    try {
      for (let f of node.type.seq) where = f.id, field(f, node, cur);
      cur.align();
      for (let f of Object.values(node.type.instances)) {
        if (f.pos === undefined) continue;
        where = f.id;
        let at = Number(value(f.pos, { node, spec, out: bytes, io: cur.io }));
        if (!(at >= 0 && at <= bytes.length)) throw new Error(`it would begin at ${at}, which isn't in the file`);
        field(f, node, new Cursor(bytes, at, bytes.length)), (node.kids.at(-1).away = true);
      }
    } catch (err) { if (!err.where) err.where = [node.id === '' ? '' : pathOf(node).join('.'), where].filter(x => x !== '').join('.'), err.at = cur.pos; node.end ??= cur.pos; throw err; }
    node.end = cur.pos;
  };
  try { struct(root, cur); } catch (err) { root.error = { message: err.message, where: err.where || '', at: err.at ?? cur.pos }; keepStarted(root); return root; }
  if (cur.pos < bytes.length) root.rest = bytes.slice(cur.pos);
  return root;
}
let keepStarted = n => { n.end ??= Math.max(n.start, ...(n.kids || []).map(k => k.end || 0)); n.kids?.forEach(keepStarted); };

export let pathOf = n => { let out = []; for (; n?.parent; n = n.parent) out.unshift(n.id); return out; };
export let nodeAt = (root, path) => path.reduce((n, id) => n?.kids?.find(k => k.id === id), root) || null;
// The smallest value that has a byte in it
export function nodeUnder(node, at) {
  for (let k of [...(node.kids || [])].sort((a, b) => !!b.away - !!a.away)) if ((at >= k.start && at < k.end) || (k.kids && reach(k, at))) { let hit = nodeUnder(k, at); if (hit) return hit; }
  return at >= node.start && at < node.end ? node : null;
}
let reach = (n, at) => n.kids.some(k => (at >= k.start && at < k.end) || (k.kids && reach(k, at)));

// --- Writing
let encode = (text, encoding = 'utf-8') => {
  let e = encoding.toLowerCase().replace(/[-_]/g, '');
  if (e === 'utf8') return new TextEncoder().encode(text);
  if (e === 'utf16le' || e === 'utf16be') { let out = new Uint8Array(text.length * 2), v = new DataView(out.buffer); for (let i = 0; i < text.length; i++) v.setUint16(i * 2, text.charCodeAt(i), e === 'utf16le'); return out; }
  // One byte for each letter: found by trying all of them
  let map = new Map(Array.from({ length: 256 }, (_, i) => [decode(Uint8Array.of(i), encoding), i]).reverse());
  return Uint8Array.from(text, c => { if (!map.has(c)) throw new Error(`"${c}" can't be written in ${encoding}`); return map.get(c); });
};
let RANGE = how => { let [, sign, n] = NUMBER.exec(how) || []; if (!sign) return null; let b = BigInt(n) * 8n; return sign === 'u' ? [0n, (1n << b) - 1n] : [-(1n << (b - 1n)), (1n << (b - 1n)) - 1n]; };

// What a field has in a new file
function fresh(spec, field, parent, id = field.id, it = false) {
  let scope = { node: parent.kind === 'list' ? parent.parent : parent, spec, io: { size: 0, pos: 0, eof: true }, index: 0 }, how, base = { isNode: true, id, field, parent, start: 0, end: 0 };
  if (field.repeat && !it) return Object.assign(base, { how: 'list', kind: 'list', kids: [] });
  try { how = pick(spec, field, scope); } catch { how = 'bytes'; }
  let start = field.default;
  if (NUMBER.test(how) || BITS.test(how)) return Object.assign(base, { how, kind: 'leaf', value: start ?? 0, ...(BITS.test(how) && { bit: 0, bits: Number(how.slice(1)) }) });
  if (how === 'str' || how === 'strz') return Object.assign(base, { how, kind: 'leaf', value: String(start ?? '') });
  if (how === 'bytes') return Object.assign(base, { how, kind: 'leaf', value: field.bytes ? field.bytes.slice() : start !== undefined ? contentsOf(start) : new Uint8Array() });
  let node = Object.assign(base, { how, kind: 'struct', type: spec.types[how], kids: [] }), deep = 0;
  for (let p = parent; p; p = p.parent) if (++deep > 40) throw new Error(`${how} would have itself in it forever`);
  for (let f of [...node.type.seq, ...Object.values(node.type.instances).filter(f => f.pos !== undefined)]) fill(spec, node, f);
  return node;
}
// Whether a field belongs there now, by its `if`
let wanted = (spec, node, f) => { if (f.if === undefined) return true; try { return !!value(f.if, { node, spec, io: { size: 0, pos: 0, eof: true } }); } catch { return false; } };
let fill = (spec, node, f) => { if (wanted(spec, node, f)) node.kids.push(Object.assign(fresh(spec, f, node), f.pos !== undefined && { away: true })); };
export function blank(spec) {
  let root = { isNode: true, id: '', kind: 'struct', type: spec.root, how: 'seq', start: 0, end: 0, kids: [], parent: null };
  for (let f of [...spec.root.seq, ...Object.values(spec.root.instances).filter(f => f.pos !== undefined)]) fill(spec, root, f);
  return root;
}

// The bytes of a tree of values. It sets what's calculated, and where everything is. lead: the node that was changed, which others follow
export function build(spec, root, lead = null) {
  let out = new Uint8Array(1024), pos = 0, most = 0, bit = 0;
  let room = n => { if (pos + n > out.length) { let more = new Uint8Array(Math.max(out.length * 2, pos + n)); more.set(out); out = more; } }, put = bytes => { room(bytes.length); out.set(bytes, pos); pos += bytes.length; most = Math.max(most, pos); }, align = () => { if (bit) bit = 0, pos++, (most = Math.max(most, pos)); };
  let counts, sizes; // what has to follow: field nodes -> what they're of
  // A size or count that's just another field, or null
  let follows = (text, scope) => { if (typeof text === 'number') return null; let ast = parseExpression(text); if (!isPath(ast)) return null; let hit = run(ast, scope); return hit?.isNode && hit.kind === 'leaf' && hit.field.is === undefined ? hit : null; };
  let calculated = (text, scope) => typeof text !== 'number' && names(parseExpression(text)).some(n => scope.node.kids.find(k => k.id === n)?.field?.is !== undefined);

  let leaf = (node, scope) => {
    let { field, how } = node, bits = BITS.exec(how), num = NUMBER.exec(how), le = (num?.[3] || num?.[5] || scope.node.type.endian) !== 'be';
    if (bits) {
      let n = Number(bits[1]);
      node.start = pos, node.bit = bit, node.bits = n;
      for (let i = n - 1; i >= 0; i--) { room(1); let on = Math.floor(node.value / 2 ** i) % 2; if (!bit) out[pos] = 0; out[pos] |= on << (7 - bit); most = Math.max(most, pos + 1); if (++bit === 8) bit = 0, pos++; }
      return void (node.end = pos + (bit ? 1 : 0));
    }
    align();
    node.start = pos;
    if (num) {
      let n = Number(num[2] || num[4]), b = new Uint8Array(n), v = new DataView(b.buffer);
      if (num[4]) v[`setFloat${n * 8}`](0, Number(node.value), le); else if (n === 8) v.setBigUint64(0, BigInt.asUintN(64, BigInt(node.value)), le); else v[`setUint${n * 8}`](0, Number(node.value), le);
      put(b);
    } else if (how === 'strz') { let b = encode(node.value, field.encoding); if (b.includes(0)) throw new Error("There can't be a 0 in this text"); put(b), put([0]); }
    else {
      let b = how === 'str' ? encode(node.value, field.encoding) : node.value;
      if (field.bytes) b = field.bytes, (node.value = b.slice()), (node.wrong = undefined);
      else if (field.size !== undefined) {
        let to = follows(field.size, scope);
        if (to && !(sizes.has(to) && sizes.get(to).node !== node)) sizes.set(to, { node, n: b.length });
        else if (!calculated(field.size, scope)) {
          let n = to ? sizes.get(to).n : Number(value(field.size, scope));
          if (!(n >= 0 && n < 2 ** 30)) throw new Error(`${pathOf(node).join('.')} can't have ${n} bytes`);
          if (b.length !== n) { let fit = new Uint8Array(n); fit.set(b.subarray(0, n)); b = fit; if (how === 'bytes') node.value = b; else node.value = decode(b, field.encoding).replace(/\0[^]*$/, ''); }
        }
      }
      put(b);
    }
    node.end = pos;
  };
  let one = (node, scope) => {
    if (node.kind === 'leaf') return leaf(node, scope);
    align();
    node.start = pos;
    struct(node), align();
    let { field } = node, long = pos - node.start;
    if (node.rest) put(node.rest), (long = pos - node.start);
    if (field.size !== undefined) {
      let to = follows(field.size, scope);
      if (to) sizes.set(to, { node, n: long });
      else if (!calculated(field.size, scope)) { let n = Number(value(field.size, scope)); if (long > n) throw new Error(`${pathOf(node).join('.')} has ${long} bytes, but only room for ${n}`); put(new Uint8Array(n - long)); }
    }
    node.end = pos;
  };
  let place = (f, node) => {
    let at = node.kids.findIndex(k => k.id === f.id), scope = { node, spec, out, io: { size: most, pos, eof: true } };
    if (!wanted(spec, node, f)) { if (at >= 0) node.kids.splice(at, 1); return; }
    if (at < 0) { // it belongs there now
      let order = [...node.type.seq.map(x => x.id), ...Object.keys(node.type.instances)], i = node.kids.findIndex(k => order.indexOf(k.id) > order.indexOf(f.id));
      node.kids.splice(i < 0 ? node.kids.length : i, 0, Object.assign(fresh(spec, f, node), f.pos !== undefined && { away: true }));
      at = node.kids.findIndex(k => k.id === f.id);
    }
    let kid = node.kids[at];
    if (!f.repeat) { let how = pick(spec, f, scope); if (how !== kid.how) node.kids[at] = kid = fresh(spec, f, node); return one(kid, scope); }
    if (f.repeat === 'expr') {
      let to = follows(f['repeat-expr'], scope), had = to && counts.get(to);
      if (to && (!had || (had.node !== lead && kid === lead))) counts.set(to, { node: kid, n: kid.kids.length });
      let n = to ? counts.get(to).n : calculated(f['repeat-expr'], scope) ? kid.kids.length : Number(value(f['repeat-expr'], scope));
      if (!(n >= 0 && n <= MOST)) throw new Error(`${f.id} can't have ${n} items`);
      resize(spec, kid, n);
    }
    align();
    kid.start = pos;
    kid.kids.forEach((item, i) => { let inner = { ...scope, io: { size: most, pos, eof: true }, index: i }, how = pick(spec, f, inner); if (how !== item.how) kid.kids[i] = item = fresh(spec, { ...f, repeat: undefined }, kid, i, true); item.id = i; one(item, inner); });
    kid.end = pos + (bit ? 1 : 0);
  };
  let struct = node => {
    for (let f of node.type.seq) place(f, node);
    align();
    for (let f of Object.values(node.type.instances)) if (f.pos !== undefined) { let was = pos, at = Number(value(f.pos, { node, spec, out, io: { size: most, pos, eof: true } })); if (!(at >= 0 && at < 2 ** 30)) throw new Error(`${f.id} can't begin at ${at}`); room(Math.max(0, at - pos)), (pos = at), place(f, node), align(), (pos = was); }
  };
  let each = (node, fn) => { fn(node); node.kids?.forEach(k => each(k, fn)); };
  for (let round = 0; ; round++) {
    out.fill(0), (pos = most = bit = 0), (counts = new Map()), (sizes = new Map());
    root.start = 0, struct(root), align(), (root.end = pos);
    if (root.rest) pos = Math.max(pos, most), put(root.rest);
    let changed = false, now = (node, v) => { if (node.value !== v) node.value = fits(node, v), (changed = true); };
    for (let [node, { n }] of [...counts, ...sizes]) now(node, n);
    let bytes = out.subarray(0, most);
    each(root, node => { if (node.kind === 'leaf' && node.field.is !== undefined) now(node, plain(run(parseExpression(node.field.is), { node: node.parent.kind === 'list' ? node.parent.parent : node.parent, spec, out: bytes, io: { size: most, pos: node.start, eof: false }, index: node.id }))); });
    if (!changed) return bytes.slice();
    if (round > 12) throw new Error("What's calculated in this format never comes to rest");
  }
}
export function resize(spec, list, n) { list.kids.length > n && (list.kids.length = n); while (list.kids.length < n) list.kids.push(fresh(spec, { ...list.field, repeat: undefined }, list, list.kids.length, true)); }
export function insertItem(spec, list, at) { list.kids.splice(at, 0, fresh(spec, { ...list.field, repeat: undefined }, list, at, true)); list.kids.forEach((k, i) => (k.id = i)); }
export function removeItem(list, at) { list.kids.splice(at, 1); list.kids.forEach((k, i) => (k.id = i)); }
export function moveItem(list, at, by) { let to = at + by; if (to < 0 || to >= list.kids.length) return; let [x] = list.kids.splice(at, 1); list.kids.splice(to, 0, x); list.kids.forEach((k, i) => (k.id = i)); }

// Checks that a number has room in its type
function fits(node, v) {
  let range = RANGE(node.how), bits = BITS.exec(node.how), name = pathOf(node).join('.');
  if (range) { let b; try { b = BigInt(v); } catch { throw new Error(`${name} has to be a whole number`); } if (b < range[0] || b > range[1]) throw new Error(`${name} goes from ${range[0]} to ${range[1]}`); return tidy(b); }
  if (bits) { if (!Number.isInteger(v) || v < 0 || v >= 2 ** bits[1]) throw new Error(`${name} goes from 0 to ${2 ** bits[1] - 1}`); return v; }
  if (NUMBER.test(node.how)) { if (typeof v !== 'number') throw new Error(`${name} has to be a number`); return v; }
  return v;
}

// --- Values as text, for people to read and type
let hex = b => b.toString(16).padStart(2, '0');
export let show = (bytes, most = 64) => { let part = [...bytes.subarray(0, most)].map(hex).join(' '); return part + (bytes.length > most ? ' …' : ''); };
export function readHex(text) { let t = text.replace(/0x|[\s,]+/gi, ''); if (!/^([\da-f]{2})*$/i.test(t)) throw new Error('Bytes are pairs of 0 to 9 and A to F, such as 0A FF'); return Uint8Array.from(t.match(/../g) || [], x => parseInt(x, 16)); }
export let labelOf = (spec, node) => (node.field?.enum && node.kind === 'leaf' ? spec.enums[node.field.enum]?.[String(node.value)] : undefined);
export function textOf(node) { let v = node.value; return v instanceof Uint8Array ? show(v) : typeof v === 'number' && !Number.isInteger(v) ? String(Number(v.toPrecision(node.how.startsWith('f4') ? 7 : 15))) : String(v); }
// Changes a value from text. A count or size that follows something changes that instead: its list or bytes get as long.
export function setText(spec, root, node, text) {
  let v;
  if (node.field.bytes) throw new Error("This is the same in every file of this format. Change it there");
  if (node.field.is !== undefined) throw new Error(`This is calculated: ${node.field.is}`);
  if (node.how === 'bytes') v = readHex(text);
  else if (node.how.startsWith('str')) v = text;
  else {
    let t = text.trim(), label = node.field.enum && Object.entries(spec.enums[node.field.enum]).find(([, l]) => l === t);
    if (label) v = Number(label[0]);
    else if (/^-?(0x[\da-f]+|0b[01]+|\d+)$/i.test(t)) v = t.startsWith('-') ? -BigInt(t.slice(1)) : BigInt(t), (v = tidy(v)), typeof v === 'bigint' && node.how.startsWith('f') && (v = Number(v));
    else if (node.how.startsWith('f') && t && !Number.isNaN(Number(t))) v = Number(t);
    else throw new Error(node.how.startsWith('f') ? 'This has to be a number' : 'This has to be a whole number');
    v = fits(node, v);
  }
  let led = leadOf(spec, root, node);
  if (led) return follow(spec, led, Number(v));
  node.value = v;
  return node;
}
function follow(spec, led, n) {
  if (!(n >= 0 && n <= 2 ** 26)) throw new Error("That's too much");
  if (led.kind === 'list') { if (n > MOST) throw new Error("That's too much"); resize(spec, led, n); }
  else if (led.how === 'bytes') { let b = new Uint8Array(n); b.set(led.value.subarray(0, n)); led.value = b; }
  else if (led.kind === 'leaf') { let b = encode(led.value, led.field.encoding); led.value = b.length > n ? decode(b.subarray(0, n), led.field.encoding) : led.value + '\0'.repeat(n - b.length); }
  else throw new Error("This follows what's inside. Change that instead");
  return led;
}
// What a count or size is of, if it's only that
export function leadOf(spec, root, node) {
  let hit = null, look = n => {
    if (hit) return;
    if (n.field && n.field.repeat === undefined && n.field.size !== undefined) check(n, n.field.size);
    if (n.kind === 'list' && n.field.repeat === 'expr') check(n, n.field['repeat-expr']);
    n.kids?.forEach(look);
  }, check = (n, text) => {
    if (typeof text === 'number' || (n.kind !== 'list' && n.parent.kind === 'list')) return;
    let ast = parseExpression(text);
    if (isPath(ast)) try { if (run(ast, { node: structOver(n), spec }) === node) hit = n; } catch { /* not there now */ }
  };
  look(root);
  return hit;
}

// --- Formats that fit a file: by the start of it, or its name's ending
export function matches(spec, path, bytes) {
  let first = spec.root.seq[0], ends = [spec.meta['file-extension'] || []].flat().map(e => String(e).toLowerCase().replace(/^\./, ''));
  if (first?.bytes && bytes) return first.bytes.length <= bytes.length && first.bytes.every((b, i) => b === bytes[i]) ? 2 : 0;
  return ends.some(e => path.toLowerCase().endsWith('.' + e)) ? 1 : 0;
}

// The bytes of a single value, as long as before, for files that this format only describes in part
export function leafBytes(node, long = node.end - node.start) {
  let num = NUMBER.exec(node.how), out = new Uint8Array(long);
  if (BITS.test(node.how)) throw new Error("Single bits can't be changed in a file that isn't fully described");
  if (num) { let spec = compile({ meta: { endian: num[3] || num[5] || structOver(node).type.endian }, seq: [{ id: 'x', type: node.how }] }), root = blank(spec); root.kids[0].value = node.value; return build(spec, root); }
  let b = node.how === 'bytes' ? node.value : encode(node.value, node.field.encoding);
  if (b.length + (node.how === 'strz') > long) throw new Error(`That's longer than the ${long} bytes it has, and this file isn't fully described, so nothing in it can move`);
  out.set(b);
  return out;
}
