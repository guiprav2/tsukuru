// The editor of whole games: projects and their files on the left, and on the right, what opens each file. Rooms,
// zones and models have controllers of their own, whose parts of the page show while one is open (helpers/pane.js). Everything else opens here: songs, in Sin (helpers/sin.js), text, pictures and sounds, and bytes (controllers/hex_editor.js).
import { describe, startBridge, stopBridge, tellAbout } from '../helpers/bridge.js';
import { get, remove, set } from '../helpers/db.js';
import { CREATE, fileOps } from '../helpers/files_harness.js';
import { hexOps } from '../helpers/hex_harness.js';
import { forget, guard } from '../helpers/license.js';
import { PAGES, partGone, partOf, setShell } from '../helpers/pane.js';
import { newFile, settings } from '../helpers/new_file.js';
import { listBodies } from '../helpers/models.js';
import { FIXED, SOUND, YAML, createProject, currentProject, deleteProject, extOf, folderOf, freePath, hearFiles, firstProject, inSound, isFixed, isSong, isText, isYaml, listFiles, listProjects, makeFolder, moveFile, nameOf, onlyAsked, problemWith, readFile, removeFile, renameProject, topOf, typeOf, useProject, withEnding, writeFile, writeFiles, yamlBlob } from '../helpers/projects.js';
import { libraryBlob } from '../helpers/library.js';
import { forgetFootsteps } from '../helpers/footstep_edit.js';
import { followModels, forgetModels, listModels, modelIdOf, modelPath, nowAt } from '../helpers/models.js';
import { followMusic } from '../helpers/music_edit.js';
import { followRooms } from '../helpers/portals.js';
import { openSin, renderedFiles } from '../helpers/sin.js';
import { textEditor } from '../helpers/text_editor.js';
import * as tips from '../helpers/tips.js';
import { load } from '../helpers/yaml.js';
import { listZones } from '../helpers/zones.js';
import { unzip, zip } from '../helpers/zip.js';

