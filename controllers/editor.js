// The editor of whole games: projects and their files on the left, and on the right, what opens each file. Rooms, models and zones have editors with pages
// of their own, shown in a frame (helpers/pane.js). Everything else opens here: text, pictures and sounds, and bytes (controllers/hex_editor.js).
import { startBridge, stopBridge } from '../helpers/bridge.js';
import { get, remove, set } from '../helpers/db.js';
import { fileOps } from '../helpers/files_harness.js';
import { hexOps } from '../helpers/hex_harness.js';
import { forget, guard } from '../helpers/license.js';
import { PAGES } from '../helpers/pane.js';
import { newFile, settings } from '../helpers/new_file.js';
import { FIXED, YAML, createProject, currentProject, deleteProject, extOf, folderOf, freePath, hearFiles, firstProject, isFixed, isText, isYaml, listFiles, listProjects, makeFolder, moveFile, nameOf, onlyAsked, problemWith, readFile, removeFile, renameProject, topOf, typeOf, useProject, withEnding, writeFile, writeFiles, yamlBlob } from '../helpers/projects.js';
import { libraryBlob } from '../helpers/library.js';
import { followModels, listModels } from '../helpers/models.js';
import { textEditor } from '../helpers/text_editor.js';
import * as tips from '../helpers/tips.js';
import { load } from '../helpers/yaml.js';
import { listZones } from '../helpers/zones.js';
import { unzip, zip } from '../helpers/zip.js';

