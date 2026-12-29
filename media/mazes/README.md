# Mazes

First-person mazes of linked rooms, made in `pages/maze-editor.html`. `mazes.json` lists the project's: `{ "<id>": "<name>" }`, each in `<id>.json`. What's changed in the editor is kept in the browser (IndexedDB) and counts before these files. `maze.export --out media/mazes/<id>.json` puts it here.

## Forest Maze

19 rooms with six walls each. From the entrance in the south, the way underground is 8 rooms away, in the northeast.

| Subroom | Rooms | What it is |
| --- | --- | --- |
| Mossy Path | 11 | grass between great trunks, with flowers |
| Elder Tree | 4 | crossings around one huge tree, with arches of roots |
| Treasure Hollow | 3 | dead ends with a chest (states Closed and Open) |
| Way Underground | 1 | the ruin with stairs down |

The stairs and chests don't do anything in a game yet.

## Files

* `forest/paint.py` paints the textures beside it, leaf by leaf: `python3 paint.py [name...]`. Paintings with the same names and sizes can replace them.
* `helpers/maze.js`: the data, geometry, changes and walking. `helpers/mazes.js`: where mazes are kept.
* `helpers/maze-kit.js`: the shapes. `helpers/maze-view.js`: the drawing (WebGL 2). `helpers/maze-plan.js`: the plans.
* `controllers/MazeEditor.js`: the page. `helpers/maze-harness.js`: the same through the bridge.
