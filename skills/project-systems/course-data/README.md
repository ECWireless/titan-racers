# Course Data System

**Maturity:** Validated (PR 2.3.1, extended by PR 2.4.2 and PRs 4.4.2–4.4.8).

## Purpose And Scope

This node documents the implemented Titan Racers course-data foundation. It
combines the engine-independent
[`course-editing`](../../game-concepts/course-editing/README.md) standard with
the PlayCanvas mapping in
[`tools/playcanvas-ammo/course-editing`](../../tools/playcanvas-ammo/course-editing/README.md).

The system owns the portable course-document contract, strict runtime
validation, canonical serialization, source-controlled rough-course seed,
stable authored IDs, start/checkpoint records, bounded primitive definitions,
semantic collision roles, placement in the habitat enclosure, diagnostic
availability, and construction of static PlayCanvas course entities.

Database revisions, authentication, and authorization are now owned by
[`identity-course-persistence`](../identity-course-persistence/README.md).
Active race progression and checkpoint recovery are owned by
[`race-progression`](../race-progression/README.md). This node still does not
own editor commands or persistence UI.

## Source Ownership

- `src/game/course/course-document.ts` defines strict Zod legacy schemas and the
  canonical version-sixteen schema, deterministic legacy normalization,
  cross-document ID and checkpoint-order refinements, gate-face direction
  alignment, canonical sorting, serialization, inferred TypeScript types, and
  validated seed export.
- `src/game/course/course-ids.ts` keeps the permanent sandbox, the official
  courses with bundled seeds, and `RACE_COURSE_IDS`, the one list of
  courses players race, in the order shown (the first is offered alone
  when the others cannot be known; every listed course has a leaderboard;
  the sandbox stays off it). `src/server/offered-courses.ts` and
  `GET /api/courses` answer the listed courses a player is offered:
  only published ones in production, and in development builds also
  unpublished ones, from their seeds. `course-publication.ts`
  validates protected publication and privacy-minimized public runtime shapes.
  `src/components/play-home.tsx` fetches the chosen course's published
  revision, and its board ghost alongside, once the karts are on offer. The
  kart's tap reuses both for three minutes, asks again for a load that
  failed, and asks for the ghost again if the Ghost setting or the linked
  racer changed. Home's preparation starts on the bundled seed and moves to
  the published document only if its content differs.
- `src/game/course/rough-course.v16.json` is the canonical portable rough-course
  sandbox seed. It contains the start/finish gate, three ordered checkpoints
  whose gates reach from the infield into the grass, with directed gate and
  recovery data, an infield barrier, ordinary surfaces and objects, camera
  fixtures, and opt-in collision fixtures.
  It permanently restores only course ID `rough-course`; the official
  Falls View Park document uses the distinct ID `falls-view-park`, seeded by
  `falls-view-park.v16.json`. Its route is the plan's and the visual
  identity's to describe (PR 4.4 in
  [the implementation plan](../../../IMPLEMENTATION_PLAN.md);
  [visual identity](../../../docs/visual-identity.md#course-surfaces)). The
  seed keeps these invariants: it stands 0.9 m above the habitat floor
  (`enclosure.placement.height`), so the floor stays below the chase camera
  at every wall; its perimeter walls reach 1 m below the park's ground, to
  the floor of its clearing outside them; its drivable lawn is 20 m tiles,
  0.5 m deep; its storm drain is the narrowest standard culvert every
  official kart fits through; its crowd barriers are kits, each its kick
  plank; its north tunnel's door 4 hangs on its hinge before a store room
  that leads nowhere, where The Lucky Lady's poster hangs and the things
  on its floor come loose in a race
  ([course interactables](../course-interactables/README.md));
  and its levee kicker, centred on the crest in its first quarter,
  lands the slowest and fastest official karts back on the crest
  (`tests/home.spec.ts`). Course pictures for home's course choice are static
  captures in `public/images/courses/`, mapped in
  `src/components/home-steps.tsx`.
  `BUNDLED_COURSE_DOCUMENTS` maps each official course to its seed.
- `src/game/course/longeron-crossing.v16.json` seeds the village course,
  `longeron-crossing`, at the agreed layout's sizes. All eight beats are
  drawn by the building kit, park pieces, and modelled objects over the
  layout's solids, and the house's ground floor is furnished rooms. Players
  are offered it
  once it is published; until then only development builds offer it, from
  this seed.
  It is never edited by hand: `src/game/course/longeron-crossing-blockout.ts`
  builds it from the layout's coordinates, section by section in lap
  order, then the gates and their recovery poses, and
  `pnpm course:longeron-crossing` (`scripts/build-longeron-crossing.ts`)
  writes it in canonical form and validates it. Its frame is +x sunward,
  toward the falls, and +z toward the valley's centre line; Market Lane's
  centre line is z 0 and its chalk line is at x 88. Each group of objects
  carries a comment saying who put it there and why. The kids' chalk arrows
  come from one helper (`chalkArrow`).
- `src/game/enclosure/course-sites.ts` keeps each valley course's
  enclosure, so the others in its valley show it in their distant view;
  `tests/course-sites.spec.ts` fails until a site is updated with its seed.
- `src/game/course/course-clearing.ts` builds the habitat floor of a course's
  clearing from the enclosure model: outside the course's footprint, out to
  the clearing's 220 m edge, strips across the curve at most 10 m wide (their
  chords sag at most 3.1 mm) cut into pieces at most 20 m long along the
  axis, each a 0.5 m slab whose top is the drawn ground; at the edge the
  slabs run a little past it, under ground the fence closes off. Round a
  village the ground is graded (`getClearingGround`): level with the
  course's ground (y 0) at the footprint's edge on every side, it eases
  (smoothstep, by distance to the footprint, so corners are rounded) to the
  floor's own curve over an 8 m verge, inside the 9 m the orchard's trunks
  keep clear. The verge's pieces are cut finely (0.8 m across the grade, 5 m
  along the twisting east and west verges) and each slab takes its quad's
  best plane, so no step over 5 mm opens between slabs. Inside a village's
  footprint it lays grass 5 mm below the paving (`COURSE_VILLAGE_GRASS_SINK`)
  in cells of about 5 m, leaving out each cell the course's own level ground
  covers and cutting it clear of ground sunk below it; it drives and sounds
  as short grass. `getCourseClearingGround` caches the ground by content
  (enclosure and the ground the objects lay), so a race finds what the home
  screen warmed. A sunk box turned off the axes costs hundreds of grass
  pieces about its edge: keep sunk ground square to the village. A park's
  ground is its floor, unchanged. It also
  builds the park fence ringing the clearing 215 m out, inside the belt of
  trees: weld-mesh panels 1.2 m high between 60 mm posts every 2.5 m, plumb
  to the floor, with a 0.1 m collider (the thinnest solid obstacle) for each
  pair of panels, from the floor to the posts' tops.
  `addCourseClearing` (in `build-rough-course.ts`) draws them
  ([scene lighting](../scene-lighting/README.md)) and adds a static body per
  slab, which supports karts as lawn grass and resolves straight to it, so
  the surface lookup never scans the clearing's slabs, and a static obstacle
  per fence collider. The editor draws neither. A village with a lane
  (below) gets a field gate where the lane meets the fence: the mesh and
  posts across its 3.9 m opening give way to a lath field gate. Hung as doors
  by the course's document (`COURSE_CLEARING_GATE_DOOR`), it opens onto the
  [back road](../back-road/README.md); otherwise it is drawn only and the
  fence's colliders stay whole.