let TEXT = ['yaml', 'yml', 'json', 'js', 'mjs', 'css', 'html', 'md', 'txt', 'csv', 'svg', 'xml', 'glsl', 'ini', 'toml', 'py', 'lua', 'sh', 'log'], isMedia = path => /^(image|audio|video)\//.test(typeOf(path));
let ICONS = { room: 'nf-md-floor_plan', model: 'nf-md-cube_outline', zone: 'nf-md-airplane', image: 'nf-fa-file_image', audio: 'nf-fa-file_audio', video: 'nf-fa-file_video', text: 'nf-fa-file_text', format: 'nf-md-file_code', binary: 'nf-md-hexadecimal', folder: 'nf-fa-folder', open: 'nf-fa-folder_open' };
let kindOf = path => ({ rooms: 'room', models: 'model', zones: 'zone' })[path.includes('/') && topOf(path)] || (/\.format\.yaml$/.test(path) ? 'format' : isMedia(path) ? typeOf(path).split('/')[0] : TEXT.includes(extOf(path)) || typeOf(path).startsWith('text/') ? 'text' : 'binary');
let LIBRARY = '~library', readAny = async path => (await readFile(path)) || (PAGES[topOf(path)] ? libraryBlob(path).catch(() => null) : null); // what comes with Tsukuru, unless the project has its own
let wait = ms => new Promise(done => setTimeout(done, ms)), sizeText = n => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1e3).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`);
let VIEWS = [['', 'Top-down', 'nf-fa-square_o'], ['isometric', 'Isometric', 'nf-fa-cube'], ['maze', 'Maze', 'nf-fa-sitemap']].map(([id, name, icon]) => ({ id, name, icon }));
let tell = message => { throw new Error(message); };

export default class Editor {
  state = {
    ready: false, projects: [], project: null, panel: 'projects', making: null, viewKinds: VIEWS, rows: [], file: '', view: '', views: [], page: '', loading: '', error: '', note: '', dialog: null, drop: '',
    saving: false, about: '', license: '', storage: '', zoom: 1, media: '', connected: false,
    pageName: () => ({ 'room_builder': 'New room', 'model_editor': 'New model', 'zone_editor': 'New flight zone' })[this.state.page] || '',
    isOpen: path => this._open.has(path),
  };

  _open = new Set(YAML); // folders
  _row = new Map(); // the same row for a path each time, or the list would be made again
  _back = [];
  _asked = new Map(); // what the frame was asked, by number
  _asks = 0;
  _queue = Promise.resolve(); // files open one after the other

  // --- Projects and files
  async _projects() { await firstProject(); this.state.projects = (await listProjects()).map(p => Object.assign(this._was?.get(p.id) || {}, p)); this._was = new Map(this.state.projects.map(p => [p.id, p])); this.state.project = this._was.get(await currentProject().catch(() => null)) || null; }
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
      for (let [top, list] of left) if (shelf(`${LIBRARY}/${top}`, top, 1, list.length)) for (let [id, name] of list) rows.push(this._rowOf(`${LIBRARY}/${top}/${id}.yaml`, { name, depth: 2, folder: false, fixed: true, library: true, open: false, icon: ICONS[top.slice(0, -1)], count: 0 }));
    }
    this.state.rows = rows;
  }
  _rowOf(path, about) { let row = this._row.get(path) || {}; this._row.set(path, Object.assign(row, { path, pad: `ml-[${about.depth * 1.1}rem]` }, about)); return row; }
  // Several changes at once only need one look
  _look = () => { clearTimeout(this._soon); this._soon = setTimeout(() => this._files().then(() => d.update()).catch(this._failed), 60); };
  _failed = err => { console.error(err); this.state.error = err.message; d.update(); };
  async _try(fn) { try { this.state.error = ''; return await fn(); } catch (err) { this._failed(err); } }
  async _usage() { let { usage = 0 } = (await navigator.storage?.estimate?.()) || {}; this.state.storage = sizeText(usage); }

  // --- The frame with one of the big editors
  _message = ev => {
    let { data } = ev;
    if (!this._frame || ev.source !== this._frame.contentWindow || ev.origin !== location.origin || !data?.tsukuru) return;
    if (data.ready) { this._ready?.(); return; }
    if (data.did !== undefined) { let ask = this._asked.get(data.did); this._asked.delete(data.did); return void (data.error ? ask?.reject(new Error(data.error)) : ask?.resolve()); }
    if (data.open !== undefined) { if (!this._going && this.state.view === 'editor') this._now(data.open); return; }
    if (data.project) return void this.actions.pickProject(data.project);
    if (data.back && this._back.length) return void this.actions.goBack();
    if ('go' in data) { let file = data.file; file ? this.actions.open(file, data.as) : this.actions.openList(Object.keys(PAGES).find(k => PAGES[k] === data.go) || 'rooms'); }
  };
  _askFrame(ask, more = {}) {
    if (!this._frame) return Promise.resolve();
    let id = ++this._asks;
    return new Promise((resolve, reject) => {
      let late = setTimeout(() => { this._asked.delete(id); reject(new Error("The editor in the frame doesn't answer. Reload the page if this stays.")); }, 30000), end = fn => x => { clearTimeout(late); fn(x); };
      this._asked.set(id, { resolve: end(resolve), reject: end(reject) });
      this._frame.contentWindow.postMessage({ tsukuru: true, ask, id, ...more }, location.origin);
    });
  }
  _dropFrame() { this._frame?.remove(); this._frame = null; this.state.page = ''; for (let { reject } of this._asked.values()) reject(new Error('It was closed')); this._asked.clear(); }
  async _showPage(page, file, folder = '') {
    if (this._frame && this.state.page === page) { this._frame.contentWindow.focus(); return this._askFrame('open', { file, folder }); }
    this._dropFrame();
    let q = new URLSearchParams(location.search), now = new URLSearchParams({ project: this.state.project.id, embed: 1, ...(file && { file }), ...(folder && { folder }), ...(q.get('bridgePort') && { bridgePort: q.get('bridgePort') }) });
    let host = await this._host(), frame = (this._frame = Object.assign(document.createElement('iframe'), { className: 'Editor-frame absolute inset-0 w-full h-full border-0', src: `${location.pathname.replace(/[^/]*$/, '')}${page}.html?${now}`, allow: 'clipboard-read; clipboard-write; fullscreen' }));
    this.state.page = page;
    let ready = new Promise(done => (this._ready = done));
    host.append(frame);
    await Promise.race([ready, wait(30000).then(() => this._frame === frame && tell("The editor didn't load. Reload the page to try again."))]);
    if (this._frame === frame) frame.contentWindow.focus();
  }
  async _host() { d.update(); for (let i = 0; i < 40 && !this._paneHost?.isConnected; i++) await wait(25); return this._paneHost || tell("The page isn't ready"); }

  // --- What's open
  _now(file) {
    this.state.file = file;
    let q = new URLSearchParams(location.search);
    file ? q.set('file', file) : q.delete('file');
    this.state.project ? q.set('project', this.state.project.id) : q.delete('project');
    history.replaceState(null, '', `${location.pathname}?${q}`);
    for (let f = folderOf(file); f; f = folderOf(f)) this._open.add(f);
    this._look();
    d.update();
  }
  // Saves whatever is open and lets go of it, before something else opens or the file moves
  async _leave({ page = '' } = {}) {
    clearTimeout(this._typing);
    if (this.state.view === 'text' && this._text) { await this._saveText(); this._text.close(); this._text = null; }
    if (['hex', 'format'].includes(this.state.view)) await this._hex.leave();
    if (this._mediaUrl) URL.revokeObjectURL(this._mediaUrl), (this._mediaUrl = '');
    if (this._frame) { await this._askFrame('flush'); if (page !== this.state.page) this._dropFrame(); }
    Object.assign(this.state, { view: '', media: '', about: '' });
  }
  get _hex() { return rawctrls.hexEditor; }
  _views(path, text) {
    let kind = kindOf(path);
    if (PAGES[topOf(path)] && path.includes('/')) return ['editor', 'text', 'hex'];
    if (kind === 'format') return ['format', 'text', 'hex'];
    if (isMedia(path)) return ['media', ...(extOf(path) === 'svg' ? ['text'] : []), 'hex'];
    return text ? ['text', 'hex'] : ['hex'];
  }
  _serial(fn) { let run = this._queue.then(fn); this._queue = run.catch(() => {}); return run; }
  _show(path, as) {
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
        this._now(path);
        if (view === 'editor') await this._showPage(page, path);
        else if (view === 'text') {
          let whole = await (await readAny(path)).text(), host = await this._host();
          this._written = whole;
          this._text = await textEditor(host, whole, extOf(path), { change: () => { this.state.saving = true; clearTimeout(this._typing); this._typing = setTimeout(() => this._saveText().catch(this._failed), 700); d.update(); }, save: () => this._saveText().catch(this._failed) });
          this._checkText(whole);
        } else if (view === 'media') await this._showMedia(path, blob);
        else { let host = await this._host(); await this._hex.open(path, blob, { host, format: view === 'format' }); }
      } finally { this._going = false, this.state.loading = ''; d.update(); }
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
    let bare = () => { let m = form(), name = m.name.trim().replace(/^\/+|\/+$/g, ''); return (m.folder && m.folder + '/') + name; };
    let top = () => (form().type === 'file' && isYaml(bare() || '') ? topOf(bare()) : form().type === 'file' && YAML.includes(topOf(form().folder)) ? topOf(form().folder) : '');
    return { top, ending: () => (top() ? '.yaml' : ''), path: () => (top() ? bare().replace(/\.(ya?ml|json)$/i, '') + '.yaml' : bare()) };
  }

  // --- Questions: { title, text, value?, ok, danger } gives the text, true, or null
  _ask(about) { this.state.dialog?.done(null); return new Promise(done => { this.state.dialog = { value: null, ok: 'OK', danger: false, wrong: '', text: '', check: null, ...about, done: x => { this.state.dialog = null; done(x); d.update(); } }; d.update(); }); }
  _inside = (path, target) => target === path || (path.endsWith('/') && target.startsWith(path));

  _keys = ev => {
    if (this.state.making && ev.key === 'Escape') return ev.preventDefault(), (this.state.making = null), d.update();
    if (this.state.dialog && ev.key === 'Escape') return ev.preventDefault(), this.actions.answer(false), d.update();
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') ev.preventDefault(), this._try(() => this._flush());
    else if (['hex', 'format'].includes(this.state.view) && !this.state.dialog) this._hex.key(ev);
  };
  _flush = async () => { if (this.state.view === 'text') await this._saveText(); else if (['hex', 'format'].includes(this.state.view)) await this._hex.flush(); else await this._askFrame('flush'); };

  _harness() {
    let ops = {
      ...fileOps({ open: async (path, as) => { await this._show(path, as); }, openProject: id => this.actions.pickProject(id), leave: async path => { if (this.state.file && (path === '' || this._inside(path, this.state.file))) await this._serial(() => this._leave()), this._now(''); } }),
      'state.get': ['() the project, the open file, and how it shows', () => ({ project: this.state.project && { id: this.state.project.id, name: this.state.project.name }, file: this.state.file, view: this.state.view, views: this.state.views, error: this.state.error || undefined })],
      'file.create': ['{path, room?: {view: "" | "isometric" | "maze", walls, cols, rows, tile, headroom, radius}, model?: {w, d, h}, zone?: {size, cells}} makes a new file as the Create dialog does, and opens it. In rooms/, models/ and zones/, it starts with what the last ones say. A path with / at the end is a folder', async a => {
        if (!this.state.project) tell('No project is open');
        let path = String(a.path || '').trim(), folder = path.endsWith('/');
        this.actions.create(folderOf(path));
        let m = this.state.making;
        Object.assign(m, { type: folder ? 'folder' : 'file', name: nameOf(path) });
        if (a.room?.view) this.actions.pickKind(a.room.view);
        for (let k of ['room', 'model', 'zone']) for (let [key, v] of Object.entries(a[k] || {})) if (key in m.set[k]) m.set[k][key] = v; else tell(`${k} has no ${key}`);
        await this.actions.make();
        if (m.wrong) { this.state.making = null; tell(m.wrong); }
        if (this.state.error) tell(this.state.error);
        return { path: m.path() };
      }],
      'view.set': ['{as: "editor" | "text" | "hex" | "media" | "format"} shows the open file another way', async a => { if (!this.state.file) tell('No file is open'); if (!this.state.views.includes(a.as)) tell(`This file shows as ${this.state.views.join(', ')}`); await this._show(this.state.file, a.as); return {}; }],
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
      window.addEventListener('message', this._message), window.addEventListener('keydown', this._keys);
      this._deaf ||= hearFiles(what => { if (what.projects) this._projects().then(() => d.update()); else if (what.project === this.state.project?.id) this._look(); }, { own: true });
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
      this.state.loading = '';
    },
    destroy: () => {
      window.removeEventListener('message', this._message), window.removeEventListener('keydown', this._keys);
      stopBridge(this._bridge), this._deaf?.(), (this._deaf = null);
      this._flush().catch(console.error), this._dropFrame(), Object.assign(this.state, { file: '', view: '' });
    },
    mountPane: el => { this._paneHost = el; },

    pickPanel: panel => { if (panel === 'files' && !this.state.project) return; this.state.panel = this.state.panel === panel ? '' : panel; if (panel === 'settings') this._usage(); },
    dismissError: () => { this.state.error = ''; },

    pickProject: id => this._try(async () => {
      if (id === this.state.project?.id) return void (this.state.panel = 'files');
      await this._serial(() => this._leave()), this._dropFrame();
      await useProject(id);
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
        if (open) { await this._serial(() => this._leave()); this._dropFrame(); }
        await deleteProject(p.id), await this._projects();
        if (open) { this._back = [], this._row.clear(), this.state.file = ''; history.replaceState(null, '', location.pathname); await this._files(); }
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
    open: (path, as) => { if (matchMedia('(max-width: 767px)').matches) this.state.panel = ''; return path === this.state.file && this.state.view && (!as || as === this.state.view) ? undefined : this._try(() => this._show(path, as)); },
    show: view => this._try(() => this._show(this.state.file, view)),
    goBack: async () => { let path; while ((path = this._back.pop()) && !this._paths.includes(path) && !this._library?.[topOf(path)]?.some(([id]) => path === `${topOf(path)}/${id}.yaml`)); if (!path) return; this._backing = true; try { await this.actions.open(path); } finally { this._backing = false; } },
    canGoBack: () => this._back.length > 0,
    // The big editors with nothing open, where new ones are made. folder: where those go
    openList: (top, folder = top) => this._try(() => this._serial(async () => { this._going = true; this.state.loading = 'Opening…', d.update(); try { await this._leave({ page: PAGES[top] }); Object.assign(this.state, { view: 'editor', views: [] }); this._now(''); await this._showPage(PAGES[top], '', folder); } finally { this._going = false, this.state.loading = ''; } })),

    // One dialog for whatever is new. In rooms/, models/ and zones/, files always end in .yaml, and it asks for what they start with
    create: (folder = '') => { folder = folder.replace(/\/$/, ''); if (!this.state.project) return; let form = (this.state.making = { type: 'file', folder, name: '', set: settings(), wrong: '', busy: false, ...this._making(() => form) }); },
    pickKind: view => { let r = this.state.making.set.room; if (view === 'maze' && r.rows < 20) r.rows = 35; else if (view !== 'maze' && r.view === 'maze') r.rows = 15; r.headroom = view === 'maze' ? 800 : settings().room.headroom, r.view = view; }, // a maze's walls are high
    pickWalls: walls => { this.state.making.set.room.walls = walls; },
    toggleCells: () => { let z = this.state.making.set.zone; z.cells = !z.cells; },
    dismissCreate: ev => { if (!ev || ev.target === ev.currentTarget) this.state.making = null; },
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
      this.state.making = null;
      for (let f = m.type === 'folder' ? path : folderOf(path); f; f = folderOf(f)) this._open.add(f);
      await this._try(async () => { await this._files(); if (m.type === 'file') await this._show(path); });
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
      let files = {}, taken = [];
      folder = folder.replace(/\/?$/, folder ? '/' : '');
      for (let file of list) {
        let path = folder + (file.webkitRelativePath || file.name), data = file;
        if (isYaml(path)) { if (/\.zip$/i.test(path)) tell(`Open ${topOf(path)}/ and use its Import for ZIP files.`); if (/\.(json|yml)$/i.test(path)) data = yamlBlob(load(await file.text())), (path = withEnding(path)); }
        if (problemWith(path)) tell(`${file.name}: ${problemWith(path)}`);
        path = await freePath(path, { taken }), taken.push(path), (files[path] = data);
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
      await followModels(pairs);
      this._back = this._back.map(p => at.get(p) || p);
      if (folder && this._open.has(from.slice(0, -1))) this._open.add(to.slice(0, -1));
      await this._files();
      if (moving) await this._show(at.get(open) || open, view);
    } catch (err) { if (moving) await this._show(open, view); throw err; }
  }
  _download(blob, name) { let a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }
  _pick(accept, multiple) { return new Promise(done => { let el = Object.assign(document.createElement('input'), { type: 'file', accept, multiple }); el.onchange = () => done([...el.files]); el.oncancel = () => done([]); el.click(); }); }
}
