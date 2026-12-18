# Blender Object Models

Development-only Blender scripts for small course objects. Nothing here runs
in the app: each object writes a committed mesh to
`src/game/course/model-meshes/`, drawn by the Old Valley building kit's own
materials (`src/game/course/course-building-kit-materials.ts`), merged into
the kit's draws. The mesh file's contract (frame, numbers, caps) is the
kit's `KitMeshData` and `KitShadowData` in integers, written by
`objects/_kit.py`.

## Setup

Blender 5.2.5 LTS for Linux x64, unpacked from blender.org's download
mirrors outside the repository (here `~/.local/opt/blender-5.2.5-linux-x64/`),
its tarball's SHA-256 checked against the mirror's. Nothing else: no
add-ons, no Python packages. The export runs headless and bakes with
Cycles on the CPU.

## Commands

From the repository root:

```sh
BLENDER=~/.local/opt/blender-5.2.5-linux-x64/blender
$BLENDER -b --factory-startup --python-exit-code 1 --python blender/export.py                 # write every mesh
$BLENDER -b --factory-startup --python-exit-code 1 --python blender/export.py -- --check      # fail if a mesh is stale
$BLENDER -b --factory-startup --python-exit-code 1 --python blender/export.py -- sack ladder  # only these
```

Run `--check` before committing a model change; a rerun writes the same
bytes. The bake is pinned (CPU, a fixed seed, shadowing kept in 40 steps),
but another processor's arithmetic may still tip a vertex across a step,
so `--check` is exact only on the machine that wrote the files.

## Writing An Object

One module per object in `objects/`, named after its mesh file
(`apple-basket` → `apple_basket.py`), with dimensions as named constants
from the real thing. `build()` returns a `_kit.Model`: its name, its box
(the game's x, y, z in meters, which is also its collision unless the object
is a frame or a prop), its triangle cap, its parts, a stand-in that casts its
sun shadow, and how far its soft shadowing reaches.

A frame (such as the climbing frame, the swing set, the seesaw, the bench, the Long
Table's deck and ramp, the planter troughs, the square's apple lugs and
pump, the roofs' scaffold ramp and door kicker, the crate shop's store and
the board ramp, the fruit cart, the green's long table, the beehives, and
the kids' window ramp)
is drawn over boxes the course already has, solid or driven on, which stay
its collision as parts the game does not draw (the lime's seat, a barrel,
and the birdbath are drawn over a round post). Where a kart drives through
the rest of its box, or a camera sees into it, it is exported with
`cull=False` to keep the faces seen from inside. A prop (such as the back gate, the
garden beds' planting, the pendant lamp, the roofs' carpet, the hammock, a
drift of daisies) does not collide at all; planting is exported with
`cull=False` too, its leaves being seen from both sides. What stands along
the square's terrace is a prop with a part or two where a kart can touch
it: a pot by its rim, a bicycle by its wheels and lower pedal.

- Model in Blender's frame, Z up, standing on z = 0, centered on x and y, its
  front toward −Y; the export turns it into the game's frame (Y up, +Z the
  front, origin at the box's center).
- Each part is a bmesh made with `_kit.new_bmesh()`, its UV0 in meters along
  the grain or weave and its color (linear) painted per corner, turned into
  an object by `_kit.to_object` (smooth, flat, or split above an angle), and
  given a finish: `_kit.timber(board)`, `slatted(board)`, `cloth(pattern)`,
  `concrete()`, `soil()` (garden soil, its scan laid by world position, so
  its UV0 is not read) for the mineral finishes, or `coat(gloss)`.
- The export bakes ambient occlusion over all parts (with a ground unless
  the object has none) into each vertex: the mineral finishes' alpha, or
  darkening the color on `coat`, whose alpha is its gloss. `_kit.set_shade`
  adds shadowing the bake cannot see, such as a split's dark line.
- It then cuts every face no camera can see: a face stays if some point
  outside the object's box, on any side and no nearer than 0.15 m, has a
  clear line to it (`cull=False` keeps every face). Hidden geometry still
  shadows and hides in the bake and the cut, so an unseen filler (a heap,
  a floor) costs nothing unless it shows.
- An object baked with a ground has its foot shaded for standing, so its
  entry in `COURSE_MODELS` says `standing: true`, which keeps it upright
  in the course. An object the course tilts sets `ground=False`, as the
  ladder does.

A module whose name starts with an underscore is shared code, not an object:
`_kit.py` (finishes, the bake, the cut, and packing the file),
`_shapes.py` (lofts through rings and tubes along paths), and what a family
of objects shares: `_crates.py`, `_play.py`, `_yard.py`, `_garden.py`,
`_hall.py`, `_planter.py`, `_crockery.py`, `_lugs.py`, `_square.py`,
`_scaffold.py`, `_roofs.py`, `_store.py`, `_orchard.py`, `_green.py`,
`_living.py`, `_kitchen.py`, `_sunroom.py`, `_footwear.py`, `_plot.py`,
`_veg.py`, `_paved_yard.py`, `_clay_pot.py`, and `_end_yard.py`. `--check`
covers every object, 150 meshes.

The export refuses a mesh over its cap, any vertex outside its box, a
stand-in over 160 triangles, or a part whose finish names no piece.

A new object also needs, in the game: its entry in
`src/game/course/course-models.ts` (box, triangles, `standing`, and
`solid: false` for a frame or a prop), its mesh file's import in
`course-model-mesh-files.ts`, and, if it is
solid, its hit sound in `src/game/audio/race-audio-mapping.ts` (a frame's
parts sound as their own finish). The course format lists its name from the
table. A frame's parts are boxes, or upright round posts, marked
`part: true` in the course, placed where the frame's mesh covers them.

Some models move: the wicket gate's leaf swings, and loose things (the
crockery, skittles, kitchen chairs, footwear, cushions, the mattress,
pots, a watering can, the toy box and wagon, and the play ball) are
knocked about. The course keeps each as a plain loose box or door, and
`COURSE_MOVING_MODELS` (`src/game/course/course-moving-models.ts`) names
the model drawn in its place, whose box must be its own: a chair's model
also draws the back and legs attached to its seat, a right foot is its
left's mirror image, and loose clay pots take the model of their size. Such a model is wholly
`coat(gloss)`, is exported with `ground=False` and `cull=False` since every
side of it is seen, and casts its shadow from its own mesh, not its stand-in.
