// Rooms' music: files, undo-able data, imports, renames, and how it goes from room to room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { install } from './fake_idb.mjs';
install();
globalThis.d = { update() {} };
globalThis.addEventListener ||= () => {};
let { RoomMusic, cleanMusic } = await import('../helpers/room_music.js'), { packRoom, unpackRoom } = await import('../helpers/room_file.js');
let files = await import('../helpers/projects.js'), edit = await import('../helpers/music_edit.js'), { roomYaml } = await import('../helpers/room_store.js');
await files.useProject((await files.createProject('T')).id);
let A = 'media/sound/bgm/a b.ogg', B = 'media/sound/b.ogg', soon = () => new Promise(done => setTimeout(done, 5));

test('only takes OGG files in media/sound/, and fades that can be', () => {
  assert.deepEqual(cleanMusic({ file: A, x: 1 }), { file: A, fadeIn: 0, fadeOut: 1 });
  assert.deepEqual(cleanMusic({ file: B, fadeIn: 2.5, fadeOut: 0 }), { file: B, fadeIn: 2.5, fadeOut: 0 });
  assert.deepEqual(cleanMusic({ file: B, fadeIn: -1, fadeOut: 'x' }), { file: B, fadeIn: 0, fadeOut: 1 });
  for (let file of ['media/sound/../x.ogg', 'media/x.ogg', 'media/sound/.ogg', 'media/sound//a.ogg', 'media/sound/a.mp3', '/media/sound/a.ogg', 4, undefined]) assert.equal(cleanMusic({ file }), undefined);
  assert.equal(cleanMusic(null), undefined);
});

