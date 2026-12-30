import * as pc from "playcanvas";

import { createCourseSounds, type CourseSounds } from "../audio/course-sounds";
import type { CourseTestObstacleId } from "../contracts";
import { drawsEnclosure, enclosureViewSteps } from "../enclosure/enclosure-view";
import { getHabitatLight, type HabitatLight, villageEyeGain } from "../enclosure/habitat-light";
import { getApprovedEnclosure, sceneLux } from "../enclosure/island-three";
import { type CourseLitKart, createKartCourseLight } from "../kart/kart-course-light";
import type { HabitatField } from "../physics/rotating-habitat";
import type { ShaderLinks } from "../render/shader-links";
import { applySceneLook, applyShadowPolicy, EXPOSURE } from "../render/scene-look";
import { finishSteps, type MadeBy, type Steps } from "../runtime/frame-jobs";
import {
  buildCourseLighting,
  ENCLOSURE_SUN_ID,
  projectCourseLighting,
} from "./build-course-lighting";
import { courseClearingSteps, type RoughCourse, roughCourseSteps } from "./build-rough-course";
import { addCourseBackRoad } from "./course-back-road-scene";
import { joinCourseBatchGroup } from "./course-batch-groups";
import { createCourseBatches } from "./course-batches";
import { hasCourseClearingGateDoor } from "./course-clearing";
import {
  type CourseDocument,
  type CourseInteriorKind,
  getCourseInteriorKind,
} from "./course-document";
import { addCourseDoors } from "./course-doors";
import {
  createCourseInteriorAtlas,
  createCourseInteriorTest,
  getBatchMeshInstances,
} from "./course-interior";
import { addCourseLamps, courseLampLux } from "./course-lamps";
import { createPoolMaterial } from "./course-light-pools";
import { addCourseLooseObjects } from "./course-loose-objects";
import { drawsCourseIndoorModels } from "./course-model-meshes";
import { getCourseMovingModels } from "./course-moving-models";
import { addCourseOrchard } from "./course-orchard-scene";
import type { CourseParts } from "./course-parts";
import type { PipeInside } from "./course-pipe-scene";
import { isOutsideParkWalls } from "./course-river-road";
import { riverRoadEyeGain } from "./course-river-road-lamps";
import { hasRiverRoad } from "./course-river-road-plan";
import { courseStaticShadowSteps } from "./course-static-shadow";
import { createCourseSurfaceMaterials } from "./course-surface-materials";
import { CourseSurfaceResolver } from "./course-surface-resolver";
import type { KeepTexture } from "./course-textures";
import { type CourseTrees, courseTreesSteps, createCourseTreeMaterials } from "./course-trees";
import { getVillageLampLevels } from "./course-village-lamps";
import { getCourseBrickWear } from "./course-visual-policy";
import {
  getCourseWaterDistance,
  getCourseWaterVolumes,
  isUnderCourseWater,
} from "./course-water";

type Point = { x: number; y: number; z: number };

/** What a course asks of the race it stands in. */
type CourseWorldRace = {
  /** Whether a loading screen covers the race. */
  covered: () => boolean;
  /** The turning habitat's gravity, as the kart has it. */
  habitat: () => HabitatField;
  includeCollisionFixtures: boolean;
  /** Where the textures every course draws with are kept (course-textures.ts). */
  keepTexture: KeepTexture;
  /**
   * The light of the course this one stands in place of, which goes on
   * lighting the kart until this one's own does.
   */
  lightBefore?: CourseLightBefore;
  /**
   * Behind a loading screen the park grows after the first frame (`grow`).
   * With none, it would be seen arriving, so it is built with the ground.
   */
  parkLater: boolean;
  /**
   * The race's pipe between the two back roads (createPipeInside), asked for
   * as its back road starts; null where the pipe is shut.
   */
  pipe: (() => PipeInside) | null;
  /** Lets its back road's shaders link while the race goes on (createShaderLinks), asked for as the road starts. */
  shaderLinks: () => ShaderLinks;
};

