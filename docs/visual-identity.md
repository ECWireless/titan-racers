# Titan Racers Visual Identity

This document is the art direction for every rendered scene: karts, courses,
the Island Three enclosure, editors, and thumbnails. Each Phase 4 PR refines
it. It also owns the phone performance budget that every scene must hold.

How the look is implemented lives in the
[scene lighting](../skills/project-systems/scene-lighting/README.md) system.

## Principles

- **One identity, not plain realism.** Every visual should read as the same
  world. Photorealism alone produces a generic look.
- **Light and materials behave physically.** Surfaces respond to light the way
  real materials do, and visuals never misrepresent the physics, such as
  wheels steering past their real angle.
- **1:10 RC scale.** Karts are small hobby machines in a huge habitat. Detail
  and wear should read at that scale.
- **The site palette is the anchor.** In-world color starts from the Titan
  Racers site palette.
- **Demo-sized.** Code-built geometry, CC0 textures, and reviewed repository
  models. Pull back if the work drifts toward production art.

## Palette

The site tokens live in `src/app/globals.css`.

| Token | Hex | Role in the world |
| --- | --- | --- |
| Titan black | `#070706` | Base darkness: editor and thumbnail backgrounds, deep shadow. |
| Panel | `#14120f` | Dark structural surfaces. |
| Ice | `#f7f2e8` | Light markings and lettering. |
| Muted | `#b8afa1` | Worn light surfaces. |
| Orange | `#ff7a18` | Primary signal: hazards, active parts, key accents. |
| Hazard | `#ffbd59` | Floor markings and caution striping. |
| Rust | `#bd482d` | Weathering and secondary warning color. |
| Steel | `#34404a` | Machinery, frames, and technical surfaces. |
| Blue | `#42a5ff` | Rare technical accent, such as indicators and the see-through race ghost. |

Orange and hazard are signals. Use them sparingly so they stay readable.

## Light

