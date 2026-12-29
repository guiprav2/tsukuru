import { setLoop } from './ambience.js';
import * as g from './maze.js';
import { isPainting } from './model.js';
import { loadModel, loadSwatches } from './models.js';

// The operations that the bridge has only for mazes: what the Maze panel, the plan and the view from inside do (helpers/maze_edit.js).

let NAMES = { 4: 'N E S W', 6: 'N NE SE S SW NW', 8: 'N NE E SE S SW W NW' };
let WAYS = ['ahead', 'back', 'left', 'right'];

export function mazeOps(app, { fail, pick, flag, text, file }) {
  let { state, actions } = app;
  let maze = () => (state.room && state.maze) || fail('This is for mazes. Make one with room.create and "view": "maze", or open one');
  let names = () => NAMES[maze().sides].split(' ');
  let sideOf = (x, what = 'side') => { let i = names().indexOf(String(x).toUpperCase()); return i >= 0 ? i : fail(`${what} is one of ${names().join(', ')}`); };
  let pickRoom = id => { maze(); if (id !== undefined) { g.roomOf(state.maze, id); if (state.mazeRoom !== id) actions.pickMazeRoom(id); } return state.mazeRoom ? g.roomOf(state.maze, state.mazeRoom) : fail('No room of the maze is picked'); };
  let pickSub = x => { maze(); if (x !== undefined) { let { id } = pick(state.maze.types, x, 'subroom'); if (state.subroom !== id) actions.pickSubroom(id); } return g.typeOf(state.maze, state.subroom); };
  let ground = async x => { if (x && !(isPainting(x) && (await loadSwatches()).names.includes(x))) fail(`There's no painting "${x}"`); return x || ''; };
  let toned = (which, tone) => {
    if (tone === undefined) return;
    if (tone !== null && (typeof tone !== 'object' || Object.entries(tone).some(([k, v]) => !g.TONES[k] || !(v >= g.TONES[k][0] && v <= g.TONES[k][1])))) fail('tone is {hue: -180 to 180, color: 0 to 200, light: 20 to 200}, or null for as painted');
    actions.setTone(which, tone || Object.fromEntries(Object.entries(g.TONES).map(([k, [, , or]]) => [k, or])));
  };
  let about = () => {
    let m = maze(), sides = names();
    return {
      walls: m.sides, look: m.look, ground: m.ground, tone: m.tone, start: m.start, room: state.mazeRoom, subroom: state.subroom, walking: state.walking, unreached: m.rooms.length - g.reach(m).size,
      rooms: m.rooms.map(r => ({ id: r.id, subroom: r.type, q: r.q, r: r.r, turn: r.turn, open: sides.filter((_, i) => r.doors[i] === g.OPEN), loose: sides.filter((_, i) => g.leadsNowhere(m, r, i)) })),
      subrooms: m.types.map(t => ({ id: t.id, name: t.name, color: t.color, ground: t.ground, tone: t.tone, walls: t.walls })),
    };
  };
  let settle = async () => { for (let i = 0; app._mazeGlide && i < 400; i++) app._mazeMove(0.1); if (app._passing) await app._passing; app._walkDirty = true, app._mazePlanned = false; };
  let done = async () => { if (state.walking) await app._loadWalk(); return about(); };

  return {
    'maze.get': ['() the open maze: its rooms, with the sides that are open and those that lead nowhere (loose), its subrooms and their walls, and which are picked', about],
    'maze.pick': ['{room? | subroom?} shows another room of the maze, or the first one with that subroom, for editing', a => { if (a.subroom !== undefined) pickSub(a.subroom); else pickRoom(a.room); return about(); }],
    'maze.add': ['{side, room?} puts a room with the same subroom beside the picked one, or {q, r, subroom?} places one there on the plan. The new one is picked', a => {
      if (a.side !== undefined) { pickRoom(a.room); actions.replicateRoom(sideOf(a.side)); } else { if (![a.q, a.r].every(Number.isInteger)) fail('Give side, or q and r in whole numbers'); pickSub(a.subroom); actions.addMazeRoom({ q: a.q, r: a.r }); }
      return done();
    }],
    'maze.remove': ['{room?} takes the picked room away', a => { pickRoom(a.room); actions.removeMazeRoom(); return done(); }],
    'maze.turn': ['{room?, by = 1} turns the picked room by that many walls, clockwise', a => { let { by = 1 } = a; if (!Number.isInteger(by)) fail('by should be a whole number'); pickRoom(a.room); actions.turnMazeRoom(by); return done(); }],
    'maze.door': ['{side, open, room?} opens or closes a wall of the picked room, on both sides', a => { let side = sideOf(a.side), open = flag(a.open, 'open'), room = pickRoom(a.room); actions.setDoor(room.id, side, open ? g.OPEN : g.CLOSED); return done(); }],
    'maze.closeLoose': ['{room?} closes the walls that lead nowhere, of that room or of all', a => { if (a.room !== undefined) pickRoom(a.room); else maze(); actions.closeLoose(a.room === undefined); return done(); }],
    'maze.weave': ['{seed?, loops = 10} opens and closes walls at random, so that every room can be reached. loops is how many more ways to open, in percent', a => {
      let { seed, loops = 10 } = a;
      if (!(loops >= 0 && loops <= 100) || (seed !== undefined && !Number.isInteger(seed))) fail('loops is from 0 to 100, and seed a whole number');
      maze(), (state.mazeLoops = loops), actions.weaveMaze(seed);
      return done();
    }],
    'maze.start': ['{room?, toward?: a side} where someone begins: in the picked room, looking toward that side', a => {
      let toward = a.toward === undefined ? 0 : sideOf(a.toward, 'toward'), { id } = pickRoom(a.room);
      app._changeMaze(m => { m.start = { room: id, yaw: Math.round(g.angleOf(m, toward)) }; });
      return done();
    }],
    'maze.set': [`{look?: ${Object.keys(g.LOOKS).join(' | ')}, ground?, tone?} the light everywhere, the painting on the ground around the rooms, and its colors, as in subroom.set`, async a => {
      maze();
      if (a.look !== undefined && !Object.hasOwn(g.LOOKS, a.look)) fail(`look is one of ${Object.keys(g.LOOKS).join(', ')}`);
      actions.setMaze({ ...(a.look !== undefined && { look: a.look }), ...(a.ground !== undefined && { ground: await ground(a.ground) }) });
      toned('mazeTone', a.tone);
      return done();
    }],
    'subroom.make': ['{room?, name?} "Make new subroom": the picked room gets a subroom of its own and no longer changes with the others', a => { pickRoom(a.room); actions.makeSubroom(); if (a.name !== undefined) actions.nameSubroom(text(a.name, 'name')); return done(); }],
    'subroom.assign': ['{subroom, room?} has the picked room use that subroom', a => { let { id } = pick(maze().types, a.subroom, 'subroom'); pickRoom(a.room); actions.assignSubroom(id); return done(); }],
    'subroom.remove': ['{subroom} deletes a subroom that no room uses', a => { actions.removeSubroom(pick(maze().types, a.subroom, 'subroom').id); return done(); }],
    'subroom.set': ['{subroom?, name?, color?: "#rrggbb", ground?, tone?: {hue?, color?, light?}} its name, its color on the plan, the painting on its floor, and how that is recolored: hue in degrees, color and light in percent', async a => {
      pickSub(a.subroom);
      if (a.color !== undefined && !/^#[0-9a-f]{6}$/i.test(a.color)) fail('color is like #4ade80');
      actions.setSubroom({ ...(a.name !== undefined && { name: text(a.name, 'name').slice(0, 60) }), ...(a.color !== undefined && { color: a.color }), ...(a.ground !== undefined && { ground: await ground(a.ground) }) });
      toned('tone', a.tone);
      return done();
    }],
    'subroom.wall': ['{wall = "all" | a side, counted before the room is turned, open?: a model, closed?: a model, subroom?} the models that stand there while it is open and closed. "" is none', async a => {
      pickSub(a.subroom);
      let { wall = 'all' } = a, which = wall === 'all' ? wall : sideOf(wall, 'wall');
      for (let key of ['open', 'closed']) if (a[key]) await loadModel(a[key]).catch(err => fail(err.message));
      actions.pickWall(which);
      for (let key of ['open', 'closed']) if (a[key] !== undefined) actions.setWall(key, a[key]);
      return done();
    }],
    'view.walk': [`{on?, room?, toward?: a side, go?: [${WAYS.join(', ')}, ...], check?: true} sees the maze from inside, in the middle of a room. go moves at once, as the arrow keys do. check tells whether the page's own canvas shows it, since view.walkPicture draws in another one`, async a => {
      let { go = [] } = a, toward = a.toward === undefined ? undefined : sideOf(a.toward, 'toward');
      if (!Array.isArray(go) || go.some(x => !WAYS.includes(x))) fail(`go is a list of ${WAYS.join(', ')}`);
      if (a.on === false && (a.room !== undefined || toward !== undefined || go.length)) fail('Nobody can walk with on: false');
      maze();
      if (a.room !== undefined) g.roomOf(state.maze, a.room);
      if (state.walking !== (a.on === undefined ? true : flag(a.on, 'on'))) actions.toggleWalking();
      if (!state.walking) return about();
      let eye = app._mazeEye, here = a.room ?? g.roomAt(state.maze, ...g.spotAt(state.maze, eye.x, eye.y))?.id ?? state.maze.start.room;
      if (a.room !== undefined || toward !== undefined) app._walkTo(here, toward === undefined ? eye.yaw : g.angleOf(state.maze, toward));
      await settle();
      for (let key of go) if (state.walking) app._mazeGo(key), await settle();
      if (!state.maze || !state.walking) return { left: true, room: state.room?.id }; // through a portal
      return { room: g.roomAt(state.maze, ...g.spotAt(state.maze, app._mazeEye.x, app._mazeEye.y))?.id, toward: names()[g.sideOf(state.maze, app._mazeEye.yaw)], ...(a.check && { check: await app._checkWalk() }) };
    }],
    'view.walkPicture': ['{at = 4, loop?, turn = 0, spot?: {room, toward?: a side, forward = 0}, w = 1280, h = 720} a PNG of what is seen from inside while walking (use --out), and how long it took to draw. at is a time in seconds, for what moves, and loop has that repeat every so many seconds, as in view.picture. turn: looks that many degrees further to the right. spot: from there, for this picture only: forward px from the middle of a room toward a side', async ({ at = 4, loop = 0, turn = 0, spot, w = 1280, h = 720 }) => {
      maze();
      if (!state.walking) fail('Use view.walk first');
      if (![w, h].every(n => Number.isInteger(n) && n >= 64 && n <= 4000) || !(at >= 0) || !(loop >= 0 && loop <= 60) || !Number.isFinite(turn)) fail('w and h are from 64 to 4000 px, at 0 or more, loop from 0 to 60, and turn a number');
      let eye = { ...app._mazeEye };
      if (spot) {
        if (spot.forward !== undefined && !Number.isFinite(spot.forward)) fail('forward is in px');
        let [x, y] = g.centerOf(state.maze, g.roomOf(state.maze, spot.room)), yaw = spot.toward === undefined ? eye.yaw : g.angleOf(state.maze, sideOf(spot.toward, 'toward')), a = (yaw * Math.PI) / 180, by = spot.forward || 0;
        Object.assign(eye, { x: x + Math.sin(a) * by, y: y - Math.cos(a) * by, yaw });
      }
      setLoop(loop);
      let { canvas, triangles, things, rooms, ms } = await app._walkPicture({ camera: { ...eye, yaw: eye.yaw + turn }, w, h, t: at }).finally(() => setLoop(0));
      return { ...(await file(canvas, `${state.room.name} inside`)), triangles, things, rooms, ms };
    }],
  };
}
