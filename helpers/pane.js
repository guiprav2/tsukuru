// Editors' pages run alone, or in a pane of pages/editor.html, which has the files. Their address says what to open: ?project=<id>&file=rooms/x.yaml,
// or &folder=rooms/town for where new ones go. In a pane (&embed=1), they ask the shell around them to go to other files.
let q = () => new URLSearchParams(globalThis.location?.search || '');
export let isPane = () => q().get('embed') === '1' && window.parent !== window;
export let paneFile = () => q().get('file') || '';
export let paneFolder = top => { let f = (q().get('folder') || '').replace(/\/$/, ''); return f.startsWith(top + '/') ? f.slice(top.length + 1) : ''; };
let post = what => window.parent.postMessage({ tsukuru: true, ...what }, location.origin);
let addressOf = (page, query) => `${location.pathname.replace(/[^/]*$/, '')}${page}?${query}`;

// To another editor's page: room-builder, model-editor or zone-editor, with a file or its list. back: to where it came from, if that's known
export function goTo(page, { file = '', back = false } = {}) {
  if (isPane()) return void setTimeout(() => post({ go: page, file, back }), 60); // the pane can be gone after that, so an answer to the bridge goes first
  let was = q(), from = was.get('from'), now = new URLSearchParams();
  for (let k of ['project', 'bridgePort']) if (was.get(k)) now.set(k, was.get(k));
  if (back && from) [page, file] = from.split('|');
  else if (was.get('file')) now.set('from', `${location.pathname.split('/').at(-1).replace('.html', '')}|${was.get('file')}`);
  if (file) now.set('file', file);
  history.pushState(null, '', addressOf(`${page}.html`, now));
}
export let PAGES = { rooms: 'room_builder', models: 'model_editor', zones: 'zone_editor' };
// Any file, or project. Alone, a page can only go to what the other editors open
export function openFile(path, as) {
  if (isPane()) return void setTimeout(() => post({ go: '', file: path, as }), 60);
  let page = PAGES[path.split('/')[0]];
  if (!page) throw new Error('Only pages/editor.html opens those');
  goTo(page, { file: path });
}
export function openProject(id) {
  if (isPane()) return void setTimeout(() => post({ project: id }), 60);
  let now = q();
  now.set('project', id), now.delete('file');
  setTimeout(() => (location.search = now), 60);
}
// Says which file is open now, or none, so that a reload opens it again
export function sayOpen(file) {
  let now = q();
  if ((now.get('file') || '') === file) return;
  file ? now.set('file', file) : now.delete('file');
  now.delete('folder');
  history.replaceState(null, '', addressOf(location.pathname.split('/').at(-1), now));
  if (isPane()) post({ open: file });
}
// What the shell asks for: open(file) to go to another, or its list with '', flush() to save everything. Gives a function that stops it.
export function listenToShell({ open, flush }) {
  if (!isPane()) return () => {};
  let on = async ev => {
    if (ev.source !== window.parent || ev.origin !== location.origin || !ev.data?.tsukuru) return;
    let { ask, id, file, folder } = ev.data, error;
    try {
      if (ask === 'flush') await flush();
      if (ask === 'open') { if (folder) { let now = q(); now.set('folder', folder); history.replaceState(null, '', addressOf(location.pathname.split('/').at(-1), now)); } await open(file); }
    } catch (err) { error = err.message; }
    post({ did: id, error });
  };
  window.addEventListener('message', on);
  post({ ready: true });
  return () => window.removeEventListener('message', on);
}
