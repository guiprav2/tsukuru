# Webfoundry Agents Guide (`AGENTS.md`)

This guide explains how **projects inside Webfoundry** are structured and how to use its features.

---

## 📌 General Guidelines

* MOST IMPORTANT (DO NOT IGNORE): While the project is open in Webfoundry (check with `wf instances`), never edit `.html` files with text-based tools (echo with redirect, python with read/write commands, apply\_patch, etc.); the IDE holds the page and would overwrite or fight your edit. Use `wf read-html` and the other DOM manipulation commands documented below. When no Webfoundry tab has the project open, you may edit HTML files directly, then run `wf reflect` (see **Editing HTML without Webfoundry**).
* **Tsukuru: everything the user asks you to build must be buildable by hand, through the editors' own pages.** That goes for content (rooms, mazes, zones, models, textures, effects) as much as for features.
  * Don't write special code for one thing: no shapes, layouts or behavior hardcoded for a certain room or theme, and no page of its own for something that's a kind of what an editor already makes. Use the existing editors' data and tools, so that the user can open, change and repeat all of it.
  * An operation on the bridge isn't enough, and neither is a script that writes files the editors can open. Ask yourself how the user would make the same from nothing with the mouse, in reasonable time. If they couldn't, the editor lacks a tool.
  * **If a request doesn't fit the existing editors' model, or needs a tool that they lack, stop before building it.** Tell the user what doesn't fit, suggest one or more ways to go on, with the one that you recommend, and ask how to proceed.
* Don't run `wf select-file` before reading or editing HTML: it switches the page the user is looking at and can disrupt their work. Pass `--page pages/x.html` to `wf read-html` and the edit commands instead. Only use `wf select-file` to bring the user's attention to something, or when explicitly asked to.
* No need for `wf select-file` before manipulating non-HTML files
* This file documents everything you need. `webfoundry/*.js` in a project is the generated runtime, so don't read it to learn how things work.
* To test behavior, see **Testing a page** under the wf CLI Reference.
* Webfoundry projects are all UTF-8, so ignore ASCII-only instructions.
* Suggestions for requests on a mostly empty project (no HTML or JS files): Begin by calling `wf create-file` to scaffold pages/index.html and/or controllers/App.js.
* In Webfoundry, a div right under body is the page root, not body itself. Make sure all page content is wrapped inside that root div.
* Always start with HTML first, JavaScript second; back-and-forth until everything is in-place. Don't start JavaScript editing until there's an HTML page to drive from it.
* Always use `let`, never `const`.
* Ignore webfoundry/{scripts,templates}.json, they're fully managed by Webfoundry.
* Never put long JavaScript or script tags in HTML, always put them in a controller and call using wf-onattach or other event handler attributes.
* Event handlers must be JavaScript expressions, never statements (if needed use an IIFE).
* When calling post('ctrl.action') inside an event handler such as wf-onclick, wf-oninput, etc: `await` is allowed (wf-on\*, wf-onattach and wf-ondetach run as async functions) but only needed when sequencing work. Reactive bindings (`{{...}}`, wf-if, wf-map, wf-value, …) are synchronous, so never use `await` there.
* wf-value already wires two-way binding—never add wf-oninput, wf-onchange, or wf-onkeydown on that same element for setting the binding. If you need to react to Enter, wf-onkeydown is OK.
* `_1` is a special variable only available in wf-onattach and wf-ondetach. Other event handlers only have `event`, which is the global `window.event`, so read it before the first `await`. And bindings have no special variables besides globals and wf-map scoped variables.
* When special editing DOM/HTML tools are available, prefer surgical changes like a visual editor user would do instead of selecting the root and changing its entire HTML: Select the inner elements that need replacement and either change their HTMLs one by one or delete them altogether. Change selections and create divs in just the right places before using change HTML on them. When simple class adding/removal/replacement are needed, prefer specialized tools for that instead of change HTML, especially for preparing wrappers for inner content (e.g. setting `flex justify-center items-center` on a container).
* Event handler attributes are always e.g. wf-onclick="post('ctrl.action')". Not wf-on-click="...", not data-onclick="...", not even native onclick="...".
* wf-\* attributes only apply where their native equivalents apply. E.g. wf-value is only valid for \<input>, \<textarea>, etc.
* Before working on how a page looks with `native:` / `desktop:` / `mobile:` / OS (`win:` / `lin:` / `mac:` / `and:`) utilities on Nasty, always `wf set-platform-preview desktop` or `wf set-platform-preview mobile` as appropriate (either mode also activates `native:`), plus `wf set-platform-os <os>` for OS-specific looks. Afterward, leave platform preview on or `wf set-platform-preview off` based on context (see Styling → platform variants).
* Put native-bundle branding under project `icons/` (`icon.png`, `icon-256.png`, optional `icons/android/…`). Do not invent other branding folder names.

---

## 📂 Project Structure

```
project/
 ├─ controllers/   # Controller classes (state + actions)
 ├─ components/    # Reusable components (see Components below)
 ├─ pages/         # HTML files (edited in Webfoundry’s visual editor or directly)
 ├─ media/         # Project media (add subdirs if desired)
 ├─ icons/         # Optional native-bundle branding (icon.png, icon-256.png, android/…)
 ├─ webfoundry/    # Runtime, managed by Webfoundry; don't edit
 ├─ wf.config.js   # Marks the project root for the wf CLI; don't edit
 ├─ wf.uiconfig.json # Page options: tailwind, nerdfonts, betterscroll (booleans)
 └─ AGENTS.md      # This file
```

