import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, build, compile, crc32, insertItem, leadOf, matches, nodeAt, nodeUnder, parse, parseExpression, removeItem, setText, textOf } from '../helpers/binary.js';
import { load } from '../helpers/yaml.js';

let pack = compile(load(`
meta: {id: sprite_pack, endian: le, file-extension: spk}
seq:
  - {id: magic, contents: SPAK}
  - {id: version, type: u2, default: 1}
  - {id: flags_a, type: b3}
  - {id: flags_b, type: b5}
  - {id: extra, type: u4be, if: flags_a == 1}
  - {id: count, type: u4}
  - {id: entries, type: entry, repeat: expr, repeat-expr: count}
  - {id: check, type: u4, is: crc32(entries)}
types:
  entry:
    seq:
      - {id: name, type: strz}
      - {id: kind, type: u1, enum: kinds}
      - {id: length, type: u2}
      - {id: data, size: length, type: {switch-on: kind, cases: {"kinds::point": point, _: bytes}}}
  point:
    seq: [{id: x, type: s2}, {id: y, type: s2be}]
enums:
  kinds: {0: raw, 1: point}
`));
let at = (root, ...path) => nodeAt(root, path), values = n => (n.kind === 'leaf' ? n.value : n.kind === 'list' ? n.kids.map(values) : Object.fromEntries(n.kids.map(k => [k.id, values(k)])));

test('a new file, with everything that follows', () => {
  let root = blank(pack);
  insertItem(pack, at(root, 'entries'), 0), insertItem(pack, at(root, 'entries'), 1);
  setText(pack, root, at(root, 'entries', 0, 'name'), 'hero'), setText(pack, root, at(root, 'entries', 0, 'data'), '01 02 03');
  setText(pack, root, at(root, 'entries', 1, 'kind'), 'point'), build(pack, root);
  setText(pack, root, at(root, 'entries', 1, 'data', 'x'), '-2');
  setText(pack, root, at(root, 'flags_a'), '1'), setText(pack, root, at(root, 'flags_b'), '0b10001');
  let bytes = build(pack, root);
  assert.equal(bytes[6], 0b00110001);
  let back = parse(pack, bytes), v = values(back);
  assert.equal(back.error, undefined);
  assert.equal(v.count, 2), assert.equal(v.extra, 0), assert.equal(v.entries[0].length, 3), assert.equal(v.entries[1].length, 4), assert.deepEqual(v.entries[1].data, { x: -2, y: 0 });
  assert.equal(v.check, crc32(bytes.subarray(at(back, 'entries').start, at(back, 'entries').end)));
  assert.deepEqual(build(pack, back), bytes, 'reading and writing gives the same');
  // Changing a count changes its list, and bytes can be found again
  assert.equal(leadOf(pack, back, at(back, 'count')), at(back, 'entries'));
  setText(pack, back, at(back, 'count'), '3');
  assert.equal(values(parse(pack, build(pack, back))).entries.length, 3);
  removeItem(at(back, 'entries'), 0), setText(pack, back, at(back, 'flags_a'), '0');
  let less = values(parse(pack, build(pack, back)));
  assert.equal(less.count, 2), assert.equal('extra' in less, false);
  let n = nodeUnder(parse(pack, bytes), at(parse(pack, bytes), 'entries', 0, 'data').start + 1);
  assert.equal(textOf(n), '01 02 03');
});

test('files that are cut off show what there is, and where it stops', () => {
  let root = blank(pack);
  insertItem(pack, at(root, 'entries'), 0);
  let r = parse(pack, build(pack, root).subarray(0, 13));
  assert.equal(r.error.where, 'entries.0.length'), assert.match(r.error.message, /too early/), assert.equal(at(r, 'count').value, 1);
  assert.ok(at(parse(pack, new Uint8Array([1, 2, 3, 4])), 'magic').wrong);
});

test('PNG, by its chunks', () => {
  let png = compile(load(`
meta: {endian: be}
seq: [{id: magic, contents: [137, PNG, 13, 10, 26, 10]}, {id: chunks, type: chunk, repeat: until, repeat-until: _.type == "IEND" or _io.eof}]
types: {chunk: {seq: [{id: len, type: u4}, {id: type, type: str, size: 4}, {id: body, size: len}, {id: crc, type: u4, is: "crc32(type, body)"}]}}`));
  let bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]), r = parse(png, bytes);
  assert.equal(r.error, undefined), assert.equal(at(r, 'chunks', 0, 'type').value, 'IEND');
  assert.deepEqual(build(png, r), bytes);
  assert.equal(matches(png, 'x.dat', bytes), 2), assert.equal(matches(pack, 'x.spk', bytes), 0), assert.equal(matches(png, 'x.png', new Uint8Array(9)), 0);
});

test('tables that point elsewhere, big numbers, and text of a fixed size', () => {
  let f = compile(load(`
seq: [{id: at, type: u4, is: offset(table)}, {id: big, type: u8}, {id: title, type: str, size: 6}]
instances: {table: {pos: 18, type: u2, repeat: expr, repeat-expr: 2}, twice: {value: big * 2}}`));
  let r = blank(f);
  setText(f, r, at(r, 'big'), '18446744073709551615'), setText(f, r, at(r, 'title'), 'abc'), build(f, r), setText(f, r, at(r, 'table', 1), '0x102');
  let bytes = build(f, r), back = parse(f, bytes);
  assert.equal(bytes.length, 22), assert.equal(bytes[0], 18), assert.equal(at(back, 'big').value, 18446744073709551615n), assert.equal(at(back, 'title').value, 'abc'), assert.equal(at(back, 'table', 1).value, 258);
  assert.throws(() => setText(f, r, at(r, 'table', 1), '70000'), /from 0 to 65535/);
  assert.throws(() => setText(f, r, at(r, 'at'), '1'), /calculated/);
});

test('mistakes in a format say where they are', () => {
  for (let [f, re] of [[{ seq: [{ id: 'a', type: 'u3' }] }, /a: there's no type u3/], [{ seq: [{ id: 'a' }] }, /needs a size/], [{ seq: [{ id: 'a', type: 'u1' }, { id: 'a', type: 'u1' }] }, /two fields/], [{ seq: [{ id: 'a', size: '1 +' }] }, /a, size/], [{ seq: [{ type: 'u1' }] }, /needs an id/], [{ types: { x: { seq: [{ id: 'x', type: 'x' }] } }, seq: [] }, null], [[], /format/]]) re ? assert.throws(() => compile(f), re) : compile(f);
  assert.throws(() => blank(compile({ types: { x: { seq: [{ id: 'x', type: 'x' }] } }, seq: [{ id: 'y', type: 'x' }] })), /forever/);
  assert.match(parse(compile({ seq: [{ id: 'a', size: 0, repeat: 'eos' }] }), new Uint8Array(3)).error.message, /never end/);
  for (let bad of ['constructor', 'a.constructor', '__proto__']) assert.match(parse(compile({ seq: [{ id: 'a', type: 'u1' }, { id: 'b', size: bad }] }), new Uint8Array(3)).error.message, /There's no|Only|size/);
  assert.equal(parseExpression('1 + 2 * 3').op, '+');
});