let TEXT = ['yaml', 'yml', 'json', 'js', 'mjs', 'css', 'html', 'md', 'txt', 'csv', 'svg', 'xml', 'glsl', 'ini', 'toml', 'py', 'lua', 'sh', 'log'], isMedia = path => /^(image|audio|video)\//.test(typeOf(path));
let ICONS = { room: 'nf-md-floor_plan', model: 'nf-md-cube_outline', zone: 'nf-md-airplane', image: 'nf-fa-file_image', audio: 'nf-fa-file_audio', video: 'nf-fa-file_video', text: 'nf-fa-file_text', song: 'nf-fa-music', format: 'nf-md-file_code', binary: 'nf-md-hexadecimal', folder: 'nf-fa-folder', open: 'nf-fa-folder_open' };
let kindOf = path => ({ rooms: 'room', models: 'model', zones: 'zone' })[path.includes('/') && topOf(path)] || (isSong(path) && inSound(folderOf(path)) ? 'song' : /\.format\.yaml$/.test(path) ? 'format' : isMedia(path) ? typeOf(path).split('/')[0] : TEXT.includes(extOf(path)) || typeOf(path).startsWith('text/') ? 'text' : 'binary');
let LIBRARY = '~library', readAny = async path => (await readFile(path)) || (PAGES[topOf(path)] ? libraryBlob(path).catch(async () => { let id = modelIdOf(path); return id ? libraryBlob(modelPath(nowAt(id, (await listModels()).filter(m => m.project).map(m => m.id)))) : null; }).catch(() => null) : null); // what comes with Tsukuru, unless the project has its own
let wait = ms => new Promise(done => setTimeout(done, ms)), sizeText = n => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1e3).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`);
let VIEWS = [['', 'Top-down', 'nf-fa-square_o'], ['isometric', 'Isometric', 'nf-fa-cube'], ['maze', 'Maze', 'nf-fa-sitemap']].map(([id, name, icon]) => ({ id, name, icon }));
// Whether a ZIP has a room in it, as the room builder saves them
let isRoom = async file => { try { return [...(await unzip(file)).keys()].some(name => /^room\.(yaml|json)$/.test(name)); } catch { return false; } };
let tell = message => { throw new Error(message); };

export default class Editor {
  state = {
    ready: false, projects: [], project: null, panel: 'projects', making: null, bodies: [], viewKinds: VIEWS, rows: [], file: '', view: '', views: [], page: '', loading: '', error: '', note: '', dialog: null, drop: '',
    saving: false, about: '', license: '', storage: '', zoom: 1, media: '', connected: false,
    savingNow: () => ['editor', 'roomBuilder', 'zoneEditor', 'modelEditor', 'hexEditor'].some(k => rawctrls[k]?.state.saving),
    isOpen: path => this._open.has(path),
  };

  _open = new Set(YAML); // folders
  _row = new Map(); // the same row for a path each time, or the list would be made again
  _back = [];
  _folder = ''; // where new files go
  _queue = Promise.resolve(); // files open one after the other

  // --- Projects and files
  async _projects() { await firstProject(); this.state.projects = (await listProjects()).map(p => Object.assign(this._was?.get(p.id) || {}, p)); this._was = new Map(this.state.projects.map(p => [p.id, p])); this.state.project = this._was.get(await currentProject().catch(() => null)) || null; tellAbout(); }
  async _files() {
    let paths = this.state.project ? await listFiles() : [], folders = new Map();
    this._paths = paths;
    let folder = path => { if (!folders.has(path)) { folders.set(path, { folders: new Set(), files: [] }); if (path) folder(folderOf(path)).folders.add(path); } return folders.get(path); };
    folder(''), FIXED.forEach(folder);
    for (let p of paths) { let at = folder(folderOf(p)); if (nameOf(p) !== '.keep') at.files.push(p); }
    let rows = [], byName = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true });
    let show = (path, depth) => {
      let { folders: inside, files } = folders.get(path), list = [...inside].sort(byName);
      if (!path) list = [...FIXED, ...list.filter(f => !FIXED.includes(f))];
      for (let f of list) { let open = this._open.has(f); rows.push(this._rowOf(f + '/', { name: nameOf(f), depth, folder: true, fixed: isFixed(f), open, icon: open ? ICONS.open : ICONS.folder, count: open ? 0 : paths.filter(p => p.startsWith(f + '/') && nameOf(p) !== '.keep').length })); if (open) show(f, depth + 1); }
      for (let f of files.sort(byName)) rows.push(this._rowOf(f, { name: nameOf(f), depth, folder: false, fixed: false, open: false, icon: ICONS[kindOf(f)], count: 0 }));
    };
    show('', 0);
    // What comes with Tsukuru, last. Changing any of it puts a copy in the project, which then shows there instead
    this._library ||= { models: (await listModels().catch(() => [])).filter(m => m.project).map(m => [m.id, m.id]), zones: (await listZones().catch(() => [])).filter(z => z.project).map(z => [z.id, z.name]) };
    let shelf = (path, name, depth, count) => { let open = this._open.has(path); rows.push(this._rowOf(path + '/', { name, depth, folder: true, fixed: true, library: true, open, icon: open ? ICONS.open : ICONS.folder, count: open ? 0 : count })); return open; };
    let left = Object.entries(this._library).map(([top, list]) => [top, list.filter(([id]) => !paths.includes(`${top}/${id}.yaml`))]);
    if (this.state.project && shelf(LIBRARY, 'Library', 0, left.reduce((n, [, list]) => n + list.length, 0))) {
      for (let [top, list] of left) if (shelf(`${LIBRARY}/${top}`, top, 1, list.length)) {
        let book = ([id, name], depth) => rows.push(this._rowOf(`${LIBRARY}/${top}/${id}.yaml`, { name: name === id ? nameOf(id) : name, depth, folder: false, fixed: true, library: true, open: false, icon: ICONS[top.slice(0, -1)], count: 0 }));
        for (let f of [...new Set(list.map(([id]) => folderOf(id)))].filter(Boolean).sort()) { let inside = list.filter(([id]) => folderOf(id) === f); if (shelf(`${LIBRARY}/${top}/${f}`, f, 2, inside.length)) for (let x of inside) book(x, 3); }
        for (let x of list) if (!folderOf(x[0])) book(x, 2);
      }
    }
    this.state.rows = rows;
  }
  _rowOf(path, about) { let row = this._row.get(path) || {}; this._row.set(path, Object.assign(row, { path, pad: `ml-[${about.depth * 1.1}rem]` }, about)); return row; }
  // Several changes at once only need one look
  _look = () => { clearTimeout(this._soon); this._soon = setTimeout(() => this._files().then(() => d.update()).catch(this._failed), 60); };
  _failed = err => { console.error(err); this.state.error = err.message; d.update(); };
  async _try(fn) { try { this.state.error = ''; return await fn(); } catch (err) { this._failed(err); } }
  async _usage() { let { usage = 0 } = (await navigator.storage?.estimate?.()) || {}; this.state.storage = sizeText(usage); }

  // --- The parts for rooms, zones and models
  _shell = {
    front: () => (this.state.making || this.state.dialog || document.querySelector('dialog[open]') ? '' : this.state.view === 'editor' ? this.state.page : ''),
    folder: () => this._folder,
    go: ({ page, file, back, as }) => { if (back && this._back.length) return this.actions.goBack(); return file ? this.actions.open(file, as) : this.actions.openList(Object.keys(PAGES).find(k => PAGES[k] === page) || 'rooms'); },
    project: id => this.actions.pickProject(id),
    create: a => this._create(a),
    opened: (page, file) => { if (this._going) return; if (page === this.state.page && this.state.view === 'editor') this._now(file); },
  };
  async _askPart(fn) { if (this.state.view === 'editor' && this.state.page) await fn(await partOf(this.state.page)); }
  async _showPart(page, file) {
    let was = this.state.page;
    this.state.page = page;
    d.update();
    let part = await partOf(page);
    if (file || was) await part.open(file);
  }
  // Closes what the part has open, and takes it off the page
  async _dropPart() {
    let { page } = this.state;
    if (!page) return;
    await (await partOf(page)).open('');
    this.state.page = '', d.update();
    await partGone(page);
  }
  async _host() { d.update(); for (let i = 0; i < 40 && !this._paneHost?.isConnected; i++) await wait(25); return this._paneHost || tell("The page isn't ready"); }

  // --- What's open
  _now(file) {
    this.state.file = file;
    this._address(file);
    tellAbout();
    for (let f = folderOf(file); f; f = folderOf(f)) this._open.add(f);
    this._look();
    d.update();
  }
  _address(file) {
    let q = new URLSearchParams(location.search);
    file ? q.set('file', file) : q.delete('file');
    this.state.project ? q.set('project', this.state.project.id) : q.delete('project');
    history.replaceState(null, '', `${location.pathname}?${q}`);
  }
  // Saves whatever is open and lets go of it, before something else opens or the file moves
  async _leave({ page = '' } = {}) {
    clearTimeout(this._typing);
    if (this.state.view === 'text' && this._text) { await this._saveText(); this._text.close(); this._text = null; }
    if (['hex', 'format'].includes(this.state.view)) await this._hex.leave();
    if (this._song) { let song = this._song; await song.saved; song.sin?.close(); this._song = null; }
    if (this._mediaUrl) URL.revokeObjectURL(this._mediaUrl), (this._mediaUrl = '');
    if (this.state.page) { await (await partOf(this.state.page)).flush(); if (page !== this.state.page) await this._dropPart(); }
    Object.assign(this.state, { view: '', media: '', about: '' });
  }
  get _hex() { return rawctrls.hexEditor; }
  _views(path, text) {
    let kind = kindOf(path);
    if (PAGES[topOf(path)] && path.includes('/')) return ['editor', 'text', 'hex'];
    if (kind === 'song') return ['sin', 'text', 'hex'];
    if (kind === 'format') return ['format', 'text', 'hex'];
    if (isMedia(path)) return ['media', ...(extOf(path) === 'svg' ? ['text'] : []), 'hex'];
    return text ? ['text', 'hex'] : ['hex'];
  }
  _serial(fn) { let run = this._queue.then(fn); this._queue = run.catch(() => {}); return run; }
  // The panel beside it closes as with its X, unless it's the same file in another view or under a new name (keep)
  _show(path, as, { keep = path === this.state.file } = {}) {
    return this._serial(async () => {
      let blob = await readAny(path);
      if (!blob) tell(`There's no ${path} any more.`);
      let text = TEXT.includes(extOf(path)) || (await isText(blob)), views = this._views(path, text), view = views.includes(as) ? as : views[0], page = view === 'editor' ? PAGES[topOf(path)] : '';
      if (this.state.file && this.state.file !== path && !this._backing) this._back = [...this._back.slice(-30), this.state.file];
      this._going = true, this.state.loading = 'Opening…', this.state.error = '';
      d.update();
      try {
        await this._leave({ page });
        Object.assign(this.state, { view, views, about: sizeText(blob.size) });
        if (!keep) this.state.panel = '';
        this._now(path);
        if (view === 'editor') await this._showPart(page, path);
        else if (view === 'text') {
          let whole = await (await readAny(path)).text(), host = await this._host();
          this._written = whole;
          this._text = await textEditor(host, whole, extOf(path), { change: () => { this.state.saving = true; clearTimeout(this._typing); this._typing = setTimeout(() => this._saveText().catch(this._failed), 700); d.update(); }, save: () => this._saveText().catch(this._failed) });
          this._checkText(whole);
        } else if (view === 'sin') await this._showSong(path, blob);
        else if (view === 'media') await this._showMedia(path, blob);
        else { let host = await this._host(); await this._hex.open(path, blob, { host, format: view === 'format' }); }
      } finally { this._going = false, this.state.loading = ''; d.update(); }
    });
  }
  // A song, in Sin (helpers/sin.js). Each change is written at once, one after the other, and those that came meanwhile only once
  async _showSong(path, blob) {
    let song = (this._song = { text: null, saved: Promise.resolve() }), text = await blob.text(), host = await this._host();
    let write = async () => {
      if (song.text === null) return;
      let text = song.text;
      song.text = null;
      await writeFile(path, text);
      this.state.saving = song.text !== null, this.state.about = sizeText(new Blob([text]).size);
      d.update();
    };
    let queue = (fn, what) => (song.saved = song.saved.then(fn).catch(err => { this.state.saving = false, this._failed(new Error(`${what} couldn't be saved: ${err.message}`)); }));
    song.sin = openSin(host, path, text, {
      change: json => { song.text = json, this.state.saving = true, queue(write, nameOf(path)), d.update(); },
      render: files => queue(async () => { let made = await renderedFiles(path, files); await writeFiles(Object.fromEntries(made)); this.state.about = `Rendered ${made.map(([p]) => nameOf(p)).join(', ')}`, d.update(); }, 'What was rendered'),
      fail: message => this._failed(new Error(message)),
    });
  }
  async _saveText() {
    clearTimeout(this._typing);
    let { file } = this.state, text = this._text?.get();
    if (text === undefined || text === this._written) { this.state.saving = false; return; }
    this._written = text;
    await writeFile(file, text);
    this.state.saving = false;
    this._checkText(text);
    d.update();
  }
  // YAML with a mistake is saved as well, since it's being written, but it says so
  _checkText(text) { this.state.note = ''; if (['yaml', 'yml'].includes(extOf(this.state.file))) try { load(text); } catch (err) { this.state.note = err.message; } }
  async _showMedia(path, blob) {
    let host = await this._host(), url = (this._mediaUrl = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: typeOf(path) }))), kind = typeOf(path).split('/')[0];
    this.state.media = kind;
    if (kind !== 'image') { let el = Object.assign(document.createElement(kind), { src: url, controls: true, loop: false, className: kind === 'video' ? 'max-w-full max-h-full' : 'w-[min(90%,40rem)]' }), box = Object.assign(document.createElement('div'), { className: 'absolute inset-0 flex items-center justify-center p-8' }); el.onloadedmetadata = () => { this.state.about = `${sizeText(blob.size)}, ${Number.isFinite(el.duration) ? `${el.duration.toFixed(1)} s` : 'no length'}${kind === 'video' ? `, ${el.videoWidth} × ${el.videoHeight} px` : ''}`; d.update(); }; box.append(el), host.replaceChildren(box); return; }
    let img = Object.assign(document.createElement('img'), { src: url, draggable: false }), box = Object.assign(document.createElement('div'), { className: 'Editor-picture absolute inset-0 overflow-auto grid place-items-center p-6' });
    try { await img.decode(); } catch { tell("This picture can't be read."); }
    img.style.cssText = 'max-width:none;background:repeating-conic-gradient(#1b2733 0 25%,#111a24 0 50%) 0 0/24px 24px;image-rendering:pixelated';
    box.append(img), host.replaceChildren(box);
    this._img = img;
    let w = img.naturalWidth || 300, h = img.naturalHeight || 300, fit = Math.min((host.clientWidth - 48) / w, (host.clientHeight - 48) / h);
    this.state.about = `${w} × ${h} px, ${sizeText(blob.size)}`;
    this._zoomTo(fit >= 1 ? Math.min(8, Math.floor(fit)) : fit);
    box.onwheel = ev => { if (!ev.ctrlKey) return; ev.preventDefault(); this._zoomTo(this.state.zoom * (ev.deltaY < 0 ? 1.25 : 0.8)); d.update(); };
  }
  _zoomTo(z) { this.state.zoom = Math.max(0.05, Math.min(32, z)); let img = this._img; if (img) img.style.width = `${(img.naturalWidth || 300) * this.state.zoom}px`, (img.style.imageRendering = this.state.zoom >= 1 ? 'pixelated' : 'auto'); }

  // What the dialog works out from its fields. top(): 'rooms', 'models' or 'zones', if it's a file in one of those
  _making(form) {
    let song = () => form().type === 'song', where = () => (song() && !inSound(form().folder) ? SOUND : form().folder); // songs only go in there
    let bare = () => { let name = form().name.trim().replace(/^\/+|\/+$/g, ''), folder = where(); return (folder && folder + '/') + name; };
    let top = () => (isSong(bare()) ? '' : form().type === 'file' && isYaml(bare() || '') ? topOf(bare()) : form().type === 'file' && YAML.includes(topOf(form().folder)) ? topOf(form().folder) : '');
    return { top, where, ending: () => (song() ? '.sin.json' : top() ? '.yaml' : ''), path: () => (song() ? bare().replace(/(\.sin)?(\.json)?$/i, '') + '.sin.json' : top() ? bare().replace(/\.(ya?ml|json)$/i, '') + '.yaml' : bare()) };
  }

  // --- Questions: { title, text, value?, ok, danger } gives the text, true, or null
  // Shows a window from components/. shut() runs once it's gone, also with Escape or a click beside it
  _window(name, shut) { let gone = showModal(name, {}), el = [...document.querySelectorAll('dialog')].at(-1); el.classList.add('m-auto', 'backdrop:bg-black/70'); gone.then(() => { shut(), d.update(); }); return el; }
  _shutMaking() { this.state.making = null, this._makingEl?.close(), (this._makingEl = null); }
  _ask(about) { this.state.dialog?.done(null); return new Promise(done => { this.state.dialog = { value: null, ok: 'OK', danger: false, wrong: '', text: '', check: null, ...about, done: x => { this.state.dialog = null; el?.close(); done(x); d.update(); } }; let mine = this.state.dialog, el = this._window('AskDialog', () => this.state.dialog === mine && mine.done(null)); d.update(); }); }
  _inside = (path, target) => target === path || (path.endsWith('/') && target.startsWith(path));

  _keys = ev => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') ev.preventDefault(), this._try(() => this._flush());
    else if (['hex', 'format'].includes(this.state.view) && !this.state.dialog) this._hex.key(ev);
  };
  _flush = async () => { if (this.state.view === 'text') await this._saveText(); else if (this._song) await this._song.saved; else if (['hex', 'format'].includes(this.state.view)) await this._hex.flush();
    if (this.state.view === 'editor') await this._askPart(part => part.flush()); };

  async _create(a) {
      if (!this.state.project) tell('No project is open');
      let path = String(a.path || '').trim(), folder = path.endsWith('/');
      this.actions.create(folderOf(path));
      let m = this.state.making;
      Object.assign(m, { type: folder ? 'folder' : 'file', name: nameOf(path) });
      if (a.room?.view) this.actions.pickKind(a.room.view);
      for (let k of ['room', 'model', 'zone']) for (let [key, v] of Object.entries(a[k] || {})) if (key in m.set[k]) m.set[k][key] = v; else tell(`${k} has no ${key}`);
      await this.actions.make();
      if (m.wrong) { this._shutMaking(); tell(m.wrong); }
      if (this.state.error) tell(this.state.error);
      return { path: m.path() };
  }
  _harness() {
    let ops = {
      ...fileOps({ open: async (path, as) => { await this._show(path, as); }, openProject: async id => { await this._started; await this.actions.pickProject(id); }, leave: async path => { if (this.state.file && (path === '' || this._inside(path, this.state.file))) await this._serial(() => this._leave()), this._now(''); } }),
      'state.get': ['() the project, the open file, and how it shows', () => ({ project: this.state.project && { id: this.state.project.id, name: this.state.project.name }, file: this.state.file, view: this.state.view, views: this.state.views, error: this.state.error || undefined })],
      'file.create': [CREATE, a => this._create(a)],
      'view.set': ['{as: "editor" | "sin" | "text" | "hex" | "media" | "format"} shows the open file another way', async a => { if (!this.state.file) tell('No file is open'); if (!this.state.views.includes(a.as)) tell(`This file shows as ${this.state.views.join(', ')}`); await this._show(this.state.file, a.as); return {}; }],
      'rooms.open': ['() goes to the room builder with its list of rooms, which then answers the bridge', async () => { await this.actions.openList('rooms'); return {}; }],
      'models.open': ['() goes to the model editor, which then answers the bridge', async () => { await this.actions.openList('models'); return {}; }],
      'zones.open': ['() goes to the flight zones, whose page then answers the bridge', async () => { await this.actions.openList('zones'); return {}; }],
      'ui.tip': ['{target, title?, text?, side?, duration?, wait?, id?} points at a part of the page with a box of text', a => tips.tip(a)],
      'ui.untip': ['{id?}', a => tips.untip(a.id)],
      'ui.targets': ['{prefix?} the semantic classes on the page now', a => tips.targets(a.prefix || '')],
      ...hexOps(this),
    };
    return async (op, args) => {
      if (op === 'ops') return Object.entries(ops).map(([name, [help]]) => `${name} ${help}`).join('\n');
      if (!Object.hasOwn(ops, op)) tell(`There's no operation "${op}" with this file open. "ops" lists them`);
      try { return await ops[op][1](args); } finally { d.update(); }
    };
  }

  actions = {
    init: async () => {
      onlyAsked();
      if (!(await guard())) return;
      this.state.license = (await get('license').catch(() => '')) || '';
      setShell(this._shell), window.addEventListener('keydown', this._keys);
      this._deaf ||= hearFiles(what => { if (what.projects) this._projects().then(() => d.update()); else if (what.project === this.state.project?.id) this._look(); }, { own: true });
      let started;
      this._started = new Promise(done => (started = done)); // what's asked over the bridge before that would be lost
      describe(() => ({ project: this.state.project && { id: this.state.project.id, name: this.state.project.name }, file: this.state.file || null }));
      startBridge((this._bridge = this._harness()));
      await this._try(async () => {
        this.state.loading = 'Opening your projects…', d.update();
        await this._projects(), await this._files();
        this._usage();
        this.state.panel = this.state.project ? 'files' : 'projects';
        this.state.ready = true, this.state.loading = '';
        let file = new URLSearchParams(location.search).get('file');
        if (file && (await readAny(file))) await this._show(file);
      });
      this.state.loading = '', started();
    },
    destroy: () => {
      window.removeEventListener('keydown', this._keys);
      describe(null), stopBridge(this._bridge), this._deaf?.(), (this._deaf = null);
      this._flush().catch(console.error), setShell(null), Object.assign(this.state, { file: '', view: '', page: '' });
    },
    mountPane: el => { this._paneHost = el; },

    pickPanel: panel => { if (panel === 'files' && !this.state.project) return; this.state.panel = this.state.panel === panel ? '' : panel; if (panel === 'settings') this._usage(); },
    dismissError: () => { this.state.error = ''; },

    pickProject: id => this._try(async () => {
      if (id === this.state.project?.id) return void (this.state.panel = 'files');
      await this._serial(() => this._leave());
      await useProject(id), forgetModels(), forgetFootsteps();
      this._back = [], this._row.clear(), this._open = new Set(YAML);
      await this._projects(), this._now(''), await this._files();
      this.state.panel = 'files';
    }),
    newProject: async () => { let name = await this._ask({ title: 'New project', text: 'A game, with files of its own.', value: '', hint: 'My next game', ok: 'Create' }); if (name) await this._try(async () => { let { id } = await createProject(name, { 'README.md': `# ${name}\n` }); await this.actions.pickProject(id); }); },
    renameProject: async p => { let name = await this._ask({ title: 'Rename project', value: p.name, ok: 'Rename' }); if (name) await this._try(async () => { await renameProject(p.id, name); await this._projects(); }); },
    removeProject: async p => {
      if (!(await this._ask({ title: `Delete "${p.name}"?`, text: "All its rooms, models, zones and other files will be gone. This can't be undone.", ok: 'Delete for good', danger: true }))) return;
      await this._try(async () => {
        let open = p.id === this.state.project?.id;
        if (open) { await this._serial(() => this._leave()); }
        await deleteProject(p.id), await this._projects();
        if (open) { this._back = [], this._row.clear(), this.state.file = ''; history.replaceState(null, '', location.pathname); tellAbout(); await this._files(); }
      });
    },
    // The whole project as a ZIP file, and back as a new one
    saveProject: p => this._try(async () => {
      this.state.loading = 'Packing…', d.update();
      try { await this._flush(); let list = []; for (let path of await listFiles('', { project: p.id })) list.push([path, new Uint8Array(await (await readFile(path, { project: p.id })).arrayBuffer())]); this._download(await zip(list), `${p.name}.zip`); } finally { this.state.loading = ''; }
    }),
    loadProject: () => this._pick('.zip', false).then(([file]) => file && this._try(async () => {
      this.state.loading = 'Unpacking…', d.update();
      try {
        let entries = await unzip(file), files = {}, top = [...entries.keys()].every(k => k.startsWith([...entries.keys()][0].split('/')[0] + '/')) && !FIXED.includes([...entries.keys()][0].split('/')[0]) ? [...entries.keys()][0].split('/')[0].length + 1 : 0;
        for (let [path, read] of entries) { let p = path.slice(top); if (p.endsWith('/') || path.startsWith('__MACOSX') || !p) continue; let to = withEnding(p); if (problemWith(to)) tell(`${p}: ${problemWith(to)}`); files[to] = await read(); }
        let { id } = await createProject(file.name.replace(/\.zip$/i, ''), files);
        await this.actions.pickProject(id);
      } finally { this.state.loading = ''; }
    })),

    // A file, or a folder with a / at the end, which opens or closes
    pick: row => { if (!row.folder) return this.actions.open(row.library ? row.path.slice(LIBRARY.length + 1) : row.path); let f = row.path.slice(0, -1); this._open.has(f) ? this._open.delete(f) : this._open.add(f); return this._files(); },
    open: (path, as) => { if (path === this.state.file) this.state.panel = ''; return path === this.state.file && this.state.view && (!as || as === this.state.view) ? undefined : this._try(() => this._show(path, as)); },
    show: view => this._try(() => this._show(this.state.file, view)),
    goBack: async () => { let path; while ((path = this._back.pop()) && !this._paths.includes(path) && !this._library?.[topOf(path)]?.some(([id]) => path === `${topOf(path)}/${id}.yaml`)); if (!path) return; this._backing = true; try { await this.actions.open(path); } finally { this._backing = false; } },
    canGoBack: () => this._back.length > 0,
    // The big editors with nothing open, where new ones are made. folder: where those go
    openList: (top, folder = top) => this._try(() => this._serial(async () => { this._going = true; this.state.loading = 'Opening…', this._folder = folder, d.update(); try { await this._leave({ page: PAGES[top] }); Object.assign(this.state, { view: 'editor', views: [] }); this._now(''); await this._showPart(PAGES[top], ''); } finally { this._going = false, this.state.loading = ''; } })),

    // One dialog for whatever is new. In rooms/, models/ and zones/, files always end in .yaml, and it asks for what they start with
    // What new characters can start from: [{ id, name }]
    listBodies: async () => { this.state.bodies = await listBodies().catch(err => (console.error(err), [])); },
    create: (folder = '') => { folder = folder.replace(/\/$/, ''); if (!this.state.project) return; let form = (this.state.making = { type: 'file', folder, name: '', set: settings(), wrong: '', busy: false, ...this._making(() => form) }); this.actions.listBodies().then(() => d.update()), this._makingEl?.close(), (this._makingEl = this._window('CreateDialog', () => this.state.making === form && (this.state.making = null))); },
    pickKind: view => { let r = this.state.making.set.room; if (view === 'maze' && r.rows < 20) r.rows = 35; else if (view !== 'maze' && r.view === 'maze') r.rows = 15; r.headroom = view === 'maze' ? 800 : settings().room.headroom, r.view = view; }, // a maze's walls are high
    pickWalls: walls => { this.state.making.set.room.walls = walls; },
    toggleCells: () => { let z = this.state.making.set.zone; z.cells = !z.cells; },
    dismissCreate: ev => { if (!ev || ev.target === ev.currentTarget) this._shutMaking(); },
    make: async () => {
      let m = this.state.making, path = m?.path();
      if (!m || m.busy || !m.name.trim()) return;
      m.wrong = problemWith(m.type === 'folder' ? `${path}/.keep` : path) || (this._paths.includes(path) ? `There's a ${path} already.` : '');
      if (m.wrong) return;
      m.busy = true;
      try {
        if (m.type === 'folder') await makeFolder(path);
        else await writeFile(path, await newFile(path, m.set));
      } catch (err) { return void (m.wrong = err.message); } finally { m.busy = false; }
      this._shutMaking();
      for (let f = m.type === 'folder' ? path : folderOf(path); f; f = folderOf(f)) this._open.add(f);
      await this._try(async () => { await this._files(); if (m.type !== 'folder') await this._show(path); });
    },
    rename: async path => {
      let to = await this._ask({ title: path.endsWith('/') ? 'Rename or move folder' : 'Rename or move file', value: path.replace(/\/$/, ''), ok: 'Rename', check: v => problemWith(path.endsWith('/') ? `${v}/.keep` : withEnding(v)) });
      if (to) await this._try(() => this._move(path, to));
    },
    duplicate: path => this._try(async () => { await this._flush(); let to = await freePath(path); await writeFile(to, await readAny(path)); await this._files(), await this._show(to); }),
    remove: async path => {
      let n = path.endsWith('/') ? this._paths.filter(p => p.startsWith(path) && nameOf(p) !== '.keep').length : 0;
      if (!(await this._ask({ title: `Delete ${path}?`, text: path.endsWith('/') ? `It has ${n} ${n === 1 ? 'file' : 'files'} in it. This can't be undone.` : "This can't be undone.", ok: 'Delete', danger: true }))) return;
      await this._try(async () => { if (this._inside(path, this.state.file)) await this._serial(async () => { await this._leave(); this._now(''); }); await removeFile(path); this._back = this._back.filter(p => !this._inside(path, p)); await this._files(); });
    },
    download: path => this._try(async () => { await this._flush(); this._download(await readAny(path), nameOf(path)); }),
    upload: async (folder = '') => this.actions.addFiles(await this._pick('', true), folder),
    // Files from the computer. In rooms/, models/ and zones/, JSON files from before become YAML
    addFiles: (list, folder = '') => this._try(async () => {
      let files = {}, taken = [], rooms = [];
      folder = folder.replace(/\/?$/, folder ? '/' : '');
      for (let file of list) {
        let path = folder + (file.webkitRelativePath || file.name), data = file;
        if (/\.zip$/i.test(path) && (await isRoom(file))) { rooms.push(file); continue; }
        if (isYaml(path)) { if (/\.zip$/i.test(path)) tell(`${file.name} isn't a room that was saved here.`); if (/\.(json|yml)$/i.test(path)) data = yamlBlob(load(await file.text())), (path = withEnding(path)); }
        if (problemWith(path)) tell(`${file.name}: ${problemWith(path)}`);
        path = await freePath(path, { taken }), taken.push(path), (files[path] = data);
      }
      for (let file of rooms) { // each opens, as if it was made here
        await this.actions.openList('rooms', topOf(folder) === 'rooms' ? folder.slice(0, -1) : 'rooms');
        await rawctrls.roomBuilder.actions.importRoom(file);
        if (!rawctrls.roomBuilder.state.room) tell(rawctrls.roomBuilder.state.error || `${file.name} couldn't be opened`);
      }
      if (!taken.length) return;
      await writeFiles(files), folder && this._open.add(folder.slice(0, -1)), await this._files();
      if (taken.length === 1) await this._show(taken[0]);
    }),

    dragStart: (ev, row) => { if (row.fixed) return ev.preventDefault(); this._dragged = row.path; ev.dataTransfer.effectAllowed = 'move', ev.dataTransfer.setData('text/plain', row.path); },
    dragOver: (ev, row) => { ev.preventDefault(), ev.stopPropagation(); this.state.drop = row?.library ? '' : row ? (row.folder ? row.path : folderOf(row.path) && folderOf(row.path) + '/') || '/' : '/'; },
    dragEnd: () => { this._dragged = ''; this.state.drop = ''; },
    drop: async ev => {
      ev.preventDefault(), ev.stopPropagation();
      let to = this.state.drop === '/' ? '' : this.state.drop, files = [...ev.dataTransfer.files], from = this._dragged;
      let nowhere = !this.state.drop;
      this.actions.dragEnd();
      if (nowhere) return;
      if (from) { if ((folderOf(from) && folderOf(from) + '/') !== to) await this._try(() => this._move(from, to + nameOf(from))); } else if (files.length) await this.actions.addFiles(files, to);
    },

    zoom: by => this._zoomTo(by ? this.state.zoom * by : 1),

    answer: yes => {
      let q = this.state.dialog;
      if (!q) return;
      if (!yes) return q.done(null);
      if (q.value === null) return q.done(true);
      let v = q.value.trim();
      if (!v) return;
      q.wrong = q.check?.(v) || '';
      if (!q.wrong) q.done(v);
    },
    fail: message => { this.state.error = message; },
    newByFormat: () => this._try(async () => { let path = await this._hex.actions.newFile(); await this._files(); await this._show(path, 'hex'); }),
    signOut: async () => { if (!(await this._ask({ title: 'Change the license key?', text: 'You go back to the title screen. Your projects stay in this browser.', ok: 'Go on' }))) return; await this._flush(); await forget(); history.pushState(null, '', location.pathname.replace(/[^/]*$/, 'title.html')); },
    dismissDialog: ev => { if (ev.target === ev.currentTarget) this.actions.answer(false); },
  };

  async _move(from, to) {
    let folder = from.endsWith('/'), open = this.state.file, moving = this._inside(from, open), view = this.state.view;
    to = folder ? to.replace(/\/?$/, '/') : withEnding(to);
    if (moving) await this._serial(async () => { await this._leave(); this._now(''); });
    try {
      let pairs = await moveFile(from, to), at = new Map(pairs);
      await followModels(pairs), await followRooms(pairs), await followMusic(pairs);
      this._back = this._back.map(p => at.get(p) || p);
      if (folder && this._open.has(from.slice(0, -1))) this._open.add(to.slice(0, -1));
      await this._files();
      if (moving) await this._show(at.get(open) || open, view, { keep: true });
    } catch (err) { if (moving) await this._show(open, view, { keep: true }); throw err; }
  }
  _download(blob, name) { let a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }
  _pick(accept, multiple) { return new Promise(done => { let el = Object.assign(document.createElement('input'), { type: 'file', accept, multiple }); el.onchange = () => done([...el.files]); el.oncancel = () => done([]); el.click(); }); }
}