- `src/game/course/course-orchard.ts` lays out a village's orchard (ORCHARD in
  `habitat-land.ts`): apple trees in rows 8 m apart along its lane, 5.5 m
  apart in a row, the lane midway between two rows; trunks 9 m clear of the
  footprint, an 8 m headland inside the fence, out to 262 m; each trunk keeps
  3 m at the bark from anything built or paved and 4 m from park trees
  (`COURSE_ORCHARD`), and stands on the graded ground. It builds the
  trees' cards (one mesh; drawn as `scene-lighting` describes), the lane's
  asphalt strip over the floor, and the grass's shade image.
  `getCourseOrchard` keeps the trees, cards, and shade per page by the
  course's content, so home's preparation fills them and a race uploads them.
  `course-orchard-scene.ts` draws them: the cards, shade, and trunk colliders
  (one static body for the trunks inside the fence, all one shared cylinder;
  without the images, none of the three, so no kart hits an unseen trunk) grow after the first frame with the park;
  the lane and gate batch with the clearing. Its images
  load only for a village: the home page fetches them once a village is the
  chosen course, the race page otherwise. Longeron Crossing's back street
  runs on flat as the lane to the footprint's edge (`back-street-lane`, off
  the lap, cut into the yard's concrete like every laid patch: paving laid
  under asphalt is drawn over it from a distance), where the strip starts
  level with it and climbs the graded verge.
- `src/game/course/build-rough-course.ts` projects a validated document into
  PlayCanvas visual, collision, rigid-body, tag, group, and mask state. It
  returns stable-ID entity maps plus two explicit sandbox obstacle lookups used
  by reset-clearance checks and the non-production scene test adapter.