/** A dropped course's light: the exposure its look set, and how to put it out. */
export type CourseLightBefore = { lookExposure: number; release: () => void };

/** What of a course there is now; each is empty until its part is built. */
type CourseWorldNow = {
  backRoad: ReturnType<typeof addCourseBackRoad>;
  /** The solids a hit on which shakes the camera and is measured. */
  collisionEntityNames: ReadonlySet<string>;
  course: RoughCourse;
  doors: ReturnType<typeof addCourseDoors>;
  /** Null for a course with no indoors. */
  isUnderRoof: ReturnType<typeof createCourseInteriorTest>;
  /** The kart's two lights, on a course with an indoors. */
  kartAtlases: { habitat: pc.Texture; interior: pc.Texture } | null;
  lights: ReturnType<typeof buildCourseLighting>;
  /** The exposure its look sets, which the river road's eyes ease up from. */
  lookExposure: number;
  loose: ReturnType<typeof addCourseLooseObjects>;
  sounds: CourseSounds;
  /** The batch group its still visuals draw in. */
  staticBatchId: number | null;
  surfaces: ReturnType<typeof createCourseSurfaceMaterials> | null;
  trees: CourseTrees | null;
  water: ReturnType<typeof getCourseWaterVolumes>;
};

/** A course's own things, of which there are none; its light is apart (`lightNow`). */
const createNothing = (): Omit<CourseWorldNow, "isUnderRoof" | "kartAtlases" | "lights" | "lookExposure"> => ({
  backRoad: null,
  collisionEntityNames: new Set(),
  course: {
    cameraFixtureEntities: [],
    collisionFixtureEntities: [],
    collisionObstacles: [],
    courseEntities: new Map(),
    obstacleEntities: new Map(),
    rampEntities: [],
    surfaceResolver: new CourseSurfaceResolver([]),
  },
  doors: null,
  loose: null,
  sounds: createCourseSounds({ objects: [] }, null),
  staticBatchId: null,
  surfaces: null,
  trees: null,
  water: [],
});

/**
 * Behind the loading screen, from the second frame on, one batch a
 * frame is drawn (and cast) wherever it stands, so its shaders compile
 * then, a frame's worth at a time, and not all at once on the first
 * frame or when the kart first sees it: the course's indoor batches,
 * lit only by its own lamps and atlas (their lamps' lenses among
 * them); the house's own finishes in daylight, its glass among them,
 * and its back yards' fences, flagstones, and clay pavers; the low
 * hedges' leafy cores;
 * and the loose things, a batch a finish (those indoors in the kit's
 * indoor coat). The kit's own draws, its indoor ones too, are left to
 * the kit's first frame, which draws them all (course-trees.ts), so
 * each has one owner; so are the hedges' leaves and cut stems and the
 * park's finishes, to theirs. PlayCanvas 2.20 builds
 * each frame's batches in `render` after `prerender` and before
 * culling, which the scene's `precull` begins, so they are taken as
 * built; an unculled caster casts too.
 */
function warmIndoorShaders(
  app: pc.AppBase,
  { materials }: ReturnType<typeof createCourseSurfaceMaterials>,
  staticBatchId: number,
  looseBatchId: number | null,
) {
  const { brick, clayTile, fence, flagstone, glass, hedgeLeafy, paint, plaster } = materials;
  const houseFinishes = new Set<pc.Material>([brick, clayTile, fence, flagstone, glass, hedgeLeafy, paint, plaster]);
  const candidates = () => [
    ...getBatchMeshInstances(app, staticBatchId).filter(
      (meshInstance) =>
        meshInstance.mask === pc.MASK_AFFECT_LIGHTMAPPED ||
        houseFinishes.has(meshInstance.material),
    ),
    ...(looseBatchId === null ? [] : getBatchMeshInstances(app, looseBatchId)),
  ];
  const warmed = new Set<string>();
  let warming: pc.MeshInstance | null = null;
  const coolDown = () => {
    if (warming) warming.cull = true;
    warming = null;
  };
  const key = (meshInstance: pc.MeshInstance) => `${meshInstance.material.id}:${meshInstance.mask}`;
  let warmThisFrame = false;
  const nextFrame = () => (warmThisFrame = true);
  const warmNext = () => {
    if (!warmThisFrame) return;
    warmThisFrame = false;
    const next = candidates().find(
      (meshInstance) => meshInstance.cull && !warmed.has(key(meshInstance)),
    );
    if (!next) {
      stopWarming();
      return;
    }
    warmed.add(key(next));
    next.cull = false;
    warming = next;
    app.once("postrender", coolDown);
  };
  const begin = () => {
    app.on("prerender", nextFrame);
    app.scene.on("precull", warmNext);
  };
  const stopWarming = () => {
    app.off("postrender", begin);
    app.off("prerender", nextFrame);
    app.scene.off("precull", warmNext);
  };
  app.once("postrender", begin);
  return stopWarming;
}

