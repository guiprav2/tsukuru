// The hex editor's operations for the bridge, part of the editor's page (controllers/editor.js). What they do is what its buttons do.
import { blank, build, compile, nodeAt, parse, readHex, show } from './binary.js';
import { load } from './yaml.js';

let fail = message => { throw new Error(message); };

export function hexOps(editor) {
  let hex = () => { let h = editor._hex; if (!h?.state.open) fail('Open a file with file.open first, and view.set {"as": "hex"} if it shows another way'); return h; };
  let done = h => { let { error } = h.state; h.state.error = ''; if (error) fail(error); return about(h); };
  let about = h => ({ file: h._path, size: h.state.size, at: h.state.at, count: h.state.count, format: h.state.format || null, problem: h.state.problem || undefined, partial: h.state.partial || undefined });
  let plain = n => (n.kind === 'leaf' ? (n.value instanceof Uint8Array ? show(n.value) : typeof n.value === 'bigint' ? String(n.value) : n.value) : n.kind === 'list' ? n.kids.slice(0, 100).map(plain) : Object.fromEntries(n.kids.map(k => [k.id, plain(k)])));
  let steps = path => (Array.isArray(path) ? path : String(path ?? '').split('.').filter(Boolean).map(p => (/^\d+$/.test(p) ? Number(p) : p)));
  let row = (h, path) => { let p = steps(path); if (!h._tree || !nodeAt(h._tree, p) || !p.length) fail(`There's no value ${path}`); let node = nodeAt(h._tree, p); return { path: p, value: null, key: p.join('.'), at: node.start, long: node.end - node.start }; };
  return {
    'hex.get': ['{path?} the open file, its format, and its values by that, or only those under path, such as entries.0', a => { let h = hex(), n = h._tree && nodeAt(h._tree, steps(a.path)); return { ...about(h), values: n ? plain(n) : null }; }],
    'hex.read': ['{at = 0, count = 256} bytes, as hexadecimal', a => { let h = hex(), at = a.at ?? 0; return { at, bytes: show(h._bytes.subarray(at, at + (a.count ?? 256)), 65536) }; }],
    'hex.write': ['{at, bytes: "0A FF"} writes over bytes, and goes on after the end', a => { let h = hex(); if (!Number.isInteger(a.at) || a.at < 0 || a.at > h._bytes.length) fail('at should be a place in the file'); h.actions.write(a.at, readHex(a.bytes || '')); return done(h); }],
    'hex.insert': ['{at, count} puts zeros in between', a => { let h = hex(); h.actions.select(a.at), (h.state.insert = a.count), h.actions.insertBytes(); return done(h); }],
    'hex.cut': ['{at, count} takes bytes out', a => { let h = hex(); h.actions.select(a.at, a.count), h.actions.cut(); return done(h); }],
    'hex.select': ['{at, count = 1}', a => { let h = hex(); h.actions.select(a.at, a.count ?? 1); return done(h); }],
    'hex.find': ['{what} the next place from the cursor on: bytes such as 0A FF, or text', a => { let h = hex(); h.state.find = String(a.what ?? ''), h.actions.findNext(); return done(h); }],
    'hex.set': ['{path, value} changes a value, such as entries.0.name, and what follows from it: sizes, counts, checksums', a => { let h = hex(); h.actions.setValue(row(h, a.path), String(a.value)); return done(h); }],
    'hex.item': ['{path, do: "add" | "remove" | "up" | "down"} an item of a list, by its path, or add with the path of the list', a => { let h = hex(), r = row(h, a.path); if (a.do === 'add') h.actions.addItem(r); else if (a.do === 'remove') h.actions.removeItem(r); else if (['up', 'down'].includes(a.do)) h.actions.moveItem(r, a.do === 'up' ? -1 : 1); else fail('do is add, remove, up or down'); return done(h); }],
    'hex.format': ['{format} reads the file by a format, a path that ends in .format.yaml, or none with ""', async a => { let h = hex(); if (a.format && !h.state.formats.some(f => f.path === a.format)) fail(`There's no ${a.format}. The project has: ${h.state.formats.map(f => f.path).join(', ') || 'none'}`); await h.actions.pickFormat(a.format || ''); return about(h); }],
    'hex.newFormat': ['() makes an empty format for files like this, and uses it', async () => { let h = hex(); await h.actions.newFormat(); return done(h); }],
    'hex.describe': ['{yaml} the open format as a whole, written like Kaitai Struct (see helpers/binary.js). file.read gives what it is now', a => { let h = hex(), plain = load(String(a.yaml ?? '')); compile(plain); if (!h._plain) fail('Use hex.format or hex.newFormat first'); h._reshape(plain); return done(h); }],
    'hex.field': ['{at, count} makes a field of those bytes in the format', a => { let h = hex(); h.actions.select(a.at, a.count), h.actions.fieldHere(); return done(h); }],
    'hex.newFile': ['() a new file by the open format, and opens it', async () => { let path = await hex().actions.newFile(); await editor._show(path, 'hex'); return about(hex()); }],
    'hex.check': ['{yaml} tries a format on the open file without changing anything', a => { let h = hex(), spec = compile(load(String(a.yaml ?? ''))), tree = parse(spec, h._bytes); return { problem: tree.error || undefined, values: plain(tree), blankSize: build(spec, blank(spec)).length }; }],
    'history.undo': ['() in the hex editor', () => { let h = hex(); if (!h.actions.undo()) fail("There's nothing to undo"); return about(h); }],
    'history.redo': ['()', () => { let h = hex(); if (!h.actions.redo()) fail("There's nothing to redo"); return about(h); }],
  };
}