- `src/game/course/course-kits.ts` builds the boxes a kit draws about its
  object (a crowd barrier's steel frame about its plank) and merges them
  into one mesh's streams; the builder draws it under the object's entity
  in its steel finish, so the editor and race show it alike. A handwheel
  or elbow instead replaces its round, in the round's own finish.
- `src/game/course/course-bevel.ts` builds a bevelled box or round in
  metres and fits it to the unit primitive its entity scales, so a chamfer
  keeps its width and 45° on any size; `course-sign.ts` draws the signs'
  letters once per page into a coverage atlas and lays a sign's letters on
  its front face.
- `src/game/course/course-arc.ts` generates an arc's smooth surface and its
  collision boxes from its dimensions, at 3 mm visual and 5 mm collision
  tolerance; the builder turns them into a render mesh and static box bodies.
- `src/game/course/course-visual-policy.ts` owns the depth-bias tiers that
  order coplanar surface layers, maps material keys to them, and decides which
  thin layers draw only their top face. It also finds a course's worn line
  of brick (`getCourseBrickWear`): down its longest drivable brick path,
  square to the axes; no other course has one. `course-fence.ts` tells a
  close-board fence's run, post, capping, and gate leaf apart by size and
  builds each one's mesh for the `fence` finish.
- `src/game/course/course-surface-materials.ts` creates the course finishes
  shared by the race and editor (see
  [scene lighting](../scene-lighting/README.md)) and the top-face meshes.
- `src/game/course/course-tree-geometry.ts` builds the planted beds' trees
  (where each stands, its three variants' bark, leaf sprays, and stake, and
  its one collider box round stem and stake) from a validated document,
  deterministically, and `course-hedge-geometry.ts` each hedge's clipped
  form: its boughs and the dark core its box draws. Unturned hedge boxes of
  one thickness and height whose ends meet grow as one hedge
  (`getCourseHedgeJoins`); a box raised over a slot through a hedge's foot
  takes the hedge's form and shows a cut underside and ends
  (`createCourseHedgeCutGeometry`). A hedge under 1.5 m
  (`COURSE_LOW_HEDGE_HEIGHT`) is drawn closer and fuller: smaller boughs,
  deeper, to the ground, over a core drawn in their leaves. `course-trees.ts` draws
  them (see [scene lighting](../scene-lighting/README.md)) and adds the static
  colliders, which carry no `obstacle` tag, so the chase camera looks past
  trees.
- `src/game/course/course-park-geometry.ts` builds the seven park pieces
  (bench, litter bin, shade tree, ornamental tree, apple tree, shrub, flower
  bed) in metres, each with its collision boxes; trees, shrubs, and beds
  vary by a seed. An apple tree is at most 720 triangles and collides as its
  trunk. It also grows the climbing rose over the `rose-pergola` model's
  frame (`buildParkRoseClimber`), which `course-park.ts` builds with the
  park. `course-park.ts` gives each piece its object's ID as that seed and
  merges a course's pieces by finish, with their boxes in place;
  `course-prewarm.ts` prepares that, and `course-trees.ts` draws and
  collides it, behind a race's loading screen once its first frame is
  drawn (see [scene lighting](../scene-lighting/README.md)). Only a tree's trunk
  omits the `obstacle` tag.
- `src/game/course/course-building-kit-geometry.ts` builds a house row or arch house (no
  PlayCanvas, so node specs run it): the row split on a 1.2 m grid into
  seeded houses, never two alike nor neighbours in one wash, each house's
  walls, openings, door, fixtures, and front step (set into its doorway,
  flush with the wall), then the shared roof, gables, and a low-triangle
  shadow stand-in. `course-building-kit-pieces.ts` builds the other pieces.
  The kit has no colliders of its own: a piece collides as its box, or an
  arch house as its parts, placed round the passage
  `course-building-kit-passage.ts` gives. `course-building-kit-cottage.ts`
  builds the long cottage, whole or open on its ground floor (`planCottage`,
  `estimateCottageTriangles`). `course-building-kit.ts` grows a
  document's rows house by house, merged by finish in 60 m blocks (offset
  half a block, so a street on a course axis keeps both sides in one);
  `course-prewarm.ts` prepares it and `course-trees.ts` draws it after the
  park pieces.
- `src/game/course/course-math.ts` has the vector and seeded-random helpers
  the geometry builders share. It imports nothing, so the document module
  can plan a kit piece, to count its triangles, without an import cycle.
- `src/game/course/course-models.ts` is the one list of modelled objects
  (`COURSE_MODELS`): each one's box in metres, its mesh's triangles, whether
  it only stands upright, and whether it is solid. It also plans the goods
  beneath a market stall's counter (`planMarketStallGoods`), so the stall's
  build and its triangle count share one plan. It has no PlayCanvas and no
  mesh import, so the document module reads it. `course-model-meshes.ts`
  decodes each committed mesh file (`model-meshes/<name>.json`, written by
  the Blender scripts in [`blender/`](../../../blender/README.md)) once. The
  files are large (150 of them; their chunk is about 11.5 MB, 2.0 MB gzipped), so only its dynamic import
  reaches `course-model-mesh-files.ts`, which lists them: whatever builds
  kit geometry or a moving model's mesh first awaits
  `loadCourseModelMeshes()` when `needsCourseModelMeshes(document)`. The
  race awaits it beside its textures and Ammo, the home screen starts it
  as the course is chosen, the editor plants the kit when it arrives, and
  a Node spec calls it in `beforeAll`. Falls View Park never fetches them.
  `course-building-kit.ts` merges each placed object into the kit's blocks,
  turned as its box is (`tests/course-models.spec.ts`).
- `src/game/course/course-moving-models.ts` names the loose and door types
  drawn as a model (`COURSE_MOVING_MODELS`: the wicket gate, crockery,
  skittles, chairs, footwear, cushions, the mattress, pots, watering can,
  toy box and wagon, and ball). The document keeps each as a plain loose
  box or door; where that box is its model's size, the race draws the model
  on the thing's own entity, in the kit's coat (indoors, its indoor coat),
  in the `course-loose` batch. A type may list several models, one per size
  (the clay pots); a loose thing with parts attached is matched with them,
  so a chair's seat draws its back and legs (`getCourseAttachedParts`). A
  right foot, and a door hung on its left, are drawn as the model's mirror
  image. The editor draws the box.