/** Whether a course has a back road beyond its clearing: a village's lane, or the river road once it is open. */
export const hasBackRoad = ({ enclosure, objects }: Pick<CourseDocument, "enclosure" | "objects">) =>
  hasCourseClearingGateDoor(objects) || hasRiverRoad(enclosure);

/**
 * A course as built on a race's application: its ground and all that stands
 * on it, its light and sky, its doors and loose things, its back road, and
 * what each of them sounds like. The race (its kart, camera, session, and
 * frame loop) reads the course it is on through this.
 *
 * It is built in the order a race makes it: `layGround`; then, once the kart
 * and its camera stand, `light` and `surround`; then `grow`, a slice at a
 * time. A course built while a race runs on is built by the same steps, a few
 * a frame (`groundSteps`, `surroundSteps`, `growSteps`, by frame-jobs.ts).
 *
 * All it makes is its own to release, a part-built course's too: `dropSteps`
 * takes it away a few things a frame, all but its light, which stays on the
 * kart until the next course's takes its place (`lightNow`); `destroy` lets
 * go of everything at once.
 */
export function createCourseWorld(
  app: pc.Application,
  document: CourseDocument,
  { drawsKit, kitImages, orchardImages, surfaceImages }: CourseParts,
  { covered, habitat, includeCollisionFixtures, keepTexture, lightBefore, parkLater, pipe, shaderLinks }: CourseWorldRace,
) {
  const releases: Array<() => Steps | void> = [];
  // Its light's, which outlast the rest.
  const lightReleases: Array<() => void> = [];
  const batches = createCourseBatches(app);
  const habitatLight: HabitatLight = getHabitatLight(document.enclosure, courseLampLux(document));
  // Indoor objects are lit as a lit interior surrounds them, not by the
  // habitat; the kart follows them in under a roof.
  const enclosureDefinition = getApprovedEnclosure(document.enclosure);
  const isVillage = document.enclosure?.clearing?.setting === "village";
  // Its indoors is a tunnel's or a house's rooms: lit and heard as one.
  const interiorKind: CourseInteriorKind = getCourseInteriorKind(document);
  let interiorAtlas: pc.Texture | null = null;
  let orchardNow: ReturnType<typeof addCourseOrchard> = null;
  let clearingNow: MadeBy<typeof courseClearingSteps> = null;
  // What the view of the habitat about it has still to lay out.
  let viewDetailDue: (() => Steps) | null = null;
  let lightKartNow: (() => void) | null = null;
  const world: CourseWorldNow = {
    ...createNothing(),
    isUnderRoof: null,
    kartAtlases: null,
    lights: new Map(),
    lookExposure: lightBefore?.lookExposure ?? app.scene.exposure,
  };
  if (lightBefore) lightReleases.push(() => putOutLightBefore());
  /** Puts out the light of the course before it, once. */
  const putOutLightBefore = () => {
    lightBefore?.release();
    lightBefore = undefined;
  };

  /**
   * The course itself, in steps: its finishes, solids, and all that stands
   * still or moves on it. Its still things are kept out of sight until they
   * draw as their batches.
   */
  function* groundSteps(): Steps {
    yield "habitat light atlas";
    habitatLight.atlasPixels();
    yield "interior light atlas";
    const atlas = interiorAtlas = enclosureDefinition && document.objects.some((object) => object.indoors)
      ? createCourseInteriorAtlas(
          app.graphicsDevice,
          document,
          sceneLux(enclosureDefinition),
          habitatLight.adaptation,
          habitatLight.lampsOn,
        )
      : null;
    // The kart is lit by it too.
    if (atlas) lightReleases.push(() => atlas.destroy());
    yield "finishes";
    const courseSurfaces = createCourseSurfaceMaterials(
      app.graphicsDevice,
      atlas ? { adaptation: habitatLight.adaptation, atlas } : undefined,
      keepTexture,
      // As its lamps are lit below, and as the shaders asked ahead are.
      drawsKit && Boolean(enclosureDefinition) && habitatLight.lampsOn > 0,
    );
    world.surfaces = courseSurfaces;
    releases.push(() => courseSurfaces.dropSteps());
    courseSurfaces.wearBricks(getCourseBrickWear(document));
    // A model standing indoors (a laid table's crockery, a kitchen chair)
    // draws in the kit's indoor finishes, in the room's light; only a
    // course with one makes them.
    const indoorKit = drawsCourseIndoorModels(document)
      ? courseSurfaces.indoorKitMaterials()
      : null;
    yield "scanned finishes";
    if (surfaceImages) courseSurfaces.useScans(surfaceImages);
    if (kitImages) courseSurfaces.useKitScans(kitImages);
    world.water = getCourseWaterVolumes(document);

    const course = yield* roughCourseSteps(app, {
      indoorMaterials: courseSurfaces.indoorMaterials,
      materials: courseSurfaces.materials,
      movingCoat: (indoors) =>
        (indoors ? indoorKit?.coat : undefined) ?? courseSurfaces.kitMaterials().coat,
      onStanding: batches.hide,
      posters: courseSurfaces.posters,
      signs: courseSurfaces.signs,
      topFaces: courseSurfaces.topFaces,
      document,
      includeCollisionFixtures,
    });
    world.course = course;
    const { courseEntities, obstacleEntities, surfaceResolver } = course;
    releases.push(function* () {
      for (const entity of courseEntities.values()) {
        // Gone already with the door or the loose thing it moved on.
        if (!entity.parent) continue;
        yield "drop entity";
        entity.destroy();
      }
    });

    yield "lamps";
    releases.push(
      addCourseLamps(courseEntities, document, {
        adaptation: habitatLight.adaptation,
        lampsOn: habitatLight.lampsOn,
        steel: courseSurfaces.materials.steel,
        tunnelLampsOn: true,
      }),
    );
    yield "doors";
    // Doors swing on their hinges, so they and the parts and lamps they
    // carry stay out of the static batch.
    // A weighted door (a field gate hung to fall open) takes the
    // habitat's gravity where it hangs.
    const courseDoors = addCourseDoors(app, document, courseEntities, habitat);
    world.doors = courseDoors;
    if (courseDoors) releases.push(() => courseDoors.destroy());
    // What is hung on a door or a loose thing comes into sight with it.
    courseDoors?.movingIds.forEach((id) => batches.hide(courseEntities.get(id)!));
    yield "loose things";
    // Loose things move, so they and their parts stay out of the static
    // batch. They take the course's gravity where they are. In a room
    // they are shared through the room (page-things.ts).
    const courseLoose = addCourseLooseObjects(
      app,
      document,
      courseEntities,
      habitat,
    );
    // With what they sound like, since they may be knocked from the next step on.
    world.sounds = createCourseSounds(document, courseLoose);
    world.loose = courseLoose;
    if (courseLoose) releases.push(() => courseLoose.destroy());
    courseLoose?.roots.forEach(batches.hide);
    yield "tree finishes";
    const treeMaterials = createCourseTreeMaterials(
      app.graphicsDevice,
      surfaceImages?.leaves ?? null,
      keepTexture,
    );
    releases.push(() => treeMaterials.destroy());
    // Low hedges' cores are drawn in their boughs' leaves.
    if (treeMaterials.boughs) {
      courseSurfaces.useHedgeLeaves(treeMaterials.boughs.diffuseMap!, treeMaterials.boughs.opacityMap!);
    }
    // A village's lamps at dusk (course-village-lamps.ts): its lanterns'
    // glass, its lit lamps' bulbs and its lit rooms glowing, and the pools
    // of light they lay, built with its buildings. By day, none of it.
    const lampLevels =
      drawsKit && enclosureDefinition && habitatLight.lampsOn > 0
        ? getVillageLampLevels({
            exposure: EXPOSURE * habitatLight.adaptation,
            eyeGain: isVillage ? villageEyeGain(habitatLight.adaptation) : 1,
            fill: habitatLight.fill,
            lampsOn: habitatLight.lampsOn,
            lux: sceneLux(enclosureDefinition),
          })
        : null;
    if (lampLevels) courseSurfaces.kitMaterials().lightLamps(lampLevels);
    const kitPools = lampLevels ? createPoolMaterial(lampLevels.pool) : null;
    if (kitPools) releases.push(() => kitPools.destroy());
    const trees = yield* courseTreesSteps(app, document, {
      colliders: true,
      indoorKit,
      kit: drawsKit ? courseSurfaces.kitMaterials() : undefined,
      kitPools,
      materials: treeMaterials,
      parkLater,
      surfaces: courseSurfaces.materials,
    });
    world.trees = trees;
    releases.push(() => trees.dropSteps());

    // Static course visuals batch by finish. Authored entities and colliders
    // remain intact; the test-adapter barrels stay movable, and the editor
    // keeps separate meshes for live editing.
    yield "still things";
    const courseBatch = batches.addGroup("course-static", false);
    world.staticBatchId = courseBatch.id;
    courseEntities.forEach((entity, id) => {
      if (obstacleEntities.has(id as CourseTestObstacleId)) return;
      if (courseDoors?.movingIds.has(id)) return;
      if (courseLoose?.movingIds.has(id)) return;
      // A kit building's box keeps only its collision.
      joinCourseBatchGroup(entity, courseBatch.id);
    });
    // Loose things draw in one moving batch per finish, as the kart does,
    // rather than one draw each. A gate drawn as its model wears the same
    // coat, so its leaf draws with them. Which leaves are drawn as models
    // is decided as buildRoughCourse decides it, attached parts and all.
    const { placements: movingPlacements } = getCourseMovingModels(document.objects);
    const modelledLeaves = document.objects.flatMap((object) => {
      const leaf =
        object.door && courseDoors?.movingIds.has(object.id) && movingPlacements.has(object.id)
          ? courseEntities.get(object.id)
          : undefined;
      return leaf ? [leaf] : [];
    });
    const looseBatch =
      courseLoose || modelledLeaves.length > 0
        ? batches.addGroup("course-loose", true)
        : null;
    // A chair drawn as its model leaves its back's and legs' boxes out:
    // the batcher would draw them, hidden or not.
    [...(courseLoose?.roots ?? []), ...modelledLeaves].forEach((root) => joinCourseBatchGroup(root, looseBatch!.id));
    batches.settle();
    yield "orchard's grass";
    // The habitat floor around the course, in its clearing, and its
    // fence; the ground and posts batch with the course's finishes.
    // A village's clearing is an orchard: its grass, lane, and gate are
    // laid with the clearing; its trees and their shade grow later.
    const orchard = addCourseOrchard(app, document, {
      grass: courseSurfaces.materials.orchardGrass,
      images: orchardImages,
    });
    orchardNow = orchard;
    if (orchard) {
      releases.push(() => orchard.destroy());
      // With no loading screen, it stands from the start, as the park does.
      if (!parkLater) orchard.grow();
    }
    const clearing = yield* courseClearingSteps(app, document, {
      asphalt: courseSurfaces.materials.asphalt,
      lawn: orchard ? courseSurfaces.materials.orchardGrass : courseSurfaces.materials.baseLawn,
      leafCoat: hasCourseClearingGateDoor(document.objects) && drawsKit ? courseSurfaces.kitMaterials().coat : undefined,
      steel: courseSurfaces.materials.steel,
      surfaceResolver,
      timber: courseSurfaces.materials.timber,
    });
    clearingNow = clearing;
    if (clearing) {
      releases.push(() => clearing.dropSteps());
      // A gate hung as doors swings its two five-bar leaves.
      clearing.gateLeaves.forEach(({ entity, id }) => courseDoors?.dress(id, entity));
      clearing.batched.forEach((entity) => {
        if (entity.render) entity.render.batchGroupId = courseBatch.id;
      });
      batches.settle();
      // A village's floor slabs grow with the park; with no loading
      // screen, they stand from the start, as the park does.
      if (!parkLater) clearing.grow();
    }
    // A village's back road, beyond its field gate: nothing of it until
    // a kart nears the gate (or the gate gives), then a few slices a
    // frame, nearest first, so nothing is left to do at the hit. Falls
    // View Park's half, the river road, once it is open: nothing until a
    // kart is out past the park's walls.
    const backRoad =
      clearing && hasBackRoad(document)
        ? addCourseBackRoad(app, document, {
            asphalt: courseSurfaces.materials.asphalt,
            fence: clearing.fence,
            kit: () => courseSurfaces.kitMaterials(),
            orchardGrass: courseSurfaces.materials.orchardGrass,
            pipe: () => pipe?.() ?? null,
            shaderLinks,
            riverWater: () => courseSurfaces.riverWater(),
            lamps: enclosureDefinition
              ? { exposure: EXPOSURE * habitatLight.adaptation, lux: sceneLux(enclosureDefinition), on: habitatLight.lampsOn }
              : undefined,
            surfaceResolver,
            trees: treeMaterials,
          })
        : null;
    world.backRoad = backRoad;
    if (backRoad) releases.push(() => backRoad.dropSteps());
    // Under a sun that casts shadows, the still course casts as one mesh
    // (course-static-shadow.ts), not once per finish in each cascade.
    if (projectCourseLighting(document).directionalLights.some((light) => light.shadows)) {
      const stillVisuals: (pc.RenderComponent | pc.ModelComponent)[] = [];
      const collect = (node: pc.GraphNode) => {
        const visual = (node as pc.Entity).render ?? (node as pc.Entity).model;
        if (visual?.batchGroupId === courseBatch.id) stillVisuals.push(visual);
      };
      courseEntities.forEach((entity) => entity.forEach(collect));
      clearing?.batched.forEach(collect);
      const staticShadow = yield* courseStaticShadowSteps(app, stillVisuals);
      if (staticShadow) releases.push(() => staticShadow.destroy());
    }
    // Each finish's still things, and its loose ones, draw as one from here on.
    yield* batches.buildSteps();
    if (document.objects.some((object) => object.indoors)) {
      releases.push(warmIndoorShaders(app, courseSurfaces, courseBatch.id, looseBatch?.id ?? null));
    }
    yield "names";
    world.collisionEntityNames = new Set([
      ...course.cameraFixtureEntities.map((entity) => entity.name),
      ...course.collisionFixtureEntities.map((entity) => entity.name),
      ...obstacleEntities.keys(),
    ]);
  }

  /**
   * Its sun, sky, and exposure, seen by the kart's camera; and the light of
   * the course before it, if any, put out. All at once, so no frame is drawn
   * with both or neither.
   */
  function light({ camera }: CourseLitKart) {
    const shown = lightBefore ? app.scene.exposure : null;
    putOutLightBefore();
    const lights = buildCourseLighting(app, { document });
    world.lights = lights;
    lightReleases.push(() => lights.forEach((entity) => entity.destroy()));
    lights.forEach((entity) => {
      if (entity.light?.castShadows) applyShadowPolicy(entity.light);
    });
    lightReleases.push(applySceneLook(app, camera.camera!, habitatLight));
    world.lookExposure = app.scene.exposure;
    // With a race going on, its own eyes come to this in their own time: a
    // race paused just now would be left with it, black in the pipe.
    if (shown !== null) app.scene.exposure = shown;
  }

  /** The kart's light on it. */
  function lightKartOn(kart: CourseLitKart) {
    const isUnderRoof = createCourseInteriorTest(document);
    world.isUnderRoof = isUnderRoof;
    const habitatAtlas = app.scene.envAtlas;
    const indoors =
      interiorAtlas && isUnderRoof && habitatAtlas
        ? { adaptation: habitatLight.adaptation, habitatAtlas, interiorAtlas, isUnderRoof }
        : null;
    world.kartAtlases = indoors && { habitat: indoors.habitatAtlas, interior: indoors.interiorAtlas };
    const kartLight = createKartCourseLight(app, kart, {
      covered,
      indoors,
      sunLight: world.lights.get(ENCLOSURE_SUN_ID)?.light,
    });
    lightKartNow = kartLight.light;
    lightReleases.push(() => {
      lightKartNow = null;
      kartLight.release();
    });
  }

  /** The habitat about it, in steps: the land and the sky, their detail left to later (`viewDetailDue`). */
  function* viewSteps(camera: pc.Entity): Steps {
    if (!drawsEnclosure()) return;
    // Trees on the back road's ground stand on it once it has started;
    // once its ground stands, the hills give way to it, its trees
    // join the rest, and no shade is painted where it left no tree.
    const view = yield* enclosureViewSteps(app, camera, document, habitatLight, {
      backRoad: () => {
        const trees = world.backRoad?.trees;
        const road = world.backRoad?.road;
        // The river road's ground lies on the land, which gives way to it nowhere.
        return trees && road ? { ...trees, band: road.kind === "lane" ? road.band : null } : null;
      },
      treeFeet: () => world.backRoad?.road?.trees ?? null,
      // Its beeches take their trees' places.
      beeches: () => world.backRoad?.beeches ?? [],
      keep: keepTexture,
    });
    releases.push(view.destroy);
    viewDetailDue = view.detailSteps;
  }

  /** What is left to lay out of the habitat about it. */
  function* viewDetailSteps(): Steps {
    const due = viewDetailDue;
    viewDetailDue = null;
    if (due) yield* due();
  }

  /** The kart's light on it, and the habitat about it, whose detail follows the next frame drawn. */
  function surround(kart: CourseLitKart) {
    lightKartOn(kart);
    finishSteps(viewSteps(kart.camera));
    if (!viewDetailDue) return;
    const layOut = () => finishSteps(viewDetailSteps());
    app.once("postrender", layOut);
    releases.push(() => {
      app.off("postrender", layOut);
    });
  }

  /** `light` and `surround` for a course built while the race runs on: its light, all at once, then the habitat about it. */
  function* surroundSteps(kart: CourseLitKart): Steps {
    yield "light";
    light(kart);
    lightKartOn(kart);
    yield* viewSteps(kart.camera);
  }

  /**
   * The next of its park, for `budget` milliseconds; true once all of it
   * stands. The orchard grows alongside the park, a step a call and more in
   * what the budget has left; then the village's floor slabs, in what is
   * left of that.
   */
  function grow(budget: number) {
    const sliceStart = performance.now();
    const parkStands = world.trees?.growPark(budget) ?? true;
    const orchardStands = orchardNow?.grow(budget - (performance.now() - sliceStart)) ?? true;
    return (
      parkStands &&
      orchardStands &&
      (clearingNow?.grow(budget - (performance.now() - sliceStart)) ?? true)
    );
  }

  /** The same, to its end, in steps, after whatever is left of the habitat about it. */
  function* growSteps(): Steps {
    yield* viewDetailSteps();
    if (world.trees) yield* world.trees.growSteps();
    if (orchardNow) yield* orchardNow.growSteps();
    if (clearingNow) yield* clearingNow.growSteps();
  }

  /**
   * Takes it away in steps, all but its light. Let go of part way, as when
   * the race ends, `destroy` takes the rest. A part that fails to go is not
   * tried again.
   */
  function* dropSteps(): Steps {
    // Nothing reads what is about to go.
    Object.assign(world, createNothing());
    orchardNow = null;
    clearingNow = null;
    viewDetailDue = null;
    // Its batches first: a thing that leaves a batch while it is drawn has
    // the whole group merged anew.
    yield* batches.dropSteps();
    while (releases.length > 0) {
      yield "drop part";
      const release = releases.pop()!;
      const steps = release();
      if (!steps) continue;
      let ended = false;
      try {
        yield* steps;
        ended = true;
      } catch (error) {
        ended = true;
        throw error;
      } finally {
        // Let go of part way: the rest of it is left to `destroy`.
        if (!ended) releases.push(release);
      }
    }
  }

  const lightNow: CourseLightBefore = {
    get lookExposure() {
      return world.lookExposure;
    },
    release: () => {
      for (let release = lightReleases.pop(); release; release = lightReleases.pop()) release();
      Object.assign(world, { isUnderRoof: null, kartAtlases: null, lights: new Map() });
    },
  };

  /** The river beside the river road, once it stands. */
  const river = () => (world.backRoad?.road?.kind === "river" ? world.backRoad.road : null);

  const parts = {
    /**
     * Out on the river road at dusk eyes adjust, by place (RIVER_ROAD_EYES):
     * how many times brighter than its look they have it at `position`, near
     * its path; and all over a village at dusk, which has no lamps of its own
     * (VILLAGE_EYE_GAIN).
     */
    adjustEyes(position: Point) {
      const road = river();
      let gain = isVillage ? villageEyeGain(habitatLight.adaptation) : 1;
      if (road && isOutsideParkWalls(document.enclosure, position)) {
        const { s, t } = road.toRoad(position);
        const near = 1 - Math.min(1, Math.max(0, (Math.abs(t) - 25) / 35));
        gain = 1 + (riverRoadEyeGain(s, habitatLight.lampsOn) - 1) * near;
      }
      return gain;
    },
    /**
     * Lets go of all of it at once, its light too, and whatever a drop has
     * left. A part that fails to go is told of and passed over, so the rest,
     * and the race's own things after them, still go.
     */
    destroy() {
      const pass = (error: unknown) => console.error("Unable to let go of part of a course", error);
      // Each failure takes its own part off the list, so this ends.
      for (let left = releases.length + 1; left >= 0; left--) {
        try {
          finishSteps(dropSteps());
          break;
        } catch (error) {
          pass(error);
        }
      }
      try {
        lightNow.release();
      } catch (error) {
        pass(error);
      }
    },
    document,
    dropSteps,
    /** How far it is to its own water, or to the river. */
    getWaterDistance: (point: Point) =>
      Math.min(getCourseWaterDistance(world.water, point), river()?.waterDistance(point) ?? Infinity),
    grow,
    groundSteps,
    growSteps,
    interiorKind,
    /** Under its own water, or the river. */
    isUnderWater: (point: Point) =>
      isUnderCourseWater(world.water, point) || (river()?.isUnderWater(point) ?? false),
    /** The course itself, at once (groundSteps). */
    layGround: () => finishSteps(groundSteps()),
    light,
    /** Its light, for the next course to take the place of (`lightBefore`). */
    lightNow,
    /** Lights the kart for where it is, each frame before it is drawn. */
    lightKart: () => lightKartNow?.(),
    /** How far on the habitat's lamps are: 0 by day, 1 at dusk. */
    lampsOn: habitatLight.lampsOn,
    /** Its light relative to a low sun's (at most 1), for what is drawn unlit. */
    lightLevel: habitatLight.lightLevel,
    river,
    surround,
    surroundSteps,
  };
  // One object, so what a reader holds is always the course as it is now.
  return Object.assign(world, parts) as Readonly<CourseWorldNow> & typeof parts;
}

export type CourseWorld = ReturnType<typeof createCourseWorld>;
