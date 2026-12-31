# Flight zones: what was decided, and where to change it

Each of these can be changed later. Where it says "one number", it is one.

**A page of its own.** A zone isn't a room. A room is a canvas as big as its picture, and 500 x 500 tiles of 128 px would be 64,000 px a side. Zones have their own editor (`controllers/zone_editor.js`, in `pages/editor.html`), and share the models, their editor, the swatches and the bridge with rooms.

**Scale.** A tile is 128 px, which stands for about 10 m, so 500 tiles are 5 km. Heights are whole px at the corners of tiles, with the sea at 0 and the seabed at -700 (`DEEP`). x is east, y south, z up. Buildings are a bit too big for that scale, so that they can be recognized from the air.

**Endless borders** (`repeat`, "Endless" in the zone's settings) are on in Twin Forts Strait. The zone goes on over every edge with itself: land, sea, things, plants, shadows, brushes, and what guns aim at. Nothing jumps when you cross an edge. Without it, there's open sea outside. Keep the coasts of islands that touch an edge the same on both sides, which the brushes do by themselves.

**How far one sees** is 280 tiles here (`view`, up to 360), and then it's haze. It has to be well under the zone's size, or one would see the same island twice.

**Land.** Four grids around the camera, each twice as coarse as the one before (`CELLS`, `LEVELS` in `helpers/zone_view.js`). So the cost doesn't depend on the size of the zone. One height for each place, so no caves or overhangs: those would be models.

**Land made of cells.** "Twin Forts 97" is built like Ace Combat 2, going by screenshots of it, and is the way to go. "Twin Forts Strait" is the older kind, shaped freely, and only kept to compare. In a zone with `cells` (`helpers/cells.js`):
- Land is squares of 16 tiles, each with one picture, and only their corners have heights. Hills are few big, flat triangles.
- Coasts come from which corners are land. They go straight, or cut a corner off. Next to the sea, land is flat.
- The sea is flat too: one dark picture, without foam or reflections, up to a hard horizon.
- "sea air" and "city haze" are skies with one tone over everything and a band of clouds along the horizon. Their colors were measured in screenshots.
- Everything is drawn with 32 768 colors and a dot pattern, at about 240 lines, without smoothed edges, and enlarged by a whole number (`grain: 'ps1'`).
- `cells.png` has a square for each kind, 2 cells wide, and the sea. `cells.py` makes it from one painted sheet, so that all kinds share a palette and a scale. Don't mix in pictures from elsewhere: that's what looked bad at first.
- `borders.png` has where two kinds meet. For each pair, 4 by 4 cells are laid so that all 16 ways to meet around a corner are there once. `borders.py` makes sheets like that to have painted, with a color code (`prompt_7a.txt`), and `meet.py` cuts them. The map takes the piece for each corner, and shows it near borders only. Where three kinds meet, it mixes the pairs' pieces. To add a pair: `PAIRS` in `helpers/cells.js`, and `SHEETS` in `borders.py`.
- `_bake` in `zone_view.js` paints all cells into one picture, 128 px a cell, and only again where something changed. Kinds, borders, coasts and roads are blended there, so that every pixel of the ground has one size, and it's drawn from that without smoothing. Don't mix pictures per pixel while drawing: that gave trails of dots between smooth areas.
- The scripts and sheets are in `maps/flight_zones/textures/`.

**Textures.** Most of what one sees from the air is painted, as in PS1 flight games. `land.jpg` has the 15 kinds of ground, 1024 px each, for about 32 x 32 tiles (21 for "town" and "city"). `ground.png` has the 21 pieces (runways, roads, concrete), 128 px each for one tile, made by a script.

The kinds of ground come from aerial photos of the USGS (The National Map), which are in the public domain. They were made to tile, and their colors were matched. Seabed and dark rock are recolored sand and cliff. Then they were repainted as pixel art, with the same layout. The photos, the sheets with prompts, the painted ones, and the scripts (`painted.py` makes `land.jpg`) are in `maps/flight_zones/textures/`, which isn't in git.

Kinds of ground wind into each other and mix at their borders, in the shader. Wild ones are moved here and there, so that they aren't seen to repeat. "farmland", "town" and "city" aren't, or their roads would break, and `growGround` doesn't sow those: paint them where they belong. Pieces are square, and always lie on top.

**Guns and other moving things** are joints in the models: a group with `joint` turns or slides around its place, by itself. `helpers/model.js` describes them, and "Moves by itself" in the model editor makes them. The sentry has a fixed base, then Turn (both braces, around the upright axis), Tilt (the gun between them, -12 to 80 degrees), and Barrels (around their own length, while firing). Names are free, and there's no limit to how many.

**What things do** (`act`): still (as their sliders say), idle (they look around), track, and fire. Guns see 12,000 px far (`REACH` in `helpers/turrets.js`). As there are no planes yet, they aim at the camera. To aim at a plane, give `stepJoints` its place. Shots are only light: nothing is hit or damaged.

**Wreckage** is a state of its own in each model, "Destroyed", and shares nothing with the intact one. Any object can be blown up on the page (B), and repaired. Explosions last 6 seconds and aren't saved, only that something is destroyed. Nothing else does damage yet.

**Fire and smoke** are worked out from the time alone, so nothing is kept between frames, and a wreck that comes into view is already burning. Fires that are small on the screen get fewer puffs. `WIND` in `helpers/zone_view.js` is where smoke drifts. `_burn` has how high it goes and how long it lasts, `_bang` is the explosion.

**No trees.** 3D ones looked bad, so there are none in Twin Forts Strait. The tool for sowing palms, pines, bushes and boulders is still there, and those have no wreckage.

**Shadows.** Hills shade the land, worked out once per change. Things have flat shadows on the ground under them, and none on each other.

**Not there yet:** planes, damage, the game itself playing zones, waves that move ships, and models in a zone's exported file (it only has their names).

## Files

* `library/zones.yaml`: which zones come with Tsukuru, `{ [id]: name }`. `library/zones/<id>.yaml` is what "Export" gives. Those changed on this computer are in IndexedDB, and count first. "Undo all your changes" in the list goes back to the file.
* `helpers/zone.js`: the data and all that changes it, also in Node. `helpers/zone_view.js`: the drawing. `helpers/turrets.js`: joints that move. `helpers/zones.js`: storage. `helpers/zone_harness.js`: the operations for the bridge.

`helpers/flight.js` flies the jet (`library/models/twin_forts/mig_31.yaml`), without page or graphics: speeds, the novice controls, the ground, and how the camera follows. The jet is 14 px a metre, so 250 km/h is 972 px a second. Twin Forts 97 opens far out at sea, about 20 seconds from the air base's coast at that speed, for flying in.