- `src/game/course/course-water.ts` finds a document's water boxes and their
  flow, and tells the race when a kart's centre of mass is under water, so
  it is drowned and recovered.
- `src/game/course/course-bicycle-geometry.ts` builds the two parked
  bicycles at real size in precomputed leaning poses; `course-trees.ts`
  draws them in place of their boxes and adds static colliders built from
  their geometry below 0.35 m, untagged like the trees'.
- `src/game/course/build-course-lighting.ts` projects the enclosure's sun
  into one shadow-casting directional light.
- `src/game/enclosure/island-three.ts` owns the approved enclosure registry,
  placement limits, and the enclosure frame and sun direction in course
  coordinates ([Island Three](../../../docs/island-three.md)).
- `src/components/solo-time-trial-canvas.tsx` reads the validated start transform,
  accepts a validated course document, passes repository-owned material
  instances to the builder, and projects the same published document through
  course geometry, start, collision, and lighting construction.
- `tests/course-arc.spec.ts` owns the arc generator: segment counts, chord
  error, normals and winding, and collision boxes that meet on the outer face.
- `tests/course-trees.spec.ts` owns tree placement, colliders, size,
  triangle budget, winding, and a hedge's bough coverage, form, and core.
- `tests/course-clearing.spec.ts` owns the clearing's floor and fence: every
  vertex on the habitat floor, slab tops within the sagitta, no ground inside
  the footprint, support everywhere outside it, and a closed fence whose
  colliders stand on the floor and hold its panels; and a village's verge:
  level at the edge, on the floor at its outer end, monotonic between, its
  grass on the grade, and no step between its slabs.
- `tests/course-orchard.spec.ts` owns the orchard and the lane: rows on
  their spacing, clear of the footprint, lane, headland, and fence; the
  trunk count; the cards' winding; the lane's path through the gate and its
  flat start, as wide as the laid lane; the lane's validation; pins on a
  park's light and trees; and the shell shader, a park's the base and a
  village's changed only where the orchard replaces it.
- `tests/course-detail.spec.ts` owns the generated details: crowd-barrier
  frames, bevels, handwheels, elbows and their collision against the pipe
  drawn, sign lettering, and timber grain.
- `tests/course-water.spec.ts` owns water volumes and drowning;
  `tests/course-bicycle-geometry.spec.ts` owns the bicycles' build, poses,
  colliders, and their contact with the crest's rail and wall.
- `tests/longeron-crossing.spec.ts` owns the village: the seed is what its
  layout builds, recovery and the grid are on open pavement, and the
  dressed beats' models stand over their parts.
- `tests/course-building-kit.spec.ts` owns the kit: its pieces' build, their
  triangle estimates, and the dressed beats' triangles and draws.
- `tests/course-document.spec.ts` owns schema, seed, catalog, stable-ID,
  checkpoint-order, canonical round-trip, invalid-input, and retained-geometry
  assertions.
- `tests/home.spec.ts` verifies runtime construction and all retained gameplay,
  collision, camera, pause, test-adapter, and supported-viewport behavior.

## Document Contract

Canonical version sixteen is strict JSON using metres, Y-up positions, and Euler
degrees. It contains:

- literal schema version `16`;
- a stable course ID and name;
- one stable start ID, transform (the start/finish gate), bounded start-gate
  half-extents, and a spawn distance (0–10 m) placing the kart behind the gate
  along its heading; legacy courses normalize to 0 and the editor marks the
  spawn;
- one enclosure reference (`id`, `version`) with its placement (`axial`,
  `azimuth`, `heading`, `height`) and the mirror angle (5–90°) that sets the
  time of day, validated against the enclosure registry;
- one-to-256 checkpoints whose explicit order must match a contiguous array
  order starting at one, each with bounded oriented half-extents, a normalized
  gate-face direction, and a recovery transform; and
- one-to-5,000 course objects.

Every addressable start, checkpoint, and object ID is unique
across the complete document. IDs use lowercase kebab-case and are independent
of PlayCanvas entities.

Visual primitives are box, cylinder, and (from version fourteen) sphere. Each object owns category,
availability, editor eligibility, transform, visual primitive, positive scale,
and semantic material. Optional collision data independently owns a box or
cylinder shape, local transform, physical dimensions, semantic role, friction,
restitution, and a versioned `surfaceMaterial` reference. Visual material never
selects tire grip. An object marked `lamp: "floodlight"` is a floodlight's mast:
`course-lamps.ts` adds the arm, luminaire, and spot light on its top, reaching
along its local -Z. A course has at most twelve floodlights
(`COURSE_LAMP_LIMIT`). An object marked `lamp: "tunnel"` is a tunnel
luminaire's housing, with its lens and downward light beneath it, and
version eight's `lamp: "work"` is the youth's battery work light, hung
the same way. Tunnel and work lamps, and version sixteen's household lamps,
are indoor lamps: a course has at most
twenty-four (`COURSE_INDOOR_LAMP_LIMIT`; sixteen before version eight, and
twenty before version twelve), counted
apart from the floodlights. Version six also adds `indoors: true`, for objects lit only by
indoor light (tunnel and work lamps stand indoors, floodlights and street
lamps outdoors), and
`overhead: true`, for roofs and the earthworks over them, which the editor
can cut away and which never support a kart (from version ten, outdoor ones
may); a kart beneath an object that
is both counts as indoors.