* **controllers/**: one class per file, default export.
* **pages/**: HTML entrypoints, can contain bindings (`wf-if`, `wf-map`, `wf-on*`, `{{...}}`). HTML files can't be created in the project root.
* **media/**: assets referenced from pages or controllers. The media gallery lists only this directory.
* **icons/**: optional launcher / desktop branding for native export (`icon.png`, `icon-256.png`, `icon.ico` later, `android/` mipmaps). If missing, export falls back to the stock Webfoundry logo.

---

## 🧩 Controllers

Example:

```js
// controllers/App.js
export default class App {
  state = { input: '', items: [], warn: false };

  actions = {
    addItem: () => {
      this.state.items.push({ name: 'foo', value: 42 });
    },
  };
}
```

* **State**: global, e.g. `state.app.input`.
* **Actions**: call via `post('app.addItem')`.
* **Direct state mutation** is allowed, but it doesn't re-render by itself (see Rendering below). Prefer actions, and use `post()` even for one-liners in handlers: `wf-onclick="state.app.n++"` updates the state and leaves the page stale until something else renders.
* **Naming**: the key is the camelCased file name, so `controllers/TodoList.js` is `state.todoList` and `post('todoList.add')`.
* **Instances**: each controller is instantiated once at startup. There's no automatic init hook; run setup from `wf-onattach` on the page root, e.g. `wf-onattach="post('app.init')"`.
* **Rendering**: `post()` re-renders before the action, right after it returns or reaches its first `await`, and again when it finishes. To show progress in the middle of a long async action, or after mutating state outside `post()` (timers, sockets, direct mutation in a handler), call `d.update()`.
* `post()` returns a promise for the action's result and rejects with `Unknown controller: x` or `Unknown controller action: x.y` on bad names.

---

## 🖇 Bindings & Directives

Webfoundry templates support **declarative bindings**:

### Mustache Text

```html
<span>Hello {{state.app.input}}</span>
```

* Escape literal braces as `\{{...}}`.
* `{{markdown: expr}}` renders the Markdown string as a `div.prose`.
* A `<textarea>` whose only content is `{{expr}}` is two-way bound, like `wf-value`.

### Property bindings

```html
<input wf-src="state.app.src">
<input wf-alt="state.app.alt">
<button wf-title="state.app.tooltip">?</button>
<input wf-value="state.app.input">
<input wf-checked="state.app.checked">
<input wf-disabled="state.app.disabled">
<input wf-placeholder="state.app.hint">
<a wf-href="state.app.url">Link</a>
<div wf-innerhtml="state.app.html"></div>
```

* These (`wf-title` sets the tooltip), with `wf-class`, `wf-if`, `wf-map`, `wf-on*`, `wf-component` and `wf-props` below, are all the `wf-*` attributes there are. There's no `wf-style`, `wf-show` or `wf-text`: use `wf-class`, `wf-if` and `{{...}}`.
* `wf-value` and `wf-checked` write back with `expr = newValue`, so their expression must be assignable.
* `wf-src` values are project paths such as `'media/logo.png'`, resolved from the project root on any page. A static `src` is relative to the page's own directory: `../media/logo.png` from `pages/`, `../../media/logo.png` from `pages/blog/`.

### Dynamic Classes (`wf-class`)

```html
<div class="bg-gray-200" wf-class="{{state.app.on ? 'text-white' : ''}} {{replaces bg-gray-200: state.app.on && 'bg-blue-500'}}"></div>
```

* Each expression must be wrapped in `{{...}}` and returns class names.
* `{{replaces cls1 cls2: expr}}` also removes those static classes from the element. They're removed whatever `expr` returns, so give the expression an else branch that puts them back: `{{replaces bg-gray-200 text-gray-700: on ? 'bg-blue-500 text-white' : 'bg-gray-200 text-gray-700'}}`.

### Conditional Rendering (`wf-if`)

```html
<div wf-if="state.app.warn">Warning!</div>
```

### List Rendering (`wf-map`)

```html
<div wf-map="x of state.app.items">{{x.name}}: {{x.value}}</div>
```

* The syntax is exactly `name of expr`, with one variable. There's no index variable.
* The list has to have the same objects every time that it's read. A getter that makes new ones (`.map(x => ({ ... }))`) replaces the elements on every render, which causes another render, and so on until the tab runs out of memory. Keep such lists in the state, and update their objects.
* `wf-if` and `wf-map` can't share an element (it throws). Nest them instead.
* At runtime, `wf-if` and `wf-map` elements and the page root lose the `hidden` attribute (what `wf toggle-hidden` sets), so it's safe for decluttering the visual editor. Classes are kept, so a `hidden` class stays hidden (and `hidden md:flex` still works). `id` is removed from `wf-map` items.

### Components

* Put the markup in any `components/*.html` file, as an element with `id="Name"`. Optionally add `components/Name.js` with a default-exported class that takes `props`.
* Use it with `<div wf-component="Name" wf-props='{"title":"Hi"}'></div>`. `wf-props` is JSON.
* Inside the component's markup, `this` is the class instance, e.g. `{{this.props.title}}`.
* `await showModal('Name', props)` opens a component in a `<dialog>` and resolves to `[dialog.returnValue, ...dialog.returnDetail]`. Navigating to another page removes open dialogs.

### Event Handlers (`wf-on*`)

```html
<button wf-onclick="post('app.addItem')">Add</button>
```

* Any DOM event can be bound by replacing `*` with the event name (`wf-oninput`, `wf-onchange`, etc.).
* The attribute value is a JS expression executed when the event fires.

### Special Lifecycle Events

```html
<div wf-onattach="console.log('attached', _1)" wf-ondetach="console.log('detached', _1)"></div>
```

* `wf-onattach`: runs when element is attached to DOM, \_1 is the element.
* `wf-ondetach`: runs when element is removed from DOM, \_1 is the element.
* Use for initialization/cleanup logic.

---

## 🔄 Lifecycle & Rendering

* Pages under `pages/` are loaded and routed automatically by Webfoundry’s App class.
* HTML gets compiled into reactive DOM; `post()` and two-way bindings trigger updates (see Controllers → Rendering).
* Don't re-render by hand beyond `d.update()`; mutate state or call actions instead.
* Routing: `/` is `pages/index.html` and `/foo/bar.html` is `pages/foo/bar.html`. Clean URLs work too: `/foo/bar` is `pages/foo/bar.html` and `/foo/` is `pages/foo/index.html`. Unknown paths render `pages/404.html`, if present. `triggerRouterError(code)` renders `pages/<code>.html`.
* Links: relative `<a href>` values navigate without a reload, relative to the current page's directory, so write `about.html`, not `../pages/about.html`. `#id` scrolls to that element. Hrefs with a scheme (`https:`, `mailto:`) and `download` links keep native behavior. Programmatic navigation is `history.pushState(null, '', url)`. Pass parameters in the query string (`wf-href="'details.html?id=' + t.id"`) and read them with `new URLSearchParams(location.search)`, usually from the `wf-onattach` of the destination page's root.
* The page root (the `div` right under `body`) already fills the viewport: `body` is a full-height flex column and the root is its `flex-1` child. Don't add `min-h-screen` or `h-screen` to the root; it pins the root to one viewport, and a `sticky` header inside it stops sticking after that.
* The page `<title>` comes from each page's `<head>`. `wf` can't select `<head>` elements even though `wf read-html` shows IDs for them, so set titles with `wf set-page-title "About"` (a blank page title uses the project title, set with `wf set-project-title`). Pages created by `wf create-file` start with `<body style="display: none">`, which the runtime reveals once styles are ready; keep it, along with the generated `<head>` scripts.

---

## 🌍 Scope & Expressions

* Bindings and directives can access any controller state: `state.<controller>.<field>`.
* `wf-map` introduces loop variables usable in mustache bindings, other bindings and event handlers inside it, e.g. `wf-onclick="post('tasks.remove', t.id)"`.
* `post()` should only be used in event handlers, not in reactive bindings.

---

## 🎨 Styling

* Tailwind utility classes are always available.
* Google Fonts can be injected via `gfont-[Font_Name]` classes.
* Use `wf-class` for dynamic class binding.
* In edit mode the visual editor shows `{{...}}` expressions as their source text, which is usually far longer than the value they render (`{{state.facility.me.task.label}}` for "Deliver"). On small elements (badges, chips, labels, buttons, names), cap every element whose text is a mustache expression so the editor layout doesn't stretch: one line gets a `max-w-*` that fits the real value plus `truncate`; prose gets `max-h-*` with `overflow-hidden line-clamp-N`; fixed boxes (initials, counts) get `max-w-full max-h-full truncate`. `overflow-hidden` (which `truncate` includes) lets a flex item shrink below its content, so add `shrink-0` where it must keep its size, and `min-w-0` on a `flex-1` item meant to truncate. Check with real values in preview that no cap cuts them.
* `dark:` follows the OS setting (`prefers-color-scheme`) only. For an in-app dark mode toggle, put a `dark` class on `<html>` from a controller and style with `in-[.dark]:bg-stone-950` and the like, which also reaches dialogs.
* With `nerdfonts` on in `wf.uiconfig.json` (the default), Nerd Font icons are available as `<i class="nf nf-fa-check"></i>`.

### `native:` / `desktop:` / `mobile:` Tailwind variants

Webfoundry registers composable Tailwind v4 variants named `native:`, `desktop:`, and `mobile:`. Prefix any utility with them (and compose with other variants as usual), for example `native:rounded-2xl`, `desktop:text-pink-500`, `mobile:lg:opacity-50`.

Use **`native:`** for styles shared by all Nasty hosts. Use **`desktop:`** / **`mobile:`** only for host-specific overrides so you do not duplicate common native styles.

OS variants **`win:`** (Windows), **`lin:`** (Linux), **`mac:`** (macOS), and **`and:`** narrow a style to one OS, e.g. `lin:rounded-xl`, `and:rounded-none`. The OS is independent of the form factor, so stack them for combinations: `lin:mobile:hidden` (Linux phone), `lin:desktop:flex` (Linux desktop). Android is `and:`, never `lin:`.

**Precedence (same CSS property):** `win:` / `lin:` / `mac:` / `and:` (active OS) beats `desktop:` or `mobile:` (active host), which beats `native:`, which beats bare utilities. Stacked variants (`lin:mobile:…`) beat single ones.

**When they apply**

* **Browser / IDE preview (default):** all three inert. The page looks like a normal web app.
* **Browser with Desktop Preview on:** `native:` and `desktop:` apply; `mobile:` does not.
* **Browser with Mobile Preview on:** `native:` and `mobile:` apply; `desktop:` does not.
* **Browser with an OS selected (Windows / Linux / Android):** `native:`, the selected Desktop or Mobile mode, and that OS's variant apply.
* **Exported Nasty / native bundle:** `native:` is always on. `desktop:` is on for desktop hosts; `mobile:` is on for Android. `win:` / `lin:` / `mac:` / `and:` follow the OS.

Do not rewrite class lists for preview. Authored markup keeps the tokens; the host decides whether they take effect.

**Platform Preview buttons (IDE)**

* A platform selector of icons (**All platforms**, **Windows**, **Linux**, **Android**) at the right of the project title bar, whenever a page is open for editing. It sets which platform the user's own style edits are for: with Linux selected, the canvas shows Linux, the toolbar and the Styles panel add `lin:` to what they set, and other platforms' classes are hidden. It never changes what `wf` commands do, so always write variants yourself.
* The **Desktop Preview** and **Mobile Preview** toggles, to the left of the refresh control on the page toolbar. They appear when the open page's DOM mirror has at least one class token containing `native:`, `desktop:`, `mobile:`, `win:`, `lin:`, `mac:`, or `and:`.
* Behavior: two global IDE preferences. `platformOs` (`web` | `win` | `lin` | `mac` | `android`, the selector, where All is `web`) and `platformPreview` (`off` | `desktop` | `mobile`, the toggles). Web is the plain browser: selecting it turns Desktop/Mobile off. Selecting an OS turns on Desktop (Mobile for Android) if neither is on; turning Desktop/Mobile off returns to Web. Desktop/Mobile with no OS is the generic native preview (no OS). Active modes set `wf-native-preview`, `wf-desktop-preview` or `wf-mobile-preview`, and `wf-<os>-preview` on the live preview iframe’s `<html>`. Attributes are runtime-only and are not saved into project HTML.

**CLI (agents)**

* `wf is-platform-preview` — prints `off`, `desktop`, or `mobile`.
* `wf set-platform-preview off|desktop|mobile` — set the form factor (same preference as the Desktop/Mobile toggles).
* `wf is-platform-os` — prints `web`, `win`, `lin`, `mac`, or `android`.
* `wf set-platform-os web|win|lin|mac|android` — set the OS (same preference as the platform selector).

**Agent workflow for platform looks**

* Before editing or verifying native / Nasty styling, turn a platform preview on: `wf set-platform-preview desktop` (shared `native:` + desktop overrides) or `wf set-platform-preview mobile` (shared `native:` + mobile overrides). Check first with `wf is-platform-preview` if useful.
* After that work, leave the matching preview on when the user is still reviewing it, or `wf set-platform-preview off` when returning to ordinary web layout work. Prefer restoring the prior mode when you flipped it only for a short pass.

Example:

```html
<div class="rounded-none native:rounded-2xl text-white native:text-neutral-100 desktop:text-pink-500 mobile:text-sky-400">
  …
</div>
```

On the web with platform preview off, you get square corners and white text. With Desktop Preview on (or in a desktop Nasty export), corners round and text is pink. With Mobile Preview on (or on Android), corners round and text is sky.

### Kits

Kits are ready-made UI pieces (buttons, cards, dialogs, nav bars, …) in the style of Material (Android), Adwaita (GNOME) and Fluent (Windows), in plain Tailwind. Start from them for a platform look, then edit the result like any other HTML. `wf kits` lists them, `wf kits material/card` prints one, and the `wf create-*` commands insert one with `--kit material/card` in place of `--html`. In the editor: Create → Kits. They're static: add `wf-*` bindings yourself.

### Native export

* Settings → **Export native app** builds a native bundle for the open project.
* New projects start with a `webfoundry/nasty.lock` file, which keeps native export off. Native export is in beta: Nasty covers only part of the web platform, and many browser APIs, CSS features and libraries don't work yet, so the way to find out whether a project runs is to export it and try. Export native app offers to delete the lock after a warning. Don't delete it yourself unless the user asks for native export.
* Targets: **linux-x64** and **android-arm64** (win-x64 later). Android is always listed; export fails clearly if the runtime APK is missing.
* Linux: AppImage with project overlay. Android: APK signed with the project's own key, generated in the browser on the first Android export and kept there, never in project files (Settings → **Advanced Settings** → **Export APK Key** / **Import APK Key** / **Regenerate APK Key**). Phones only accept an update signed with the same key, so tell the user to keep a backup; Play often wants AAB later.
* New projects start with the stock Webfoundry logo in `icons/icon.png` and `icons/icon-256.png`; replace them for your own branding (Android can also use `icons/android/ic_launcher.png`). Without icons, exports use the stock logo.
* Android apps get their own identity: the launcher label is the project title (`wf set-project-title`), the package is `app.webfoundry.<project-name>`, and the launcher icon comes from `icons/`.
* Android dialog shows **orientation** (`auto` | `portrait` | `landscape`) and hides desktop window chrome options.
* **Initial page** (default `index.html`) is the first route under `pages/` when the app opens (e.g. `app.html` for a project whose real UI is not the landing page). It bakes into `nasty-window.json` as `initialPage`.

### Native apps only: `window` and bare globals

These bindings exist **only in exported Nasty / native bundles**. They are not available in the ordinary browser IDE preview. Node ESM has no browser `window` scope; the native adapter injects live imports so the same unqualified names work as in the browser (`state`, `post`, `document`, `window`, …). Prefer bare names; `window.X = …` also updates those live bindings.

**Always injected (shim / WF):** `window`, `document`, `state`, `post`, `d`, `rawctrls`, `showModal`, `selectFile`, `renderComponent`, `renderTemplate`, `wfeval`, `arrayify`, `tap`, `anime`, `triggerRouterError`, `localStorage`, `sessionStorage`, `location`, `history`, `fetch`, `navigator`, `rootPrefix`, `bundleName` (the bundle's file name, e.g. `counter-x86_64.AppImage` or `counter.apk`; also `window.bundleName`; undefined on the web, so test with `typeof bundleName === 'undefined'`), `Node`, `Element`, `HTMLElement`, `Text`, `Comment`, `Document`, `Attr`, `MutationObserver`, `ResizeObserver`, and bare `addEventListener` / `removeEventListener` / `dispatchEvent` / `requestAnimationFrame` / `cancelAnimationFrame` (forwarded to the host window). Bare `scrollTo` is a no-op; bare `alert` throws `Not implemented`.

The host `window` also exposes non-standard Nasty APIs; see **Native apps using Nasty** below.

---

## 📱 Native apps using Nasty

Exported native bundles run on Nasty, not a browser. `window` is a Nasty `Window`: it supports the usual DOM-facing members and adds the non-standard APIs below. **None of these exist in the browser IDE preview.** Guard any use with a feature check (e.g. `'userDataPath' in window`, `typeof window.captureFrame === 'function'`) so pages still work on the web.

Initial values come from the project's Native export settings (baked into `nasty-window.json`). Changing them at runtime from a controller is fine.

### Window chrome and geometry

| API | Type | Notes |
|-----|------|-------|
| `window.title` | `string` (get/set) | Host window title. Prefer `<title>` / `document.title` once the page is attached. |
| `window.width` / `window.height` | `number` or `'Npx'` / `'N%'` (get/set) | Requested size. Numbers are px; `%` is relative to the display. Non-negative only. |
| `window.size()` | `() => { width, height }` | Actual current window size in px (differs from `width`/`height` after user resizes or maximizes). |
| `window.devicePixelRatio()` | `() => number` | **A method, not a property** (unlike the web). Device px per CSS px. |
| `window.resizable` | `'both' \| 'horizontal' \| 'vertical' \| 'none'` (get/set) | Which axes the user may resize. |
| `window.orientation` | `'auto' \| 'portrait' \| 'landscape'` (get/set) | Android screen orientation lock. Not the deprecated web `window.orientation` number. |
| `window.borderless` | `boolean` (get/set) | Removes OS decorations (title bar, frame). Pair with `dragAnywhere` or your own drag area. |
| `window.dragAnywhere` | `boolean \| string` (get/set) | `true`: pressing on any non-interactive spot drags the window. A key name (e.g. `'Alt'`): drag only while holding it. Elements with click listeners, scrollable areas, `contenteditable`, interactive ARIA roles, and fullscreen content never start a drag. |
| `window.maximizable` | `boolean` (get/set) | Enables double-click-to-maximize on drag areas. Defaults to `false`; throws if the body's `max-width`/`max-height` would forbid maximizing. |
| `window.maximized` | `boolean` (get/set) | Read or toggle maximized state. |
| `window.vsync` | `boolean` (get/set) | Present in sync with the display refresh (default `true`). |
| `window.closed` | `boolean` (get) | `true` once the window is closed. |
| `window.close()` | `() => void` | Closes the window and ends the app. |

### App data paths

| API | Type | Notes |
|-----|------|-------|
| `window.appId` | `string \| null` | The app's id. |
| `window.userDataPath` | `string \| null` | Absolute app data directory (`$HOME/.<appId>` by default). Persist app files here with Node `fs`. Nasty itself stores remembered window geometry in `window.json` there. |
| `window.cachePath` | `string \| null` | Absolute cache directory (`<userDataPath>/cache`). Nasty caches downloaded Google Fonts under `fonts/`. |

`localStorage` / `sessionStorage` are in-memory shims in native apps and do not survive restarts; write files under `userDataPath` for real persistence.

### File pickers

Both follow the web File System Access API shape and **reject with an `AbortError` `DOMException` on cancel**.

* `await window.showOpenFilePicker({ multiple?, types?, excludeAcceptAllOption?, startIn?, id? })` → array of `FileSystemFileHandle`. `handle.getFile()` returns a standard `File`.
* `await window.showDirectoryPicker({ mode?, startIn?, id? })` → `FileSystemDirectoryHandle`. Its file-access methods are **not implemented**; use `handle.path` with Node `fs` (or a watcher such as chokidar) instead.
* Nasty extension: every handle has **`handle.path`**, the absolute filesystem path. `startIn` accepts a handle or a path string; `id` remembers the last folder per id.
* `queryPermission()` / `requestPermission()` always resolve `'granted'`.

### Audio output

* `window.audioOutputs` → `[{ id, name, description, isDefault, sampleRate, … }]` (refreshed at most once per second).
* `window.audioOutput` (get/set) → current output device `id`; set to an `id` from `audioOutputs`, or `null` for the system default. Throws `RangeError` for an unknown id. Playing `<video>` audio moves to the new device.

### Frame capture

* `await window.captureFrame(path?, { element?, rect? })` captures the next presented frame. With a `path`, writes a PNG there; with `null`, copies the image to the system clipboard. `element` limits it to that element's on-screen box; `rect` (`{ x, y, width, height }` in CSS px) to any region.
* `await window.copyFrame({ element?, rect? })` is shorthand for `captureFrame(null, …)`.
* Both reject with `AbortError` if the window closes first.

### Animations

* `window.registerKeyframes(name, [{ offset, class }, …])` registers keyframes for Tailwind `animate-[name_duration_…]` classes, with each frame given as Tailwind classes. Register before creating elements that use `name`.

### Window events

`window.addEventListener` receives host events besides the usual DOM ones:

* `close`: the window is closing (user or `close()`). Flush state to disk here.
* `resize`: the window size changed; read `window.size()`.
* `maximize`: maximized state changed; read `window.maximized`.

### Do not call

* `window.drainEvents()`: Nasty already polls and routes native events; draining them yourself loses clicks and scrolling.
* Frame presentation APIs (`present`, `presentDocument`, `presentWithImages`, `presentOrdered`, `presentTransformed`): Nasty presents the attached document itself.
* `window.document = …`: the Webfoundry boot attaches the page document; build UI with standard DOM + Tailwind / `native:` / `desktop:` / `mobile:` classes.

---

## ⚡ Cross-Controller Usage

* It is valid to reference any controller’s state or call any action from anywhere.
* Example:

  ```html
  <div wf-if="state.user.loggedIn">Welcome {{state.user.name}}</div>
  <button wf-onclick="post('settings.toggleTheme')">Switch Theme</button>
  ```

---

## 💾 Persistence

* State is **not persisted automatically**.
* Persistence must be implemented explicitly in controllers or imported modules.

---

## 🧭 Best Practices

* **Mutate state directly** when only UI updates are needed, followed by `d.update()` if it isn't inside an action.
* **Use actions** when updates have side effects or should be explicit.
* Avoid manual DOM manipulation; rely on bindings/directives.
* Do not perform cleanups/optimizations unless explicitly required.

---

## 🛠️ wf CLI Reference

The `wf` command talks to the local Companion server, which forwards to the Webfoundry tab that has the project open. Commands fall into three groups; follow the noted syntax exactly. `wf help` lists them.

### Structure & Scaffolding

* `wf select-file <relative/path>` – switch the IDE to a file, moving the user's view. Only for bringing the user's attention to something, or when explicitly asked to; read and edit with `--page` otherwise.
* `wf create-file <relative/path>` – scaffold new files via Webfoundry templates (single positional path only). `.html` gets the page skeleton and `controllers/*.js` a controller class; anything else starts empty. The active page doesn't change: read and edit the new page with `--page`, or pass `--select` to also open it (same rule as `wf select-file`). If the file exists, the IDE asks the user whether to overwrite, so check first.
* `wf read-html --page pages/x.html` – print a page's snapshot (includes `data-htmlsnap` IDs). Without `--page`, it reads the page open in the IDE.
* `wf change-selection <id ...>` – select elements by data-htmlsnap ID (IDs only); use `wf toggle-selection` to restore the previous selection.
* `wf copy-selected` – copy the current selection.
* `wf paste-first-child|paste-last-child|paste-next-sibling|paste-prev-sibling --target <ids> [--count 1]` – paste relative to the target.
* `wf create-first-child|create-last-child|create-next-sibling|create-prev-sibling --target <ids> [--tag div | --html 'markup' | --kit material/card] [--count 1]` – insert new nodes (use the --html option for non-layout nodes to speed things up)
* `wf wrap [--tag div]` / `wf unwrap` / `wf delete-selected` – restructure or clear nodes.
* `wf change-html|change-inner-html --target <ids> --html '<markup>'` – replace outer/inner markup of the target.

### Styling & Attributes

* `wf change-element-tag --tag span`
* `wf change-element-id --id hero_title`
* `wf add-css-classes class...`
* `wf remove-css-classes class...`
* `wf replace-css-classes --old "old classes" --new "new classes"` (for a regex: `--old 'wfregexp:/^bg-/'`). Every target must have all the `--old` classes (with a regex, at least one match), or nothing changes and the error names what's missing. `--new ""` just removes.
* `wf replace-text "New copy"`
* `wf set-placeholder "Placeholder text"`
* `wf set-href https://example.com`
* `wf set-src path/to/logo.svg [--expr state.app.logo]` – a static audio or video path also changes the element's tag to match.
* `wf set-input-value value --expr state.form.name` – `<input>` elements only; bind a `<textarea>` with `wf change-html`.
* `wf change-form-method --method post`
* `wf toggle-hidden`
* `wf is-platform-preview` – print `off` / `desktop` / `mobile` for IDE platform preview
* `wf set-platform-preview off|desktop|mobile` – set platform preview form factor (enable before working on `native:` / `desktop:` / `mobile:` looks; either on-mode also activates `native:`; restore or leave on based on context afterward)
* `wf is-platform-os` / `wf set-platform-os web|win|lin|mac|android` – read/set the previewed OS for `win:` / `lin:` / `mac:` / `and:` looks
* `wf is-page-preview` – print the open page's mode: `preview` (the page runs live, as users see it) or `edit` (visual editor)
* `wf set-page-preview preview|edit|toggle` – switch the open page between preview and edit modes (same as the editor's Preview button)
* `wf get-project-title` / `wf set-project-title "My App"` – read/set the project title (same as Project Title in Settings; stored in `index.html`)
* `wf get-page-title [--page pages/x.html]` / `wf set-page-title "About" [--page pages/x.html]` – read/set a page's title (same as Page Title in Settings). `""` clears it, and the page then uses the project title. Not available in preview mode. Setting titles isn't available to collab peers.

### Logic & Events

* `wf set-if-expr "state.app.ready"`
* `wf set-map-expr "item of state.app.items"`
* `wf set-disabled "!form.valid"`
* `wf set-event-handlers "click=post('app.save')"` – replaces all handlers on the selection.
* `wf add-event-handlers "click=post('app.save')"` – adds or overwrites only the named events.
* `wf rm-event-handlers click change`

Use bare event names (`click`, not `onclick`). Quote the pairs, because parentheses are shell syntax.

### Instances, Projects & Cursors

* `wf instances` – list connected Webfoundry instances: id, `local` or `collab`, open project, origin.
* `wf projects` – list the projects visible on each instance, with their storage (`cfs` is on disk, `local` is browser storage) and which one is open.
* `wf open-project <name>` / `wf create-project <name>` – open or create a project. Work on it from its folder under the workspace.
* `wf open [--url <url>]` – open a new Webfoundry instance in the default browser and print its id.
* `wf close-instance [--force]` – close an instance you opened yourself (`wf open`) once you're done with it, and wait until it disconnects. Browsers often refuse to let a page close a tab it didn't open; the tab then goes blank (disconnected) for the user to close. Never close instances the user opened. Same busy rule and `--force` as below.
* `wf reload-instance [--force]` – reload an instance's tab, e.g. after changing Webfoundry's own code, and wait until it reconnects with the same id and the same project and file reopened. Prefer it over `wf open` when an instance just needs fresh code. It refuses while the instance is busy loading or saving; `--force` reloads anyway.
* `wf list-editors` – list open visual editors: path, flags (`active`, `shadow`, `loading`, `preview`), cursors.
* `wf deploy-info` – whether a Netlify API key is stored in the IDE and which Netlify site the project deploys to.
* `wf deploy [--new <name> | --site <name|domain|id>] [--preview]` – deploy the project to Netlify and print its URL. The first deploy needs `--new` (creates `<name>.netlify.app`) or `--site` (an existing site); later deploys reuse that site. `--preview` makes a draft deploy with its own URL and leaves the live site alone. It uses the API key the user stored in the IDE, which you never see: if none is stored, ask the user to deploy once from the editor's Deploy button. Deploy only when the user asks, and prefer `--preview` unless they asked to publish. It can take a few minutes. Collab peers can't deploy.

These flags work on any subcommand:

* `--page <path>` – run an HTML read/edit command on that page without switching to it. The page loads in the background if needed, and needs no `wf select-file`. Selections and undo are per page, and `data-htmlsnap` IDs are only valid for the page they came from. Pass the same `--page` on every command in a sequence.
* `--target <ids>` – **required on every HTML edit command** (create, paste, wrap, unwrap, delete, tag, ID, text, attribute, class, expression, and event handler commands). Comma-separated `data-htmlsnap` IDs from `wf read-html`. The IDs also become your cursor's selection. `wf copy-selected` accepts it too.
* `--cur <id>` – which designer cursor to use. The default is `WF_CURSOR`, else one derived from the agent's session id, else `master`. Each agent has its own cursor, in its own color, so `--cur master` is how you act on what the user has selected. An agent's cursor fades out after 5 seconds without a command that uses it, and is removed after 1 minute, which drops its selection.
* `--instance <id>` (or `WF_INSTANCE`) – the instance to talk to; a unique prefix of its id is enough.
* `--project <name>` – the project to act on instead of the one containing the working directory. It only picks among instances that already have that project open.

Each command reaches exactly one instance. With several matches it fails with `More than one Webfoundry instance matches` and lists them; pick one with `--instance`. Subagents usually share their parent's session id and so its cursor: give each subagent its own `WF_CURSOR` when several edit at once. `--page` isn't available from collab peers yet.

Flag aliases: `--ids` (change-selection), `--classes` (add/remove-css-classes), `--text` (replace-text), `--url` (set-href), `--expr` (expression commands), `--handler` (repeatable, set/add-event-handlers), `--event` (repeatable, rm-event-handlers). Add `-v` after the subcommand for a full stack trace on failure.

### Testing a page

`wf set-page-preview preview` runs the page live in the IDE, but `wf` can't click or type in it. To test interactions, serve the project folder as static files with every unknown path falling back to `/index.html` (that's what `_redirects` declares; e.g. `npx serve -s .`, which redirects `/x.html` to `/x`, and both work) and drive it with a headless browser such as Playwright. Pages render from `webfoundry/templates.json`, which the IDE regenerates a moment after an edit, so wait a second or two after your last `wf` command. There's no IDE-side console access from `wf`. To check native looks in that browser, set on `<html>` the attributes Platform Preview uses, before the page renders (e.g. Playwright's `addInitScript`): `wf-native-preview`, plus `wf-desktop-preview` or `wf-mobile-preview`, plus `wf-lin-preview`, `wf-win-preview` or `wf-android-preview` for an OS.

### Editing HTML without Webfoundry

When no Webfoundry tab has the project open (`wf instances` doesn't list it), the DOM commands can't reach it, and you may edit `.html` files directly. Pages render from `webfoundry/templates.json`, so after editing HTML (or adding or removing `.html` / `.js` files), run:

* `wf reflect` – regenerates `webfoundry/templates.json` and `webfoundry/scripts.json` from the files on disk. It needs no IDE or Companion. It also checks every file under `pages/` and `components/` and exits non-zero listing what to fix.

Keep the structure `wf create-file` scaffolds, which is what `wf reflect` checks:

* `<head>` holds only `<meta>`, `<title>` and the generated runtime loader `<script>`; nothing else (no `<link>`, `<style>` or other scripts; styling is Tailwind classes, logic goes in controllers).
* Nothing sits outside `<head>` and `<body>`, and nothing outside `<html>`.
* In pages, `<body>` keeps `class="flex flex-col [&>div:first-child]:flex-1 …"` and `style="display: none"`, and its only element is the root `div`, which holds all content and doesn't set `h-screen` / `min-h-screen`.

### Usage Notes & Validation Rules

* Run `wf` commands from inside the Webfoundry project root (the folder that contains `wf.config.js`).
* `wf create-file` requires exactly one positional path; all other arguments must be explicit flags (`--select` is the only one it takes).
* `wf read-html` takes only global flags such as `--page`. If it fails with `Designer closed`, pass `--page`.
* `wf change-selection` accepts only data-htmlsnap IDs—do **not** supply file paths or flags such as `--file`.
* HTML edit commands (create, paste, wrap, attribute changes, etc.) act on the elements named by `--target`, even if you changed the selection beforehand. Get IDs from `wf read-html --page pages/x.html`, then run e.g. `wf add-css-classes --page pages/x.html --target <id> --classes flex`.
* `wf change-inner-html` needs exactly one target element. Commands limited to one element type (`set-input-value`, `set-placeholder`, `change-form-method`) silently do nothing on other elements, so check the result with `wf read-html`.
* A flag's value can't begin with `--`; it would be read as another flag.
* Event handler commands expect `event=expression` pairs (e.g. `wf add-event-handlers "click=post('app.handleClick')"`).
* When a command reports missing IDs, refresh your snapshot with `wf read-html` before retrying. IDs don't survive `wf select-file`, `wf change-html`, `wf change-inner-html` (for anything inside the replaced markup) or a preview switch.
* Page preview is distinct from platform preview: page preview runs the page live (bindings, controllers, event handlers), while platform preview only changes which `native:` / `desktop:` / `mobile:` utilities apply. Use `wf set-page-preview preview` to check runtime behavior, then `wf set-page-preview edit` to go back to the visual editor; restore whichever mode the user had when you're done. Switching modes reloads the page, so `data-htmlsnap` IDs change: run `wf read-html` again before selecting elements.
* Chain multiple `wf` commands using && when the commands are closely related, speeding things up and making changes look more atomic.
* The project is identified by the name of the folder containing `wf.config.js`, which must match the project open in the IDE.
* Environment: `WF_ENDPOINT` overrides the Companion URL (default `ws://localhost:8845`). `WF_CLIENT_KEY` overrides the key from `~/.webfoundry/config.env`.
* `wf set-platform-preview off` also returns the previewed OS to `web`.
* Common errors:
  * `wf.config.js not found`: run from inside the project.
  * `WF_CLIENT_KEY not found`: start the Companion once, or set the variable.
  * `Connection timed out.`: the Companion isn't reachable.
  * `No response from the Companion.`: it accepted the command but never answered; retry, and check that the Companion is still running.
  * `Webfoundry project not connected: <name>`: open that project in the IDE with Companion enabled.
  * `Timed out waiting for Webfoundry response`: the IDE took over 10s, often because a dialog is waiting for the user. `wf set-src` and `wf set-input-value` open one when given neither a value nor `--expr`.
  * `Designer closed`: pass `--page pages/x.html`.
  * `This command requires --target`: pass the element IDs from `wf read-html`.
  * `No elements selected.`: pass `--target` (only `wf copy-selected` and `wf toggle-selection` can still hit this).
  * `Can't edit in preview mode.`: run `wf set-page-preview edit`.
* While the project is open in Webfoundry, *NEVER* use text-based HTML edits (`echo` with redirect, `python` read/writes, `apply_patch`, etc.); always rely on the `wf` subcommands. Without an open tab, edit directly and run `wf reflect`.

---

## 📌 Quick Reference

* **Access state**: `state.<controller>.<field>`
* **Call action**: `post('<controller>.<action>', ...args)`
* **Text binding**: `{{expr}}`
* **Two-way binding**: `<input wf-value="...">`
* **Conditionals**: `wf-if="expr"`
* **Lists**: `wf-map="x of expr"`
* **Events**: `wf-on<event>="expr"`
* **Lifecycle hooks**: `wf-onattach`, `wf-ondetach`
* **Pages**: live in `pages/`, nested folders included; create them with `wf create-file` so `<head>` has the script that loads the runtime (`webfoundry/ifdesigner.js`, `webfoundry/head.js`) from the project root

---

## Sprites and transparent PNGs

`remove_background` and `run_js` below are tools of Webfoundry's built-in agent panel. External CLI agents don't have them.

A sprite, a prop, or a UI frame that sits on top of another picture is a cutout. The source picture is the figure or the ornament on one flat backdrop color: no floor, no cast shadow, no furniture, no extra background. A chair painted into the sprite cannot sit in the room. Poses of one character share a baseline. The plate or the room is a separate image and stays opaque. The subject may contain green. That green is not the backdrop.

Put that source file in the project, then call `remove_background`. `input` is the source path. `output` must end in `.png`. `color` is the exact backdrop color as `#rrggbb`, read off the backdrop, not off the costume. The tool removes pixels by distance to that color and feathers the edge. A lime shirt stays when the backdrop is a different green. It writes a transparent PNG.

Use `remove_background` only when the background is a flat key color that should disappear. Leave plates, photos, and pictures whose background is part of the art alone.

In page HTML, an image `src` is `../media/...` (one more `../` per folder under `pages/`). Mounting the page strips one leading `../` from `src` and from every CSS `url(...)` in inline `style` attributes, including `background-image` and `border-image-source`. This is the same one prefix, once:

```html
style="border-image-source: url('../media/ui/dialog-frame.png')"
```

`run_js` runs in the open page iframe. The visual editor has to be open or it throws, and it times out after 20 seconds. `args` is a map of parameter names to values, and `body` is the function body. `run_js({ args: { x: 1, y: 2 }, body: 'return x + y' })` is `await new AsyncFunction('x', 'y', 'return x + y')(1, 2)`. Return the value you want back. `document` is the page.

---

## 🧰 Editing this repository's own HTML

This section applies only when working on the Webfoundry repository itself. To change a repo `.html` file, open a new Webfoundry instance and edit through `wf`, never with text tools and never through the user's open tab. The exception is the root `index.html`: it's the app shell, not a page, so `wf` can't edit it. Edit it directly.

1. Back up the page, and save `git status --short`.
2. Open a new instance with `xdg-open http://localhost:8846/editor.html` or `xdg-open https://www.webfoundry.app/editor.html`. Run `wf instances` before and after to find the new instance's ID. If an instance you opened earlier is still connected, `wf reload-instance --instance <id>` gives it fresh code instead.
3. From the repo root, run `wf open-project webfoundry --instance <id>`, then `wf select-file pages/x.html --instance <id>`, and repeat `wf read-html --instance <id>` until the snapshot is there. Edit with the DOM commands and `--target`, using your own `--cur` and the same `--instance`.
4. Wait a few seconds for the save, then diff the page against the backup. Only the intended markup should differ; otherwise restore the backup. Leave `webfoundry/scripts.json` and `webfoundry/templates.json` as Webfoundry regenerates them: pages are served from `templates.json`. After restoring a page or otherwise editing HTML outside `wf`, run `wf reflect`.

---

## 🐞 Issue tracking (`other/issues.js`)

This section applies only when working on the Webfoundry repository itself. If `other/issues.js` doesn't exist, ignore it.

Issues are front-matter + Markdown files at `issues/<id>.md` in the repository root, wherever the tool is run from. Front-matter fields are `id`, `brief`, `state`, `tags`, and `created`. States are `todo` (the initial state), `wip`, `done`, and `wont-do`.

```sh
other/issues.js add <id> "<brief description>" --bare [--tag <tag>]...
other/issues.js mark <id> <todo|wip|done|wont-do>
other/issues.js comment <id> --author "<name>" --brief "<comment>"
other/issues.js read <id>
other/issues.js list
other/issues.js rm <id>
other/issues.js edit <id>
```

* Agents have no interactive `$EDITOR`, so always pass `--bare` to `add` and `--brief` to `comment`, and don't use `edit`. Without them, the command launches `$EDITOR`, or fails if it isn't set.
* To add a longer description after `add --bare`, edit `issues/<id>.md` directly and leave the front-matter intact.
* IDs may contain letters, digits, `_`, `.`, and `-`, and can't start with `.` or `-`.
* `--author` is mandatory on `comment`. Use your own name, not the user's.
* Always pass the state to `mark`: when omitted, it resets the issue to `todo`.
* `list` prints one `state | id | brief` line per open issue. Open means `todo` or `wip`, so `done` and `wont-do` issues are not listed.
* Every command except `list` prints the resulting issue file to stdout. `rm` prints it one last time, then deletes it.
* `rm` is irrevocable, so only use it when the user asks for it. To close an issue, prefer `mark <id> done` or `mark <id> wont-do`.

---

## 📁 Tsukuru: the editor, its projects and files

`pages/index.html` is the landing page, `pages/title.html` asks for the license key (`helpers/license.js`; any text will do until `helpers/license_config.js` says where the service in `api/` is, see `api/README.md`), and `pages/editor.html` is the editor. `controllers/editor.js` is only its frame: projects and files on the left, and on the right whatever opens the file that's picked.

* **Projects** are in IndexedDB (`helpers/projects.js`), each with files and folders that the user organizes. Paths are such as `rooms/chapel.yaml`. Read and write only through that module, so that every open page hears of it (`hearFiles`).
* The page of the editor opens no project by itself: only the one in its address, or one that the user picks. No project is made by itself either.
* **Create** (`create` and `make` in `controllers/editor.js`, `file.create` on the bridge) is the one dialog for new files and folders. `helpers/new_file.js` has what new rooms, models and zones start with.
* `media/` always exists too, with files of any kind: textures, pictures, sounds, music.
* **Songs made in Sin** are `.sin.json` files, only in `media/sound/` and its folders (`problemWith` in `helpers/projects.js` refuses them elsewhere), and open in Sin's own site in an iframe (`helpers/sin.js`), never in a copy of it. "Sin song" in the Create dialog makes one. They're the exception to "data is YAML".
  * Sin tells of every change, and the editor writes the file. Its Render button puts OGGs beside the song: `night.ogg` for `night.sin.json`, and `night_verse_a.ogg` for its section "Verse A". Rendering again replaces them.
  * The messages are in Sin's README ("Inside another app"). If they change there, change `VERSION` in both.
  * To try changes to Sin that aren't on its site yet, open the editor with `?sinPort=8780`.
* `rooms/`, `models/` and `zones/` always exist and only take `.yaml` files, which open in the room builder, the model editor and the zone editor. Elsewhere, the ending decides: pictures, sounds and videos in the media viewer, text in CodeMirror (`helpers/text_editor.js`), anything else as bytes. Files of the first kind also open as text or bytes, with the switch above them.
* **File and folder names are snake_case**, controllers and components too (`controllers/room_builder.js` is `state.roomBuilder`), and so are the names that `slug` in `helpers/projects.js` gives new files. Only names that something else expects stay as they are: `AGENTS.md`, `README.md`, `LICENSE`, `icons/`, `vendor/`, `webfoundry/`. Library models and zones had hyphens once, and no folders, and older projects still say those names: `nowAt` in `helpers/models.js` finds them by the last part, so that has to be unique among all models.
* **Models are in folders by theme**, in `library/models/` as in projects (`models/forest_maze/pine.yaml`), with the same names as the asset page's sections. A model's id is its path without `models/` and `.yaml`, so check ids with `isModelName`, never with a pattern of your own.
* **Data is YAML**, never JSON (`helpers/yaml.js`: `load`, `dump`). `wf.uiconfig.json` and `webfoundry/*.json` belong to Webfoundry and stay.
* The editors have no lists of what there is: with nothing open, they only show how to make something new. The file tree is the list. It closes when a file opens (`_show` in `controllers/editor.js`), and the buttons on the left bring it back. Its last folder, "Library", has what comes with Tsukuru, and changing any of that puts a copy in the project.
* A room's images are in `media/rooms/<room>/`, models' paintings in `media/models/`. What comes with Tsukuru, whatever project is open, is in the folder `library/` (`helpers/library.js`).
* **The Asset Library page**, `pages/assets.html` (`controllers/assets.js`), is public, needs no license, and shows what's in `downloads/`: a ZIP per asset, in a folder per section, with its project files, which the page both shows and offers, and `assets.yaml`, the list.
  * `node bin/assets.mjs` makes all of that from the project that's open in the editor (over the bridge) and from `library/`. Run it after changing any asset, with the project "Asset Library" open. Never edit `downloads/` by hand. `bin/assets.yaml` has the sections: maps bring their models along, `without` has models that make no sense alone, such as the limbs of sprites (`sprites/parts/*`), a model's ZIP has the sounds of its footsteps and effects, and what no section has is left out, which it says.
  * A maze gets a card for each kind of room (`onlyOne`), none for all of it, each a ZIP with only that room in a maze of its own. Rooms without models, painted from one side, are `fixed`: their cards can't be turned, only zoomed and then moved (`isFixed` finds them).
  * Songs need their OGG (Render in Sin), or they're left out, which it says.
  * **Sprites** are listed one by one in `bin/assets.yaml`, so that a new one is only public once it's there. Their ZIPs only have what they wear, and rooms' ZIPs leave out sprites that are models.
  * Models with several animations have a dropdown on their card (`assets.animate`). Only the poses of the one that shows are made (`onlyIn` in `helpers/asset_view.js`), since all of them take long. Once one is picked, or the card is clicked, its footsteps sound, from the ZIP (`_tread`), and if several walk, only those of the last one.
  * `gallery: 1` in an animation has it play first on its card ("Plays first in the asset library" under Animations, `animation.set {"animation": "Walking", "first": true}`). Without it, that's the first one, which is Standing for all sprites. Pack again after changing it.
  * All cards share one hidden canvas for models, one for rooms and one for zones (`helpers/asset_view.js`), and copy their picture from it, because browsers allow few WebGL views. On phones, that copy is made pixel by pixel (`sure` in `Stage`), because `drawImage` there can show the next card's picture. ZIPs load when a card comes near the viewport, and only the last few out of reach stay in memory. Songs go through `RoomMusic`, as in games (`helpers/asset_sound.js`).
  * Everything on it is public and under CC BY-SA 4.0, so nothing private or by others may get in there.
* **There's one page, `pages/editor.html`**, and all but its windows is in it: a title bar, the open file's toolbar, a row of panels, and a status bar. Rooms, zones and models have controllers of their own, whose toolbar, canvas and side panels show while one is open. Windows (Create, questions) are components, shown with `_window` in `controllers/editor.js`.
  * Panels have a fixed width (`w-96 shrink-0`), and so have the toolbars' items. If they don't fit, as in edit mode, the row or the toolbar scrolls sideways. Never squeeze or wrap them. Menus in a toolbar are `fixed` with `[position-anchor:...]`, or it would cut them off.
  * `helpers/pane.js` is between the page and those controllers: `listenToShell` says that one is there, `goTo` and `openFile` go to another file, `sayOpen` says what's open, and `isFront` whether keys are for it. Never set `location` for that. They all stay loaded, so whatever they keep has to follow a change of project (`forgetModels`), and listeners for models need `own: true` in `hearFiles`.
  * On the bridge, the newest part that's open in a page answers (`startBridge`): a room's operations are only there while it's open, not while one of its models is. `room.back` goes back to it. Its undo steps end when it's left.
* On the bridge, the page that shows answers: `projects.list`, `project.create`, `files.list`, `file.open`, `file.read`, `file.write`, `file.move`, ... are there in every editor (`helpers/files_harness.js`), beside its own operations. Use `file.move` to rename, so that what uses a model follows.
* Browsers don't redraw pages in background tabs or hidden frames, so `helpers/bridge.js` does it while an operation runs. Operations there are slower.
* **Phones and tablets** only get the landing page: `turnAway` in `helpers/device.js` sends them there from the title screen, and from every page that calls `guard` (`helpers/license.js`). New editors' pages have to call it too.
* **Look:** dark blue as in Webfoundry: `#060a0f` behind everything, `#091017` for panels, `#0071b2` for what's on or the main button and `#008ad9` under the mouse. Icons are always white, and what's active only has another background.
* **The hex editor** (`controllers/hex_editor.js`, `helpers/hex_harness.js`) shows a file's bytes beside their meaning, by a format in `formats/*.format.yaml`. `helpers/binary.js` describes formats, which are much like Kaitai Struct's, but also write: `is` calculates a field from others (`crc32(kind, body)`, `len(items)`), so sizes, offsets and checksums follow when something changes. Formats can be made from selected bytes ("Make field"), in a form, or as text. "New file" makes one with a format's starting values.
* **Recordings for the landing page** are in `media/landing/`, each as `.webm`, `.mp4` and `.jpg`. They repeat without a seam: `view.picture` and `view.walkPicture` take `loop`, in seconds, and everything that moves makes whole rounds in that time (`setLoop`, `wave`, `rounds`, `again` in `helpers/ambience.js`). New motion has to use these too. For someone walking, `view.picture` takes `poses`, `camera`, `w` and `h`, and `view.walkPicture` takes `spot`: they're for that one picture, and change neither the room nor the view. Plan the way as a closed one, turn the camera at its corners, and leave room above the highest thing. Check that the frame after the last one is exactly the first.

---

## 🧱 Tsukuru: room builder bridge

An outside program can do everything a user can in the editor while a room is open. Operations live in `helpers/room_harness.js`: when you add a user feature, add its operation there too, and the other way around: whatever an operation does, the user must be able to do by hand on the page.

* `node bin/bridge.mjs` starts the bridge (`127.0.0.1:8830`, local only, no dependencies). The page looks for it every few seconds from `localhost` and Webfoundry's preview, never from a deployed site. Never let the bridge accept the Origin `null` or websites: see `trusted` in `bin/bridge.mjs`.
* **Several pages can be open on one bridge**, each an instance with a UUID, which it keeps when it's reloaded. `node bin/tsukuru.mjs instances` lists them, with the `project` and `file` that each has open, if any, and when the user last `touched` it.
  * With several, a command has to say which with `--instance <id>` or `TSUKURU_INSTANCE` (the start of the id is enough), or it's refused, with the list. It's never guessed. Work out which one the user means from the project, the file and `touched`, ask if it isn't clear, and then name it in every command.
  * Over HTTP: `GET /instances`, `"instance"` beside `"op"` in `/rpc`, and `/events?instance=`. Answers and events say which `instance` they're from.
  * In code, a page says what it has open with `describe`, and `tellAbout` after that changes (`helpers/bridge.js`). `tests/bridge.test.mjs` tests all of this without a browser.
* `node bin/tsukuru.mjs ops` lists the operations. `node bin/tsukuru.mjs tiles.fill '{"x":0,"y":224,"w":416,"h":32,"color":"yellow-500"}'` runs one; `-` reads the args from stdin. Images go in with `image.add --file house.png`, and files come out with `--out`, e.g. `export.cutout --out house.png`.
* Everything in a room is in whole pixels, anywhere: a rectangle is just `x`, `y`, `w`, `h`, and moving it changes those. Tiles are only what the page snaps to while drawing (Shift does the opposite, `tool.snap` switches it), and what `"tiles": true` counts in. A room's tile size is chosen in `room.create` (`tile`, 32 px if not given, from 8 to 128) and never changes. `helpers/room_format.js` has the sizes and reads rooms from version 1, which were in tiles with fractions: never write 32 for a tile, use the room's `tile`, `sizeOf(room)` and `upgradeRoom`.
* **Isometric rooms** (`"view": "isometric"` in `room.create`, fixed from then on) are the same flat floor in px, and only its picture differs (`helpers/view.js`): turned 45° and half as high, so a tile is a diamond twice as wide as it's high, with x going down to the right and y down to the left.
  * On the floor: rectangles, characters, triggers, what's solid, and distances. On the picture: images, effects, the camera. `spot.get` converts, `s.spot(x, y)` does in scripts, and in code `viewOf(room)` has `to`, `from`, `step` (where a direction on the screen goes on the floor) and `iso`. Never add to `y` to go down on the screen.
  * A rectangle with `tall` stands up as a box, that many px high (`tiles.fill`, `select.raise`). Exported PNGs show them as shaded boxes, so the color map tells the painter how high walls are. `headroom` is the space over the floor's far corner: make it higher than what's tall there.
  * Tall rectangles without states are ground: characters walk on top of them. `rises` makes one a ramp, from `low` px (0 if not given) up to `tall`, toward `x+` (down to the right on the picture), `x-`, `y+` (down to the left) or `y-`. Feet step up or down 12 px at once (`CLIMB` in `helpers/collision.js`), so stairs are low boxes in a row, and anything higher is a ledge that blocks both ways. Solid colors still block everywhere. The highest one counts where layers overlap, except at bridges.
  * **Bridges:** `under` makes a tall rectangle open from the ground up to that many px, so that characters walk over it and below it (`tiles.fill`, `select.raise`, "Under" on the page). `under` has to be less than `tall`, or than a ramp's `low`. A character fits if it's at least 46/56 of their height (89 px for one of 108). So a deck for them needs `tall` of about 100, and long ramps or stairs up to it.
    * Put a bridge on a layer above what it crosses. What's solid below it doesn't block those on top, and the other way around. What stands on it, such as rails, is a box that's higher than the deck, on a layer above the deck's (`tall` counts from the floor). Without rails, the deck's edge is a ledge, which blocks anyway.
    * Where there's a bridge, places have several heights. Without saying which, everything means the top: `up: 0` is the ground below, in `sprite.add`, `sprite.set`, `spot.get`, `s.add` and `s.change`, and as a third number in `s.spot(x, y, 0)`, `s.go(room, { at: [x, y, 0] })` and `mapkit.py`'s `x,y,0`. Characters keep track of theirs in `up` while they walk.
    * Scripts only run for a hero who's at the same level: flat trigger rectangles are for those on the ground, and ones with the deck's `tall` for those on it.
    * In code, a place's height is never `ground(x, y)` alone for a character: use their `up` (`standAt` in `helpers/collision.js`, `groundOf` and `storeysOf` in `helpers/view.js`).
    * Painted bridges need what's under them in the painting too, as far as it's seen through the opening. The deck is drawn again over whoever is below, by its box, so its painted edges have to be where the box's are.
    * Floors can be stacked, as bridges over bridges (120 px apart suits someone of 92 px, with 5-tile ramps of 24 px a tile and a hole over each ramp but its first tile). The upper ones hide the lower ones, so while a character is selected in the room builder, the boxes over them that hide them don't show (`cutOf` in `helpers/view.js`). They fade, and so does everything on them.
    * **Painting a building takes a picture per floor.** Each has the whole room's size, with only that floor on it: its slab and what stands on that. Export the maps with only that floor's layers visible, and with lines (`export.png {"lines": true}`, or "Lines" beside Export PNG). Paint the ground first, and give each finished floor to the next as a style reference, besides the samples. Add them ground first, then say from how high up each one is (`image.floor`, or the sliders button of an image): the slab's `under`. They only show on boxes that begin that high or more, cut along them, so their black background needs no clearing; the ground's does. All images of floors go above the ground's on the list. The game does the same around the hero.
    * Objects for a painted building are best painted loose, on sheets with their boxes on flat magenta (`06_reactor_tower_things_1.txt` in `maps/tactics/` is an example), then scaled into place. Give each upper floor a second picture with only its objects, ramps and pillars, transparent around them, that starts a little above the slab's `under`: then nobody disappears behind patches of floor in their gaps. What hangs high up, such as a crane's arm and cable, gets one more, so that it can fade alone. Objects have to be lower than the next floor's top.
    * To move a character to another floor at the same spot: Page Up and Down, or `up` in `sprite.set`.
    * Draw a floor as a few big rectangles, not one per tile: sorting takes time by the square of their number.
  * A box on another one's area stands on top of it, and its `tall` still counts from the floor: a 32 px crate on a 32 px deck has `tall` 64. Flat rectangles (without `tall`) stay on the floor, under the deck.
  * Over tall ground, the painting is drawn once more in front of whoever is behind it, so walls and platforms need no states or cutouts to hide people. It's cut along the boxes, so painted edges have to be where theirs are. Being nearer isn't enough: only ground that rises over their feet on the picture covers people (`rise` in `helpers/view.js`). Things that don't fill their box, such as trees, do: give them states, or a patch of floor hides people too.
  * Places on the picture count the ground's height: `spot.get`, `s.spot` and `mapkit.py spot`. `s.height(x, y)` gives the height alone.
  * Character sheets for these rooms are named `..._iso` and have the usual grid, but their rows face the corners: down-left (`down`), down-right (`right`), up-right (`up`), up-left (`left`). Those characters walk along the tiles (`stepOf` in `helpers/characters.js`), while others go straight on the screen. To have one painted, attach only a front and a back figure, not a whole sheet (its angles get copied), and ask for three-quarter views in every row, on flat green. Check that columns 2 and 4 don't put the same foot forward.
  * `footroom` is space under the floor's near corner. Painters like to give such a map thick sides, which puts its floor higher in the picture than the room's. Then don't stretch it: put the painting on a higher transparent canvas, moved down until its floor lies on the room's, with `footroom` for the sides. Judge by the floor's surface, not by the slab's lower edge.
  * The floor is the whole canvas, with nothing around it. `radius` rounds its corners (`room.corners`), also in exports, and nobody can walk on what's cut off. Paintings should be transparent around it.
  * A state shows its image over the rectangle's whole box, not only its floor. So draw the rectangle around where the thing stands, wide enough for a crown, and set `tall` to its height. `solid` is the side of a square in its middle that blocks characters, and that decides who's in front.
  * Who's in front can't be one number each, as with a long wall that someone stands beside. `arrange` compares everything in pairs. Cut an L-shaped wall into straight rectangles.
  * Prompts for paintings say that it's a 2:1 isometric (dimetric) view, without perspective, and that the boxes' edges are where walls and objects go. Layers and images go by id or name, and lists are bottom to top.
* Start with `state.get`: it includes what the user has selected. Selection operations work as on the page: select, then `select.move`, `select.toLayer`, `select.delete` or `export.cutout`. To see the result, `view.picture --out <file>` and look at it.
* Each operation is one undo step, and `batch` makes several one step, all or nothing. `history.undo` says whether each step it undid was the user's or yours: don't undo the user's own changes unless they ask. Undo lasts until the room is closed or the page reloads.
* Anything that needs `"sure": true` deletes the user's work. `room.delete` can't be undone at all, so only use it when they asked for that.
* Characters come from `media/char/<name>.png`: 4 rows (down, right, up, left) of 4 frames on an even grid, which go stand, step, stand, step with the other foot. The third is also for standing still. Check new sheets for that order. Pages can't list a folder, so add new names to `SHEETS` in `helpers/characters.js`. A character's position is its feet, 10 px above the bottom of its frame at the default 56 px height (more in proportion if taller). `sprite.walk` moves one the way the arrow keys do.
* **Sprites can be 3D models** too: `model`, a model's id, in place of `sheet` (`sprite.add`, `sprite.set {"model": "carla_standing"}`, or "3D model" and "Looks like" under Sprites on the page). On the page, they're called sprites, not characters.
  * **They walk and face in any direction** (`helpers/ways.js`): two arrow keys at once go between two ways, and a gamepad's left stick anywhere. Drawn ones still have four sides, and in mazes, so do all.
    * `dir` is `down`, `right`, `up`, `left`, `down-right`, `up-right`, `up-left`, `down-left`, or whole degrees from `down` through `right` (90). Never look it up in a list or table: use `stepOf`, `turnWay`, `offBy`, `sideOf` (the nearest of four) and `eighthOf`.
    * In isometric rooms, keys go along the tiles, so `down-right` is straight down on the picture. The stick goes where it points on the screen, however the 3D view is turned. `sprite.walk {"dir": 30, "far": 100}` does the same on the bridge.
    * In games and in the flat view, where models are on sheets, they go anywhere but show the nearest of eight sides.
  * They turn to face where they go, along the tiles in isometric rooms, and play their animation "Walking" while they move and "Standing" while they don't (or the sprite's `walk` / `stand` names, if set). A model without one of those plays its first animation instead, and one without any stays in its first state (`gaitOf` in `helpers/model.js`). The front of a model is its y+ side.
  * `height` is as for sheets: the model's own height (`size`) is made 46/56 of it.
  * In 3D rooms the model itself is drawn (`_actor` in `helpers/space.js`). Everywhere else, such as in the flat view, inside mazes and in games, it's drawn from eight sides onto a sheet first (`helpers/figures.js`). Room ZIPs don't have the models with them. Games only find those in `library/`.
* Rectangles can have states, like a lever's "Up" and "Pulled" (`states.set` on the selection, `states.next` or Enter to switch). A state shows the part of its image that's under the rectangle, even with tiles hidden, and that image doesn't show otherwise. Its `solid` is how many px from the bottom block characters: with some, whoever is further up walks behind it; 0 is for flat or open things; without it, the color decides. Make a state's image as a transparent PNG with the room's layout, put its rectangles on a layer of their own, and make them big enough for every state.
* A state can loop several pictures: `"image": "Fire 1", "frames": ["Fire 2", "Fire 3", "Fire 4"], "fps": 8` in `states.set`. To paint them, put the same enlarged crop of the painting in a 2 by 2 grid, and ask for the four frames of a loop in which only the flames (or the water) change. One picture keeps them alike. Then take only the pixels that move, and the painting's own for everything else. Put the looping rectangle on a layer of its own with `solid` 0, so that it changes nothing for walking.
* **3D view** of isometric rooms (`view.space {"on": true, "turn": 1}`, or "3D" and the arrows beside it, Q and E): the same boxes, drawn with plain WebGL 2, no library, and seen from anywhere (`helpers/space.js`). It changes nothing that's in the room.
  * **The camera** (`helpers/lens.js`, `view.camera`, the camera button beside the turn arrows, Alt+drag or middle-drag) has `yaw`, `pitch`, `fov` (0 is without perspective), `scale`, and `at`, the place that it looks at. `{"yaw": 0, "pitch": 30, "fov": 0, "scale": 1}` is exactly the flat picture. Following a character only scrolls the page, so whatever should move the camera itself only has to change `at` (`_aim` in the builder).
  * Everything goes by px of the room's picture, whatever the camera does: `to(x, y, up)` and `from(px, py, up)` of `viewThrough(room, camera)`. Never subtract a height from a picture's y: that's only right for the usual camera. Paintings, `turn`, the sides that characters show and `cutOf` go by the nearest of the four sides.
  * Rooms open as they were left: 3D, 2x and hidden tiles are saved at once, as `look` in the room, and the camera when it's made the default (`save`, "Save as default"). None of these are steps to undo.
  * **Each side has its own paintings**, and shows its colors without them. Stretching one side's painting onto the others looks bad, except on floors: those without a painting for a side borrow side 0's by themselves (the ground, slabs with `under`, and flat tops of 2 by 2 tiles or more, unless they have a model or states). So a building whose things are all models needs one painting per floor, of the bare floor. `image.side` (or "Painted from side" under the image's sliders) says which side one is for, and images added while the view is turned are for that side. Side 0's are those of the flat picture, which is all that the game shows so far.
  * To paint a side: turn to it, export the map (`export.png {"turn": 2, "lines": true}`, or "Export PNG" while it's turned), one floor at a time as for side 0, and have it painted over with the finished side 0 as the style reference. Then add it with its side and, for upper floors, its `image.floor`.
  * Give the painter three pictures in one frame of 3:2: the new side's map, the finished side 0, and side 0's map. The last two show what each color becomes. Say how the place turned, and which face of each object is where now. `maps/tactics/06_reactor_tower_ground_side_1/` is an example.
  * Paint the bare floor first, and its machines separately, to be scaled into their boxes. With both in one picture, the number of tiles and the objects' places come out wrong. Boxes can't move to fit a painting here, because all sides share them.
  * A bare floor is easiest to have painted as a square, from straight above. `mapkit.py floor` lays that down as the room's floor picture, exactly in place.
  * Things that aren't boxes need a shape of their own, not only a painting, or they look like painted cardboard while the view turns: a **3D model** (`select.model {"model": "pump", "facing": 1}`), which shows in 3D in place of the box. The box still blocks characters.
  * **The model editor** (in `pages/editor.html`, for files in `models/`) makes them by hand: "Make model" on a selected box in the room builder opens it, with the box as a guide and the paintings around it to trace. `controllers/model_editor.js` has the page's actions, `helpers/model_edit.js` what they do to models, without a page, and `helpers/model_harness.js` the same operations for the bridge. While that page is open, `ops` lists those: `part.add`, `part.set`, `part.repeat`, `swatch.paint`, `swatch.add`, `view.picture {"painting": true}`, ... `select.editModel` in the room builder goes there, and `room.back` comes back.
    * What's made there is in the open project, as `models/<name>.yaml`, and counts before the models that come with Tsukuru, in `library/`. To add one to those, `model.export --out library/models/<folder>/<name>.yaml`, and add `<folder>/<name>` to `library/models.yaml`. Room ZIPs don't have their models yet, but projects' ZIPs do.
    * Where a model replaces something painted, the painting needs it painted out, or it shows on the floor behind the model. On a tiled floor, clean spots of the same painting, moved by whole tiles, fill it.
    * Clear paintings of light streaks and soot too, since they turn with the floor, and of whatever hangs over from other boxes.
    * Painters make things taller than their floor has room for, which only shows in 3D. A model has to end below the next slab's `under`, divided by 1.2247.
    * On the rims of slabs, sides without a painting show the box's color, so give slabs a dark one.
    * `cutaway: 1` ("Cutaway" under Look) is for walls: a room only shows them while their front, the y+ side, faces the viewer. So a room can have all four, and the two in front are always gone. Models have their own height, so give the boxes of the front walls a `tall` of 14: that blocks characters, and doesn't hide the room in the flat picture.
    * `soft` ("Soft", 0 to 1) lights up a model's dark sides and its shadow. 0 is for grimy places, about 0.75 for clean and cozy ones.
    * **States:** `when: "On"` on a part or group ("Only in state") has it only there in that state of the model. "Shown as" switches while editing. Boxes that get such a model in a room (`select.model`) get its states too, without images, and with a `solid` as deep as they are. From then on they're states like any others: Enter, `states.set`, `states.next`. What changes between them needs a part for each, such as a shade in cloth and one that shines.
    * **Animations:** `animations` in a model ("Animations" under "Shown as", `animation.add`, `.set`, `.delete`, `.play`) are lists of its states, by name and in order, that show one after the other, `fps` of them a second (6, at most 12). Speeds that go into 12 evenly (3, 4, 6, 12) are the smoothest. `view.picture {"animation": "Walking", "at": 0.5}` has one frame.
      * In isometric rooms, boxes with such a model get its animations as states, in place of the states in them, and they play in 3D. Mazes only show an animation's first state, and zones don't know them. Neither do models in models.
      * For poses, have each limb be a group with its `at` in the joint, so that a frame only differs by `rotate`. What's the same in all frames goes in a model of its own, so that changing it once changes every frame: `sprites/parts/swordsman_parts` has each limb as a state, laid out as it stands, and `sprites/swordsman` only turns them. Cut a leg at the knee so that both halves reach into each other, and have skirts and robes be a state per frame that yields to the legs. Models have no limit for parts, copies or triangles, but large ones draw slower.
      * In code, `inLook` (`helpers/model.js`) gives a model in a state or an animation. An animation is a model whose parts blink in turn, so whatever goes by `blinksOf` plays it.
      * `holds` ("Hold", beside each frame, `animation.set {"holds": [0, 0, 120]}`) has how many ms longer each frame stays. For attacks, hold the wind-up a little (40 to 120), and the frame in which the blow lands much longer (100 to 400). In code, go by `timingOf`, `beatAt` and `timeOfBeat` (`helpers/model.js`), never by `fps` alone.
      * For attacks that chain, have them begin and end in one of a few guard poses that they share.
    * **Light that's added** (`add: 1`, "Adds light" under "As light", for cutouts and arcs with a painting): its colors are added to what's behind it, so black in it is nothing. Have such effects painted on pure black, not transparent, and keep a black margin around each on a shared picture. `bright` ("Strength") is from 0 to 2. They show in the 3D view of rooms, in the model editor and on sprites' sheets, but not in mazes or zones.
      * **Arcs** (type `arc`, "Arc") are flat pieces of a ring, for the trails of swords: `radius`, `wide`, `from` and `to` in degrees, `rise` so that they aren't just a line from the side. The painting runs along them from its left end to its right, where the blade is, with the cutting edge on top. Make one for each pose of a swing (`when`), each going from where the blade was to where it is, and the last one dimmer.
      * In someone with a body, put them outside of the bones, and use `if` so that they're only there with a weapon in hand.
    * **Variables** (`helpers/variables.js`, "Variables" above Animations, `variable.add`, `.set`, `.delete`, `.show`) show and hide parts, beside states and independent of them: `variables: [{ name: "Right Hand", values: ["Empty", "Iron Sword"], value: "Empty" }]`, where `value` is the usual one (the first if not given). `if: { "Right Hand": ["Iron Sword"] }` on a part or group ("Only with", `part.set`) has it there only with one of those values, and with several variables, all have to fit. Use them for whatever can be combined, such as equipment, and states for what a thing does.
      * Make each piece of equipment a model of its own, in `models/equipment/`, with its grip at 0, 0, 0 and its blade toward z+. Then put it in the character's hand as a model part with `if`, so that others can hold it too.
      * Sprites, boxes and models in models choose theirs with `values`: selects under Sprites and under Model, `sprite.set {"values": {"Right Hand": "Iron Sword"}}`, `select.model`, and `variables.list` for what there is. Only values that differ from the usual ones are kept.
      * In games, `await s.vary(who, { "Right Hand": "Iron Sword" })` changes them, and saved games remember it by the sprite's name.
      * Things in zones always have the usual values so far, and the asset page has no way to choose.
      * In code, `withValues(model, values)` gives a model without variables, the same object each time.
    * **Characters with a body** (`helpers/mannequin.js`; the panel is `components/character_panel.html`, "Body", "Clothes" and "Moves" above "Shown as"). Make new ones this way, not with limbs for every frame as above. Each is one file with its body, all that it can wear, and its own poses and animations.
      * Start with a mannequin: "Start with" in the Create dialog, or `file.create {"path": "models/people/ana.yaml", "model": {"from": "mannequins/mannequin_female"}}`. Any character in the project can be started from too. "Give it a body" (`body.start`) puts empty joints in a model, to make a mannequin from nothing.
      * Groups with a `bone` are the body: `hips` > `torso` > `neck` > `head`, `torso` > `upper_arm` > `forearm` > `hand`, `hips` > `thigh` > `shin` > `foot`. Limbs are made once, on the x+ side (left), and mirrored. `only: left` or `right` ("Side") is for a single glove or a sword. Bones can't be turned or repeated, but groups in them can.
      * **Proportions** (`body.set`, in %, `breasts` by cup size, None or A to F, and `breast_shape` by name, such as Perky or Heavy: `CUP_SHAPES`) bend the body and all clothes together, so never model a different body for another shape. Model things to fit the body as it is without proportions ("All as usual"), or start them as a copy of it.
      * Arms hang further out by themselves with narrow shoulders, wide hips or short arms (`armsOut`), so that hands stay clear of the hips and of wide skirts. It's added to every pose, less the higher the arm is raised, and isn't in the pose's own numbers.
      * **Things to wear** (`item.add {"slot": "Torso", "name": "Tunic", "covers": ["Torso", "Arms"], "loose": 0.8}`, "New" under Clothes) start as a larger copy of the body there, whose own parts are hidden while they're worn (`item.hides`). There's one per slot at a time. While one is worked on (the pencil, `item.edit`), new parts belong to it. Parts have `slot` and `item`; those with only a `slot` are the body's own.
      * **Thin clothes**, such as stockings, are cloth on the body itself (`coats` in the wardrobe, `COAT` in `helpers/mannequin.js`), not models: `item.add {"pattern": "Thigh-highs", "swatch": "black cotton"}`, or "Start with" in the form under Clothes. `item.patterns` lists them. Each area is a part of the body between two edges in %, which can be higher in front, at the sides or at the back (`item.cloth`, "Cloth on the body itself"). `thick` 0 is painted on, and more stands off the skin, with a rim. `scale` ("Pattern size") is for its swatch. There's no skin under it. Cloth follows every bump, so model whatever hangs or is taut, such as a bra with its straps.
      * **Ready-made clothes** are in wardrobes, `library/models/wardrobes/`: characters that only lend. `underwear` has about 45 bras, tops, briefs, shorts, socks and stockings, `gyaru` and `gothic_lolita` have whole outfits in those styles, from hair to shoes, for adult characters. `street_and_formal` and `traditional_and_costumes` have many more outfits. "Ready-made" under Clothes, or `item.list` and `item.bring {"from": "wardrobes/underwear", "slot": "Underwear top", "name": "Sports bra"}`. They fit whoever started from a mannequin. More of them go in a file there, listed in `library/models.yaml`.
      * **Outfits** (`outfits` in the model) are lists of what's worn, by name: `outfit.save`, `outfit.wear {"name": "Night out", "from": "wardrobes/gyaru"}`, "Outfits" under Clothes and "Whole outfits" under Ready-made. One takes off all that isn't in it, but for the face, hair and underwear. Give new wardrobes some.
      * **Tails** have a slot of their own, and `wardrobes/tails` has a cat's. It swings because it has a shape for each pose (`when`), also for the 8 frames that "Standing" has for it, in which the body is still. `item.bring` gives those frames to a character whose "Standing" is a single one (`framed` in `helpers/mannequin.js`), and leaves out shapes for poses that the character doesn't have. Things that only have such shapes show their first one in any other pose (`restsOf`).
      * **Skirts** hang on the hips and don't move with the legs, so give them room in front and behind, for the stride and for fuller bodies. At the sides, keep them within about 16 px of the middle down to 10 px below the hips' joint, or the hands disappear in them. Short ones need a lining: cloth on the hips and the upper thighs, in the same swatch.
      * In poses with both thighs more than 30° forward, such as crawling or sitting, skirts, robes, coats and capes drape by themselves (`drapeOf` in `helpers/mannequin.js`): they bend with the thighs and knees, stay outside of the hips and legs, and end at the floor. So never model a second skirt for such a pose. It's for whatever a thing has on the hips that goes lower than 11 px below their joint, or on the torso lower than 18 px below the waist. All layers of a thing keep their distance from its longest skirt, so that one should go all the way around. Walking poses don't change them.
      * **Colors:** `item.color {"slot": "Hair", "name": "Bob", "swatch": "bubblegum hair", "color": "#7744cc"}` ("Colors" while a thing is worked on, and under Body for the skin and all else of the body) colors all of it that has that swatch, and null gives the swatch's own back. They're kept as `colors` in the wardrobe and in the model. `tint` in a part ("Color" under Swatch, `part.set`) is for that one part, in any model. A color replaces the swatch's, whose light and dark stay, so use one with the right weave and give it the color: `cotton`, `ribbed cotton`, `striped cotton`, `dotted cotton`, `checked cotton`, `heart print` and `lace pattern` are grey for that, and so are `leopard print`, `plaid`, `denim cloth`, `faux fur`, `velvet cloth`, `damask pattern` and `cross print`. Don't add swatches that only differ by color. On paintings, only what has a color changes, not white and black.
      * In code, a mesh has the tint and how light its swatch is as the last two of its `STRIDE` numbers, and `TINTED` (`helpers/model.js`) is for the shader of whatever draws models.
      * The slots `Underwear top`, `Underwear bottom` and `Stockings` go under all others, and whatever hides the body there hides them too. Things in `Armor` go over all others, and hide all that's worn in the slots that they cover, sleeves included. To keep a shirt's sleeves under a breastplate, make the shirt of cloth on the body.
      * **Shoes** are models around the foot. `heel` and `sole` (`item.set`, "Heels, in px") slope the foot and lift the body, so model them around the flat foot, with the heel's tip `heel` px below the sole. Closed ones, such as boots, should hide the foot.
      * `item.bring` copies something from another character. It fits as it is if both started from the same mannequin.
      * **Every character moves in its own way:** `walk.set` ("Walk" under Moves: stride, sway, lean, bounce, ...) makes the poses "Walk 1" to "Walk 8" anew, so change those by hand only afterwards. `pose.add` and `pose.set` are for others. Poses are states, so animations list them, and parts can be `when` in one, such as a skirt for each step. The feet find the ground by themselves.
      * In code, `loadModel` gives characters as ordinary models with their poses as states (`dress`), so rooms, mazes and games need to know nothing of this. `asMade` gives what's in the file. What's on a bone is only made once for all poses (`rigid` in `helpers/model.js`).
      * Games can't change clothes yet: characters wear what their file says.
      * A sheet for painting only has what's worn now. `tests/mannequin.test.mjs` and `tests/character_editor.test.mjs` test all of this.
    * **Painting characters:** have the painter repaint a sheet instead of a view. Unroll each part in one piece, front in the middle and top up, on plain grey, with rough colors and the face, belts and trims where they belong. Send that sheet first, then the reference, then a picture of the model, and say what each big piece is and that all of them stay in place to the pixel. The page can't lay out skins on a sheet yet.
    * **Glows** (`type: "glow"`) are light in the air: `radius`, `height`, `color`, `strength`, `flicker`, and `lying` for light that falls on a surface. They don't light up other things, so put one wherever light comes out or falls. On white, only strong and rather orange ones show. Things that shine themselves need a swatch that does, such as `warm bulb` or `neon`. While one with `flicker` shows, the room is drawn again up to 12 times a second (less where that takes long).
    * **Blinking:** `blink: [every, from, to]` has a part, group or glow come and go: in seconds, and shares of a round. For lights, make a lit and an unlit one with opposite shares. Stay under 3 flashes a second, since faster ones can cause seizures.
    * To make something hollow, such as a lampshade or a cup, close a turned outline on itself: up along the outside, and down again on the inside.
    * Parts never change in place: their shapes are kept by the object.
    * A part's `at` is in its group, so moving a group moves everything in it. Rows start where the part is, and rings go around that place. Mirrors flip across the middle of what the part is in, so put it off the middle first.
  * `view.space {"check": true}` tells whether the page's own 3D canvas shows something; `view.picture` draws in another one, so it looks fine even if the page's is blank. On a page, open views with `spaceIn`, in a new canvas each time: `wf-if` puts the same elements back, and a closed canvas stays blank.
  * Models are data in `models/<name>.yaml`: parts in px, such as boxes, turned shapes, tubes, cut shapes and beams, with repeats and mirrors (`helpers/model.js` describes them all, and `cleanModel` checks what comes from outside). `size` is what has to fit in the box. Heights are true there: a box of a room that's `tall` 89 is 73 high in a model.
  * **Exact pictures on sides:** `on` in a part has a side of a box, beam or cut shape show one area of a painting (`helpers/model.js`). "Paint on a sheet" (`sheet.export`, `sheet.prompt`, `sheet.paint`, `sheet.areas`, `sheet.place`) lays all sides that show flat on one picture, each in a color of its own, to have painted: the sheet first, a picture of the model second. Add to the prompt which way boards run and what isn't painted because it's a part of its own. Sides that are alike share an area. The painting finds its own way back if areas moved a little; then drag what's still off. Skins aren't on sheets yet, and keep their swatches.
    * Turned shapes and tubes have one area for all around them, plus their ends. It covers the front half and is mirrored on the back, and along long tubes, so there's no seam. All with the same name and swatch share one, whatever their sizes: name trunks and roots alike.
  * **Plants and other thin or messy things** are cutouts (type `card`, "Cutout"): flat pictures with what's around them cut away. They get areas on the sheet, by name, so name each one after what it shows. Then scatter them (`part.repeat {"kind": "scatter"}`, "Scatter") over an area, a ball or a dome. For a bush: a dark turned shape inside, and two or three kinds of branches over a dome, with `count: 2` so that they never vanish seen from the side, `lean` around 0.45, and `seed` for other arrangements. On a ball, `turn` under 360 has them face outward, such as ivy on a trunk. To close gaps, use overlapping rows (`row` twice) behind what's scattered, never a dark panel. Never write out copies one by one.
  * **Models in models** (type `model`, "Model"): a part that is another model, in one of its states and any size, and can be scattered and mirrored like others. Only its id is kept, so changes to it show wherever it's used. Build scenes such as hedges and walls from finished models that way, not from copies of their parts. `loadModel` loads what's inside along (`helpers/models.js`), and `bare` leaves it out of files. Before giving `cleanModel` something from outside, use `loadInside`. What moves by itself in a model (`joint`) stands still inside another one.
  * To add a painted model to the library, its sheet has to go along: `sheet.export {"colored": false}` to `media/models/sheets/<id>.webp` (it is a WebP), with its average color and height in `paintings.yaml`.
  * Parts are painted with swatches from `media/models/swatches.png`: squares seen straight on, one under the other, named in `swatches.yaml`. They have to tile, with no light or shadow in them, and little contrast, because the light and the outlines are added while drawing (`MODELS` in `helpers/space.js`).
  * With tiles shown, colors lie over the paintings. Effects don't show in 3D yet, only the glows of models do (`view.picture {"at": 1.5}` for how they flicker). `view.picture` gives what is seen, also when the page is in the background.
  * In code, `viewOf(room, turn)` is a view turned by quarters, with `turned(rect)` for functions that go by who's nearer (`arrange`, `cutOf`). In the builder, `_seen` is for the mouse, the camera and arrow keys, and `_view` for everything that belongs to the paintings. A character's `dir` is on the floor, so it doesn't change when the view turns.
* **Strings** (`helpers/strings.js`, `string` of a sprite, "String to" under Sprites, `sprite.string {"sprite": 1, "to": 2, "hand": "right", "toHand": "neck", "length": 80}`) are black lines from one 3D model's hand or neck to another's. `hand` / `toHand` are `left`, `right` or `neck` (`collar` means neck). They hang while the two are near, and are straight once they're `length` px apart or more. While someone walks, a taut string pulls whoever is on its other end along, around what's in their way, and those on further strings. If they're stuck, whoever walks can't go on that way (`Leash`). Dragging and `sprite.set` pull nobody.
  * Each sprite can have one of its own, and hold the ends of others'. A sprite that leaves the room, is deleted, or becomes a drawn sheet loses its strings (`_untie`).
  * The palms and the front of the neck come from the pose that shows, for characters with a body (`handsOf` in `helpers/mannequin.js`). Other models get them about where hands or a collar ring would be.
  * **Walk / stand overrides** (`walk` / `stand` on a sprite, "Walks as" / "Stands as" under Sprites, `sprite.set {"walk": "Crawling", "stand": "All fours"}`): a 3D model plays those animations instead of Walking / Standing. Null clears them (`gaitOf` in `helpers/model.js`).
  * In 3D, whatever is nearer hides a string. In the flat view and in games, it's drawn over whoever of the two is in front. Mazes seen from inside don't show any.
* **Portals** (`helpers/portals.js`, `helpers/portal_edit.js`, "Portals" in the side panel) take whoever hits them to a place in any room: those of rectangles (`portal`), of a room's four edges (`portals`), and of the sides of a maze's rooms. On the bridge: `portal.set`, `portal.clear`, `portal.list`.
  * A rectangle's portal works for feet that are on it, and for someone who walks against it while it's solid, such as a painted door. After coming out on a portal, it does nothing until one has stepped off it. Edges work on the way out.
  * `height` is how tall the sprite is over there, for rooms that are painted at different sizes.
  * In games, the rectangle's `ontouch` runs first and can prevent it. An edge has `ontouch` and `params` in its portal ("Script" in the dialog).
  * Sprites with `local: true` ("Local only") aren't affected.
  * They move the sprite for real, from one room's file to the other's. In a maze nobody is seen, so the sprite waits where it was, and comes out where the maze's portal leads.
  * Renaming a room changes the portals that lead to it (`followRooms`). Games follow portals too, but not into mazes yet.
* **Actions** (`helpers/action_edit.js`, "Actions" in the side panel, `game.set`) say what the selected rectangles or the selected sprite do in games: name, scripts, parameters and condition. The builder runs no scripts, because a project can come from anyone. It only does what happens by default: K or Enter (`sprite.primary`) switches what the selected sprite is in front of, and portals take it through.
* **Footsteps** (`helpers/footsteps.js`; `helpers/footstep_edit.js` for the builder, `core/footsteps.js` for games) sound when a frame of a model's animation that has one begins, while the sprite walks.
  * `footsteps` in an animation has a name for each frame, such as `boots`, or `""` for silence (`animation.set`, the field beside each frame in the model editor). A foot lands on two frames of a usual walk of 8: the first and the fifth. Sprites with a `sheet` have none.
  * `footstep` of a rectangle says what its ground is (`footstep.set`, "Footsteps" in the side panel), and that of the room, or of a subroom, what it usually is (`footstep.room`). Give the room its commonest ground, and only mark the patches that differ.
  * The project's `media/sound/footstep/<name>.ogg` are tried in this order, for boots on grass: `boots_on_grass`, `grass`, `boots`, then `boots_on_` and the room's own ground, then that ground. With `ownSteps: 1` in the model ("Footsteps sound the same on any ground" under Animations, `model.set`), `boots` comes first, so the ground only counts if there's no such sound. A rectangle that says nothing counts as the room's ground.
  * The topmost rectangle that says something counts, also on hidden layers, but in isometric rooms only at the height of the feet.
  * In a maze seen from inside, the ground alone sounds, whenever the camera is at its lowest.
  * New sounds should be short (150 to 350 ms), start at once, be mono, and be about as loud as the others: compare the loudest 50 ms, not peaks. `footstep.play {"step": "boots", "ground": "grass"}` plays one and says which it was, and `footstep.list` which were heard last.
* **Sound effects** of animations (`effects` beside `footsteps` in a model, "Effect" beside each frame, `animation.set {"effects": ["", "sword_swing"]}`, `effectsOf` in `helpers/model.js`) are `media/sound/effect/<name>.ogg`. They play whenever their frame begins, walking or not: in the model editor, for sprites in rooms and in games, and on the asset page. Boxes, mazes and zones are silent.
  * Up to 4 sound at once, with commas between them: `"sword_swing, shout"`.
  * A voice or a swing should begin a frame or two before the blow, so that it's loudest when that lands. Measure where a sound is loudest, and cut off the silence before it.
  * `effect.play {"effect": "sword_swing"}` plays one, and `effect.list` has them all, and which were heard last.
  * Sounds that others own may not be published: list them under `private` in `bin/assets.yaml`, and `bin/assets.mjs` leaves them out.
* **Rooms' music** (`helpers/room_music.js`; `helpers/music_edit.js` for the builder, `core/room_music.js` for games) is `music: {file, fadeIn, fadeOut}` in the room's file: any OGG in the project's `media/sound/`, and seconds (0 and 1 if not given). "Music" in the side panel, or `music.set`, `music.play`, `music.stop`, `music.list`. A maze has one for all of it.
  * On the way to a room with other music, the old one fades out as its own room says, and then the new one fades in. With the same file, it just goes on. A room without music fades it out.
  * In the editor, walking through a maze ("Walk", `view.walk`) and flying over a zone (`flight.set`) turn the music on, and off again at the end (`_modeMusic`). If it was on already, it stays on. What's open has its music decoded beforehand (`ready`), so that it starts at once.
  * Other than that, nothing plays by itself in the builder. Once the play button is on, music changes with the rooms on a walk through portals, until it's turned off or another file is opened.
  * Files and folders that are renamed or moved are followed (`followMusic`). A room's ZIP has its music in `sound/`.
  * **Flight zones** have the same `music`, in the zone's settings (the cog), with the same operations on the bridge while one is open. Games can't load zones yet, so it only plays in the editor. An exported zone is one YAML file, without its music.
  * Sin Player plays it, so loop points that Sin wrote in the file count. `vendor/sin-player.js` and `vendor/sin-player.LICENSE` are unchanged copies of `sin-player.js` and `LICENSE` in Sin's `player/` (`../sin/player/`). Never edit them here: change Sin's, and copy them again.
* `effects.set` puts moving lights over a room, drawn in code (`helpers/ambience.js`): `glow` flickers, `mist` drifts, `fireflies`, `embers` and `smoke` rise, `leaves` blow across, `eyes` are one blinking pair (put them on dark spots), `glimmer` glints on water, crystal or metal. They only add light, so painted things can't be hidden with them. Center each glow on its lamp or flame, a little wider than the light that's painted there. With `"when": "Burning"`, one only shows while a rectangle is in the state of that name. `view.picture {"at": 1.5}` shows the room at that second. On the page, effects are under Motion. Frames have no controls there yet.
  * A frame is a transparent PNG with the painting's full size, so it lines up by itself. Only the part under the rectangle is drawn, and only when the frame changes.
  * Keep only the pixels that differ between the painted panels, taken from the panels in every frame, the first too. Whatever stays still must be the painting's own pixels, or it shimmers.
  * Shrink the painted sheet by a whole number (crop 192x144 px of the painting, enlarge it 4 times per panel), so that its pixels land on the painting's.
  * Before asking for flames, look whether the painting has any: dying embers only need a `glow` and `embers`.
  * With `"image"`, an effect belongs to that picture: what's in front of it hides it, and it fades with its floor. In buildings with a picture per floor, give every effect one. `smoke` and the like then come from the frontmost box under the bottom of their area.
  * Some change the painting itself (`helpers/living.js`), and need `image`: `ripple` (light on water), `glint` (reflections on a wet floor), `pulse` (a machine's glow) and `blink` (small lamps, each on its own) only touch pixels with about the hue of `color`, so the area can be rough, but keep other things of that hue out of it. `text`, `bars`, `radar` and `graph` replace what a painted screen shows, inside its painted edges. Their area is around the slanted screen, and `slope` is how many px it goes down per px to the right. `shake` trembles the boxes that are all inside its area. These need no painted frames, so try them before asking for any.
  * All that moves shares one beat (`Pace` in `helpers/ambience.js`), because each change makes the browser draw the whole room again. Never add a loop of its own to an effect, nor CSS masks or blending over a room: on computers without a graphics card in use, those cost more than everything else.
  * Effects without `image` are drawn over everything, characters too, and only the first state's `image` shows while the others load.
  * Things already painted, such as smoke or eyes, stay still under the moving ones. Have them painted out first if that shows.
  * A page that was open before a change to `helpers/` keeps the old code: if `ops` doesn't list something new, the page needs a refresh. Do that only from the room list.
  * To replace a room: `room.export` the user's (they may have changed it), change that copy, `room.import` it, compare it with `state.get`, and only then `room.delete` the old one.
  * Test one hidden browser at a time, and check the free disk space before and after: two at once also make the frame rate look worse than it is.
* `color.solid` says which colors characters can't walk on (`helpers/collision.js`). Where layers overlap, the topmost visible color counts, so a walkable color on top opens a way through.
* Rooms (`helpers/room_store.js`) and their images (`helpers/image_store.js`) are files of the open project. The player's settings, saved games (`helpers/saves.js`) and the license key are in `helpers/db.js`. Don't use localStorage. Saving is asynchronous, and `state.saving` says when it isn't done yet. `storage.get` says how much space is left. A deleted image's file stays until the room is left, for undo. If an image can't be read, don't open the room: saving it would lose the image.
* `room.export --out x.zip` and `room.import --file x.zip` move whole rooms (`helpers/room_file.js`). Importing always adds a new room. When rooms get a new kind of data, add it there too, and to its checks. Export a room before any big change to it.
* `view.zoom` and `view.scroll` change what the user sees, not the room (`helpers/camera.js`). At 2x, `[data-room]` has a CSS scale, so divide mouse positions by `state.zoom`.
* `curl 'localhost:8830/events?since=<ms>'` says what's been happening on the pages.
* Test with `TSUKURU_BRIDGE_PORT=8831` and `editor.html?bridgePort=8831`, so that a test page isn't among the user's, whose commands would then have to say which page they're for. Browsers driven by automation don't connect without `bridgePort`.
* Every change to a room goes through `_save()` in `controllers/room_builder.js`, which makes the undo steps. Rectangles never change in place: replace them, and the list they're in.

---

## 🛩️ Tsukuru: flight zones

Files in `zones/` open as big maps to fly over: a height map of sea and islands, with models on it, seen from anywhere. `media/zones/README.md` says what was decided and why, and which file has what: read it first.

* A page's operations are only there while it's open. `ops` lists those of zones: `land.island`, `land.level`, `runway.lay`, `road.lay`, `object.add`, `view.picture`, ... As in the room builder, whatever an operation does can be done by hand on the page, and the other way around.
* Things, plants, brushes and the camera are in px, pieces and level areas in tiles of 128 px. `turn` is in degrees, clockwise from above. A model's front (y+) faces south at 0, and the camera looks north at `yaw` 0.
* Zones are made of cells unless `zone.new` gets `"cells": false`: squares of 16 tiles, as in Ace Combat 2 (`helpers/cells.js`). Lay them with `cell.lay`, and raise hills with `corner.set`. `land.*` and `ground.paint` are only for land that's shaped freely. Lay farmland, towns and the like as blocks of several cells, not as single ones. Heights come from the cells alone: never write to `heights` there, but call `foldLand`.
* Build in this order: raise the land, level what gets built on, lay runways and roads, place things. Look at it with `view.picture` from several places, also from the sea.
* The functions in `helpers/zone.js` change a zone in place. In the editor, all changes go through `_change`, whose `touch` names the big arrays that get written to, so that undo keeps the old ones.
* Whatever compares places has to go around the edges in zones with `repeat`: `wrap`, or the nearest copy (`_near` in the controller).
* `joint` in a model's group has it move by itself (`part.joint`, "Moves by itself"), for turrets, radars and doors. Joints go in other joints or in the model itself, not in turned or repeated groups. The group's `at` is what it moves around.
* Detail belongs on the ground, as paint: woods, farmland and towns are kinds of ground, not models. Only what can be blown up is a model, so there are few of those.
* **Everything placed needs wreckage**: a state "Destroyed" of its model, built from parts of its own, and not the usual model with changes. It's a group in the model itself with `when: "Destroyed"` and `alone: 1` ("Only this shows then" in the model editor), so all else is gone. Its fires are glows with `flames` and `smoke` (0 to 1), as wide as their `radius`. `object.blowUp` and `object.repair` switch, with an explosion. Don't leave the user's zone blown up unless they asked for that.
* Fire and smoke only show in flight zones so far. In rooms and in the model editor, those glows are just light.
* **Flying** (`helpers/flight.js`, Space, "Fly a jet from here", or `flight.set`) has WASD as the stick of Ace Combat 2's novice setting, and J for more speed. The camera flies, and the jet is ahead of it. `flight.set {"on": true, "hold": ["right"], "seconds": 2}` moves on at once, for tests. On a visible page, it goes on flying in between.
* Each zone says which model flies in it: "Jet" in its settings, or `zone.set {"jet": "nightjar"}`. Without one, it's the MiG-31. A jet's model has its front at y+, its middle 35 px up, the states `Parked`, `Flying` and `Destroyed`, and a joint `Exhaust` with `stretch: 1`.
* `stretch: 1` in a joint makes a group longer and its lights stronger, in percent, such as `Exhaust` of the jet. Smooth hulls and wings are parts of type `skin`: sections with as many points each. Outlines of turned shapes have to go from the low end of their axis to the high one, or they're inside out.
* While its tab is in the background, the browser hardly draws the page. `view.picture` still works, and `view.check {"frames": 10}` draws on the page's own canvas and times it.
* `tests/zone.test.mjs` has the land, files and guns. `tests/zone_editor.test.mjs` has the mouse and undo.

---

## 🌲 Tsukuru: mazes

A maze is a kind of room, made in the room builder: `"view": "maze"` with 4, 6 or 8 `walls`, both fixed once it's created. `media/mazes/` still has the Forest Maze in an older format, which nothing reads any more.

* Call things room, subroom and maze, in names and on the page.
* A **subroom** holds what's inside: layers, images, characters, and a model for each wall when open and when closed. The **rooms** of a maze only say which subroom they are, where, and how they're turned, so a change to a subroom shows in all of them. "Make new subroom" parts one room from the others.
* Only states belong to one room: its walls are open or closed, and rectangles with states get a `key` that the room keeps theirs by.
* `helpers/maze.js` has the data, `maze_edit.js` what the builder has only for mazes, `maze_view.js` the view from inside, `maze_plan.js` the plan. Every change to the maze itself goes through `_changeMaze`.
* On the bridge (`helpers/maze_harness.js`): `room.create {"view": "maze", "walls": 6}`, then `maze.*` for the plan, `subroom.*` for what's inside, and `view.walk` with `view.walkPicture` to see it from inside. Sides go by name (`N`, `NE`, ...).
* **Walls** are models that stand on the edge between two rooms, and each room brings its own. So keep everything in front of the middle line (y of 0 or more), or it shows up in the room next door. Only what looks the same from both sides, such as an arch, goes right on the line. The model's width is scaled to the wall's length. Use `cutaway: 1` and `solid: 0`.
* The floor's painting can be recolored (`tone` in `subroom.set` and `maze.set`: hue, color, light), so that it suits the walls.
* New rooms in a maze show the first state of each model with states. For one that always shows another, such as a single plant of a kit, make a small model that has the kit inside in that state.
* Give big models a layer of their own: a box that's drawn over another one on the same layer cuts it into pieces, each with the whole model.
* Look at walls from inside before calling them done: flat things at eye level (about 100 px) vanish, so tilt them.
* For mazes inside buildings, use the light "Underground" (`cavern`). Each wall model has its quarter of the ceiling, as a cut triangle that reaches the room's middle, and the floor is a model on a layer of its own.
* Behind a side with a portal, the wall's closed model stands a bit further off, as with ways that lead nowhere.
* `view.walkPicture` draws in a canvas of its own. Use `view.walk {"check": true}` to know whether the page's own canvas shows the maze.
* The page's canvases are sized by the box around them, never by themselves.
* `tests/maze_room.test.mjs` tests subrooms, undo and saving without a browser.

---

## 🎮 Tsukuru: the game engine

`pages/play.html` runs the game that `game/game.yaml` describes. `controllers/engine.js` knows no genre: it keeps a stack of core modules, each with a page root of its own, and gives them input, sound, settings and data.

* **Core modules** (`core/tsu_*.js`) are classes with `enter` (gives the page root to show), `exit`, `pause`, `resume`, and `reset` for the first one, plus `press(button, { repeat })` and `save()`. `core/module.js` documents them and is what they extend. All may be async. Use the module's own `setTimeout`, `setInterval` and `wait`: they stand still while it's paused and are gone after it exits.
* **Never await `engine.push`, `pop`, `run` or `replace` inside `enter`, `exit`, `pause` or `resume`.** They wait for their turn, which only comes when those are done. Start them from a timer or a button.
* `engine.run(module, props)` pushes and waits for what `engine.pop(result)` gives. `engine.over(el)` makes a page root that shows `el` over the module below, for dialogs and menus. A module's markup is in `components/`, rendered with `renderComponent('Name', { module: this })`, and reads `this.props.module`. Call back with `post('engine.call', this.props.module, 'method', ...args)`.
* **Input** (`helpers/input.js`): WASD, K confirm, L cancel, J look, I menu, Q and E left shoulders, O and U right ones, and gamepads. `input.dir` is the one direction held, and `input.way(tiles)` any, for those who walk freely. A held direction repeats, with `repeat: true`.
* **Data** comes through `helpers/data.js`, which has sources with the same functions: the project's folder and IndexedDB. Pages can only write to the folder through the bridge, and only in `game/` and `media/`. `engine.table('items')` is `game/items.yaml`.
* **Preloading** (`helpers/preload.js`): with `loading` in the config, everything is loaded and kept before the game starts, behind a loading screen. It follows every path that it finds in data and in scripts' strings. What's only named has to be listed: rooms under `rooms`, tables under `data`, anything else under `preload`. After adding any, play a bit and check that no request is made after the loading screen.
* **Several games**: `game/games.yaml` lists them, each with its own config. With one, it starts right after the logos. With more, `core/tsu_games.js` shows a selector first, and title items with `when: games` show.
* **Fonts** (`helpers/fonts.js`): the config's `font` is the default for all of a game's text, a family as in Google Fonts (`Pirata One`), or Sonetto Regular without one. Whatever shows text can have another one: `{ font }` last in `s.say`, `s.tell`, `s.choose`, `s.toast`, `s.give`, `s.earn` and `s.shop`; `font` in a dialog's lines, in modules' props, in the config's `loading` and `menu: { module, font }`; and `font` in the data of characters, shops, titles (`titleFont` too, and each menu item), boot slides, a room's `game` (for its title) and `talk.js` pages. New markup that shows text gets `wf-class="{{this.props.module.fontClass}}"`, never a fixed font, and new functions pass `font` on. Fonts under a key named `font` or `...Font` are preloaded.
* **Rooms** are `game/rooms/<id>/room.yaml` with their images. Rectangles and characters can have `name`, `when` (such as `sword & !festival`), `params`, and scripts: `onprimary` (K or Enter in front of it), `ontouch` (walking onto it) and `onlook` (J on it). The room's `game` has `title`, `music` and `onenter`. The room builder keeps the first ones, but not `game` yet.
  * Put trigger rectangles on a layer with `"visible": false`: they work there, and their color doesn't change where characters can walk.
  * Characters block the way. Leave room to pass beside them, above all on narrow strips in front of houses, and don't put one where the hero comes in.
  * Make an exit's rectangle deep enough. The hero's position is between their feet and stops several px before a wall or the room's edge.
* **Scripts** export a function of one event, `async event => { let s = event.detail; ... }` (`helpers/room_events.js`). `core/script.js` lists what `s` has.
  * It's a `CustomEvent`: `event.type` is `primary`, `touch`, `look` or `enter`, and `event.target` what it happened to, with `name`, `params`, `state`, `states`, `portal`, `setState(name)` and `nextState()`.
  * **What happens by default, happens after the script, unless it calls `event.preventDefault()`** (also after an `await`): `primary` puts a thing in its next state, and `touch` on a portal takes the hero through. So a locked door only prevents it, and a script that changes the thing's state itself has to prevent it too, or it switches twice. A script that fails, or that goes to another room, counts as prevented.
  * Things without a script switch as well. Give those that only the story changes, such as gates, plates and spikes, `fixed: true` ("K or Enter switches it" off, under "Actions").
  * Never call something new `onaction`: that was the old name of `onprimary`, and only `cleanExtras` still reads it. Two common ones need no code: `core/actions/talk.js` (lines by condition) and `core/actions/go.js` (a way to another room). Set a flag before anything that could run the script twice.
* **Kits** (`kits/<name>/index.js`, listed under `kits` in the config) add a genre: `newPlay(play, config)` for what a new game starts with, and `script(s)` for more script functions. Everything in `engine.play` gets saved, so keep plain values there.
* A character's `blip` in `game/characters.yaml` is the sound of their typing. Without one, or with one that isn't in the audio file, it's `text`.
* **Music:** `game.music` of a room is the name of a song in `game/audio.yaml`. Without it, the room's own `music` plays (see Rooms' music above), or else the song goes on.
* **Songs** need their `length` in `game/audio.yaml`: bars × beats × 60 / tempo, in seconds. What the file has after that rings over the next round's start. Match their loudness with `ffmpeg -af ebur128`, not by peaks.
* **Pointing at things**: elements have semantic classes such as `Title-menu` or `Room-person--elder`. `ui.targets` lists them, and `ui.tip` and `ui.untip` show and hide a tip there (`helpers/tips.js`). Give new parts of a page such a class.
* **Testing**: `node --test tests/*.mjs` checks the stack and the conditions. For a whole game, drive a hidden browser: find the way across `scene.solidsFor(hero)`, send real key events, and press K through the dialogs. Start in the middle with `engine.launch('core/tsu_room.js', { room, at }, { play })`. If you speed up its clock, held keys repeat sooner. Run one browser at a time.

---

## 🗺️ Tsukuru: from color map to playable map

How a map gets made, start to finish. `maps/<game>/` has, for each map, `NN_name.zip` (the room), `.png` (its color map) and `.txt` (its paint prompt); the game's `README.md` lists them in story order, with notes. `NN_name_finished.png` is a painted map, as it looks when the player arrives, `NN_name_with_states.zip` the playable room, and `NN_name_prompt_used.txt` the prompt that painted it, if it differs from the `.txt`. Read the README's row and notes for the map first.

Tools, besides the bridge (above):

* `node bin/paint.mjs --prompt <file or text> --image a.png --image b.png --out x.png [--transparent]` has OpenAI paint or edit a picture (without `--image`, a new one from the prompt alone). About $0.06 and 1 to 3 minutes each, so run separate ones at the same time, in the background, but only when the user wants pictures made through the API. Otherwise give the user the prompt and the list of pictures to attach, for ChatGPT. Never print the key.
* `python3 bin/mapkit.py --help` measures and checks: `ruler` (enlarged part with a grid), `outline` (rectangles over the picture), `samples`, `boxes`, `pieces`, `cut`, `patch`, `over` and `reach` (where a character can walk, by the same rules as the builder). For isometric rooms, `spot` converts between floor and picture, `reach` takes places on the floor, and the rest goes by the picture. It works on the open room, on an exported one with `--room x.zip`, or on pictures alone with `--size 28x21`. It works in room pixels, whatever the picture's size (`--tile` with `--size`, if tiles aren't 32 px). A picture's pixels are not room pixels: a 1536 px wide picture of a 28-tile room has 1.71 px per room px.
* `node bin/testpage.mjs --room x.zip`, run in the background, opens a copy of a room in a hidden builder of its own. See the end of this section.

### 1. Color map

* One color per kind of thing, each on a layer by its role: outside, floor, walls, big flat features, stairs, props. Things the player uses or walks behind go on a layer of their own.
* Doors and passages are 2 tiles wide or more. A character's feet are an ellipse, 1/4 of their height wide and 1/7 deep (an 88 px tall one needs 22 × 13 px to pass), so leave more than that, plus some slack.
* Use autotile layers for round or irregular things (ponds, paths, piles, round platforms), so that the shape in the map is already close to what gets painted.
* Set the solid colors, export the PNG, and write the prompt.

### 2. Paint prompt

* **Attach a style reference from a finished map as well as the color map**, always, unless it's the first map of its kind. Pick a map of the same place or one connected to it, or else the closest in setting and mood. If its setting differs, say which parts of its look to keep (pixel size, outlines, scale) and which not to (palette, materials). Without it the style drifts, and maps don't look like parts of one place.
* **A whole finished map can leak its layout into the new one**, even when told not to: extra stairs, objects in its places, wrong counts. It's worst when both are the same size and kind of room. So prefer a sheet of loose parts, `mapkit.py samples`, with the floor, the walls and every kind of object that both maps have, each once. Attach the whole map only if its composition should carry over too, or if the sheet loses the mood.
* Say what each picture is for, in the order they're attached: "The FIRST image is the color-coded map: it alone decides the layout. The SECOND image is only a sheet of loose samples from <how it relates: the area next to this one, another room of the same building, a place with a similar mood>, not a layout: match their pixel art style, palette, lighting, outlines, materials and object scale, so that this looks like a continuation."
* **List what the floor plan has**, always, under "WHAT THE FLOOR PLAN HAS, all of it, with nothing else added": go along each wall from left to right, then the corners, then the middle, with counts and places ("THREE of these, all in corners: top right, bottom left, bottom right"). Also say what must not be there, above all what the reference has and this map doesn't ("only ONE staircase, in the middle; none at the top right"). If a try comes out wrong, add what went wrong to this list.
* If an object is in both maps, call it the same thing in the prompt and say that it's painted like in the samples.
* Follow the `.txt` prompts that exist: what the place is, alignment as the most important rule, then each color by name and hex with what it is, how many there are, flat or solid, then style. Say no characters, no text, no grid lines, no flat map colors left over. Leave the story's people out of the prompt altogether, and say that the place is completely deserted: a character who is only mentioned gets painted.
* Say which way things go where it matters, such as stairs up or down. Something fallen has to be described as lying on its side, from where to where across the ground, or else it gets painted standing.
* Ask for the room's proportions. A picture with others can't be aligned by scaling: paint it again.
* Paint two at once if the first try matters, and take the one that follows the floor plan best. Look at the whole picture before going on, against that list: count the objects, check that passages are open and that nothing is missing or added.

### 3. Align the rectangles to the painting

The painting never matches the map exactly. The painting stays as it is, and the rectangles move to fit it.

* `room.export` a backup first. Then `image.add` the painting. It covers the room, centered.
* `mapkit.py outline` shows how far off things are. Measure each object with `ruler` at 5x to 6x and set its edges to what you read there; don't estimate from the whole picture. Do every rectangle, not only those that look wrong.
* To change rectangles, erase and fill again (`tiles.erase`, `tiles.fill` with `rects`), on the right layer, in one `batch`. `tiles.fill` replaces what it covers on that layer only.
* A solid thing's rectangle is what blocks, so it should cover the base that stands on the floor. Shadows, glows and smoke don't count.
* Piles and other irregular things: small rectangles in the shape of the thing, on an autotile layer. One big rectangle blocks floor that looks free. Keep the autotile layer for that thing only, because everything of one color on it connects.
* Leave a gap beside things that the hero should pass, and check it with `reach`, at the hero's real height (`sprites` in `state.get`, or in the game's other finished rooms). Solid things in a passage the painting shows open are mistakes in the rectangles.
* Run `outline` again and look at it enlarged, part by part. Then fix and repeat.

### 4. Things that change, and things to walk behind

Rectangles with states do both. List them before starting: whatever the player or the story changes (doors, gates, switches, chests, things that break or open), and every tall thing that stands on open floor, where a hero further up should be hidden by its top (pillars, trees, statues, posts, signs, lamps that don't stand against a wall). It's easy to forget the tall ones that never change.

* **The base picture must not show what changes.** Have it painted out: "Give me this exact same pixel art picture with only this change: remove …, showing the plain floor behind. Keep everything else identical: same position, size, colors and lighting. Don't crop, zoom or shift anything." "Everything else" still changes a little in every repaint, so put only the changed parts into the original with `mapkit.py patch`, and use that as the room's picture instead of the old one. Tall things that never change can stay in the base. So can a flat thing whose other state covers it completely: its first state is then `"image": null`, and nothing needs painting out.
* **Their pictures must be transparent**, also between and around thin parts such as handles or branches, or else a patch of floor covers the hero behind them. Ask for transparency directly (`--transparent`); there's no need for a magenta background. "From this picture, keep ONLY …, unchanged, on a transparent background. Everything else must be fully transparent: no floor, no wall, no shadows, no glow. Keep the canvas and layout, so that each is exactly where it is there, at the same size." One picture per state, showing all the objects in that state.
* Things that stay in the base need no painting: `mapkit.py cut` takes their exact pixels along a polygon. Follow the outline closely, a pixel inside it, and leave the shadow out. `--trim` with a few spots on the floor beside it eats what's left of the floor at narrow parts. It's for the last pixels, not instead of a close outline. Look at the result on a loud color.
* **Better still, take only the outline from a generated picture and the pixels from the painting.** Ask for the objects alone on transparent, line each one up with the painting, and use its transparency as the mask for the painting's own pixels. Then nothing shifts in color or detail, and nobody can see where the cutout is. If an object came out in another shape, `cut` that one by hand.
* **Check where they came out.** Generated objects are often a few px off, or a different size. `boxes` gives their places, compared with the original's by `ruler`. `pieces` moves each into place and drops stray ones. What doesn't move between two states (a switch's base, a door's frame) must be at the same spot in both, or it jumps.
* Look at the result with `over`, then with `view.picture` in every state.
* Put the pictures in with `image.add` and the rectangles on a layer on top, called "Objects". `states.set` on the selection, for example `{"states":[{"name":"Off","image":"Switches off","solid":28},{"name":"On","image":"Switches on","solid":28}]}`. A rectangle must contain the thing in every state, a few px bigger all round, and must not touch another object in the same picture, or parts of that show too.
* `solid` is the depth of the base, from the rectangle's bottom: often 25 to 30 px for something about a tile wide. The rectangle's bottom is where the thing meets the floor. For something wider than the hero and about as tall or taller, make it deep enough that some of the hero (their hair, at least) shows above it from behind, or else they vanish and the player loses them: about the thing's height minus 3/4 of the hero's.
* Something wide on a narrow foot (a tree's crown on its trunk, a sign on a post) blocks its whole width with one `solid`. Free the ground beside the foot with rectangles of a walkable color on a layer above the objects, because the topmost color counts. Start them right under the crown. The foot itself can then be as deep as the previous rule wants.
* Rectangles on one layer must not overlap, so put a second layer of objects above the first where they do, and flat things on one below. Something diagonal, such as a fallen trunk, is several rectangles in steps with the same states, which switch together.
* A closed door or gate has no `solid`: its color blocks all of it, and it's always drawn behind characters. If someone can stand on its far side, give it a `solid` instead, so that it hides them. An open one is `"image": null, "solid": 0`.
* `solid` only adds. What's solid on the layers underneath still blocks above that part, and all over with 0, so an open door needs walkable color under it.
* **Flat things that the player uses** (floor buttons, plates, runes) get states too, even if neither the map nor the prompt mentions any: at least one for before and one for after, such as "Up" and "Pressed". `solid` is 0 in every state. Paint the other state as an edit of the whole picture, and `cut` it out along the rectangles.
* If a painting is a bit off as a whole, don't change its file: move and resize it (`image.place`, or the sliders button of an image).
* Remove the old plain rectangles for these things from the other layers, and make sure that the floor continues under them.
* A state's image doesn't show by itself, and its hide button is off. That's how it should be.

### 5. Check it, then hand it over

* Lay `reach --out` over the painting, tinted: free-looking floor that isn't green, and green on top of things, show up at once.
* Check the ground in front of every door, and that floor colors end where the painted floor does, also in passages that lead out.
* `reach` from the hero to every place they should get to, in each state that opens or closes a way. Places behind something closed should be `CLOSED OFF`.
* In `reach`, `--state <name>` tries a state without changing the room.
* Walk for real, in a test page if the user is around: put the hero in (`sprite.add`, at the height they have in the game's other rooms, if there's none), and `sprite.walk` behind, in front of and beside each tall thing. Take `view.picture` with the hero behind one of them: the top must hide the hero, and nothing opaque may surround it.
* Put the states back to how the map starts, and the hero on a free spot just inside the entrance.
* `tiles.show {"visible": false}` and look at the whole picture once more. Whether they're hidden is saved with the room, also in its ZIP.
* Save the room as `NN_name_with_states.zip` and the painting as `NN_name_finished.png` in the game's folder, so that the next map can use it as its style reference. If you changed the prompt, save the one that worked as `NN_name_prompt_used.txt`. Don't overwrite the original `.zip`, `.png` and `.txt`. Save a style sheet that other maps can use too. Update the README, with what still has no states.
* Tell the user what was painted, what differs from the map or the prompt, and anything that doesn't look right. Don't say something works unless you walked it.

### Working beside the user

* The user may be in the room builder at the same time. Look at `state.get` first, don't change a room they're working on without being asked, and make your own room with `room.import`. Importing or opening a room switches what they see.
* They may also start walking around in your room before you're done. Then leave their hero, tool and view alone, and test in a copy: `room.export` it, run `node bin/testpage.mjs --room x.zip` in the background, wait for "Ready", and give every command `TSUKURU_BRIDGE_PORT=8831`. It's a browser of its own, so nothing there touches the user's rooms. Stop it when done. Then make the same corrections in the real room.
* Don't reload the page or switch Webfoundry's preview for map work. It isn't needed, and it loses the undo history.
* Many rooms at once can be made without the builder: write `room.yaml` in a copy of the exported ZIP with a script, then check it with `mapkit.py --room`. Walk them in a few test pages, one after the other, because each keeps every import on disk until it's stopped. Check the free disk space first.
* Keep temporary pictures out of the project. Only finished files go in `maps/`.
