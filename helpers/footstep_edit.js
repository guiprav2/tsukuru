// Footsteps in the room builder (helpers/footsteps.js): what the ground sounds like, and hearing it while walking.
import { gaitOf, stepsOf } from './model.js';
import { Beats, FOLDER, Footsteps, cleanStep, groundUnder, soundsFor } from './footsteps.js';
import * as g from './maze.js';
import { loadModel } from './models.js';
import { hearFiles, listFiles, readFile } from './projects.js';

let sounds = new Footsteps(path => readFile(path));
hearFiles(what => { if (what.projects || what.files?.some(p => p.startsWith(FOLDER))) sounds.forget(); }, { own: true });

// What there are sounds for: { files: their names, names: those, and the parts of those like boots_on_grass }
export async function footstepNames() {
  let files = (await listFiles(FOLDER.slice(0, -1))).filter(p => p.startsWith(FOLDER) && p.endsWith('.ogg')).map(p => p.slice(FOLDER.length, -4));
  return { files, names: [...new Set(files.flatMap(n => (n.includes('_on_') ? n.split('_on_') : [n])))].sort() };
}
export let hearFootstep = (names, volume) => sounds.play(names, volume);
export let forgetFootsteps = () => sounds.forget();

export let footstepState = {
  footstep: '', // the open room's, or the subroom's in a maze
  footing: { room: '', ground: '', mixed: false, names: [] }, // for the page: ground is the selected rectangles'
};

export let footstepParts = {
  _usualGround() { let { maze, subroom, footstep } = this.state; return (maze ? g.typeOf(maze, subroom).footstep : footstep) || ''; },
  _refreshFootsteps() {
    let { selected, room, footing } = this.state;
    if (!room) return;
    let list = [...new Set(selected.map(r => r.footstep || ''))];
    Object.assign(footing, { room: this._usualGround(), ground: list.length === 1 ? list[0] : '', mixed: list.length > 1 });
  },
  _setUsualGround(name) {
    if (this.state.maze) return void this._changeMaze((m, t = g.typeOf(m, this.state.subroom)) => { if (name) t.footstep = name; else delete t.footstep; });
    this.state.footstep = name, this._save();
  },
  _setGround(name) {
    this._replace(new Map(this.state.selected.map(r => { let { footstep, ...rest } = r; return [r, name ? { ...rest, footstep: name } : rest]; })));
    this._save();
  },
  // During a walk: plays what the frame that just began says. Only models have those
  _stepSounds(walk, now) {
    let { sprite } = walk;
    if (!sprite.model) return;
    if (!walk.beats) {
      walk.beats = new Beats();
      loadModel(sprite.model).then(model => { walk.steps = stepsOf(model, gaitOf(model, true)); }).catch(console.error);
    }
    let step = walk.steps && walk.beats.at(walk.steps, Math.max(0, now - walk.from) / 1000);
    if (step && walk.moving) hearFootstep(soundsFor(step, groundUnder(this.state.layers, walk), this._usualGround(), walk.steps.own)).catch(console.error);
  },
  // In a maze seen from inside, each time that the camera is at its lowest
  _mazeStepSound() {
    let { maze, room } = this.state, { x, y } = this._mazeEye, at = g.roomAt(maze, ...g.spotAt(maze, x, y));
    if (!at) return;
    let type = g.typeOf(maze, at.type), [px, py] = g.toType(maze, at, [x, y]), { width, height } = this._size;
    hearFootstep(soundsFor('', groundUnder(type.layers, { x: px + width / 2, y: py + height / 2 }), type.footstep)).catch(console.error);
  },
};

export let footstepActions = app => {
  let { state } = app;
  return {
    // Reads which sounds there are, for the lists of the fields
    listFootsteps: async () => { let { names } = await footstepNames(); if (names.join() !== state.footing.names.join()) state.footing.names = names; },
    setRoomFootstep: name => { app._setUsualGround(cleanStep(name)), app._refreshFootsteps(); },
    setFootstep: name => { if (state.selected.length) app._setGround(cleanStep(name)), app._refreshFootsteps(); },
    hearFootstep: name => hearFootstep([cleanStep(name)].filter(Boolean)),
  };
};

export function footstepOps(app, { fail }) {
  let { state } = app, open = () => state.room || fail('No room is open');
  let name = x => (x === null || x === '' ? '' : cleanStep(x) || fail('footstep should be a name such as "grass", or null'));
  let all = async () => {
    let where = (list, more) => list.flatMap(l => l.rects.filter(r => r.footstep).map(r => ({ ...more, layer: l.name, x: r.x, y: r.y, w: r.w, h: r.h, footstep: r.footstep })));
    let maze = state.maze && app._syncMaze();
    return { sounds: (await footstepNames()).files, heard: sounds.heard, ...(maze ? { subrooms: maze.types.map(t => ({ id: t.id, name: t.name, footstep: t.footstep || null })) } : { room: app._usualGround() || null }), rectangles: maze ? maze.types.flatMap(t => where(t.layers, { subroom: t.id })) : where(state.layers) };
  };
  return {
    'footstep.list': [`() the project's footstep sounds, which are ${FOLDER}<name>.ogg, what the ground of the open room is called for them, and which were heard last`, () => { open(); return all(); }],
    'footstep.set': ['{footstep: a name such as "grass", or null} says what ground the selected rectangles are. For a model whose frame has the footstep "boots" (animation.set), the first there is of boots_on_grass, grass and boots plays', a => { open(); if (!state.selected.length) fail('Nothing is selected'); app._setGround(name(a.footstep)), app._refreshFootsteps(); return all(); }],
    'footstep.room': ["{footstep: a name, or null} the room's usual ground, or the open subroom's in a maze: for rectangles that don't say, and where theirs has no sound", a => { open(); app.actions.setRoomFootstep(name(a.footstep)); return all(); }],
    'footstep.play': ['{step?, ground?} plays what a step with that footstep sounds like on that ground, with the usual one of the open room, and says which sound it was', async a => ({ played: await hearFootstep(soundsFor(cleanStep(a.step), cleanStep(a.ground), state.room ? app._usualGround() : '')) })],
  };
}