Version six adds arcs. An arc's visual has no scale: `visual.arc` holds its
inner radius (≥ 0.05 m), width (≥ 0.1 m), height, and sweep (up to 360°), with
an outer radius of at most 200 m and a width of at most 16 times its inner
radius (which bounds its collision boxes). It sweeps about the object's origin, at its
base, from local +X toward local −Z, so bends that share a centre share a
position. Its collision is `{ shape: "arc" }` with friction, restitution, a
surface material, and the solid-obstacle role only; arcs and only arcs collide
as arcs, and lamps never stand on them. Segment counts and collision boxes are
derived at build time, never stored. `isCoursePrimitiveObject` narrows to the
box and cylinder objects that have a scale.

Version seven adds the `timber`, `mulch`, and `hedge` finishes and planted
beds. `planting: { along, across }` (0.5–20 m) on an outdoor box that is not
a lamp or roof grows young trees on its top, in rows along its local X
`along` apart, the rows `across` apart along its local Z
(`getCoursePlantingGrid`). A `hedge` finish must also be an outdoor box that
is not a lamp or roof; its sides and top count 24 leaf sprays a square
metre, drawn as one bough for every two. A course holds at most 2,000 trees
(`COURSE_TREE_LIMIT`) and 40,000 hedge sprays (`COURSE_HEDGE_SPRAY_LIMIT`).

