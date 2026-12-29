// A text editor with colored syntax: CodeMirror 5, which is only loaded when it's needed. Without it, such as offline, a plain text area.
let CDN = 'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/', MODES = { yaml: 'yaml', yml: 'yaml', js: 'javascript', mjs: 'javascript', json: 'javascript', css: 'css', html: 'htmlmixed', xml: 'xml', svg: 'xml', md: 'markdown', glsl: 'clike', py: 'python', lua: 'lua', sh: 'shell' }, NEEDS = { htmlmixed: ['xml', 'javascript', 'css'], markdown: ['xml'] };
let LOOK = `
.TextEditor .CodeMirror { height: 100%; font: 14px/1.55 "JetBrains Mono", "Fira Code", ui-monospace, monospace; background: #060a0f; color: #d6e2ee; }
.TextEditor .CodeMirror-gutters { background: #091017; border-right: 1px solid #0008; } .TextEditor .CodeMirror-linenumber { color: #46586a; } .TextEditor .CodeMirror-cursor { border-left: 2px solid #38b6ff; }
.TextEditor .CodeMirror-selected { background: #0071b266 !important; } .TextEditor .CodeMirror-activeline-background { background: #0d1722; }
.TextEditor .cm-atom, .TextEditor .cm-number { color: #ffb573; } .TextEditor .cm-keyword { color: #6cb8ff; } .TextEditor .cm-string { color: #9fe0a4; } .TextEditor .cm-comment { color: #5d7389; } .TextEditor .cm-def, .TextEditor .cm-property { color: #7fd7ff; } .TextEditor .cm-meta { color: #8fa3b8; } .TextEditor .cm-tag { color: #ff8c66; } .TextEditor .cm-attribute { color: #ffd08a; } .TextEditor .cm-header { color: #7fd7ff; font-weight: bold; }
.TextEditor .CodeMirror-dialog { background: #0d1722; border-color: #0071b2; }`;
let once = new Map();
let add = (tag, attrs) => { let key = attrs.src || attrs.href; if (!once.has(key)) once.set(key, new Promise((resolve, reject) => { let el = Object.assign(document.createElement(tag), attrs, { onload: resolve, onerror: () => { once.delete(key); el.remove(); reject(new Error(`${key} didn't load`)); } }); document.head.append(el); })); return once.get(key); };
let script = src => add('script', { src: `${CDN}${src}.min.js`, async: false });

// Gives { get(), set(text), focus(), close() }. change() is called when the user types, and save() with Ctrl+S.
export async function textEditor(host, text, ext, { change, save }) {
  let el = document.createElement('div');
  el.className = 'TextEditor absolute inset-0';
  try {
    if (!document.getElementById('TextEditor-look')) document.head.append(Object.assign(document.createElement('style'), { id: 'TextEditor-look', textContent: LOOK }));
    await Promise.all([script('codemirror'), add('link', { rel: 'stylesheet', href: `${CDN}codemirror.min.css` }), add('link', { rel: 'stylesheet', href: `${CDN}addon/dialog/dialog.min.css` })]);
    let mode = MODES[ext];
    for (let m of [...(NEEDS[mode] || []), mode].filter(Boolean)) await script(`mode/${m}/${m}`);
    await Promise.all(['addon/edit/matchbrackets', 'addon/selection/active-line', 'addon/search/searchcursor', 'addon/dialog/dialog', 'addon/comment/comment', 'addon/fold/foldcode'].map(script)), await script('addon/search/search');
    if (!host.isConnected) return null;
    host.replaceChildren(el);
    let cm = window.CodeMirror(el, { value: text, mode: mode || null, lineNumbers: true, matchBrackets: true, styleActiveLine: true, tabSize: 2, indentUnit: 2, viewportMargin: 20, maxHighlightLength: 2000, extraKeys: { 'Ctrl-S': save, 'Cmd-S': save, 'Ctrl-/': 'toggleComment', 'Cmd-/': 'toggleComment', Tab: c => (c.somethingSelected() ? c.indentSelection('add') : c.replaceSelection('  ')), 'Shift-Tab': 'indentLess' } });
    cm.on('change', (_, ev) => ev.origin !== 'setValue' && change());
    requestAnimationFrame(() => cm.refresh());
    return { get: () => cm.getValue(), set: t => { let at = cm.getScrollInfo(); cm.setValue(t); cm.scrollTo(at.left, at.top); }, focus: () => cm.focus(), close: () => el.remove() };
  } catch (err) {
    console.error(err);
    let area = Object.assign(document.createElement('textarea'), { value: text, spellcheck: false, className: 'w-full h-full p-4 bg-[#060a0f] text-neutral-100 font-mono text-sm outline-none resize-none', oninput: change });
    area.onkeydown = ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 's') ev.preventDefault(), save(); };
    el.append(area), host.replaceChildren(el);
    return { get: () => area.value, set: t => (area.value = t), focus: () => area.focus(), close: () => el.remove() };
  }
}
