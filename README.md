# Tsukuru

A modular 2D game engine for the browser, with a room builder that people and AI agents can use together. It has no build step and no packages to install.

[![Siona standing on the red carpet of a small isometric chapel, among pews, pillars and candles](media/screenshots/chapel-demo.jpg)](https://codepen.io/editor/guiprav2/pen/01a2b5e9-d689-7318-9e5f-e03dd7c19011?orientation=left&panel=false&show=preview)

**[Walk around the chapel on CodePen](https://codepen.io/editor/guiprav2/pen/01a2b5e9-d689-7318-9e5f-e03dd7c19011?orientation=left&panel=false&show=preview)**: click the map, then use the arrow keys or WASD. M turns the music off and on. The demo is plain HTML, CSS and JavaScript, separate from the engine, and its source is in [`codepen/`](codepen).

## What's in it

- **Game engine:** a stack of modules (title, rooms, dialogs, menus, saves) that knows no genre. Games are YAML files, rooms and small scripts, and kits such as [`kits/rpg`](kits/rpg) add the rules of a genre.
- **Room builder:** draw rooms in layers, seen from above or isometric, with ramps, platforms, and bridges to walk over and under. Place characters, choose what blocks them, give objects states, and walk around to try it all.
- **Moving scenery:** looping pictures, and lights drawn in code, such as glows, mist, fireflies and embers.
- **Bridge:** a local server that lets another program, such as an AI agent, do what a user can do in the open room builder.
- **Roulette:EX:** the game that's included, with 17 rooms. It's playable, but has no battles yet.

## Run it

You need [Node.js](https://nodejs.org) for these commands. From the project's folder:

```sh
npx serve -s .
```

Then open the address it prints, followed by:

| Page | What it is |
|---|---|
| `/play` | Roulette:EX |
| `/room-builder` | The room builder |

Rooms and saved games are kept in your browser. Export your rooms as ZIP files to back them up or move them.

### Controls

| Keys | Gamepad | What they do |
|---|---|---|
| WASD or arrows | D-pad or left stick | Walk, choose |
| K, Enter or Space | Bottom button | Confirm, talk, use |
| L or Escape | Right button | Cancel, or hold to run |
| J | Left button | Look |
| I | Top button or Start | Menu |

## Use the room builder from another program

With the room builder open on `localhost`:

```sh
node bin/bridge.mjs                                # start the bridge, and leave it running
node bin/tsukuru.mjs ops                           # in another terminal: list the operations
node bin/tsukuru.mjs state.get                     # what's in the open room
node bin/tsukuru.mjs view.picture --out room.png   # see it
```

The bridge only accepts programs and pages on your own computer.

## Paint maps with OpenAI

`bin/paint.mjs` has OpenAI paint or edit pictures, which costs money. It needs an API key in `~/.tsukuru/.env`, in your home folder:

```sh
OPENAI_API_KEY=<your key>
```

Never put the key in the project's folder, where it could get committed or deployed. An `OPENAI_API_KEY` environment variable works too, and comes first.

## Where things are

| Folder | Contents |
|---|---|
| `core/` | The engine's modules, and the functions that scripts can use |
| `controllers/`, `pages/`, `components/` | The app's logic, pages and reusable markup |
| `helpers/` | Input, audio, collisions, the camera, storage and the room format |
| `game/` | Roulette:EX: its data, rooms and scripts |
| `kits/` | Rules for a genre |
| `media/` | Characters, music, sounds and other art |
| `bin/` | The bridge, and tools for making and checking maps |
| `codepen/` | The chapel demo |
| `tests/` | Tests |

The pages are made with [Webfoundry](https://www.webfoundry.app), and its runtime is in `webfoundry/`. [`AGENTS.md`](AGENTS.md) is the full guide for working on the project, for people as well as agents.

## Tests

```sh
node --test tests/*.mjs
```