- **Habitat light.** A race is lit by what surrounds its course in Island
  Three: sunlit and shaded floors, windows, and haze, so a kart is brighter
  on the side facing the sunlit floor. The habitat is dim next to Earth's
  sky, so shade is deep and sunlight carries the scene. Toward dusk the race
  exposes for its course's key light, as eyes adjust, so a floodlit course
  reads clearly while the haze and valley around it go dark
  ([dusk and night](island-three.md#dusk-and-night)). Editors and
  thumbnails use a neutral, slightly warm environment: a bright diffuse
  horizon, a softer overhead, and a dark floor bounce.
- **Sunlight comes through Island Three's windows.** A course does not aim
  its own lights. Its mirror angle sets the time of day, and the sun shines
  from the window opposite its valley ([Island Three](island-three.md)).
  A kart that drives through the back road's pipe sees the other course at
  the first one's time of day, so both must read by day and at dusk: nothing
  may assume its own course's hour.
- **Neutral tone mapping.** Khronos PBR Neutral keeps the site's orange and
  hazard yellow on hue. ACES pushes them toward lemon yellow, and no tone
  mapping clips bright highlights.
- **A race is a little more colourful.** After tone mapping, a race
  multiplies colourfulness by 1.15, since a dim dusk course otherwise reads
  as grey. Brightness and hue are kept, contrast is left as the light
  makes it, and a colour too strong for the screen is brought back toward
  its grey. Editors, thumbnails, and the loading screen are left as they
  are.
- **No post-processing.** Tone mapping and that gain run inside the main
  shader. There are no bloom, ambient-occlusion, or other full-screen
  passes.
- **Shadows reach the karts.** Sun shadows cover the 60 m ahead of the camera
  in two cascades: a sharp one to about 16 m, blended into a coarser one
  beyond, which fades out over its last 12 m rather than ending at an edge.
  Their bias is small enough for a 1:10 kart to shadow the ground beneath it,
  and they keep one size as the chase camera widens with speed, so static
  shadows hold still. Course lights soften shadow edges over 5×5
  texels, because a kart spans only a few and a narrower filter lets its
  moving shadow flicker.
  Because the environment light is not occluded, the race also lays a soft
  contact shadow under the kart, where its chassis blocks surrounding light;
  it fades as the kart leaves the ground.
- **The race is surrounded by Island Three,** self-lit, shaded by its
  sunlight, and softened by distance haze so its kilometres read
  ([Island Three](island-three.md#rendering)). Editors and thumbnails keep
  flat clear colors.
- **Lamps at real brightness.** At dusk, warm white street lamps light
  across the habitat, and a course is floodlit like a lit circuit: up to
  twelve neutral white floodlights on full-size masts, with no shadows.
  Park service lanes can also carry up to eight warm-white street lamps:
  1,000 cd lanterns on real-size columns, on the habitat's dusk schedule,
  without shadows or a change to exposure. Falls View Park's return lane
  uses four 6 m columns, three at 20 m spacing and one outside the turn, and
  two more light its storm drain, over the inlet and the chute's foot. The
  falls are floodlit, and the falls bridge and distant sports fields carry
  their lights through the haze
  ([dusk and night](island-three.md#dusk-and-night)).
- **Indoors is lit from indoors.** Habitat light, the sun, and floodlights
  never pass through a roof. An interior takes only its own lamps, such as a
  tunnel's 8,600 cd ceiling luminaires, and the light its floor, walls, and
  ceiling bounce back; its lamps spill out of a portal onto the approach. A
  place the park never lit, such as the culvert, takes the youth's battery
  LED work lights (about 4,700 lm each), strung every few metres so its
  floor is about as bright as the floodlit track outside.
  One exposure serves a course, set for its outdoors, so a dusk tunnel
  sits a little below the floodlit track. By day, with the habitat's lamps
  off, a tunnel is brightened as an adjusted eye sees it, to read as it does
  at dusk, and its lamps light nothing outdoors. A house's rooms
  are drawn as an eye adjusted to them sees them: no sun, cool daylight from
  their window and doors, warm bounce off plaster, and household lamps of
  about 1,000 lm at a bulb's warm white (about 3000 K), on by day, all
  brightened together by what the exposure in force leaves to make up: 220
  times by day, about twice at a village's dusk. A sunroom stays
  on daylight, behind true glass that reflects in full over a faint body.
  A course's interiors are rooms or tunnels, never both.
- **A village at dusk is seen by eyes a little more open.** It has no
  floodlights, so its picture is 1.6 times brighter than its exposure alone
  would make it, as out on the river road. Its lamps and a third to a half
  of its windows, by chance house by house, are lit, warm (about 2,700 K) and about ten times
  a real lamp's brightness, so they read at a phone's size. Their light is
  painted, not cast: a pool on the ground under each lamp and before each
  lit ground-floor window, a glow up the wall behind each wall lamp, and no
  lamp lights a way the race does not take.
- **The pipe between the two courses is lit by its mouths alone:** black
  from outside, then white openings at either end as the eye adjusts, which
  give way to the real view. Nothing is ever drawn over the whole picture.
- **Races load in space.** The loading screen shows Island Three from
  outside, lit by the same sun and tone mapping as the race, without its
  added colour, against black space and Saturn
  ([Island Three](island-three.md#from-outside)). The site's
  near-black frames the course name below it.

Neutral deepens the very darkest tones and their color. The near-black
identity should therefore come from light and backgrounds, not from
near-black surface colors. Kart colors render within real reflectance (see
Materials), and so do course surfaces (see Course Surfaces).

## Materials

- **Industrial finishes.** Finishes follow what each part is made of: matte
  powder coat and paint, anodized and bead-blasted aluminum, machined and
  black-oxide steel, molded plastic, copper, and matte rubber. Not clean
  hobby-grade gloss.
- **Authored color goes on coated surfaces.** A part's chosen color shows on
  its paint, anodizing, or dyed plastic. Hardware, heatsinks, wires, and tires
  keep their real colors.
- **Colors stay within real reflectance.** Authored colors render with their
  hue kept but their lightness clamped to about 4% (black paint) to 85%
  (white paint) reflectance. Documents keep the authored value.
- **Parts look like real 1:10 RC parts.** Each approved part version has a
  code-built or CAD visual that matches its registry dimensions.
- **Linkages move as the mechanism does:** tie rods follow the steering
  and dogbones the suspension.
- **Wheels show their spin.** The physics has no wheel spin, so a wheel turns
  as its tire implies: with its contact patch on the ground, stopped when
  braked past its grip, and coasting down in the air. Its tread blocks,
  printed sidewall lettering, and six spokes (machined bare between dark
  windows) blur over the angle it turns in 1/15 s (longer if a frame shows
  longer). That is an art choice, about four 60 fps frames, so a turning
  wheel reads as one from a crawl: arcs, then even grey rings by a jog
  (about 1.5 m/s). From the chase camera mostly black tread shows, which
  looks alike moving or stopped, as on a real kart seen from behind.
- **Authored primitives read as RC construction.** Role picks the form:
  machined plates (detail on their largest face, so upright shock towers work
  too), molded shells with vents and panel lines, ribbed bumpers, chamfered
  trim, and screwed-down steel ballast. Material picks machined chamfers or
  molded radii. Screws, ribs, and vents keep fixed real sizes and multiply
  with size; everything stays inside the authored envelope, and nothing
  implies missing material (no pockets or holes).
- **Official karts are open 1:10 RC chassis.** A machined plate carries the
  electronics, a composite hinge-pin block under each arm leg, composite
  shock towers (a post and a crossbar above the steered wheels), a top deck,
  and molded bumpers. The laydown gearbox sits on the rear axle line with the
  motor bolted to its plate and the rear tower on its pad, and the dogbones
  pass between each rear arm's blocks. Shocks lean 30°, a typical 1:10
  installation; the front ones sit just ahead of the axle, clear of the tie
  rods. Every part is snapped by its mounting points and clears the others
  through full travel and lock. Lightening pockets wait for derivation
  support.

## Course Surfaces

- **Built for people.** Courses are habitat infrastructure at human scale:
  asphalt grain, paint widths, posts, and cabinets are full-size, so the 1:10
  karts read as tiny.
- **Two layers: the park's and the youth's.** Everything on a course is one
  of two things. The park's infrastructure is permanent, full-size, and built
  to its trade: service roads, mains, doors, lamps and floodlights, road
  markings, and signs.
  The youth's race kit is portable and improvised: taped grid slots, the
  battery work lights strung through the culvert, the bicycles they rode
  there, the plywood kicker and landing deck of their jump, and the steel
  crowd barriers they fence it
  with, and a plywood offcut on a length of timber that kicks karts into
  the air along the levee crest, in plywood, steel, hazard paint, and tape. Every new section
  follows the rule, so the route reads as kids racing through a working
  park.
- **Service-yard finishes.** Aged mineral-grey asphalt (about 13%
  reflectance), clipped muted-olive turf bordering the road, darker and
  patchier uncut lawn beyond it, ice road paint for edge and start
  lines, hazard paint for apexes and grid accents, and steel for posts
  and cabinets. Walls, tunnels, and fill are cast-in-place concrete, a
  neutral mid grey (about 25% reflectance) poured against 1.2 m formwork
  panels, grimier at ground level; kerbs are sidewalk concrete, a light
  buff grey (about 35%), smooth-faced under a broom-finished top. Posts,
  pipes, cabinets, and valves are painted or powder-coated steel.
- **Made, not modelled.** Pieces whose silhouettes show carry the edges and
  fittings their trade gives them: doors, cabinets, lamp housings, height
  boards, and headwall copings have chamfered edges (3–15 mm); the fire
  main is joined every 6 m by PN16 flanged joints, two 285 mm plates either
  side of a gasket; both mains end in long-radius elbows into the wall;
  valves turn on cast handwheels with a rim, hub, and four spokes. Tiled
  floors, walls, and sidewalk kerbs keep square edges, as their joints
  would otherwise groove. Signs are painted lettering in bold DIN where the
  system has it (Arial Narrow, or the system sans, elsewhere): door numbers,
  and the park's own headroom, under the cable trays along the lane's
  edges, "MAX 3.1m", between the hazard stripes of the portals' height
  boards.
- **Asphalt and grass are photo scans at true size.** CC0 scans give their
  aggregate, blades, relief, and roughness variation, recoloured and re-glossed
  so each surface keeps its palette colour and sheen on average. Turf mowing stripes depend on viewing
  direction, as real ones do: a band looks lighter when its blades lean away
  from the viewer.
- **Texture follows the world, not the piece.** Scans and a code-built broad
  variation are anchored to world position, so overlapping pieces and edited
  layouts stay continuous. Concrete and steel take their scans along
  whichever axis each face turns toward, a wall's top trowel-smooth and a
  kerb's broom-finished; road paint shows the asphalt's grain beneath it on
  faces turned up; the nursery beds' soil covers their tops and sides alike.
  Timber's grain runs the length of each piece instead (up a post, along a
  brace's slope, around a bed's curved edging). A straight piece's wood is
  anchored to the world along and across its grain, so boards lying in
  exactly one plane with their grain the same way show the same wood where
  they overlap. The remaining finishes keep a fine code-built grain.
- **Flat where karts roll flat.** No raised grass blades, gravel, or bumps the
  physics does not have; grass relief is shading on the flat surface. Anything
  raised, such as a bridge, kicker, or table, is solid geometry with collision
  all the way to the ground.
- **Surfaces show how karts drive on them.** Tires sliding sideways lay
  marks that last for the race: dark rubber on asphalt and fainter torn turf
  on grass. Wheels on turf and lawn throw real-size clippings, and on sand
  small flecks of it, more when they slide, which fly under real gravity.
  In loose sand every wheel leaves its track, sliding or not, as a faint
  shaded furrow that lasts for the race. All follow the actual tire contact
  and slip.
- **Water is clear and shallow.** The stream is 0.3 m of clear water over
  clean river gravel. Its surface reflects as water does (index 1.333),
  most strongly at a grazing angle, through real-size ripples that drift
  downstream at a slow stream's 0.3 m/s; elsewhere the bed shows through,
  less what the water absorbs and what a wet bed loses. Karts never float:
  a 1:10 kart in it is under entirely, so one that goes in is drowned and
  recovered.
- **Planting is a working nursery's.** Young trees stand in rows on raised
  beds of moist, dark brown soil (about 5%) edged with weathered timber, as
  three-year nursery standards at real
  size: a 3.2 m leader on a 1.8 m clear stem, tied to a 1.2 m stake, with a
  crown of leaf sprays. Three variants, turned and sized a little apiece,
  keep rows from repeating. Hedges are privet clipped by hand, not boxes:
  their faces lean in about 15 cm toward a narrower top, their shoulders
  are round, and their faces and top wander a few centimetres along their
  length. Their leaves are small boughs set through the outer 20 cm, some
  standing out as shoots grown since the last cut, over a dark core, their
  sides lit as if tipped skyward, as privet's leaves are, and the lowest
  hanging to the ground. Boxes of one hedge whose ends meet grow as one
  hedge, and a slot cut through one shows a leafy cut with its stems. A
  hedge under 1.5 m is seen close, so it is drawn fuller: smaller boughs,
  deeper, to the ground, over a core drawn in their own leaves. Trunks and
  stakes collide; leaves do not, and the chase camera looks past trees.
- **The lawns are a public park's.** Hardwood-slatted benches (1.8 m, a
  0.45 m seat a kart drives under) and litter bins stand by the lanes.
  Open-grown European beeches, 10.5 m, and multi-stemmed snowy mespilus,
  4.8 m, stand singly and in groves over red-barked dogwoods and raised
  beds of dwarf Shasta daisies. A crown is its branches and boughs alone,
  with nothing solid inside it, and each tree, shrub, and bed grows its own
  way. Trunks, furniture, shrubs, and beds collide.

### Surface Scans

From [ambientCG](https://ambientcg.com) (CC0), 1K sets in
`src/game/course/surface-textures/` (those marked halved to 512²; the gravel
is 1 mm a texel), each packed into two JPEGs: colour as a
ratio to the scan's mean with 80% of its ambient occlusion baked in, and the
OpenGL normal's x and y with roughness.

| Surface | Scan | Drawn at |
| --- | --- | --- |
| Asphalt | Asphalt030 | 2.2 m |
| Uncut lawn | Grass001 | 1.4 m |
| Turf | Grass004 | 0.8 m (scanned at 1.4 m) |
| Brushed concrete | Concrete048 | 2 m, its broom ridges across the lanes |
| River gravel (stream bed) | Rocks022 (halved to 512²) | 0.5 m |
| Cast concrete, formwork panels (walls, tunnels, fill) | Concrete031 | 4.8 m (1.2 m panels) |
| Kerb faces | Concrete016 (halved to 512²) | 1 m |
| Kerb tops | Concrete048 (the brushed concrete) | 2 m |
| Powder-coated steel | Metal028 (halved to 512²) | 0.6 m |
| Nursery bed soil | Ground048 (halved to 512²) | 1 m |
| Sawn timber | Wood061 (halved to 512²) | 0.6 m, along each piece's grain |
| Paving flags (a village's) | Concrete016 (the kerb faces' scan) | 1 m; the 0.6 m flags, their joints, and tones are drawn by the shader |
| Beaten earth | Ground048 (the bed soil), its stones Rocks022 (the river gravel) | 1.13 m, its stones 0.47 m |
| Play sand | Asphalt030 (the asphalt) for its grain, Ground048 for its dimples | 0.7 m, its dimples 10 m |
| Old Valley stucco | Plaster001 (halved to 512²) | 1.5 m, laid along each wall |
| Old Valley tar roof tiles | Asphalt030 (the asphalt) | 0.55 m |
| Room plaster | Plaster001 (the stucco's) | 1.2 m, on whichever axis plane a face lies nearest, under a trowel's drawn undulation |
| Garden soil (modelled beds) | Ground048 (the bed soil) | 0.5 m, laid by world position |
| Close-board fence | Wood061 (the timber) | 0.6 m up each board; boards, posts, capping, and gate ledges drawn by the shader |
| Flagstones | Concrete016 (the kerb faces' scan) | 1.1 m; the stones, joints, and tones drawn by the shader |
| Clay pavers | Concrete016 (the kerb faces' scan) | 0.7 m; the herringbone, joints, tones, and a path's worn line drawn by the shader |

### Tree Billboards

The enclosure's trees are billboards baked from [Poly Haven](https://polyhaven.com)
scans (CC0) by `scripts/bake-tree-billboards.ts`: Island Tree 01 and 02,
Jacaranda Tree, and Fir Tree 01, each seen from eight directions at 256 px,
in `src/game/enclosure/tree-textures/`: an opaque colour atlas, and a shape
atlas of view-space normals and the leaves' coverage, so the habitat's sun
lights each tree from its side. Firs are darkened toward needles in the
race.

### Leaf Sprays

Course trees carry four leaf sprays, 0.5 m cards baked by
`scripts/bake-leaf-sprays.ts` from Island Tree 01's scanned leaves (Poly
Haven, CC0) at about 1 mm a pixel: a twig carrying 9–13.5 cm leaves, in a
2 × 2 atlas of colour and coverage in `src/game/course/tree-textures/`.
They draw alpha-tested and two-sided, darkened by vertex colour the deeper
they sit in a tree's crown.

Park trees and shrubs carry boughs of those sprays: four 2 m cards baked by
`scripts/bake-leaf-boughs.ts`, each a branch whose side twigs carry the
sprays at their real size, in a 512 px atlas (about 8 mm a pixel) beside
them. Each is drawn smaller, as its leaves are: a beech's at about three
quarters (7–10 cm leaves), a mespilus's and a dogwood's at about half. They
are tinted per species and shaded by how deep they sit in the crown and in
their own branch's lobe of it. A hedge carries the same boughs at a quarter
to a third (privet's 3–6 cm leaves), one for every two sprays its faces
count (on a hedge under 1.5 m, one a spray at 0.7 of the size), shaded by
how deep they sit behind its clipped face.

## The Old Valley: Block, Tar, Timber

The Old Valley builds from what arrived, in the order it arrived: pale
mineral walls from the hull builders' kit, black roofs and lanes from
Titan's tar, and timber from the trees the first families planted. Pale
below, dark on top, and wood only where everyone shares it. Structure
never burns, so no house, workshop, or hall wall is timber or plastic;
timber frames only what is added on, such as a lean-to.

| Element | Rule |
| --- | --- |
| Walls | Concrete block under smooth stucco, on the 1.2 m formwork grid. Each house keeps its own neutral wash: cream, buff, off-white, or pale warm grey (about 60% reflectance), never its neighbour's. The bottom 0.6 m is a tar-painted band. No stone, brick, or colour on walls. |
| Homes | Joined in rows, each house 3.6, 4.8, or 6 m wide and 7.2 m deep, under one 36° gable roof: eaves 5.4 m, ridge 8 m. A long cottage is one house to a box, 7.2–9 m wide and 12–20 m deep, with its own eaves, roof pitch (32–42°), door, windows, and lamp. Inside, rooms are plastered in cream, their woodwork painted, their floors quarry tile or timber. |
| Roofs | Lapped tar tiles, 0.6 m wide with 0.3 m showing, gritted and matte. One block vent stack with a louvred cap on each shared wall; open fire is banned, so stacks draw out warm air, not smoke. Work buildings and the hall carry flat tar felt in 1.2 m laps, flush, with a 15 cm tar capping on the wall's face. |
| Doors | One timber door a house, 0.9 × 2.1 m, painted Steel or Sage, with an aluminium kick plate, above one 15 cm step set into the doorway, flush with the wall. |
| Windows | 0.9 × 1.35 m, nine panes in Steel-painted bars, sill 0.9 m up, set back in a reveal over a plain concrete sill. Most have a blind or curtains behind the glass, and a room shows behind that. |
| Ground | Asphalt lanes, the park's 15 cm kerb, and footways and squares in 0.6 m precast flags, each its own tone and about one in twelve a paler replacement. A playground is earth beaten bare where feet go, with grass where they don't, and a sandpit edged with sleepers level with the ground. Back yards are lawn behind close-board fences, with sandstone flagstones on patios and clay pavers in herringbone on a garden path, worn paler down its middle. Behind the buildings the orchard's grass comes up to their backs: paving is only what people paved. |
| Timber | Only where it is shared: the hall and its turret, doors, furniture, crates, and what the youth borrow. Hardwood silvers with age. |
| Stalls | A timber frame over a counter, under a cloth awning that overhangs the lane. Colour lives on the cloth: Rust and Ice stripes, faded blue-grey, ochre, faded teal, or plain canvas, never a neighbour's. At noon the counters are covered. |
| Fittings | Plain and few: wall-bracket lamps 3 m up, grey downpipes, a louvred air vent low in the tar band. No ornamental iron, hanging signs, or cobbles. |
| Signals | Orange and hazard stay off everything permanent, so karts and the youth's kit stand out. |

- **The bottom metre gets the detail.** A kart's eye is 0.3 m up, so the
  kerb face, the step, the kick plate, the tar band, vents, and downpipe
  feet are made; above them a wall is flat wash
  and plain windows.
- **Age shows as parts replaced at different times,** never as dirt: a paler
  patch of stucco beside a newer downpipe, a door's newer bottom panel,
  tiles blacker than their neighbours above the same repair. Nobody matches
  the colour.
- **No two houses alike, and none hand-built.** A building is one box in the
  course, drawn as a kit piece. A row takes each house's width, wash, door,
  windows, fittings, and repair from its ID and the house's place in the
  row. The kit is ten pieces: the house row, the workshop, the hall's roof
  (its posts are modelled), the turret, the lean-to, the market stall, the
  yard wall, the arch house, a short row with the lane through its
  middle, and the long cottage, whole or open on its ground floor. A
  workshop's back has a window in every other bay and lamps, a lamp only
  where the ground under it leaves headroom; at dusk only those over the
  race's way are lit. A tiled roof's slope is
  one face whose finish draws the tile rows and fades them to an even tone
  with distance, so a big roof does not ripple from far off.
- **What people put there is modelled.** What is too round or too fine to
  build from boxes is a mesh modelled in Blender at its real size, in the
  kit's own timber, cloth, concrete, and paint, with the soft shadow where
  its parts meet baked in: the village's own things (the market cross, the
  climbing frame, the hall's tables, the pump, bicycles, pots of
  geraniums), its market's crates and sacks, and what the youth borrow.
  Most are a few hundred triangles and the largest about 4,500 (the crate
  shop's store), each counts toward the kit's 280,000, and all are merged
  into the kit's draws, those indoors in the kit's indoor finishes. Things
  that move are modelled too (the crockery, skittles, chairs, shoes and
  boots, the mattress, pots, the play ball, and the hall's wicket gates)
  and draw together with the loose things; they count all the same.
  Buildings, the orchard, and kart parts stay built in code and CAD.
- **The turret is the village's clock.** A board-and-batten shaft of oiled
  larch, a clock stage, and a louvred belfry under a tiled cap. Its dials
  are painted as a signwriter paints one: a pale day half and a dark night
  half, a gilt sun, gilt hour marks, and one gilt hand, which shows the
  course's own time of day on a 24-hour dial: it turns with the mirror, as
  the sun does. Gilt is used nowhere else.
- **Orchard.** A village stands in apple orchard, not a park: unmown
  grass, straight rows, a tarred lane, and a five-bar timber gate in the
  fence. Its grass is graded to meet the village's paving level, as the
  people who built the village would have graded it: no step, wall, or gap
  at the edge. Each tree is three crossed cards (6 triangles) cut from one
  1024×512 picture of two modelled trees, baked with its leaves' own
  directions so the sun lights a crown as a volume and shows through it
  from behind. A tree takes its picture, turn, size, mirror, and tint
  from its place, and never matches its neighbour in the row. The cards
  cast no shadows; the grass carries each crown's shade from one small
  image. Beyond the fence the land paints the rows, and they fade to
  their average tone once a tree is a few pixels wide. Near the village
  the trees keep 3 m, at the bark, from anything built or paved. Inside
  the village its own apple trees are park pieces built in code: a short trunk
  forking into four or five limbs, a rounded crown of boughs, and about
  thirty apples, each tree grown its own way. A pergola's climbing rose is
  grown over its modelled frame the same way.
- **Light.** Pale walls carry the shade, and the ground a village's light
  bounces off is its own paving, not a lawn. Roofed but open places stay on
  daylight under pale undersides. Rooms have their own lamps, lit by day.

Its palette extends the site's:

| Colour | Hex | Use |
| --- | --- | --- |
| Wash (cream) | `#dad0bc` | Walls, with buff `#d3c6ab`, off-white `#e4ddd0`, and pale warm grey `#c9c4b8`. |
| Tar | `#50555c` | Tiles, felt, and the band at a wall's foot (about 9%). |
| Flag | `#a89f90` | Paving flags and kerbs (about 35%). |
| Sage | `#70806a` | The second door colour, beside Steel. |
| Timber | `#b08347` | Oiled hardwood, silvering toward Muted. |
| Gilt | `#c9a24a` | Gold leaf on the turret clock's dials only. |
| Earth | `#8a7d6e` | Ground beaten bare by feet. |
| Sand | `#b5a384` | Play sand, lying in a sandpit or thrown by a wheel (about 40%). |

## Phone Performance Budget

The budget holds for Phase 4 and every later phase. Each PR that changes
rendering or adds per-frame work reports its measurements against it.

| Area | Budget |
| --- | --- |
| Target device | iPhone 16-class (A18). Android is not measured. |
| Frame time | 60 fps through a full two-lap race: median frame interval ≤ 17 ms, p95 ≤ 20 ms, at most 1 hitch over 50 ms after the countdown. |
| CPU work per frame | Median ≤ 5 ms (fixed steps, update, and render submit). |
| Draw calls | ≤ 250 per frame across all passes, and ≤ 30 per kart. |
| Triangles | ≤ 30k per kart, counting its springs, arms, and cables, with ≤ 2,000 per CAD part and ≤ 2,000 for its cables (`tests/kart-visual-budget.spec.ts`). |
| Shadows | One shadow-casting light with one 2048² map holding two 1024² cascades, covering ≤ 60 m. PCF5 filtering on course lights, PCF3 elsewhere. |
| Resolution | 1× device pixels with MSAA. |
| Post-processing | None. |
| Startup | Race mount to first frame adds ≤ 300 ms over the "Before lighting" baseline below (63–136 ms warm). Accepted over it: PR 7.1's CAD parts took the first frame from 424 to 524 ms (PR 7.2.1: 437–447 ms); compare new work with `main` in the same sitting. |

### How To Measure

1. Serve a production build (`pnpm build` and `pnpm start`) and open the race
   with `?perf=1`.
2. On the reference iPhone, ignore the first cold load, reload, and race the
   Balanced kart through one full two-lap race on the changed course. Run a
   second warm race only if a value is borderline.
3. Read the overlay on the results screen. It records only the racing state
   and sends nothing anywhere.
4. Measure startup with page reloads rather than **Race again**, and ignore
   the first, cold load after a new build.
5. A solo kart that takes the back road gets a record of its own, from the
   road through the pipe to 20 s past it
   ([reading a road drive](../skills/project-systems/back-road/README.md#reading-a-road-drive)).

Safari caps the race at 60 fps, so frame time does not show spare capacity.
CPU work and draw calls are the headroom signals.

### Baseline

| Measure | Before lighting (PR 4.1.2 start) | After lighting baseline | Part visuals (PR 4.1.3) | Authored primitives (PR 4.1.4) | Sandbox surfaces (PR 4.2.1) | Surface physics (PR 4.2.2) | Collision substeps (PR 4.2.3) | Surface effects (PR 4.2.4) | Surface scans (PR 4.2.5) | Handbrake clutch (PR 4.2.6) | Island Three (PR 4.3.1) | Habitat physics (PR 4.3.2) | Loading screen (PR 4.3.3) | Valley structures (PR 4.3.4) | Dusk and night (PR 4.3.5) | Falls View Park route (PR 4.4.1) | Wheel blur (PR 4.4.1.1) | Utility tunnel (PR 4.4.2) | Nursery and service road (PR 4.4.3) | Stream and levee (PR 4.4.4) | Return lane and finish (PR 4.4.6) | Off-track clearing (PR 4.4.7) | Detail pass (PR 4.4.8) | Race audio and ambience (PR 4.5) | Ghosts (PR 5.1) | Home flow and levee kicker (PR 5.5) | Multiplayer, four karts (PR 6.5) | Kart contact (PR 6.6) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Frame p50 / p95 | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0–19.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0–19.0 ms | 17.0 / 18.0–19.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 17.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms | 17.0 / 18.0 ms |
| CPU p50 / p95 | 3 / 4 ms | 3 / 4 ms | 2 / 3 ms | 2 / 3 ms | 2 / 3–4 ms | 2 / 3 ms | 3 / 4 ms | 2 / 3–4 ms | 2–3 / 4 ms | 2 / 3 ms | 2 / 3 ms | 2 / 3–4 ms | 2 / 3 ms | 3 / 4 ms | 2–3 / 3–4 ms | 3 / 4 ms | 3 / 4 ms | 3 / 4 ms | 4 / 5 ms | 4 / 5–6 ms | 5 / 6 ms | 3 / 7 ms | 4 / 7 ms | 3 / 4 ms | 3 / 4–5 ms | 3 / 4 ms | 3 / 4 ms | 3 / 6 ms |
| Draw calls p50 / max | 212 / 226 | 213 / 226 | 38–39 / 55 | 38–39 / 51 | 34 / 45–46 | 35 / 48–49 | 35–36 / 46–49 | 36–37 / 49–51 | 37–39 / 49–51 | 36–37 / 49–50 | 30–31 / 41 | 31–32 / 41–42 | 30–32 / 41 | 44–45 / 55–58 | 31 / 43–44 | 24 / 37–39 | 27 / 42 | 32 / 52 | 40–41 / 65–69 | 45–48 / 67–68 | 46–47 / 68–70 | 49–50 / 70 | 52 / 73 | 55 / 70 | 85–88 / 117–121 | 86 / 115 | 52 / 104 | 58 / 85 |
| First frame (warm) | 63–136 ms | 107–278 ms | 121–128 ms | 132–191 ms | 335–392 ms | 133–207 ms | 136–282 ms | 147–230 ms | 240–243 ms | Not measured | 259 ms | 352–433 ms | 289–295 ms | 302–575 ms | 265–281 ms | 305–321 ms | 300 ms | 302 ms | 421 ms | 465–549 ms | 464–495 ms (reported) | 490 ms | 393 ms | 412 ms | 411 ms | 407 ms | — | — |

PR 4.1.4 was measured with one race on each official kart rather than three
Balanced races. Each official kart is 15.3–15.5k triangles: 11.6k of part
visuals plus 3.7–3.8k of authored primitives (≤ 1,200 per primitive).

PR 4.2.1 was measured with three Balanced races, with no hitches. Its first
frame includes compiling the course finish and contact-shadow programs.

PR 4.2.2 was measured with three Balanced races on reloads, with no hitches.

PR 4.2.3 was measured with three Balanced races, with no hitches. Speed-adaptive
physics substeps (up to 4 Bullet steps per fixed step at racing speed) raised
CPU work by about 1 ms, still within the 5 ms median budget.

PR 4.2.4 was measured with three Balanced races and a reloaded confirmation
race, with no hitches. Course shadows filter over 5×5 texels, and tire marks
and grass clippings add at most three draw calls (asphalt marks, grass marks,
clippings).

PR 4.2.5 was measured with three Balanced races on reloads, with no hitches.
The scanned finishes add no draw calls; their first frame includes decoding
and uploading about 3 MB of surface scans. The first load after a new build
took 736 ms.

PR 4.2.6 was measured with three Balanced races using **Race again**, with no
hitches. The handbrake drive cut adds no measurable CPU work. Warm first frame
was not remeasured; the first load after a new build took 789 ms.

PR 4.3.1 was measured with three Balanced races on reloads, with no hitches,
on the Agricultural Zone's small starter loop, which has fewer course draws
than the sandbox. The Island Three enclosure adds three draw calls and about
22k triangles; its per-pixel farmland, mirrors, and haze add no measurable
frame time. Computing the race's habitat light on the CPU adds about
25–40 ms to the first frame. The first load after a new build took 556 ms,
with two hitches; warm races had none.

PR 4.3.2 was measured with three Balanced races on reloads, with no hitches,
on the Agricultural Zone. Habitat gravity and Coriolis add no measurable CPU
work. The re-laid-out official axles (deep hinge-pin mounts and two tower
crossbars) bring each official kart to 16.1–16.3k triangles: 11.6k of part
visuals plus 4.5–4.7k of authored primitives. Warm first frames ran
352–433 ms (279–425 ms on an earlier build of this PR) against 259 ms for
PR 4.3.1, varying run to run with no change to startup work; near the
budget's top, so worth watching.

PR 4.3.3 was measured with three Balanced races on reloads, with no hitches,
on the Agricultural Zone. The loading screen draws only until the race shows,
fading out over the countdown's first 300 ms, so racing costs are unchanged. It painted its
first frame 28–29 ms after the tap (268 ms on the first run, which compiled
its shader), the race was ready after 371–914 ms, and every race showed at
the 2.5 s minimum. The first run's race first frame took 425 ms.

PR 4.3.4 was measured with three Balanced races on reloads, with no hitches,
on Falls View Park, which then took the sandbox's layout, so it had more
course draws than the Agricultural Zone's starter loop. The enclosure's hills,
trees, town buildings, end-cap terraces, elevators, and falls bridge add
two draw calls and about 50k triangles, and the translucent falls one more,
with no measurable frame time. Races were ready after 429–707 ms, and every
race showed at the 2.5 s minimum.

PR 4.3.5 was measured with three Balanced races on reloads, with no hitches,
on Falls View Park at deep dusk, where the sun misses the course and its
four floodlights and the distant lights are on; the first load after a new
build took 702 ms. The floodlights (clustered spot lights without shadows)
and the distant lights' one extra draw add no measurable frame time, and
races were ready after 355–366 ms. With no sun there is no shadow pass, so
draws fall. A race with the course back in its 80° evening sun (one race,
the first load after a new build) measured the two sun shadow cascades in
their 2048² map: 63 / 71 draws, about 34 in the shadow pass, with frame and
CPU times unchanged at 17.0 / 18.0 and 3 / 4 ms.

PR 4.4.1 was measured with three Balanced races on reloads, with no hitches,
on Falls View Park's new 550 m route at deep dusk under eight floodlights.
Doubling the floodlights adds no measurable frame time, draws fall from
the Starter Course layout's 31 / 43–44 to 24 / 37–39, and races were ready
after 411–475 ms.

PR 4.4.1.1 was measured with one Balanced race on a reload, with no hitches,
on Falls View Park at deep dusk, a smaller sample for a narrow change. The
two wheel finishes are their own shader programs, adding three draws;
frame time and CPU work are unchanged, and the race was ready after 401 ms.
The first load after a new build took 698 ms.

PR 4.4.2 was measured with one Balanced race on a reload, with no hitches,
on Falls View Park at deep dusk with its start in the utility tunnel. The
tunnel's thirteen lamps (clustered spot lights without shadows), its indoor
finishes and interior environment, and 131 dressing objects add about five
draws; frame time and CPU work are unchanged, and the race was ready after
414 ms. Crossing the portals compiles nothing: the kart lit both ways
behind the loading screen. The first load after a new build took 1,259 ms.

PR 4.4.3 was measured with two races on Falls View Park at deep dusk: the
first load after a new build (970 ms, one hitch), then a second with no
hitches. The nursery's 355 trees (each variant's bark and leaves, and the
stakes, one instanced draw each) and the hedges add about eight draws, and
CPU work rises about 1 ms, to a 4 ms median within the 5 ms budget; frame
time is unchanged. Watch CPU work as the rest of the route is dressed.

PR 4.4.4 was measured with two Balanced races on reloads on Falls View
Park at deep dusk, with no hitches. The stream, culvert and its six work
lights, outfall, and bicycles add about six draws; CPU work holds its 4 ms
median, its p95 5–6 ms, and frame time is unchanged. Startup is over
budget: the first frame took 465–549 ms, against about 436 ms allowed, and
the race was ready after 599–709 ms. PR 4.4.8 brings it back.

PR 4.4.5 was measured with two Balanced races on reloads on Falls View
Park at deep dusk, with no hitches. The downhill doubles the course's
objects to about 1,640, mostly the crowd barriers' parts, but static
batching keeps draws at a 45–46 median (66–67 at most); frame time holds
(17 ms median, p95 18–19 ms), and CPU work sits at the budget's top, a
4–5 ms median with p95 6 ms. Startup is unchanged and still over budget:
the first frame took 469–510 ms and the race was ready after 592–674 ms.

PR 4.4.6 was measured with two iPhone races on the final production preview,
with no hitches. Frame time and draw calls stay within budget; CPU work
holds at its 5 ms median limit, with p95 6 ms. Reported first frames took
464–495 ms and races were ready after 592–673 ms; the screenshots do not
identify cold versus warm loads. Startup remains over budget for PR 4.4.8.

PR 4.4.7 was measured with two iPhone races on the final production
preview, the first a cold load after the new build, with no hitches. The
clearing, its fence, the storm drain, and the park's ground in 20 m tiles
add about three draws (a 49–50 median, 70 at most); frame time holds, and
CPU work falls to a 3 ms median, with p95 7 ms. The warm first frame took
490 ms and the race was ready after 631 ms (1,001 ms cold); startup remains
over budget for PR 4.4.8.

PR 4.4.8 was measured with one warm iPhone race on the final production
preview, after an unmeasured cold load, with no hitches. The home screen
now prepares the course while a kart is chosen, so the race waits for
nothing: the warm first frame took 393 ms (236 ms building the course and
157 ms drawing it), back within the 436 ms budget, and the race was ready
after 480 ms. The scanned finishes, the timber, bevelled, and lettered
pieces' own meshes, and the signs' lettering add about three draws (a 52
median, 73 at most) and a millisecond of median CPU work (4 ms, p95 7 ms);
frame time holds. The scans grew to 5.5 MB to download (from 4.3 MB) and
about 67 MiB in GPU memory with mipmaps (each 1K set about 10.7 MiB);
with the leaf sprays and the enclosure's trees, textures take about 99 MiB.
A cold load waits for all the scans, and the warm first frame assumes the
home screen's preparation finished: a player who starts a race at once pays
the rest of it inside the race.

PR 4.5 was measured with one warm iPhone race on the final QA build, sound
on, with no hitches. The warm first frame took 412 ms (243 ms building the
course and 169 ms drawing it), within the 436 ms budget, and the race was
ready after 846 ms. Building the audio graph during the course build had
cost the first frame about 60 ms of drawing (an A/B on one build: 230 ms
with race audio, 172 ms without), so the graph, the tire textures, and the
recordings are now prepared just after the first frame, behind the loading
screen. A load slower than the screen's hold, or the editor's test drive,
which has none, prepares them as the countdown starts instead. Sound adds no measurable CPU work (3 ms median, p95 4 ms), and it
draws nothing: the draw counts (a 55 median, 70 at most) are the course's.
The race was ready later than PR 4.4.8's 480 ms in the A/B runs too, sound
on or off (650–868 ms), so audio does not cause it. The four mono
recordings add about 1 MB to download, after the first frame.

PR 5.1 was measured with two warm iPhone races at night on the QA build,
charging, with no hitches: one racing a stored ghost, then one with the
Ghost switch off (the startup figures are the first race's). The ghost
adds about three draws (an 88 median with it, 85 without) and no
measurable CPU work (3 ms median both ways, p95 4–5 ms); frame time holds,
and the warm first frame took 411 ms, within budget. The rise from PR
4.5's 55-draw median comes from the night lighting rather than the ghost:
both races drew 112–113 forward draws at most with no shadow map, so the
course's draw count depends on the time of day it is measured at.

PR 5.5 was measured with one warm iPhone race at night on a production
build without the database (the bundled roster and the seed with the levee
kicker), racing the Balanced kart over the kicker, with no hitches. The warm
first frame took 407 ms (245 ms building the course and 162 ms drawing it),
within budget, and the race was ready after 671 ms. The kicker's five
pieces and the step-by-step home add nothing measurable: frame time holds
(17 ms median, p95 18 ms), CPU work is a 3 ms median with p95 4 ms, and the
draws (an 86 median, 115 at most, 110 forward with no shadow map) match PR
5.1's night figures.

PR 6.5 was measured with one full race in a multiplayer room on the QA
build, the Speed kart against three test racers (`pnpm rooms:racers`), each
drawn, shadowed, and heard, with no hitches (5,812 frames). Four karts hold
frame time (17 ms median, p95 18 ms) and CPU work (a 3 ms median, p95 4 ms);
draws peak at 104 with the opponents in view. The race was started with
Race again, so its first frame is not counted.

PR 6.6 was measured on the iPhone with one full two-player race in a
multiplayer room on the QA build, against a second device, with the karts
touching often: 1,517 touching steps (about 13 s) answered on the phone,
and one missed touch pushed from the room's record. Kart contact holds frame time
(17 ms median, p95 18 ms); CPU work is a 3 ms median with p95 6 ms, and
draws peak at 85. One hitch; the slowest single contact step took 9 ms,
cause not yet known (possibly the first touch warming up), and the
overlay's "Touch max" row watches it.

PR 6.9 was measured on the iPhone with one solo two-lap race on the QA
build, the Balanced kart stopping at tunnel door 4, knocking it open, and
driving into the store room. Started with Race again on a warm page, it had
no hitches (8,437 frames): frame time holds (17 ms median, p95 19 ms), CPU
work is a 3 ms median with p95 4 ms, and draws are a 92 median and 129 at
most (127 forward, no shadow map), up about seven from PR 5.1's night
figures for the door, the room's contents, and the poster. The warm first
frame took 512 ms. The race before it, the first on a new build, had four
hitches and a 5.7 s first frame while the phone compiled its shaders anew.

PR 6.11 was measured on the iPhone with two solo two-lap races in one
sitting, each after a reload, on production builds without the database:
`main`, then the park. Its 99 pieces, the rebuilt hedges (about 30k
triangles of boughs, where their sprays were 60k), and the race's colour
gain add eight draws at most (an 88 median and 138 at most, 136 forward,
against 87 and 130) and nothing else measurable: frame time holds (17 ms
median, p95 18 ms), CPU work is a 3 ms median with p95 4 ms, and neither
race hitched. The first frame took 413 ms against `main`'s 463 ms, with
260 ms building the course against 285 ms, because the hedges' boughs and
the park grow after it, behind the loading screen
([progressive loading](../skills/game-concepts/progressive-loading/README.md)):
the race was ready after 949 ms (686 ms on `main`) and revealed at 2.5 s on
both. First frames differ by sitting, so compare within one. Both races
raced a stored ghost, so their draws were doubled (PR 6.12, below).

PR 6.12 was measured on the iPhone with two solo two-lap races in one
sitting, each after a reload and racing a stored ghost, on production builds
without the database: `main` drew a 91 median and 136 at most (131
forward), and the fix 58 and 90 (85 forward). A ghost or room opponent
shown before a race's first frame had every course and kart batch drawn
twice all race (see [ghosts](../skills/project-systems/ghosts/README.md));
the ghost itself is two draws. Frame time (17 ms median, p95 18 ms), CPU
work (3 ms, p95 4 ms), and hitches (none) are unchanged; the first frame
took 388 ms against 409 ms and the race was ready after 887 ms against
952 ms, as the course is batched once rather than twice. A room race with
three test racers, in the lead's browser at 1440×812, drew a 64 median and
125 at most, with no hitches.

PR 7.1 was measured on the iPhone with two solo two-lap races in one
sitting, each after a reload, on production builds: the CAD parts, then
`main`. The CAD motor, transmissions, and servo, and the tie rods and
driveshafts, add no draws (a 57 median and 90 at most, 84 forward, against
57 and 91) and leave frame time (17 ms median, p95 18 ms), CPU work (3 ms,
p95 4 ms against 3 ms), and hitches (none) unchanged. The first frame took
524 ms against `main`'s 424 ms (334 against 272 ms building, 189 against
152 ms rendering), and the race was ready after 1,420 ms against 1,198 ms.
In a desktop browser a Balanced kart's visual takes about 21 ms to build
against 17.5 ms (106 meshes against 85, 26.9k triangles against 21.6k):
about 1.5 ms for the CAD parts and 2 ms for the linkages, so the racer's
and the ghost's karts account for some 20–35 ms of the phone's gap, and the
rest is within a sitting's spread. The lead accepted it. A four-kart room
was not measured: the linkages join the kart's batches, so an opponent
still draws as two.

PR 7.2.1 was measured on the iPhone with two solo two-lap races on the
Balanced kart, each after a reload, on a production build of the branch.
The cables add no draws (a 57–58 median and 86–89 at most, 83–85 forward,
against PR 7.1's 57 and 90) and leave frame time (17 ms median, p95 18 ms)
and CPU work (3 ms, p95 4 ms) unchanged. The first frame took 437–447 ms
(287–305 ms building, 141–149 ms rendering), within PR 7.1's spread; a
kart's cables take about 5 ms to route on a desktop (about 30 ms for the
first a page routes). No room race was measured: the cables join the
kart's batches, so an opponent still draws as two.

PR 8.5.4 was measured on the iPhone with one warm two-lap race on
Longeron Crossing with the Balanced kart on a production build of `main`,
then one on the branch, in one sitting, the first readings of that course.
On the branch the kart knocked things about on purpose. The 53 loose
things and the kart's four tire shapes add six to seven draws (an 87
median and 103 at most, 46 forward and 52 in shadow, against 81 and 96, 42
and 44) and leave frame time (17 ms median, p95 18 ms), CPU work (2 ms,
p95 3 ms against 4 ms), and hitches (none) unchanged. The first frame took
410 ms against 284 ms (269 against 184 ms building, 139 against 100 ms
rendering), inside the 436 ms budget, and the race was ready after 784 ms
against 467 ms. After this reading the review dropped a nearness check, so
the tires are now placed before every physics substep even with nothing
light near: about 50 Ammo calls a substep, not measured on the phone.

PR 8.7 was measured on the iPhone with one warm two-lap race on Longeron
Crossing with the Balanced kart on a production build of `main`, then one
on the branch, in one sitting, each after a reload and neither with a
ghost. Market Lane's two house rows, its 16 stalls, and the orchard (3,932
card trees, the lane, the gate, and the graded verge) add four to five
draws (a 92 median and 108 at most, 51 forward and 53 in shadow, against 87
and 104, 45 and 52) and leave frame time (17 ms median, p95 18 ms) and
hitches (none) unchanged. CPU work read 3 ms, p95 4 ms, against 2 ms and
3 ms: one step of the readout, and what PR 8.5.4's `main` read. The first
frame took 387 ms against 306 ms (255 against 195 ms building, 132 against
111 ms rendering), inside the 436 ms budget. The kit's estimate for the
course is 25,936 triangles of the 150,000 then allowed.

The race was ready after 1,196 ms against 630 ms: 566 ms later, where the
PR had allowed itself 100 ms. Nothing of it shows, because the loading
screen holds for 2,500 ms and both races were revealed at 2,501–2,502 ms.
The lead accepted it, and the allowance became a race ready inside
1,500 ms. An earlier reading of the branch, before the review's fixes and
after longer on the home screen, was ready after 986 ms. On a desktop
with software rendering, in one pass, the stage that builds the kit takes
125–160 ms, the orchard 43–55 ms, and the village's 1,828 ground slabs
70–82 ms (Falls View Park has 678). If PR 8.8's village needs the time
back, prepare the orchard while the home screen idles, then cut the ground
collision into fewer bodies. No room race was measured: the PR changes
nothing a room exchanges, and the reading PR 8.6.1 left owed moves to
PR 8.10.

PR 8.8.1 was measured on the iPhone in one sitting on a production build
of the branch, with warm two-lap races and no `main` race: Falls View Park
once, with the Speed kart and a stored ghost, and Longeron Crossing twice
with the Handling kart, first with a stored ghost and then, by Race again,
without one. In each course the other showed in the distance: the
village's lamps from the park's levee, and the park's ring of trees from
the village's roofs.

In the park, frame time (17 ms median, p95 19 ms), CPU work (3 ms, p95
4 ms), and hitches (none) are where earlier readings left them. It drew a
56 median and 94 at most (90 forward) against PR 7.2.1's 57–58 and 86–89,
a reading taken before the store room's things came loose. The first
frame took 438 ms (285 ms building the course and 152 ms rendering it),
within PR 7.2.1's 437–447 ms, and the race was ready after 1,355 ms.

In the village, the park's ground and its ring of trees add no draws (a 91
median and 106–110 at most, 51–52 forward and 52–53 in shadow, against
PR 8.7's 92 and 108) and leave frame time (17 ms median, p95 18–19 ms) and
hitches (none) unchanged. The first frame took 361 ms (233 ms building,
128 ms rendering) and the race was ready after 1,138 ms, against PR 8.7's
387 ms and 1,196 ms. CPU work read a 4 ms median with p95 7 ms beside the
ghost and 6 ms without it, against PR 8.7's 3 ms and 4 ms with the
Balanced kart: inside the 5 ms median budget, its cause not pinned down.
The PR adds no work that runs each frame, and the park's reading did not
move, so the kart is the likeliest difference. A desktop comparison of the
village with and without the park in view could not resolve a millisecond
under software rendering. PR 8.8.3's sitting, with the Balanced kart, read
3 ms and 4 ms on both `main` and the branch.

PR 8.8.3 was measured on the iPhone with one warm two-lap race on Longeron
Crossing with the Balanced kart on a production build of `main`, then one on
the branch. `main` raced its bundled course without a ghost. The branch
raced a course published locally, most likely beside the racer's own ghost
(the board already held a run), which adds about two draws. The village's first four beats leave frame time (17 ms
median, p95 19 ms against 18 ms), CPU work (3 ms, p95 4 ms), and hitches
(none) unchanged. The first frame took 362 ms against 361 ms (229 against
223 ms building, 133 against 137 ms rendering), inside the 436 ms budget.
Draws are a 98 median and 129 at most (76 forward and 52 in shadow) against
91 and 106 (50 and 53), inside the village's allowance of 30 more than its
boxes drew (117 and 134); the most, five short of its limit, is the tightest
of the village's allowances. The kit's estimate for the course, modelled
objects included, is 134,018 triangles of the 150,000 then allowed, the square
27,819 of them. On a desktop the way in to the square draws 81 calls and
422,431 triangles, against 81 and 396,120 for its blockout.

The race was ready after 1,181 ms against 666 ms, inside the 1,500 ms
allowed, and both were revealed at 2,500–2,501 ms. PR 8.7's sitting showed
much the same gap, 566 ms, with a fifth of the kit's triangles, and there
too `main` raced its bundled course and the branch a published one. So the
gap may come from loading a published course and not from the village's
size; neither sitting tells them apart.

PR 8.8.4 was measured on the iPhone with one warm two-lap race on Longeron
Crossing with the Balanced kart on a production build of `main`, then on
the branch. Both raced a course published locally, each loaded the same way
from an empty board, so neither raced a ghost. The village's last four beats
(the roofs, the way down, the furnished house, and the back yards) and its
edges leave frame time (17 ms median, p95 18 ms against 19 ms) and hitches
(none) unchanged. CPU work read a 4 ms median with p95 5 ms against 3 ms and
4 ms, inside the 5 ms median budget. The first frame took 411 ms against
377 ms (253 against 239 ms building, 157 against 138 ms rendering), inside
the 436 ms budget. Draws are a 78 median and 114 at most (85 forward and 23
in shadow) against 98 and 126 (75 and 51), inside the village's allowance of
117 and 134: the shadow pass fell by more than the dressing added. The
kit's estimate for the course, modelled objects included, is 275,808
triangles of the 280,000 allowed; the limit was raised from 150,000 for
this PR on the lead's approval, to be judged at this sitting, and with frame
time unchanged it stands. Outside the estimate stand the park pieces
(99 apple trees of at most 720 triangles each, about 70,000 in all, and
the pergola's rose, 5,317), the hedges' leaves (about 35,000), the
clearing's grass inside the footprint (4,880), and the orchard's cards (6
a tree). On a desktop, before the beats were dressed, three changes took a
lap from a 96 median and 120 at most to 68 and 85 across 32 poses: the
still course casts the sun's shadow from one mesh, the kart casts into the
near cascade alone, and the wicket gates draw with the loose things.

The race was ready after 739 ms against 1,309 ms, inside the 1,500 ms
allowed, and both were revealed at 2,500–2,504 ms. It took three readings
of the branch. The first, of the dressed village alone, was ready after
2,035 ms (first frame 435 ms). `main`'s 1,309 ms, against the 666 ms its
bundled course read in PR 8.8.3's sitting, showed the gap that PR 8.7 and
PR 8.8.3 saw to be the published course's loading: the course and its
ghost were fetched after the kart was tapped. Home now fetches them when
the course is chosen, and the second reading was ready after 1,524 ms
(first frame 376 ms, one hitch). The rest was the home screen's
preparation, which a phone barely began: Safari cannot report idle time,
so it ran one 8 ms step every 100 ms and needed well over 10 s on the kart
screen (a desktop given that pacing was ready after about 2,760 ms from a
4 s pause, against 1,734 ms with idle time). The preparation now runs in
8 ms slices with an equal rest between, still never within half a second
of a touch, and includes the orchard's trees, cards, and shade; the third
reading is the one above. The two steps that still run whole, the
habitat's light atlas and a house's room atlas, take 60–90 ms each on a
desktop, so a tap landing in one waits that long. The village's ground
collision was left as it is.

One race on Falls View Park, on the branch after the second change and not
warmed by a race of its own, read a first frame of 459 ms (291 ms building,
168 ms rendering), ready after 946 ms, 17 ms frames (p95 19 ms), CPU work
3 ms (p95 4 ms), no hitches, and a 57 median and 88 at most in draws. It
was not compared with `main` in the sitting. On a desktop the park's first
frame is the same on both: 1,079–1,095 ms on `main` against 1,069–1,128 ms
on the branch (714–728 against 709–747 ms building), ready after about
1,610 ms against 1,510–1,620 ms. So its first frame, 23 ms over the budget
on a load not warmed, is not laid to this PR.

PR 8.9.3 was measured on the iPhone on 2026-12-26 with one race on Longeron
Crossing on `main` as it stood before the back road (`b6f7c421`), one on the
branch, and one drive of the road there and back, all with empty boards.

| Race | `main` before the road | Branch |
| --- | --- | --- |
| Buffer | 402×780 | 402×780 |
| First frame (wait / build / render) | 1,534 ms (1,126 / 241 / 167) | 436 ms (2 / 276 / 158) |
| Cover frame / race ready / revealed | 32 / 2,206 / 2,500 ms | 34 / 764 / 2,501 ms |
| Frames | 5,917 | 8,283 |
| Frame p50 / p95 | 17.0 / 18.0 ms | 17.0 / 18.0 ms |
| CPU p50 / p95 | 4.0 / 5.0 ms | 4.0 / 5.0 ms |
| Hitches | 0 | 0 |
| Draw calls p50 / max | 78 / 105 | 76 / 117 |
| Forward / shadow max | 82 / 23 | 88 / 23 |
| Shadow maps p50 | 2 | 2 |

The race holds the budget. The two were entered differently after the
reload, so their wait, first frame, and race ready do not compare. Building
the course read 35 ms longer on the branch, on one reading each: unsettled.

| Road drive | Village to park | Park to village |
| --- | --- | --- |
| Road frame p50 / p95 | 17.0 / 18.0 ms | 17.0 / 18.0 ms |
| Road worst; frames over 50 ms | 52 ms; 2 | 48 ms; 0 |
| Longest frames, by place along the road | 52 ms at 407 m, 51 at −54 m, 48 at 485 m | 48 ms at 852 m, 45 at 1,035 m, 20 at 853 m |
| Longest build step | 24.0 ms | 3.0 ms |
| Other course ready | 19.5 s, 292 m along | At once |
| Pipe | 7.4 s, 35 sections, worst 44 ms, not held | 7.3 s, 35 sections, worst 43 ms, not held |
| Arrived frame p50 / p95; worst | 17.0 / 18.0; 56 ms | 17.0 / 18.0; 19 ms |
| Arrived CPU p50 / p95 | 3.0 / 5.0 ms | 4.0 / 5.0 ms |
| Arrived draw calls p50 / max | 53 / 126 | 110 / 135 |

The page did not reload on the round trip; Safari gives no memory figure.
The 24 ms step was the village road's working out, since put into steps of
at most about 7 ms on a desktop (44 ms whole); the iPhone has not been read
again after that.

PR 8.10 was measured on the iPhone on 2026-12-30 with a two-player room race
on Longeron Crossing against a desktop, warm, and one solo drive from Falls
View Park through the pipe at dusk, cold in a private tab and then warm.

| Room race | iPhone |
| --- | --- |
| Buffer | 402×690 |
| First frame (wait / build / render) | 690 ms (263 / 316 / 111) |
| Frames | 6,233 |
| Frame p50 / p95 | 17.0 / 18.0 ms |
| CPU p50 / p95 | 4.0 / 5.0 ms |
| Hitches | 0 |
| Draw calls p50 / max | 79 / 118 |
| Forward / shadow max | 95 / 32 |
| Rival starved; delay | 89 of 8,246 frames; 246 ms |
| Touch max | 1.00 ms |

The room race holds the budget. Each player heard their own loose things
and the other's only where their own kart touched them, and the desktop's
kart was lit as the house's rooms are.

| Park to village | Cold | Warm |
| --- | --- | --- |
| Road frame p50 / p95 | 17.0 / 18.0 ms | 17.0 / 19.0 ms |
| Road worst; frames over 50 ms | 131 ms; 12 | 51 ms; 1 |
| Longest frames, by place along the road | 131 ms at −144 m, 111 at −161 m, 81 at −163 m | 51 ms at 165 m, 48 at 62 m, 44 at −118 m |
| Longest build step | 10.0 ms | 12.0 ms |
| Other course ready | 20.9 s, 308 m along | 19.6 s, 305 m along |
| Pipe | 8.1 s, 40 sections, worst 173 ms (13 over 50), not held | 9.6 s, 35 sections, worst 30 ms, not held |
| Arrived frame p50 / p95; worst | 17.0 / 18.0; 71 ms | 17.0 / 18.0; 28 ms |
| Arrived CPU p50 / p95 | 4.0 / 6.0 ms | 6.0 / 8.0 ms |
| Arrived draw calls p50 / max | 104 / 122 | 103 / 123 |

Warm, the drive is smoother than PR 8.9.3's. Cold, the village's files
arrive during the drive: the models' file alone took 2,365 ms to fetch and
read on a first visit (42 ms from the cache), served over Tailscale from the
development machine, and is the likely cause of the long frames as the kart
takes the road. PR 8.11 packs it.

