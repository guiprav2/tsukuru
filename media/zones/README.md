# Flight zones: what was decided, and where to change it

Each of these can be changed later. Where it says "one number", it is one.

**A page of its own.** A zone isn't a room. A room is a canvas as big as its picture, and 500 x 500 tiles of 128 px would be 64,000 px a side. Zones have their own editor (`pages/zone-editor.html`), and share the models, their editor, the swatches and the bridge with rooms.

**Scale.** A tile is 128 px, which stands for about 10 m, so 500 tiles are 5 km. Heights are whole px at the corners of tiles, with the sea at 0 and the seabed at -700 (`DEEP`). x is east, y south, z up. Buildings are a bit too big for that scale, so that they can be recognized from the air.

**Endless borders** (`repeat`, "Endless" in the zone's settings) are on in Twin Forts Strait. The zone goes on over every edge with itself: land, sea, things, plants, shadows, brushes, and what guns aim at. Nothing jumps when you cross an edge. Without it, there's open sea outside. Keep the coasts of islands that touch an edge the same on both sides, which the brushes do by themselves.

**How far one sees** is 280 tiles here (`view`, up to 360), and then it's haze. It has to be well under the zone's size, or one would see the same island twice.

**Land.** Four grids around the camera, each twice as coarse as the one before (`CELLS`, `LEVELS` in `helpers/zone-view.js`). So the cost doesn't depend on the size of the zone. One height for each place, so no caves or overhangs: those would be models.

**Textures.** Most of what one sees from the air is painted. `land.png` has the 12 kinds of ground, 256 px each for 4 x 4 tiles, and `ground.png` the 29 pieces (runways, roads, concrete, fields, rooftops), 128 px each for one tile. Both were made by scripts, and can be painted over, square by square, as long as things stay in place and tile. Light comes from the north-west in them. Kinds of ground have rough borders, drawn by the shader. Pieces are square, and always lie on top. A painted house is as big as a real one, so that the few real ones fit in.

**Guns and other moving things** are joints in the models: a group with `joint` turns or slides around its place, by itself. `helpers/model.js` describes them, and "Moves by itself" in the model editor makes them. The sentry has a fixed base, then Turn (both braces, around the upright axis), Tilt (the gun between them, -12 to 80 degrees), and Barrels (around their own length, while firing). Names are free, and there's no limit to how many.

**What things do** (`act`): still (as their sliders say), idle (they look around), track, and fire. Guns see 12,000 px far (`REACH` in `helpers/turrets.js`). As there are no planes yet, they aim at the camera. To aim at a plane, give `stepJoints` its place. Shots are only light: nothing is hit or damaged.

**Wreckage** is a state of its own in each model, "Destroyed", and shares nothing with the intact one. Any object can be blown up on the page (B), and repaired. Explosions last 6 seconds and aren't saved, only that something is destroyed. Nothing else does damage yet.

**Fire and smoke** are worked out from the time alone, so nothing is kept between frames, and a wreck that comes into view is already burning. Fires that are small on the screen get fewer puffs. `WIND` in `helpers/zone-view.js` is where smoke drifts. `_burn` has how high it goes and how long it lasts, `_bang` is the explosion.

**No trees.** 3D ones looked bad, so there are none in Twin Forts Strait. The tool for sowing palms, pines, bushes and boulders is still there, and those have no wreckage.

**Shadows.** Hills shade the land, worked out once per change. Things have flat shadows on the ground under them, and none on each other.

**Not there yet:** planes, damage, the game itself playing zones, waves that move ships, and models in a zone's exported file (it only has their names).

## Files

* `zones.json`: which zones belong to the project, `{ [id]: name }`. `<id>.json` is what "Export" gives. Those changed on this computer are in IndexedDB, and count first. "Undo all your changes" in the list goes back to the file.
* `helpers/zone.js`: the data and all that changes it, also in Node. `helpers/zone-view.js`: the drawing. `helpers/turrets.js`: joints that move. `helpers/zones.js`: storage. `helpers/zone-harness.js`: the operations for the bridge.
