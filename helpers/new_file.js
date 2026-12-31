// New files for the editor's file tree, by the folder that they're in: rooms, models and flight zones start with what these settings say,
// and everything else starts empty.
import { newCells, foldLand, CELL } from './cells.js';
import { newMaze } from './maze.js';
import { cleanModel } from './model.js';
import { nameOf, topOf, yamlBlob } from './projects.js';
import { frameOf, HEADROOM, RADIUS, sizeOf, TILE, VERSION, wrongFrame } from './room_format.js';
import { roomYaml } from './room_store.js';
import { MOST, cleanZone, newZone, packZone } from './zone.js';

export let settings = () => ({
  room: { view: '', walls: 6, cols: 20, rows: 15, tile: TILE, headroom: HEADROOM, radius: RADIUS },
  model: { w: 48, d: 48, h: 48, from: '' }, // from: the id of a mannequin, or another character, to start with a copy of
  zone: { size: 512, cells: true },
});
let whole = n => Math.round(Number(n)), titleOf = path => nameOf(path).replace(/(\.format)?\.[^.]+$/, '');

// What's in a new file. set: settings(), as changed by the user. Throws with what's wrong with those
export async function newFile(path, set = settings()) {
  let top = path.includes('/') ? topOf(path) : '', name = titleOf(path);
  if (top === 'rooms') {
    let s = set.room, frame = frameOf({ cols: whole(s.cols), rows: whole(s.rows), tile: whole(s.tile), view: s.view || undefined, walls: whole(s.walls), headroom: whole(s.headroom), footroom: 0, radius: whole(s.radius) }), wrong = wrongFrame(frame);
    if (wrong) throw new Error(wrong + '.');
    let { width: w, height: h } = sizeOf(frame), content = { layers: [{ id: 1, name: 'Ground', visible: true, autotile: false, rects: [{ x: 0, y: 0, w, h, color: 'green-500' }] }], layer: 1 }, maze = frame.view === 'maze';
    return yamlBlob(roomYaml({ name, ...frame }, { version: VERSION, solid: [], look: maze ? { space: true } : {}, ...(maze ? { maze: newMaze({ sides: frame.walls, radius: h / 2, content }) } : { ...content, images: [], sprites: [], effects: [] }) }));
  }
  if (top === 'models') {
    if (set.model.from) {
      let { asMade } = await import('./mannequin.js'), { loadModel } = await import('./models.js'), { bare } = await import('./model.js');
      return yamlBlob(bare({ ...asMade(await loadModel(set.model.from)), name }));
    }
    let size = [set.model.w, set.model.d, set.model.h].map(whole);
    if (size.some(n => !(n >= 1 && n < Infinity))) throw new Error('A model has to be at least 1 px each way.');
    return yamlBlob(cleanModel({ name, size, parts: [] }));
  }
  if (top === 'zones') {
    let size = whole(set.zone.size), { cells } = set.zone;
    if (!(size >= 32 && size <= MOST)) throw new Error(`A zone can be from 32 to ${MOST} tiles a side.`);
    let zone = newZone({ name, size: cells ? Math.max(2, Math.round(size / CELL)) * CELL : size, ...(cells && { sky: 'sea air' }) });
    if (cells) zone.cells = newCells(zone.size), foldLand(zone);
    let { version, name: called, ...rest } = await packZone(cleanZone(zone));
    return yamlBlob({ version, name: called, ...rest });
  }
  if (path.endsWith('.format.yaml')) return yamlBlob({ meta: { id: name.replace(/\W+/g, '_'), endian: 'le' }, seq: [] });
  return '';
}