Version eight adds the `concrete`, `gravel`, and `water` finishes, work
lamps, and parked bicycles. Water is an outdoor box without collision that
is not a lamp, roof, or bed: its top is the surface, its volume the water a
kart drowns in, and the bed beneath is its own colliding object, drawn in
`gravel` (the water blends over gravel's colour).
`bicycle: "hardtail" | "bmx"` (`COURSE_BICYCLES`) marks an upright outdoor
box without collision as a parked bicycle, drawn centred in it on its floor;
in a race the box is disabled, and the bicycle draws and collides as its
own shape. Each bicycle's pose leans on what the seed stands it against, so
it only rests naturally there.

Version nine adds `lamp: "street"`: an outdoor cylinder column that is not
an overhead object, with at most eight per course (`COURSE_STREET_LAMP_LIMIT`),
counted independently of floodlights and indoor lamps. Its arm, lantern, and
warm-white light are owned by [scene lighting](../scene-lighting/README.md).
Version-eight documents upgrade unchanged in memory; stored revisions stay
immutable. The schema change needs no database migration.

Version ten adds `enclosure.clearing.footprint`, the course's own footprint
(`min` and `max` corners in course x and z). With it, the habitat floor of
the course's clearing is drawn and drivable outside the footprint
(`course-clearing.ts`); without it, nothing outside the course exists. The
footprint stays within 200 m of the placement,
and the course must be turned square to
the axis, so the footprint meets the floor along straight edges. Falls View
Park's footprint is its perimeter walls' outer faces. Version ten also lets
outdoor overhead objects, earthworks over a roof, support karts; an indoor
roof still never does. Version-nine documents upgrade unchanged. Version
fifteen lets the clearing name its `setting`, `"park"` (when absent) or
`"village"`; a village changes the ground the habitat light bounces off
inside the footprint
([scene lighting](../scene-lighting/README.md)). Longeron Crossing is a
village; the editor keeps the setting as it finds it. A village may also
name a `lane`: the point on a footprint edge (clear of its corners by 3 m)
where its lane leaves, square to that edge, for the valley road. With a
lane, its clearing is an orchard (`course-orchard.ts`).

Version eleven adds `kit: "crowd-barrier"` (`COURSE_KITS`), equipment
drawn about an upright box that is not a lamp, roof, bed, bicycle, hedge,
or water. A crowd barrier's box is its kick plank; its steel frame
(`course-kits.ts`) stands on the plank's base, as long as the plank, its
infill bars no more than 110 mm apart, so no kart fits through. Its
collider is the panel the frame fills (`getCrowdBarrierCollisionBox`): as
long and tall as the frame, and 100 mm deep, the thinnest solid obstacle
kart physics allows. `kit: "handwheel"` draws a valve's handwheel
(rim, hub, four spokes) in place of a round cylinder with no collision, and
`kit: "elbow"` a pipe's 90° long-radius bend (1.5 diameters) in place of a
uniform one as wide as the pipe, joining a pipe along local +Y through the
corner at its origin to one along local +X. An elbow collides as its bend,
`collision: { shape: "elbow" }` (cylinders along chords of the bend, as many
as keep them within 4 mm of the pipe drawn, as a solid obstacle; at most 2 m
across), or not at all; nothing else collides so.
Version eleven also adds the `kerb` finish, sidewalk concrete apart from
walls' cast concrete; `visual.bevel`, a chamfer up to 5 cm wide along a
solid box's or round cylinder's edges (never a surface, timber, kit, or
bicycle), drawn up to 45% of its thinnest side; and `sign`, up to 12
letters, digits, spaces, full stops, and hyphens, starting and ending with
one that is not a space, painted
in its finish on the local +Z face of a box at most 10 mm thick with no
collision, kit, or bevel. Version-ten documents upgrade unchanged.

Version twelve adds `door`, which hangs an upright box colliding as a
solid box, unturned on it, on a hinge (`course-doors.ts`): `type`, a versioned door type
(`course-door-types.ts`) giving its mass, any latch, and hinge friction;
`hinge`, its local −X (`left`) or +X (`right`) edge; `opens`, toward its
local +Z (`front`) or −Z (`back`) face; `stop`, 10–170°; and an optional
`lamp`, an indoor lamp that no other door names, dark until the door opens.
`attachedTo` names the door a part is drawn on: it moves with the door and
never collides. `poster` (a versioned print, `course-posters.ts`) draws
its print, drawn by code once per page at up to 512 × 768 texels, as one
quad over a box's local +Z face. The box is in the print's shape within
2%, at most 10 mm thick, never collides, and is nothing else: not a door,
lamp, roof, bed, bicycle, kit, or sign, and not bevelled. Each print is
one texture and one draw. Version-eleven documents upgrade unchanged.

Version thirteen adds `park: "bench" | "bin" | "shade-tree" |
"ornamental-tree" | "shrub" | "flower-bed"`. Each is an upright outdoor box
without authored collision or another marker. Its box encloses the piece,
which stands on the box's base, turned by its yaw, and is its size in
`COURSE_PARK_SIZES`. The race draws the piece and its colliders in place
of the box; the editor keeps the box, unseen, to select, move, and turn,
as for bicycles, and redraws the piece when a move ends. Version-twelve
documents upgrade unchanged.

Version fourteen adds `loose: { id, version }`, a versioned loose type
(`course-loose-types.ts`: a real thing's mass, friction, and restitution),
which a kart knocks about in a race
([course interactables](../course-interactables/README.md)). A loose
object collides as a solid box, cylinder, or sphere, is not attached, and
is nothing else (no door, lamp, park piece, kit, or the like). Its parts
name it in `attachedTo`: they move with it as one body, and may collide as
part of it or not at all; the type's mass is the whole body's. A course
has at most 128 loose things (`COURSE_LOOSE_OBJECT_LIMIT`), and only a
standard object (not a collision-test fixture) may be loose or a loose
thing's part. Version fourteen also adds the sphere: drawn at its uniform
visual scale (its diameter), colliding at its collider's `radius`, which
is authored to match. It is round, unbeveled, and not timber, a hedge, or
water. Version-thirteen documents upgrade unchanged.

Version fifteen adds the Old Valley's building kit to the same `kit` field
(`COURSE_BUILDING_KITS`): `house-row`, `workshop`, `hall` (an open hall's
roof slab), `turret`, `lean-to`, `market-stall`, `yard-wall` (along its
box's longer side), and `arch-house` (a short house row with a passage
through its middle). Each is a standard, upright box, at any yaw, drawn as
that building (`course-building-kit-geometry.ts` builds the house row and
the arch house, `course-building-kit-pieces.ts` the rest, from the box's
size and the object's ID; its +Z face is the front, its foot the box's foot)
while it collides as that solid box, its collider matching it; an arch house
does not collide, its solid walls being parts (below). Sizes keep to each
piece's limits, one table for every piece (`COURSE_BUILDING_KIT_LIMITS`, a
turret's x = z) that validation and the specs both read; a course's pieces
together stay under `COURSE_BUILDING_KIT_TRIANGLE_LIMIT` (280,000), each
counted by `estimateCourseBuildingKitTriangles`: a house row and a market
stall from the plan their ID seeds, the others from their size alone, as the
costliest plan of that size. The kit spec holds every estimate above what is
built. Park pieces (the engine-drawn rose among them), hedge leaves, the
clearing's grass, and the orchard's cards are not counted. A piece is nothing else: not indoors, overhead (but a hall's roof), a
lamp, planting, a park piece, door, loose thing, part, or sign, nor a hedge,
water, line, hazard, or timber. The race hides the box and draws the
building (`course-building-kit.ts`, which also keeps neighbouring stalls'
awnings apart); the editor keeps the box to select, move, turn about Y, and
resize, its collider following exactly and a turret staying square.
Version-fourteen documents upgrade unchanged.

Version sixteen adds modelled objects: `model`, a name from `COURSE_MODELS`,
marks a standard box of exactly its model's size as that object. A
**solid** model (a sack, a crate, the market cross) collides as that solid
box, its collider matching it. One marked `solid: false` does not collide: a
**frame** (the climbing frame, the Long Table's deck) is drawn over parts a
kart meets, and a **prop** (a back gate flush in its wall, a hanging lamp)
has none, or one or two where a kart can touch it. A model that is not
solid, or is marked `standing` (a sack, a basket), only stands upright, at
any yaw; the others, such as the ladder, take any rotation. A modelled
object is nothing else: not a kit piece, bevelled, overhead, loose, a door,
lamp, sign, or park piece. Its mesh's triangles count toward
`COURSE_BUILDING_KIT_TRIANGLE_LIMIT` with the kit's pieces, as does a model
drawn on a moving thing (`estimateCourseObjectTriangles`). The race hides the box and draws the mesh
with the kit; the editor keeps the box to select, move, and turn as its
model allows, never resizes it, and offers none to add (a seed's generator
places them, as `longeron-crossing-blockout.ts` does). **A published model's
size never changes:** a stored document naming it at the old size no longer
validates, so the course fails to load. A new size is a new model.

`part: true` marks a solid that another piece draws whole: an arch house's
walls, a climbing frame's legs, a table's top. It is a standard outdoor
box, upright or tilted, solid or driven on, or an upright round post,
solid, colliding as itself. It is nothing else, and its finish is not
hedge, water, line, or hazard. The race and editor do not draw it and it
casts no shadow, but it collides, sounds (as its own finish), and travels
in rooms as the plain box or post it is. Validation cannot tell whether a
mesh covers it, so a course's own spec does.

Version sixteen also adds two level ground finishes: `earth`, beaten bare,
which drives as paving, and `sand`, which goes with `surface.sand@1`.
Version-fifteen documents upgrade unchanged.

Version sixteen's furnished house adds more, all optional, so earlier
version-sixteen documents load unchanged:

- **Rooms.** `lamp: "household"`, a house's ceiling fitting or pendant,
  is an indoor lamp, sharing their limit. A course's interiors are of one
  kind (`getCourseInteriorKind`): rooms, when it has a household lamp, or
  tunnels; never both, so household lamps never stand with tunnel or work
  lamps. A course of rooms has a level indoor roof, whose longer side gives
  the rooms' axis (`getCourseRoomAxis`), and rooms sound as rooms
  (`getAmbienceMix` in `src/game/audio/ambience-mapping.ts`). The editor
  refuses tunnel and work lamps on a course of rooms. Modelled objects, frames, props,
  and loose things drawn as models may stand indoors.
- **Finishes:** `plaster`, `paint`, and `clayTile` (a quarry-tiled floor)
  for rooms; `glass`, a pane in a glazed opening, a standard outdoor box
  with no collision that is nothing else; `fence`, a close-board fence's
  boxes; `flagstone`; and `brick`, herringbone pavers that drive and sound
  as paving.
- **Kit and park:** the kit's `cottage` and `open-cottage` (a cottage open
  on its ground floor, not colliding, its walls parts), 7.2–9 m along the
  front, 5.1–6.2 m to the eaves, and 12–20 m deep; a workshop up to 13 m
  deep; and the park's `apple-tree`.
- **Hedge sprays.** A hedge box under 1.5 m counts 3.6 times its sprays
  toward `COURSE_HEDGE_SPRAY_LIMIT`, for the boughs it draws, when a
  revision is saved (`assertCourseHedgesWithinLimit`); a stored revision is
  read with every hedge counted once, as it was saved.

Coordinates and dimensions are finite and bounded to the accepted authoring
envelope. Unknown fields and unsupported enum values fail rather than being
silently stripped. The complete document validates before scene construction.

## Legacy Normalization

Stored revisions are immutable, so `parseCourseDocument` keeps strict
version-one to version-fifteen schemas and normalizes them in memory to
version sixteen; canonical serialization and every new save use version
sixteen. Version four allows mirror angles only up to 85° and no lamps,
version five no indoor, overhead, or arc objects and no tunnel lamps, and
version six no planting or hedges and at most eight floodlights, and version
seven no water, gravel, concrete, work lamps, or bicycles and at most
sixteen indoor lamps, and version eight no street lamps, and version nine no
clearing, and version ten no kits, kerbs, bevels, or signs, and version
eleven no doors and at most twenty indoor lamps, and version twelve no park
pieces, and version thirteen no loose things or spheres, and version
fourteen no house rows, and version fifteen no modelled objects, parts,
earth, or sand; all upgrade unchanged. Version two adds
`start.gateHalfExtents`, `checkpoints[].forward`, and
`checkpoints[].recovery`.

- **Gate direction:** the route tangent between a checkpoint's preceding and
  next anchors picks and signs the best-aligned rotated box axis (a
  single-checkpoint course uses start-to-checkpoint). Candidate version-two
  forward hints are also snapped to their gate face in memory, keeping already
  published diagonal values playable without rewriting stored rows.
- **Recovery:** position from the lower face of the checkpoint volume; yaw
  toward the next anchor, wrapping the final checkpoint toward the start.
- **Start gate:** reviewed default half-extents.
- **Enclosure (version three and earlier):** placed at the middle of Island
  Three's first valley, turned and timed on the evening side so the sun
  shines from the old key light's direction; it reaches the course when that
  light was above about 27°. Ambient and other lights are dropped.
- Degenerate coincident anchors or directions that cannot identify a face are
  rejected rather than invented.
- A loaded version-one row is normalized in memory, and its next save creates a
  new version-sixteen revision. Persistence responses report the normalized schema
  version consistently.

Every legacy collider normalizes to `surface.standard-course@1`, including
visually green surfaces. The rough-course seed layers lawn grass on the base
ground, 2 m short-turf verges (edge strips and cap discs) under the asphalt
edge, short-turf infield cutouts, and an infield lawn leaving 1.5 m turf
bands. Coplanar visual layers follow the material order in
`course-visual-policy.ts`, while physics follows document order, so authored
surfaces must list in that same layer order and pair each grass finish, and
sand, with its matching surface material. Collider surface identity survives
editor transforms, history, save/load, and export; presets use
standard-course identity and there is no surface inspector control.
Per-wheel resolution and coplanar-layer precedence are owned by [environment
contact interaction](../../../docs/kart-system/environment.md).

In the editor, moving a checkpoint translates its recovery pose, rotating it
rotates the gate direction, and scaling changes only face bounds; new
checkpoints derive defaults from their neighbors and start movement carries the
start gate. Start-gate sizing and separate direction/recovery controls are not
exposed in the UI.

## Construction Flow

1. The JSON module is parsed through the canonical Zod schema at module load.
2. The canvas receives only the validated `CourseDocument` value.
3. The builder visits objects in document order and excludes `collision-test`
   objects unless the existing non-production hook and deliberate query opt-in
   enable them.
4. Semantic material keys resolve to repository-owned PlayCanvas materials.
5. Visual and collision primitives are created from their independent authored
   dimensions.
6. Collision roles resolve to the established tags, physics groups, and masks.
7. Stable document IDs become entity names and keys in the returned runtime
   map; engine GUIDs never enter document state.
8. The existing application lifecycle destroys every constructed entity and
   physics component.
9. The enclosure's sun maps to one directional entity, with renderer-specific
   shadow details kept in the adapter.

## Accepted Invariants

- The validated document is the only authored course truth.
- Runtime and test entities are projections; the builder never mutates the
  document.
- Visual scale does not silently define collision dimensions.
- A drivable surface draws its top exactly at its collision top, and a
  visual-only marking rests on the highest surface beneath it. Layers at the
  same height are ordered by depth bias (base ground, turf verge, asphalt,
  infield turf, lawn, paint), never by separating their heights; the bias's
  slope term stays small so a layer cannot draw over a ramp's thin toe.
  Thin, level layers draw only their top face, so the slope-scaled bias
  cannot pull hidden side faces through as seams.
- Thick grass (earthworks such as a berm) draws unbiased, like the base
  ground. `line` and `hazard` keep their bias at any thickness, and seen at a
  grazing angle it pulls a box forward by centimetres, more at a distance:
  never place one directly behind unbiased detail (a door frame behind its
  door, a painted board behind dark chevrons). Put the biased finish in
  front, or beside, instead.
- A road that curves while it slopes twists, so flat boxes along it meet
  with lips at its edges, and even millimetre lips show as dark lines across
  it. Build such a road from 0.3 m pieces whose drivable top is a 0.2 mm
  skin carrying the collider, over a visual slab 1 cm below that reaches
  under its fill's level tops, the fill set back 2 cm (Falls View Park's
  downhill; its jump's banked landing deck uses the same skin and slab in
  plywood, without fill).
- Faces that share a plane flicker as the camera moves. Where a ramp's
  slabs, kerbs, and fill would meet in one side face, a thin face panel
  per slab and side, 1 cm proud and overlapping its neighbour over its
  full height, draws the wall instead (Falls View Park's service ramp);
  overlaps in one finish draw alike and cannot flicker.
- Earthworks built from tilted slabs fill concave corners correctly (the
  surface is the highest slope), but a convex corner needs the lowest, and
  overlapping slabs leave lips that show as dark lines. Plan visible
  earthworks with concave corners only (Falls View Park's chamber has a
  chamfered inner wall for this), and keep any convex corner, such as the
  berm's far corner fan, out of the main sightlines.
- Objects without collision data receive no collision or rigid-body component.
- Diagnostic collision fixtures cannot appear in production or ordinary play.
- Checkpoint data is projected into plain directed swept gates by the separate
  race-progression system; it does not create collision-trigger entities.
- The source seed serializes canonically with lexically sorted object keys,
  retained array order, two-space indentation, and one trailing newline.
- Parsing and serializing the canonical seed reproduces it byte-for-byte.
- The accepted course appearance, kart physics, collision, camera, and reset
  behavior remain unchanged while authoring lives only in the protected editor.
- Course light comes from the enclosure: the document chooses only the mirror
  angle, and raw renderer tuning is not portable course data.

## Verification

- `tests/course-document.spec.ts`: schema, seed, stable IDs, checkpoint order,
  canonical round-trip, version normalization, invalid input, and retained
  geometry.
- `tests/course-lighting.spec.ts`, `tests/island-three-enclosure.spec.ts`, and
  `tests/course-builder.spec.ts`: sunlight and enclosure geometry, projection,
  fixture gating, and atomic rollback.
- `tests/home.spec.ts`: runtime construction and semantic collision roles.

## Known Limits

- The runtime test adapter keeps two explicit barrel IDs for collision-transform
  fixtures.
- Box, cylinder, sphere, and arc are the approved primitives; ramps and other palette
  entries are presets over them. Arcs are walls only: curved decks, rising and
  banked arcs are not yet supported. New primitive kinds need runtime,
  collision, and round-trip evidence.
- Arbitrary placeable lights, skyboxes, fog, and post-processing are deferred.
- Wheel contacts jitter on long drivable boxes, so decks, roads, ground,
  and earthworks come in pieces of at most about 20 m.
