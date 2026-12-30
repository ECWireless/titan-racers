# Scene Lighting System

**Maturity:** Candidate (PR 4.1.2).

## Purpose And Scope

This system gives every PlayCanvas application one shared look: tone
mapping, exposure, habitat environment light, kart finish materials, and
shadow settings. It also owns the local `?perf=1` overlay that measures the
phone budget. Art direction and the budget itself live in
[`docs/visual-identity.md`](../../../docs/visual-identity.md).

## Source Ownership

- `src/game/render/scene-look.ts` applies Neutral tone mapping, sRGB gamma,
  exposure, and the habitat environment to an application and camera, and
  owns the shadow policy. It also draws a race (an application given a
  habitat's light) more colourful, and not the editors or thumbnails:
  `gradeToneMapping` wraps the `tonemappingNeutralPS` chunk's `toneMap`,
  so every surface multiplies its tone-mapped colourfulness by
  `RACE_SATURATION` in its own shader. The Neutral curve stays as
  `toneMapNeutral`.
- `src/game/render/habitat-environment-atlas.ts` builds the environment atlas
  pixels on the CPU: the neutral habitat light once per page for editors and
  thumbnails, and a race's direction-aware light from its radiance.
- `src/game/enclosure/habitat-light.ts` computes the light Island Three sheds
  on a race's course, reused while races stay on one placement: radiance by
  direction for the atlas, the fill light, air and sun glow the enclosure
  view shares, and how far a dim course adapts, its lamps are on, and its
  unlit effects (tire marks, drift smoke) dim. Ground within the clearing is
  mown lawn, except inside a village clearing's footprint
  (`enclosure.clearing.setting: "village"`), where it is the village's own
  mean ground (asphalt, paving, grass, and tar roofs, near neutral), so
  walls are not lit green from below. A village with a lane stands in an
  orchard: its ground out to 262 m is long grass under crowns, and its
  horizon band is the orchard's lower, nearer rows (3.7 m at 60 m, 80%
  cover) in place of the belt.
- `src/game/kart/kart-visual-material.ts` owns the kart finishes (one
  material per finish) and the authored-color reflectance clamp that the
  [kart visual builder](../kart-builder/README.md) uses. Its two wheel
  finishes draw the tread, lettering, and spoke detail from each vertex's lathe station
  (UV1) and blur it per wheel: vertex alpha carries the wheel's index, and
  the race writes each wheel's swept angle into the materials' shared
  `kartWheelSweep` array every frame (`src/game/kart/kart-wheel-spin.ts`
  sets the spin).
