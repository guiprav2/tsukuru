// Operations for an outside program, through the bridge: everything a user can do in the zone editor (controllers/zone_editor.js).
// Each is [help, function(args)]. When you add a feature for users, add its operation here too.
import { setLoop } from './ambience.js';
import { editorFileOps } from './files_harness.js';
import { dump } from './yaml.js';
import { jetOf } from './flight.js';
import { CELL, CELLS, cellAt } from './cells.js';
import { jointsOf } from './model.js';
import { musicOps } from './music_edit.js';
import * as tips from './tips.js';
import * as z from './zone.js';

let fail = text => { throw new Error(text); };
let one = (x, list, what) => (list.includes(x) ? x : fail(`${what} is one of ${list.join(', ')}`));
let num = (x, what, a = -1e7, b = 1e7) => (Number.isFinite(x) && x >= a && x <= b ? x : fail(`${what} should be a number from ${a} to ${b}`));
let text = (x, what) => (typeof x === 'string' && x.trim() ? x.trim() : fail(`${what} should be some text`));
async function toBase64(blob) { let bytes = new Uint8Array(await blob.arrayBuffer()), out = ''; for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(out); }

// Returns run(op, args), for the bridge.
export function zoneHarness(app) {
  let { state, actions } = app, zone = () => state.zone || fail('No zone is open. See zones.list, then zone.open or zone.new');
  let free = () => (zone().cells ? fail('This zone is made of cells. See cell.lay and corner.set') : zone());
  let celled = () => (zone().cells ? zone() : fail("This zone isn't made of cells. See land.shape"));
  let find = x => { let list = zone().objects.filter(o => o.id === x || (typeof x === 'string' && o.name === x)); return list.length === 1 ? list[0] : fail(list.length ? `Several are named "${x}": ${list.map(o => o.id).join(', ')}` : `There's no object ${JSON.stringify(x)}. See object.list`); };
  let spot = a => ({ x: num(a.x, 'x'), y: num(a.y, 'y') }), wide = a => num(a.radius, 'radius', 0, 100 * z.TILE);
  let tiles = a => ({ x: Math.floor(num(a.x, 'x')), y: Math.floor(num(a.y, 'y')), w: num(a.w ?? 1, 'w', 1, 1024), h: num(a.h ?? 1, 'h', 1, 1024) });
  let about = () => ({ id: state.id, name: zone().name, size: zone().size, tile: z.TILE, repeat: zone().repeat, sky: zone().sky, jet: app._jet, music: state.music, view: zone().view, objects: zone().objects.length, plants: zone().plants.length, start: zone().camera });
  let extras = a => {
    let out = {};
    if (a.turn !== undefined) out.turn = num(a.turn, 'turn', -3600, 3600);
    if (a.up !== undefined) out.up = num(a.up, 'up', -5000, 12000);
    if (a.scale !== undefined) out.scale = num(a.scale, 'scale', 0.1, 10);
    if (a.name !== undefined) out.name = a.name === null ? null : text(a.name, 'name').slice(0, 80);
    if (a.act !== undefined) out.act = one(a.act, z.ACTS, 'act') === 'still' ? null : a.act;
    if (a.state !== undefined) out.state = a.state === null ? null : text(a.state, 'state');
    if (a.pose !== undefined) out.pose = a.pose === null ? null : Object.fromEntries(Object.entries(a.pose).map(([k, v]) => [k, num(v, `pose ${k}`, -5000, 5000)]));
    return out;
  };
  let travel = (way, { steps = 1 }) => { let by = []; while (by.length < steps) { let who = actions[way](); if (!who) break; by.push(who); } return { [way === 'undo' ? 'undone' : 'redone']: by, canUndo: state.canUndo, canRedo: state.canRedo }; };

  let ops = {
    'state.get': ['() the open zone, the camera, and what the user is doing', () => ({ page: 'zone editor', ...(state.zone ? { zone: about(), camera: app._camera, tool: state.tool, selected: state.object || null, saving: state.saving, canUndo: state.canUndo } : { zone: null, zones: state.zones }), error: state.error || undefined, touched: tips.lastTouched() || undefined })],
    'zones.list': ['() own: whether it was made or changed on this computer. project: whether it has a file in media/zones/', () => state.zones],
    'zone.new': [`{name, size = 512, cells = true} a new one, all sea. size: tiles a side, of 128 px, from 32 to 1024. cells: its land is made of squares of ${CELL} tiles (cell.lay), as in old flight games, and not shaped freely`, async a => { Object.assign(state.setup, { name: text(a.name, 'name'), size: num(a.size ?? 512, 'size', 32, z.MOST), cells: a.cells !== false }); await actions.create(); return about(); }],
    'zone.open': ['{zone}', async a => { await actions.open(one(a.zone, state.zones.map(x => x.id), 'zone')); if (state.error) fail(state.error); return about(); }],
    'zone.close': ['() back to the list', async () => { await actions.close(); return state.zones; }],
    'zone.set': [`{name?, repeat?, sky?: ${z.SKIES.join(' | ')}, view?: tiles that one can see, jet?: a model} jet: the one that flies here, see flight.set. repeat: the zone goes on over its edges, with itself`, a => {
      let out = {};
      zone();
      if (a.name !== undefined) out.name = text(a.name, 'name').slice(0, 80);
      if (a.repeat !== undefined) out.repeat = one(a.repeat, [true, false], 'repeat');
      if (a.sky !== undefined) out.sky = one(a.sky, z.SKIES, 'sky');
      if (a.view !== undefined) out.view = Math.round(num(a.view, 'view', 40, 360));
      if (a.jet !== undefined) { if (!state.models.some(m => m.id === a.jet)) fail(`There's no model "${a.jet}"`); out.jet = a.jet; }
      actions.setZone(out);
      return about();
    }],
    'zone.delete': ["{zone, sure: true} for good. One of the project's goes back to how its file is", async a => { let x = state.zones.find(m => m.id === a.zone) || fail(`There's no zone "${a.zone}"`); if (!x.own) fail("That's the project's own, and wasn't changed"); if (state.id === a.zone) fail('It is open. Use zone.close first'); if (!a.sure) fail("This can't be undone. If that's what the user wants, pass sure: true"); await actions.removeZone(x, true); return state.zones; }],
    'zone.export': ['() its file (use --out x.yaml). In library/zones/, with its name in library/zones.yaml, it comes with Tsukuru, for all projects', async () => ({ name: `${state.id.split('/').at(-1)}.yaml`, mime: 'text/yaml', base64: await toBase64(new Blob([dump(await z.packZone(zone()))])) })],
    'zone.import': ['(with --file x.yaml) adds a zone and opens it', async a => { if (!a.base64) fail('Give a file, with --file'); await actions.importZone(new File([Uint8Array.from(atob(a.base64), c => c.charCodeAt(0))], 'zone.yaml')); if (state.error) { let { error } = state; state.error = ''; fail(error); } return about(); }],
    'rooms.back': ['() to the room builder, which then answers the bridge', async () => { await actions.toRooms(); return {}; }],

    'spot.get': ['{x, y} in px: how high the land is there, its ground and piece', a => { let { x, y } = spot(a), { size } = zone(), n = z.wrap(Math.floor(y / z.TILE), size) * size + z.wrap(Math.floor(x / z.TILE), size); return { height: Math.round(z.landAt(zone(), x, y)), ground: z.GROUNDS[zone().ground[n]], ...z.pieceOf(zone().pieces[n]), tile: [Math.floor(x / z.TILE), Math.floor(y / z.TILE)] }; }],
    'cell.lay': [`{kind: ${CELLS.join(' | ')}, or null for sea, x, y, w = 1, h = 1, quarter = 0} in cells of ${CELL} tiles, for zones made of them. Makes land where there's sea. Coasts go straight or cut corners by themselves`, a => { celled(); if (a.kind !== null) one(a.kind, CELLS, 'kind'); actions.layCells({ ...tiles(a), kind: a.kind, quarter: one(a.quarter ?? 0, [0, 1, 2, 3], 'quarter') }); return {}; }],
    'cell.get': ['{x, y} in cells: its kind, and its north-west corner', a => { let { x, y } = tiles(a), n = celled().size / CELL; return { ...cellAt(zone(), x * CELL * z.TILE, y * CELL * z.TILE), corner: zone().cells.corners[z.wrap(y, n) * n + z.wrap(x, n)] }; }],
    'corner.set': ['{x, y, to?, by?} the north-west corner of that cell, in px up. At the coast it stays flat, and at sea there are none', a => { celled(); let { x, y } = tiles(a), to = actions.raiseCorner({ x, y, ...(a.to !== undefined ? { to: num(a.to, 'to', 0, 6000) } : { by: num(a.by, 'by', -6000, 6000) }) }); return to === null ? fail("That corner is at sea") : { height: to }; }],
    'land.shape': [`{kind: ${z.BRUSHES.join(' | ')}, x, y, radius, much = 0.5, to?} in px. to: the height that level goes to`, a => { free(); actions.sculpt({ kind: one(a.kind, z.BRUSHES, 'kind'), ...spot(a), radius: wide(a), much: num(a.much ?? 0.5, 'much', 0, 1), to: num(a.to ?? 0, 'to', -4000, 12000) }); return { height: Math.round(z.landAt(zone(), a.x, a.y)) }; }],
    'land.island': [`{x, y, radius, height = 1200, kind: ${z.LAND.join(' | ')}, seed?} in px`, a => { free(); actions.island({ ...spot(a), radius: wide(a), height: num(a.height ?? 1200, 'height', 50, 5000), kind: one(a.kind ?? 'hills', z.LAND, 'kind'), ...(a.seed !== undefined && { seed: num(a.seed, 'seed') }) }); return { height: Math.round(z.landAt(zone(), a.x, a.y)) }; }],
    'land.level': ['{x, y, w, h, to?, edge = 5} in tiles, but to in px: level ground for building, with a slope around it', a => { free(); return { height: actions.level({ ...tiles(a), ...(a.to !== undefined && { to: num(a.to, 'to', -4000, 12000) }), edge: num(a.edge ?? 5, 'edge', 0, 40) }) }; }],
    'ground.paint': [`{ground: ${z.GROUNDS.join(' | ')}, x, y, radius} in px`, a => { free(); actions.paint({ ground: one(a.ground, z.GROUNDS, 'ground'), ...spot(a), radius: wide(a) }); return {}; }],
    'piece.lay': [`{piece: ${z.PIECES.join(' | ')}, or null to take away, x, y, w = 1, h = 1, quarter = 0} in tiles`, a => { zone(); if (a.piece !== null) one(a.piece, z.PIECES, 'piece'); actions.lay({ ...tiles(a), piece: a.piece, quarter: one(a.quarter ?? 0, [0, 1, 2, 3], 'quarter') }); return {}; }],
    'road.lay': ['{x, y, x2, y2, erase = false} in tiles: along x first, then y. Roads join by themselves', a => { zone(); for (let k of ['x', 'y', 'x2', 'y2']) num(a[k], k); actions.road({ x: Math.floor(a.x), y: Math.floor(a.y), x2: Math.floor(a.x2), y2: Math.floor(a.y2), erase: !!a.erase }); return {}; }],
    'runway.lay': ['{x, y, long, along = "x" | "y"} in tiles, from its north-west corner. It is 3 tiles wide, and levels the ground', a => { zone(); actions.runway({ x: Math.floor(num(a.x, 'x')), y: Math.floor(num(a.y, 'y')), long: Math.round(num(a.long, 'long', 12, 400)), along: one(a.along ?? 'x', ['x', 'y'], 'along') }); return {}; }],
    ...(z.PLANTS.length && {
      'plants.sow': [`{kind: ${z.PLANTS.join(' | ')}, x, y, radius, thick = 0.4, seed = 1} in px. Not on steep land, the beach, or what's built`, a => { free(); return { sown: actions.sow({ kind: one(a.kind, z.PLANTS, 'kind'), ...spot(a), radius: wide(a), thick: num(a.thick ?? 0.4, 'thick', 0, 2), seed: num(a.seed ?? 1, 'seed') }) }; }],
      'plants.pull': ['{x, y, radius} takes them all away there', a => { zone(); return { gone: actions.pull({ ...spot(a), radius: wide(a) }) }; }],
    }),

    'models.list': ['() what can be placed', () => state.models.map(m => m.id)],
    'object.list': ['{model?}', a => zone().objects.filter(o => !a.model || o.model === a.model)],
    'object.add': [`{model, x, y, turn = 0, up?, scale?, name?, act?: ${z.ACTS.join(' | ')}, pose?: {joint: number}, state?} in px. turn: degrees, clockwise. At 0, its front is south. act: idle looks around, track follows the camera, fire shoots at it too`, async a => { zone(); let made = await actions.place({ model: one(a.model, state.models.map(m => m.id), 'model'), ...spot(a), turn: 0, ...extras(a) }); if (!made) { let { error } = state; state.error = ''; fail(error || "It couldn't be placed"); } return made; }],
    'object.set': ['{object: id or name, x?, y?, turn?, up?, scale?, name?, act?, pose?, state?} null takes name, pose or state away', a => { let o = find(a.object); app._setObject(o.id, { ...(a.x !== undefined && { x: num(a.x, 'x') }), ...(a.y !== undefined && { y: num(a.y, 'y') }), ...extras(a) }); return find(o.id); }],
    'object.blowUp': ['{object: id, name, or "all"} it becomes a burning wreck: its model\'s state "Destroyed"', a => { zone(); let done = actions.blowUp(a.object === 'all' ? 'all' : [find(a.object).id]); if (state.error) { let { error } = state; state.error = ''; fail(error); } return { blownUp: done }; }],
    'object.repair': ['{object: id, name, or "all"}', a => { zone(); return { repaired: actions.repair(a.object === 'all' ? 'all' : [find(a.object).id]) }; }],
    'object.joints': ['{object} what moves on it, for pose', a => jointsOf(app._models.get(find(a.object).model)).map(j => j.joint)],
    'object.delete': ['{object}', a => { let o = find(a.object); actions.select(o.id); actions.remove(); return { deleted: o }; }],
    'object.editModel': ['{object} goes to its model in the model editor, which then answers the bridge. room.back there comes back here', async a => { await actions.editModel(find(a.object).model); return {}; }],
    'object.select': ['{object | null}', a => { zone(); actions.setTool('select'); actions.select(a.object === null ? 0 : find(a.object).id); return state.object || null; }],

    'view.camera': ['{x?, y?, z?, yaw?, pitch?, roll?, fov?, to?: object | [x, y], save?: true, home?: true} yaw: 0 is north, 90 east. pitch: up. to: looks at that from nearby. save has the zone open there. home goes there', a => {
      zone();
      if (a.home) actions.homeCamera();
      let values = Object.fromEntries(['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'fov'].filter(k => a[k] !== undefined).map(k => [k, num(a[k], k)]));
      if (Object.keys(values).length) actions.aim(values);
      if (Array.isArray(a.to)) app._goTo([num(a.to[0], 'to'), num(a.to[1], 'to'), z.surfaceAt(zone(), ...a.to)], 3000); else if (a.to !== undefined) actions.goToObject(find(a.to).id);
      if (a.save) actions.keepCamera();
      return app._camera;
    }],
    'flight.set': ['{on?, hold?: [up | down | left | right | fast], seconds = 0} flies a jet from where the camera is, as Space does, with WASD as its stick and J for fast. up puts the nose down. hold: moves on by that many seconds at once, with those held. Says where it is, and its speed in km/h', async a => {
      zone();
      if (a.on !== undefined && !!a.on !== state.flying) await actions.toggleFlight();
      let stick = Object.fromEntries((a.hold || []).map(k => [one(k, ['up', 'down', 'left', 'right', 'fast'], 'hold'), true])), left = Math.round(num(a.seconds ?? 0, 'seconds', 0, 120) * 60);
      if (left && !state.flying) fail('Nobody is flying. Pass on: true');
      for (; left > 0; left--) app._steer(stick, 1 / 60);
      let f = app._flight;
      return { flying: state.flying, ...(f && { speed: Math.round(f.speed), exhaust: Math.round(f.exhaust), low: f.low, jet: { yaw: Math.round(f.yaw), pitch: Math.round(f.pitch), roll: Math.round(f.roll), ahead: Math.round(f.gap) } }), camera: app._camera };
    }],
    'view.set': ['{tool?, grid?, grain?: 1 | 2 | 3 | ps1, live?} what the user sees, not the zone. grain: how big pixels are, or ps1 for about 240 lines. live: whether things move', a => { zone(); if (a.tool !== undefined) actions.setTool(one(a.tool, state.tools.map(t => t[0]), 'tool')); if (a.grid !== undefined) actions.pick('grid', !!a.grid); if (a.live !== undefined) actions.pick('live', !!a.live); if (a.grain !== undefined) actions.setGrain(one(a.grain, [1, 2, 3, 'ps1'], 'grain')); return { tool: state.tool, grid: state.grid, grain: state.grain, live: state.live }; }],
    'view.picture': ['{x?, y?, z?, yaw?, pitch?, roll?, fov?, w = 1280, h = 720, at = 4, settle = 6, loop?, blast?: {object, age}, jet?: {bank = 0, exhaust = 70}} a PNG (use --out) from the camera, or from anywhere else without moving it. at: seconds. loop: for recordings that repeat, after how many seconds everything is the same again. settle: how many seconds guns had to move before. blast: as if that had blown up so many seconds ago. jet: with a jet ahead of the camera, banked by so many degrees', async a => {
      let camera = z.cleanCamera({ ...app._camera, ...Object.fromEntries(['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'fov'].filter(k => a[k] !== undefined).map(k => [k, num(a[k], k)])) }, zone().size);
      if (a.jet) await app._need(app._jet);
      setLoop(num(a.loop ?? 0, 'loop', 0, 60));
      let { canvas, triangles, things, puffs, error } = await app._picture({ camera, w: num(a.w ?? 1280, 'w', 16, 2560), h: num(a.h ?? 720, 'h', 16, 1600), t: num(a.at ?? 4, 'at', 0, 1e6), settle: num(a.settle ?? 6, 'settle', 0, 30), ...(a.jet && { extra: jetOf({ ...camera, gap: 350, exhaust: num(a.jet.exhaust ?? 70, 'exhaust', 0, 200), yaw: camera.yaw + num(a.jet.bank ?? 0, 'bank', -80, 80) / 6, view: camera, roll: num(a.jet.bank ?? 0, 'bank', -80, 80) }, app._jet) }), ...(a.blast && { blast: { ids: [find(a.blast.object).id], age: num(a.blast.age, 'age', 0, 6) } }) }).finally(() => setLoop(0)), blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
      return { name: `${state.id}.png`, mime: 'image/png', triangles, things, puffs, glError: error, base64: await toBase64(blob) };
    }],
    'view.check': ["{frames = 0} how the page's own view is doing: its size, triangles, and ms per frame on the processor. frames: draws that many now, also in the background, and says how long each took in all", ({ frames = 0 }) => {
      let took = [];
      for (let i = 0; i < num(frames, 'frames', 0, 60); i++) { let start = performance.now(); app._dirty = true; app._tick(start); let gl = app._view?.canvas.getContext('webgl2'), px = new Uint8Array(4); gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); took.push(Math.round((performance.now() - start) * 10) / 10); }
      return { ...(took.length && { took }), place: app._host ? [app._host.isConnected, app._host.clientWidth, app._host.clientHeight] : null, mounted: !!app._view, ...(app._view && { size: [app._view.canvas.width, app._view.canvas.height], ...app._view.last, ms: Math.round((app._cost || 0) * 10) / 10, sinceFrame: Math.round(performance.now() - (app._drawnAt || 0)) }), hidden: document.hidden, error: state.error };
    }],
    'ui.tip': ['{target, title?, text?, side?, duration?, wait?, id?} points at a part of the page with a box of text', a => tips.tip(a)],
    'ui.untip': ['{id?}', a => tips.untip(a.id)],
    'ui.targets': ['{prefix?} the semantic classes on the page now', a => tips.targets(a.prefix || '')],
    'history.undo': ['{steps = 1} gives who made each step undone, last first', a => { zone(); return travel('undo', a); }],
    'history.redo': ['{steps = 1}', a => { zone(); return travel('redo', a); }],
  };

  Object.assign(ops, editorFileOps(async () => { if (state.zone) await actions.close(); }), musicOps(app, { fail, what: 'zone' }));
  return async (op, args) => {
    if (op === 'ops') return Object.entries(ops).map(([name, [help]]) => `${name} ${help}`).join('\n');
    if (!Object.hasOwn(ops, op)) fail(`There's no operation "${op}" in the zone editor. "ops" lists them`);
    app._byHarness = true;
    try { return await ops[op][1](args); } finally { app._byHarness = false; d.update(); }
  };
}
