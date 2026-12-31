// Operations for projects and their files, which every editor's page has for the bridge (bin/bridge.mjs). The page of the editor has them all by hand.
import { followModels } from './models.js';
import { followMusic } from './music_edit.js';
import { followRooms } from './portals.js';
import { createFile, openFile, openProject as goProject, paneFile } from './pane.js';
import { createProject, currentProject, deleteProject, listFiles, listProjects, makeFolder, moveFile, readFile, removeFile, renameProject, typeOf, withEnding, writeFile } from './projects.js';

export let toBase64 = async blob => { let bytes = new Uint8Array(await blob.arrayBuffer()), out = ''; for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(out); };
let fail = message => { throw new Error(message); };
let text = (x, what) => (typeof x === 'string' && x.trim() ? x.trim() : fail(`Give a ${what}`));

// open(path) shows a file, and openProject(id) goes to another project. leave(path): whoever has it open lets go of it first
export function fileOps({ open, openProject, leave = async () => {} }) {
  let project = async name => { let list = await listProjects(); return list.find(p => p.id === name) || list.find(p => p.name === name) || fail(`There's no project "${name}"`); };
  return {
    'projects.list': ['() the projects in this browser, with the one that is open', async () => { let now = await currentProject().catch(() => null); return (await listProjects()).map(({ id, name, missing }) => ({ id, name, ...(id === now && { open: true }), ...(missing && { missing }) })); }],
    'project.create': ['{name} makes an empty project and opens it', async a => { let { id, name } = await createProject(text(a.name, 'name')); await openProject(id); return { id, name }; }],
    'project.open': ['{project} by its id or name', async a => { let { id, name } = await project(a.project); await openProject(id); return { id, name }; }],
    'project.rename': ['{project, name}', async a => { await renameProject((await project(a.project)).id, text(a.name, 'name')); return {}; }],
    'project.delete': ['{project, sure: true} deletes a project and all its files, for good', async a => {
      let { id, name } = await project(a.project);
      if (!a.sure) fail(`This deletes "${name}" and all its files for good. If that's what the user wants, pass sure: true`);
      if (id === (await currentProject().catch(() => null))) { await leave(''); let other = (await listProjects()).find(p => p.id !== id); if (other) await openProject(other.id); }
      await deleteProject(id);
      return { deleted: name };
    }],
    'files.list': ["{folder?} paths of the open project's files. rooms/, zones/, models/ and media/ are always there, and the first three only take .yaml files. Songs made in Sin (.sin.json) are only in media/sound/", async a => listFiles(a.folder || '')],
    'file.open': ['{path} shows a file in its editor, or as text, media or bytes, by its folder and ending', async a => { let path = text(a.path, 'path'); if (!(await readFile(path))) fail(`There's no ${path}`); await open(path, a.as); return { open: path }; }],
    'file.read': ['{path} (use --out for anything but text)', async a => { let blob = (await readFile(text(a.path, 'path'))) || fail(`There's no ${a.path}`); return /^text\/|json|javascript|svg/.test(blob.type) && !a.base64 ? { path: a.path, text: await blob.text() } : { name: a.path.split('/').at(-1), mime: blob.type || typeOf(a.path), base64: await toBase64(blob) }; }],
    'file.write': ['{path, text} or {path} with --file: adds a file, or replaces what is in it', async a => {
      let path = withEnding(text(a.path, 'path'));
      if (typeof a.text !== 'string' && !a.base64) fail('Give text, or a file with --file');
      await leave(path);
      await writeFile(path, typeof a.text === 'string' ? a.text : Uint8Array.from(atob(a.base64), c => c.charCodeAt(0)));
      return { path };
    }],
    'file.move': ['{from, to} renames or moves a file, or a folder with a / at the end', async a => { await leave(text(a.from, 'from')); let moved = await moveFile(a.from, a.from.endsWith('/') ? text(a.to, 'to') : withEnding(text(a.to, 'to'))); await followModels(moved), await followRooms(moved), await followMusic(moved); return { moved }; }],
    'file.delete': ['{path, sure: true} deletes a file, or a folder with a / at the end, for good', async a => { let path = text(a.path, 'path'); if (!a.sure) fail(`This deletes ${path} for good. If that's what the user wants, pass sure: true`); if (!(await listFiles(path)).length && !(await readFile(path))) fail(`There's no ${path}`); await leave(path); return { deleted: await removeFile(path) }; }],
    'folder.create': ['{path}', async a => { await makeFolder(text(a.path, 'path')); return {}; }],
  };
}
export let CREATE = '{path, room?: {view: "" | "isometric" | "maze", walls, cols, rows, tile, headroom, radius}, model?: {w, d, h} or {from: the id of a mannequin or character, to start with a copy of}, zone?: {size, cells}} makes a new file as the Create dialog does, and opens it. In rooms/, models/ and zones/, it starts with what the last ones say. A path with / at the end is a folder. media/sound/<name>.sin.json is a new song, which opens in Sin';
// For the editors that open one kind of file: close() saves theirs and goes to their list
export let editorFileOps = close => ({ 'file.create': [CREATE, createFile], ...fileOps({ open: async (path, as) => openFile(path, as), openProject: async id => { await close(); await goProject(id); }, leave: async path => { let now = paneFile(); if (now && (path === '' || now === path || (path.endsWith('/') && now.startsWith(path)))) await close(); } }) });