- `src/game/course/course-surface-materials.ts` owns the course finishes:
  one shader program whose diffuse override samples a CPU-built grain
  texture by world position, and others that sample photo scans (colour,
  normal, and roughness) the same way: from above for asphalt, turf, lawn,
  brushed concrete, and river gravel; along each face's axis (triplanar)
  for cast concrete, kerbs (their tops in the brushed concrete), steel, and
  the nursery beds' soil; as road paint, over the asphalt's scan on
  faces turned up; as a village's precast paving flags, whose joints and
  tones the shader draws (`drawsCourseFlags` says which boxes); and as a
  playground's beaten earth and a sandpit's sand, each from two scans. A
  village's back yards add finishes the shader draws on each face's plane
  from world position, each fading its joints and tones to their mean as
  they near a pixel: `fence` (close-board fencing, its posts, capping, and
  gate leaves told apart by their meshes, `course-fence.ts`), `flagstone`,
  and `brick` (herringbone pavers, with the worn line
  `getCourseBrickWear` finds). A house's rooms add `plaster` (the kit's
  plaster scan, trowelled), `paint`, and `clayTile` (quarry tiles), and
  `glass`: one batch of panes with no depth write and no shadow, a faint
  body and a full reflection. A low hedge's core is drawn in its boughs'
  leaves (`hedgeLeafy`). Flags
  follow their mesh's UVs, laid along each piece's rows
  (`getCourseFlagsGeometry`). Timber follows its own, metres with u along
  the grain, anchored to the world along and across it: `course-timber.ts`
  builds each timber box and round with them, arcs and the trees' stakes
  carry their own, and the static batch keeps them. Water is another
  ([visual identity](../../../docs/visual-identity.md#course-surfaces)): its
  ripples drift along the box's local +X, and it blends over a river-gravel
  bed's colour, so a water box belongs over a `gravel` bed.
  `course-surface-textures.ts` decodes the scans once per page; the home
  screen starts it, the race waits for it before its first frame, and the
  course editor switches to the scans when they arrive. If they fail, those
  surfaces keep the grain finish. The kit's plaster scan, and the kit's
  materials, load only for a course that draws the kit (the home page once
  it is chosen, the race, and the editor); without the scan its stucco
  stays flat. Signs' lettering is plain paint in its
  finish's colour (with the indoor environment indoors), alpha-tested from
  a one-channel letter atlas, one material per finish used; the lettering
  casts no shadow and batches with signs of its finish.
- `src/game/course/course-prewarm.ts` builds a race's CPU-side parts
  while the home screen idles, stopped when a race starts. Where the
  browser reports idle time it runs steps while that lasts; in Safari,
  which cannot, it runs 8 ms slices with an equal rest between, never
  within half a second of the player's last touch. What a race builds
  before its first frame comes first: the finishes' grain and ripple
  pixels, the habitat's light and environment atlas, a course of rooms'
  interior atlas, and a village's clearing ground; then the trees' and
  hedges' geometry, a village's orchard, and the kit's buildings once the
  mesh files are in; then its signs' letter atlas. Each is cached per
  page. The home screen also
  starts loading physics, so a warm race waits for neither.
- Behind a loading screen, a race grows its course's hedge boughs, then
  its park, then its kit buildings (`growCourseKitGeometry` in
  `course-building-kit.ts`, a house or smaller piece at a time) after its first frame, not before
  ([progressive loading](../../game-concepts/progressive-loading/README.md)):
  `growCourseHedgeGeometry` in `src/game/course/course-hedge-geometry.ts`
  sets boughs, and `growCourseParkGeometry` in
  `src/game/course/course-park.ts` builds a piece at a time, for 8 ms, or
  half the wait since the last slice where frames are slow; a timer runs
  the next slice; and warm-up, which grows both the same way, leaves its
  progress for the race. `addCourseTrees` adds each one's draws (and the
  park's colliders) once it is whole, and the race reports ready one
  drawn frame later, so the loading screen and the countdown wait for
  them. A hidden page builds them at once and waits for no frame. Until
  ready, a lost graphics context keeps the loading screen up, and a
  failure is a load failure. With no loading screen (the kart editor's
  test drive, and tests without the enclosure) and in the course editor,
  both are built at once, before the first frame.
- `src/game/course/course-trees.ts` draws a course's trees and hedges
  ([visual identity](../../../docs/visual-identity.md#leaf-sprays)):
  smooth grey-brown bark, and leaf sprays alpha-tested from the baked
  coverage (alpha to coverage under MSAA), two-sided, and shaded by vertex
  colour. Each tree variant's bark and leaves, and the stakes, are one
  hardware-instanced draw each; all hedges' boughs are one mesh in the
  park's bough material, over the dark core each hedge's box draws in the
  `hedge` finish, which casts its shadow (a low hedge's core in
  `hedgeLeafy`), and the stems at its cut ends one mesh more. Hedge leaves,
  cut stems, and the park's finishes are drawn whole for their first frame
  (`warmOnce`), so their shaders compile behind the loading screen. The leaf images load with the
  surface scans; without them trees stand bare and hedges show their
  cores. It also draws the parked bicycles: all
  bikes' coated and rubber parts as one merged mesh, which casts shadows,
  and their bare metal as another, which does not.
- `course-trees.ts` also draws the park's furniture and planting
  (`course-park.ts`), the climbing rose over a `rose-pergola` among it, as
  one mesh per finish, seven draws: the course's
  timber, kerb, and mulch finishes, the trees' bark and leaf sprays, a
  two-sided copy of the bicycles' coating (for flower rays), and the
  boughs' material, made like the sprays' from their own 512 px atlas with
  a lower alpha threshold, so a far crown stays as full as a near one.
  Timber, bark, and boughs cast shadows, so the sun's two cascades add up
  to six draws by day; the park adds no lights.
- `course-trees.ts` also draws the Old Valley kit's buildings
  ([course data](../course-data/README.md) owns their geometry) in
  `course-building-kit-materials.ts`'s three materials, at most three draws
  per street block (an overhead piece, the hall's roof, is a block of its
  own, so the editor can hide it): **mineral** (stucco, tar tiles and felt, concrete,
  timber over the course's wood scan, matte cloth, and the turret clock's
  painted dial, drawn from its disc's own coordinates, told apart by a
  finish code in UV1, tinted per vertex, soft shadowing in vertex alpha),
  **coat** (gloss per vertex in alpha), and **window** (bars over
  glass, the cloth behind it, and a room behind that, all found along the
  view ray; it replaces
  `fresnelSchlickPS`, whose dielectric term never rises at grazing
  angles). None casts: a shadow stand-in of under 100 triangles a row
  (walls, gables, roof slopes, stacks), or a few quads for a smaller
  piece (a workshop's or hall's box, a turret's shaft and cap, a
  lean-to's roof and back wall, a stall's awning), is added to the
  world layer with `addShadowCasters` only, so it casts but never
  draws. A modelled object standing indoors draws in a block of its own in
  the kit's indoor mineral and coat (`indoorKit`), lit only by indoor
  light. The first frame
  the rows are added draws them unculled, so every block compiles and
  uploads before ready.
- `src/game/course/course-lamps.ts` puts a floodlight's arm, luminaire,
  and downward spot light on each `lamp` object's mast, at real brightness
  from the enclosure's lux scale and the habitat's lamp schedule, with no
  shadows, and measures the illuminance they put on the track, which the
  race's exposure counts. Under each `lamp: "tunnel"` object, the luminaire's
  housing, it adds a glowing lens and a downward LED spot light (8,600 cd,
  fading out between 40° and 80° from straight down, 12 m reach) that burns day and night and, while the
  habitat's lamps are on, reaches both indoor and outdoor objects, so its
  light spills from a portal; tunnel lamps do not
  count toward the exposure. A `lamp: "work"` object, the youth's battery
  work light, adds a lens and a dimmer spot light (1,500 cd, 6 m reach) the
  same way. A `lamp: "household"` object, a house's ceiling fitting or
  pendant, adds an opal lens and a warm, unshadowed spot of about 1,000 lm
  (`HOUSEHOLD_CANDELA`; a pendant over a table burns brighter with a shorter
  reach, `PENDANT_CANDELA` and `PENDANT_REACH`, so its light stops at the
  table's top) that lights indoor meshes only, at its bulb's warm white,
  about 3000 K. Outdoor `lamp: "street"` objects carry a short bracket and flat
  lantern on their column: a 1,000 cd warm-white downward spot (40–80°,
  24 m reach), on the habitat's lamp schedule, with no shadows and no
  contribution to exposure. The race batches the lamp parts with the
  static course; the editor shows them switched off.
- A village's kit lights itself at dusk without real lights
  (`src/game/course/course-village-lamps.ts`): the lanterns
  (`VILLAGE_LANTERNS`, four modelled mountings), the fixtures named in
  `LIT`, and a share of each house's windows (`kitLitShare`) glow, and
  `getVillageLampLevels` sets their emission from the habitat's lamp
  schedule and the race's exposure. Their light is painted, in one mesh
  (`src/game/course/course-light-pools.ts`): a pool on the floor under each
  lit lamp and before each lit ground-floor window, except those over a
  branch the race does not take (`keepsKitWindowPool`), and a scallop up the
  wall behind each lantern or shade fixed to one. The kit's coat and window
  materials carry the glow chunks only on a course whose kit draws while
  its lamps are on (by day the window shader still works out the lit room's
  colour, unused); `course-shaders-ahead.ts`
  asks for the lit variants and the pool material ahead.
- `addCourseClearing` (`src/game/course/build-rough-course.ts`) draws a
  clearing's ground as one lawn mesh and its fence posts as one steel mesh,
  both in the race's static batch; the posts cast shadows, the ground does
  not. The fence's weld mesh is one two-sided, alpha-tested mesh
  in the posts' steel colour, from a coverage texture built on the CPU. Its
  threshold is low, so alpha to coverage (under MSAA) thins it to a haze at
  distance, as wire fencing looks, and casts no shadows. A village's lane
  (asphalt) and gate (timber) batch with the course's finishes; its ground
  is the orchard grass finish (the lawn scan, paler) with an
  ambient-occlusion image of soft shade under each crown, on UV1, darkening
  sun and sky alike. The orchard's trees are one mesh of three crossed
  cards per tree from two baked apple trees side by side in 1024×512 images
  (`scripts/bake-apple-tree.ts`, each tree of single 7–9.5 cm leaves):
  colour, and a shape image of the crown's normal x and y and its coverage.
  Each planted tree is one of the two, mirrored or not, never the same as
  its neighbour in the row. The cards rebuild the crown's normals about each
  card (their triangles wind to face their normals), fade a card turned
  edge-on to the viewer (measured level), add light through the leaves
  (warm yellow-green toward the sun, some through a crown's shaded side,
  told from bark and apples by colour) with a floor at the habitat's fill,
  alpha-test with alpha to coverage, stop at the bake's highest leaf, cast
  and take no shadows, and carry each tree's tint and its crown's
  foot-to-top shade in vertex colours (at most 1, as the engine clamps). Beyond the clearing the land paints the lane in the race's
  asphalt, easing to the valley roads' tone over 300 m.
- `src/game/course/course-interior.ts` lights a course's indoors, as
  tunnels or as rooms (`getCourseInteriorKind`): a tunnel's interior
  environment atlas is built by elevation from the light a lamp-lit
  service tunnel's floor, walls, and ceiling give back
  (`COURSE_INTERIOR_EXITANCE`); a room's (`COURSE_ROOM_LIGHT`) by direction
  along its roof's axis, cool daylight from the window and doors at its
  ends and warm bounce off its walls, ceiling, and floor. Both are drawn as
  an eye adjusted to them sees them, their atlas and lamps brightened by what
  the course's exposure leaves to make up, and the exposure never moves for
  them: a room by `roomEyeGain` (220 by day, about 2 at a village's dusk), a
  tunnel by `tunnelEyeGain` (none while the habitat's lamps are on, else up
  to 48, and then its lamps reach indoor objects only).
  It also owns the test for whether a point lies beneath an
  overhead indoor object (a roof), and the race kart's switch between outdoor
  and indoor light. `createCourseSurfaceMaterials` builds a second set of
  finishes lit by that atlas when given it, and `buildRoughCourse` gives them
  to indoor objects (`keepCourseVisualIndoors`).
- `src/game/course/build-course-lighting.ts` lights a course with its
  enclosure's sun ([Island Three](../../../docs/island-three.md)). Its
  colour carries its brightness at intensity 1, as the lamps' do, because
  PlayCanvas applies intensities below 1 before linearising the colour. It
  sets its shadows: two 1024² cascades in one 2048² map out to 60 m, blended over
  the near cascade's last fifth, a bias small enough for kart-scale shadows,
  and PCF5 filtering. In a race the still course casts as one shadow-only
  mesh made at load (`course-static-shadow.ts`), once per cascade, in place
  of a draw per batch per cascade; a see-through or cut-out finish still
  casts for itself, and a two-sided one casts from both its faces. The kart casts into the near cascade alone
  until it nears that cascade's reach, less 4 m (`KART_SHADOW_REACH_METRES`
  in `solo-time-trial-canvas.tsx`). `scene-look.ts` fades cascaded shadows over their
  last fifth by patching the `shadowCascadesPS` and `lightFunctionLightPS`
  chunks, which leaves single-map lights (the kart editor and thumbnails) as
  they were.
- `src/game/kart/kart-contact-shadow.ts` lays the race-only contact shadow
  under the kart: one blended quad on the ground beneath the chassis, ordered
  above the course layers and faded by ground clearance.
- `src/game/kart/kart-surface-effects.ts` draws the race-only surface
  effects, each as one mesh with buffers allocated once and rewritten in
  place: bounded pools of mark quads, one for asphalt and one for grass where
  tires scrub sideways and one for the tracks every wheel leaves in sand (the
  `tireMark` layer, between road paint and the contact shadow), and a bounded
  pool of ballistic spray thrown by wheels: clippings on turf and lawn, flecks
  of sand on sand.
  Marks last until the race resets, and the oldest fade only as a full pool
  recycles them. Spray moves on simulated time, so it freezes while the race
  is paused.
- `src/game/enclosure/enclosure-view.ts` draws the race's
  [Island Three](../../../docs/island-three.md) enclosure from a second
  camera on its own layer, before the course, in seven draws: frames and
  structures, trees, buildings, the shell with the course valley's relief,
  the glass, the translucent falls, and the distant lights at dusk
  (`distant-lights.ts`: additive discs at least a pixel wide that keep each
  light's total, dimmed by the haze, placed on the land like the trees; the
  valley's other course's lamps among them). A village seen by day from the
  other course has blocks for houses and a painted ground
  (`village-from-afar.ts`).
  Valley land, relief shading, mirrors, the sun's image, and haze are
  computed per pixel, with no
  textures; the relief's height comes from the same GLSL in the vertex
  shaders. Trees are instanced
  [billboards](../../../docs/visual-identity.md#tree-billboards) that turn
  about their own up toward the camera, blending the two nearest baked
  views, and join once their atlases load; the home screen starts decoding
  them.
- `src/game/enclosure/enclosure-structures.ts` builds the end caps'
  terraces, elevators, and hubs, and the falls bridge into the frames' mesh,
  and the instanced trees and buildings, placed by
  `src/game/enclosure/habitat-land.ts`, a CPU mirror of the land GLSL.
  They are laid out after the race's first frame, usually behind the
  loading screen; the kart editor's test drive has no loading screen, and a
  slow load can show the hitch during its fade.
- `src/game/enclosure/exterior-view.ts` draws Island Three from space for
  the course loading screen (`src/components/course-loading-screen.tsx`):
  raw WebGL2 on its own canvas, one full-screen shader that traces the hull,
  mirrors, and Saturn and repeats the scene look's Neutral tone mapping and
  its base exposure, unadapted and without the race's added colour, since
  it looks on from sunlit space, and shows the habitat by day (mirrors at
  most 80°).
  `src/game/enclosure/habitat-glsl.ts` holds the land, cap, mirror-light,
  and distant-lamp GLSL it shares with the enclosure view.
- `src/game/runtime/frame-budget.ts` and
  `src/components/frame-budget-overlay.tsx` sample rendered frames through
  `PlayCanvasRuntime.onFrameSample` and show the budget readout, with the
  loading screen's cover, race-ready, and reveal times from the tap, and
  the first frame split into waiting for physics and scans, building the
  scene, and its first render. A solo drive on the back road has its own
  record ([back road](../back-road/README.md#reading-a-road-drive)).

Callers: the race (`src/components/solo-time-trial-canvas.tsx`), the kart and
course editor scenes in `src/game/editor/`, and
`src/game/kart/kart-thumbnail-renderer.ts`.

## Invariants

- A course may be lit at the other's time of day, by the
  [back road](../back-road/README.md): take the hour from its document's
  `mirrorAngle` as given (`adaptation`, `lampsOn`), never from which course it
  is. The race's exposure already carries `adaptation`; a finish that
  multiplies by it too is brightened twice.
- All four applications call `applySceneLook` and release it before
  `app.destroy()`.
- The enclosure keeps its own depth range, cleared before the course
  draws, so it never z-fights the course. Within it, everything inside the
  shell depth-tests normally: frames, structures, trees, buildings, and the
  course valley's relief. The rest of the shell (the other floors, the caps,
  and the glass) is convex around the camera, so it pins its depth to the
  far plane and draws last, behind everything inside it. Its shaders include
  the engine's `gammaPS` and `tonemappingPS` chunks (`gammaCorrectOutput`,
  `toneMap`); re-verify them, like the chunk overrides below, on any engine
  upgrade.
- Playwright's server sets `NEXT_PUBLIC_TEST_WITHOUT_ENCLOSURE=1`, because
  CPU-rendered WebGL draws the enclosure at a few frames per second; it also
  skips the loading screen (`drawsEnclosure`). Tests that need either load
  the race with `?enclosure`. Production always draws both.
- The loading screen's view uses its own WebGL context, created per screen
  and lost on dispose, so the race's context is unaffected. Its tone mapping
  copies `toneMap` by hand: re-verify it against the engine's Neutral chunk,
  and keep `EXPOSURE` shared, on any engine or look change. If its shader
  fails or its context is lost, the screen falls back to plain near-black
  and the race still loads.
- The environment atlas replaces the scene's flat ambient light, so
  `scene.ambientLight` has no visible effect.
- Indoors and outdoors are separated by light masks. PlayCanvas 2.20.6's
  clustered lighting honours only two channels: a mesh whose mask includes
  `MASK_AFFECT_DYNAMIC` takes only lights flagged dynamic, any other mesh
  only lights flagged `MASK_AFFECT_LIGHTMAPPED`; directional lights filter by
  the bitwise mask. Outdoor meshes, the sun, and floodlights keep the default
  dynamic mask; indoor meshes take `MASK_AFFECT_LIGHTMAPPED` and cast no sun
  shadow; lights meant to reach both, like a tunnel's lamps, take both bits.
  Assigning a render component's mesh instances resets their masks
  (`setLightmapped`), so masks are set after the visual exists. A mask is
  part of the shader variant.
- A material's own `envAtlas` bypasses the scene's `skyboxIntensity`, so the
  interior atlas, stored brightened by the adaptation like the habitat's,
  is scaled back by the material's `ambient` (a linear gain, stored as sRGB)
  and `reflectivity` (`applyAdaptedEnvironmentAtlas`). On a course with an
  inside, the race kart's finishes hold the habitat's atlas themselves the
  same way, so crossing a portal swaps only the atlas texture and the mask. The kart is a dynamic batch, whose batches clone their materials and
  copy masks when built, so the switch changes the originals and the current
  batches (`BatchManager.getBatches`, typed private in 2.20.6). While the
  loading screen covers it, its first frames light it both ways once, so a
  portal compiles nothing mid-race. On a course with indoor objects, the
  race also draws one batch a frame behind the loading screen, wherever it
  stands, so the indoor batches, the house's finishes, the low hedges'
  cores, and the loose things compile a frame's worth at a time. Re-verify these against the engine on upgrade.
- Indoor and outdoor surfaces meet edge to edge at a portal, never
  overlapping: coplanar layers lit differently would flicker.
- Each instanced tree draw culls as one, by bounds holding every instance
  ([engine note](../../tools/playcanvas-ammo/course-editing/README.md)).
- The environment never renders as a skybox: `applySceneLook` removes the
  skybox layer from the camera.
- The race camera reports its frustum corners at its widest view
  (`steadyShadowFit`), so sun shadows keep one size, and hold still, while
  the chase camera widens with speed. PlayCanvas 2.20.6 reads frustum
  corners only to fit directional shadows; re-verify that on any engine
  upgrade.
- The atlas mirrors the PlayCanvas 2.20.6 `EnvLighting.generateAtlas` layout
  (512², RGBP, one-texel seams, v = 0 straight up), and its lookups mirror
  world X. Re-verify both against the engine's envAtlas shader chunks on any
  engine upgrade.
- A race's environment is in scene units. A dim course's atlas is stored
  brightened by its adaptation, with `skyboxIntensity` its inverse and the
  exposure raised by it, so dusk keeps its precision in the 8-bit atlas; the
  neutral habitat light keeps its gain. Its CPU build counts toward the startup
  budget ([measured](../../../docs/visual-identity.md#baseline)).
- The course finishes replace the `diffusePS` chunk (scanned finishes and
  the kit's mineral and window materials also `normalMapPS` and `glossPS`;
  the mineral also `metalnessPS`, the coat `glossPS` and `metalnessPS`,
  the window `fresnelSchlickPS`), the orchard's cards `normalMapPS`,
  `opacityPS`, and `combinePS` (a hand copy of the engine's
  `combineColor`), the wheel finishes `diffusePS`, `glossPS`,
  `metalnessPS`, and the `litUser*` hooks, the cascaded-shadow fade patches
  `shadowCascadesPS` and `lightFunctionLightPS`, and the race's colour
  gain patches `tonemappingNeutralPS`, for chunk version 2.20; the fade and
  the gain throw if their anchor text is gone. Re-verify them, like
  the atlas, on any engine upgrade. Grain pixels and decoded scan images are
  kept, so both re-upload after a lost WebGL context. Scans load as image
  elements, not `ImageBitmap`s, which PlayCanvas avoids on Safari.
- CPU-built atlas pixels re-upload by themselves after a lost WebGL context.
  Do not switch to GPU prefiltering: it compiles extra shaders in every new
  application, and each kart thumbnail is one.
- Every kart color is an sRGB vertex color (`vertexColorGamma`, a documented
  option missing from the 2.20 typings), so all finishes but the two wheel
  finishes share one shader program, and the race kart batches to about one
  draw per finish per pass.
  Kart materials must stay free of per-part color or texture state.
- The race kart is one dynamic batch group. Batched parts are skinned, and
  PlayCanvas skins normals without the inverse-transpose, so parts stretched
  unevenly (springs, arms) shade slightly differently in the race than in the
  editor and thumbnails.
- Any change to the look, kart material, or thumbnail lighting changes kart
  thumbnails and must advance `KART_THUMBNAIL_RENDER_VERSION`
  ([kart thumbnails](../kart-thumbnails/README.md)).
- The overlay records only the racing state (and a road drive, apart),
  publishes to React only when the race state changes or a road drive reaches
  its next stage, and never sends or stores data. The runtime reads and
  resets PlayCanvas's per-frame counters itself, because its fixed-step loop
  replaces the engine tick that normally resets them.

## Verification

- `tests/frame-budget.spec.ts` covers the summary math,
  `tests/course-lighting.spec.ts` covers course light projection, and
  `tests/habitat-light.spec.ts` covers the habitat light and the
  direction-aware atlas.
- `tests/home.spec.ts` WebGL loss/restore and thumbnail isolation tests,
  `tests/kart-thumbnail.spec.ts`, and the kart and course editor suites cover
  the shared look in each application.
- Phone budget measurement follows `docs/visual-identity.md`.

## Known Limits

- The habitat light uses the enclosure's mean surface colours, not its
  detail: its terraces lie flat on the caps, its hills are left out, and the
  trees around the clearing are a band of mean cover. It ignores the
  course's own geometry.
- Both atlas builders blur reflections with cos^power lobes, about half as
  wide as the engine's own GGX prefilter, and leave power 128 sharp, so
  mid-gloss finishes reflect a little sharply. Matching the engine would
  change every kart thumbnail.
- GPU time is not measured; shadow and fill cost show only through frame time.
- Exposure is set for a course's outdoors, never for its indoors. It moves
  only by place: out on the river road at dusk, all over a village at dusk
  (`VILLAGE_EYE_GAIN`), and in the pipe. Unlit effects (tire marks, drift
  smoke) keep the outdoor light level indoors.
- Indoor surfaces never take sunlight, so a low sun cannot reach the first
  metres inside a portal.