test('ZIPs of rooms bring it along', async () => {
  let music = { file: A, fadeIn: 1, fadeOut: 2 }, room = { name: 'R', cols: 4, rows: 4, tile: 32, layers: [{ id: 1, name: 'A', visible: true, autotile: false, rects: [] }], layer: 1, images: [], music };
  let back = await unpackRoom(await packRoom({ ...room, sound: new Blob(['abc']) }), ['red-500']);
  assert.deepEqual(back.music, music);
  assert.equal(await back.sound.text(), 'abc');
  let notes = [];
  assert.equal((await edit.keepSound(music, back.sound, notes)).file, A);
  assert.equal(await (await files.readFile(A)).text(), 'abc');
  assert.equal((await edit.keepSound(music, back.sound, notes)).file, A); // the same one is there
  let other = (await edit.keepSound(music, new Blob(['abd']), notes)).file;
  assert.notEqual(other, A), assert.equal(await (await files.readFile(other)).text(), 'abd'), assert.equal(await (await files.readFile(A)).text(), 'abc');
  assert.deepEqual(notes, []);
  back = await unpackRoom(await packRoom(room), ['red-500']);
  assert.equal(back.sound, undefined);
  await edit.keepSound({ ...music, file: 'media/sound/none.ogg' }, undefined, notes);
  assert.match(notes[0], /isn't there/);
});

test('rooms and mazes follow a file that moves', async () => {
  let music = { file: B, fadeIn: 0, fadeOut: 1 }, frame = { cols: 4, rows: 4, tile: 32 };
  await files.writeFiles({ [B]: 'b', 'rooms/r.yaml': files.yamlBlob(roomYaml({ id: 'r', name: 'R', ...frame }, { version: 2, solid: [], layers: [], images: [], music })), 'rooms/m.yaml': files.yamlBlob(roomYaml({ id: 'm', name: 'M', ...frame, view: 'maze' }, { version: 2, solid: [], maze: { types: [], rooms: [] }, music })) });
  await edit.followMusic(await files.moveFile(B, 'media/sound/town/b.ogg'));
  for (let r of ['r', 'm']) assert.deepEqual((await files.readYaml(`rooms/${r}.yaml`)).music, { ...music, file: 'media/sound/town/b.ogg' });
});

test('so do zones, and their files only keep music that can be', async () => {
  let { newZone, packZone, unpackZone } = await import('../helpers/zone.js'), { loadZone, saveZone } = await import('../helpers/zones.js'), file = 'media/sound/z.ogg', zone = newZone({ name: 'music: no', size: 32 });
  await files.writeFiles({ [file]: 'z' });
  await saveZone('with', { ...zone, music: { file, fadeIn: 2, fadeOut: 3 } }), await saveZone('without', zone);
  await edit.followMusic(await files.moveFile(file, 'media/sound/air/z.ogg'));
  assert.deepEqual((await loadZone('with')).music, { file: 'media/sound/air/z.ogg', fadeIn: 2, fadeOut: 3 });
  assert.equal((await loadZone('without')).music, undefined);
  assert.equal((await unpackZone(await packZone({ ...zone, music: { file: '../x.ogg' } }))).music, undefined);
});

function fake(slow = {}) {
  let log = [], player = { load: async b => { let n = await b.text(); await slow[n]; return { n }; }, unload: s => log.push(`unload ${s.n}`), play: async (s, { fadeIn, fadeOut, loop }) => (log.push(`${s.n} in ${fadeIn} out ${fadeOut}${loop ? ' loop' : ''}`), {}), stop: ({ fadeOut }) => log.push(`stop ${fadeOut}`) };
  return { log, slow, music: new RoomMusic(async path => (path.includes('gone') ? null : new Blob([path.at(-5)])), () => player) };
}
let of = (n, fadeIn = 0, fadeOut = 1) => ({ file: `media/sound/${n}.ogg`, fadeIn, fadeOut });
test('fades the old one out as its room says and the new one in, and goes on with the same', async () => {
  let { log, music } = fake();
  await music.play(of('a', 3, 2)), await music.play(of('a', 0, 4)), await music.play(of('b', 1, 1.5)), await music.play(null);
  assert.deepEqual(log, ['a in 3 out 0 loop', 'b in 1 out 4 loop', 'stop 1.5']);
  await assert.rejects(music.play(of('gone')), /no media/);
  assert.equal(music.now, null);
});
test('going back before the other has loaded changes nothing', async () => {
  let free, { log, music } = fake({ b: new Promise(done => { free = done; }) });
  await music.play(of('a'));
  let b = music.play(of('b'));
  await soon(), assert.equal(await music.play(of('a')), true);
  free(), assert.equal(await b, false);
  assert.deepEqual(log, ['a in 0 out 0 loop']);
});
test('music that was made ready is only decoded once, and is silent until it plays', async () => {
  let { log, music } = fake(), loads = 0, make = music.make;
  music.make = () => { let p = make(), { load } = p; return { ...p, load: b => (loads++, load(b)) }; };
  await music.ready(of('a').file), await music.ready(of('a').file);
  assert.deepEqual([loads, log, music.heard], [1, [], null]);
  await music.play(of('a')), assert.deepEqual([loads, log], [1, ['a in 0 out 0 loop']]);
  await assert.rejects(music.ready(of('gone').file), /no media/), assert.equal(music.heard.file, of('a').file);
});
test('keeps few songs decoded, never lets go of what plays, and reads a changed file again', async () => {
  let { log, music } = fake();
  for (let n of 'abcd') await music.play(of(n));
  await soon();
  assert.deepEqual(log.filter(x => x.startsWith('unload')), ['unload a']);
  music.forget([of('d').file]), await soon();
  assert.deepEqual(log.slice(-2), ['stop 0', 'unload d']);
  await music.play(of('d')), assert.equal(log.at(-1), 'd in 0 out 0 loop');
});
test("in games, a room's own music and the game's songs take each other's place", async () => {
  let { roomMusic } = await import('../core/room_music.js'), { default: Engine } = await import('../controllers/engine.js'), { log, music } = fake();
  Object.assign(roomMusic, { read: music.read, make: music.make });
  let engine = Object.assign(Object.create(Engine.prototype), { _audio: { music: {} }, _song: null });
  engine.roomMusic(of('a', 0, 2)), await soon(), engine.roomMusic(of('a')), await soon(), engine.roomMusic(of('b', 1)), await soon();
  engine.music(null), engine.music(null);
  assert.deepEqual(log, ['a in 0 out 0 loop', 'b in 1 out 1 loop', 'stop 1']);
  engine.roomMusic(of('a')), await soon(), engine.music(null, { fade: 0.2 });
  assert.equal(log.at(-1), 'stop 0.2');
});
