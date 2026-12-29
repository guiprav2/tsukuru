// The editors for rooms, flight zones and models are parts of one page, pages/editor.html: one at a time, in its middle.
// Each says that it's there with listenToShell, and asks the page around it (controllers/editor.js, with setShell) to go elsewhere. The address says
// what's open: ?project=<id>&file=rooms/x.yaml
let shell = null, parts = new Map(), wait = ms => new Promise(done => setTimeout(done, ms));
export let PAGES = { rooms: 'room_builder', models: 'model_editor', zones: 'zone_editor' };
// { go({ page, file, back, as }), project(id), opened(page, file), front(): the page of the part on top, folder(): where new files go }
export let setShell = x => { shell = x; };
export let hasShell = () => !!shell;
// What the part on top has open
export let paneFile = () => new URLSearchParams(globalThis.location?.search || '').get('file') || '';
export let paneFolder = top => { let f = shell?.folder() || ''; return f.startsWith(top + '/') ? f.slice(top.length + 1).replace(/\/$/, '') : ''; };
// Whether keys are for that part
export let isFront = page => !shell || shell.front() === page;

// Waits a little, so that whatever asked for it is done first
let later = fn => void setTimeout(fn, 60);
// To another part, with a file or without any. back: to where it came from
export function goTo(page, { file = '', back = false } = {}) { later(() => shell?.go({ page, file, back })); }
// For the bridge: these are done once it's open, or else the next operation could still go to what was open before
export let openFile = async (path, as) => { await shell?.go({ page: PAGES[path.split('/')[0]], file: path, as }); };
export let createFile = args => shell.create(args);
export let openProject = async id => { await shell?.project(id); };
// Says which file a part has open now, or none
export function sayOpen(page, file) { shell?.opened(page, file); }

// part: { open(file) goes to another, or to none with '', flush() saves everything }. Gives a function that ends it.
export function listenToShell(page, part) { parts.set(page, part); return () => { if (parts.get(page) === part) parts.delete(page); }; }
export async function partOf(page) {
  for (let i = 0; i < 400 && !parts.has(page); i++) await wait(25);
  return parts.get(page) || (() => { throw new Error("The editor didn't load. Reload the page to try again."); })();
}
export async function partGone(page) { for (let i = 0; i < 80 && parts.has(page); i++) await wait(25); }
