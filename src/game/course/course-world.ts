import * as pc from "playcanvas";

import { createCourseSounds, type CourseSounds } from "../audio/course-sounds";
import type { CourseTestObstacleId } from "../contracts";
import { createEnclosureView, drawsEnclosure } from "../enclosure/enclosure-view";
import { getHabitatLight, type HabitatLight } from "../enclosure/habitat-light";
import { getApprovedEnclosure, sceneLux } from "../enclosure/island-three";
import { type CourseLitKart, createKartCourseLight } from "../kart/kart-course-light";
import type { HabitatField } from "../physics/rotating-habitat";
import { applySceneLook, applyShadowPolicy, EXPOSURE } from "../render/scene-look";
import {
  buildCourseLighting,
  ENCLOSURE_SUN_ID,
  projectCourseLighting,
} from "./build-course-lighting";
import { addCourseClearing, buildRoughCourse } from "./build-rough-course";
import { addCourseBackRoad } from "./course-back-road-scene";
import { joinCourseBatchGroup } from "./course-batch-groups";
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
import { addCourseLooseObjects } from "./course-loose-objects";
import { drawsCourseIndoorModels } from "./course-model-meshes";
import { getCourseMovingModels } from "./course-moving-models";
import { addCourseOrchard } from "./course-orchard-scene";
import type { CourseParts } from "./course-parts";
import { createPipeInside, type PipeInside } from "./course-pipe-scene";
import { isOutsideParkWalls } from "./course-river-road";
import { riverRoadEyeGain } from "./course-river-road-lamps";
import { hasRiverRoad } from "./course-river-road-plan";
import { addCourseStaticShadow } from "./course-static-shadow";
import { createCourseSurfaceMaterials } from "./course-surface-materials";
import { CourseSurfaceResolver } from "./course-surface-resolver";
import { addCourseTrees, createCourseTreeMaterials } from "./course-trees";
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
  /**
   * Behind a loading screen the park grows after the first frame (`grow`).
   * With none, it would be seen arriving, so it is built with the ground.
   */
  parkLater: boolean;
  /** Whether the pipe between the two back roads is open. */
  pipeOpen: boolean;
};

/** What of a course there is now; each is empty until its part is built. */
type CourseWorldNow = {
  backRoad: ReturnType<typeof addCourseBackRoad>;
  /** The solids a hit on which shakes the camera and is measured. */
  collisionEntityNames: ReadonlySet<string>;
  course: ReturnType<typeof buildRoughCourse>;
  doors: ReturnType<typeof addCourseDoors>;
  /** Null for a course with no indoors. */
  isUnderRoof: ReturnType<typeof createCourseInteriorTest>;
  /** The kart's two lights, on a course with an indoors. */
  kartAtlases: { habitat: pc.Texture; interior: pc.Texture } | null;
  lights: ReturnType<typeof buildCourseLighting>;
  /** The exposure its look sets, which the river road's eyes ease up from. */
  lookExposure: number;
  loose: ReturnType<typeof addCourseLooseObjects>;
  pipeInside: PipeInside | null;
  sounds: CourseSounds;
  /** The batch group its still visuals draw in. */
  staticBatchId: number | null;
  surfaces: ReturnType<typeof createCourseSurfaceMaterials> | null;
  trees: ReturnType<typeof addCourseTrees> | null;
  water: ReturnType<typeof getCourseWaterVolumes>;
};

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
    app.once("postrender", () => (next.cull = true));
  };
  const stopWarming = () => {
    app.off("prerender", nextFrame);
    app.scene.off("precull", warmNext);
  };
  app.once("postrender", () => {
    app.on("prerender", nextFrame);
    app.scene.on("precull", warmNext);
  });
  return stopWarming;
}

/**
 * A course as built on a race's application: its ground and all that stands
 * on it, its light and sky, its doors and loose things, its back road, and
 * what each of them sounds like. The race (its kart, camera, session, and
 * frame loop) reads the course it is on through this.
 *
 * It is built in the order a race makes it: `layGround`; then, once the kart
 * and its camera stand, `light` and `surround`; then `grow`, a slice at a
 * time. All it makes is released by `destroy`, in the reverse of that order,
 * a part-built course's too, but for its ground's entities, solids, and batch
 * groups, and its lights, which go with the application.
 */
export function createCourseWorld(
  app: pc.Application,
  document: CourseDocument,
  { drawsKit, kitImages, orchardImages, surfaceImages }: CourseParts,
  { covered, habitat, includeCollisionFixtures, parkLater, pipeOpen }: CourseWorldRace,
) {
  const releases: Array<() => void> = [];
  const habitatLight: HabitatLight = getHabitatLight(document.enclosure, courseLampLux(document));
  // Indoor objects are lit as a lit interior surrounds them, not by the
  // habitat; the kart follows them in under a roof.
  const enclosureDefinition = getApprovedEnclosure(document.enclosure);
  // Its indoors is a tunnel's or a house's rooms: lit and heard as one.
  const interiorKind: CourseInteriorKind = getCourseInteriorKind(document);
  let interiorAtlas: pc.Texture | null = null;
  let orchardNow: ReturnType<typeof addCourseOrchard> = null;
  let clearingNow: ReturnType<typeof addCourseClearing> = null;
  // How many times brighter than the look's exposure the river road's eyes
  // have it now.
  let eyeGain = 1;
  let lightKartNow: (() => void) | null = null;
  const world: CourseWorldNow = {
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
    isUnderRoof: null,
    kartAtlases: null,
    lights: new Map(),
    lookExposure: app.scene.exposure,
    loose: null,
    pipeInside: null,
    sounds: createCourseSounds({ objects: [] }, null),
    staticBatchId: null,
    surfaces: null,
    trees: null,
    water: [],
  };

  /** The course itself: its finishes, solids, and all that stands still or moves on it. */
  function layGround() {
    const atlas = interiorAtlas = enclosureDefinition && document.objects.some((object) => object.indoors)
      ? createCourseInteriorAtlas(
          app.graphicsDevice,
          document,
          sceneLux(enclosureDefinition),
          habitatLight.adaptation,
        )
      : null;
    if (atlas) releases.push(() => atlas.destroy());
    const courseSurfaces = createCourseSurfaceMaterials(
      app.graphicsDevice,
      atlas ? { adaptation: habitatLight.adaptation, atlas } : undefined,
    );
    world.surfaces = courseSurfaces;
    releases.push(() => courseSurfaces.destroy());
    courseSurfaces.wearBricks(getCourseBrickWear(document));
    // A model standing indoors (a laid table's crockery, a kitchen chair)
    // draws in the kit's indoor finishes, in the room's light; only a
    // course with one makes them.
    const indoorKit = drawsCourseIndoorModels(document)
      ? courseSurfaces.indoorKitMaterials()
      : null;
    if (surfaceImages) courseSurfaces.useScans(surfaceImages);
    if (kitImages) courseSurfaces.useKitScans(kitImages);
    world.water = getCourseWaterVolumes(document);

    const course = buildRoughCourse(app, {
      indoorMaterials: courseSurfaces.indoorMaterials,
      materials: courseSurfaces.materials,
      movingCoat: (indoors) =>
        (indoors ? indoorKit?.coat : undefined) ?? courseSurfaces.kitMaterials().coat,
      posters: courseSurfaces.posters,
      signs: courseSurfaces.signs,
      topFaces: courseSurfaces.topFaces,
      document,
      includeCollisionFixtures,
    });
    world.course = course;
    const { courseEntities, obstacleEntities, surfaceResolver } = course;

    releases.push(
      addCourseLamps(courseEntities, document, {
        lampsOn: habitatLight.lampsOn,
        steel: courseSurfaces.materials.steel,
        tunnelLampsOn: true,
      }),
    );
    // Doors swing on their hinges, so they and the parts and lamps they
    // carry stay out of the static batch.
    // A weighted door (a field gate hung to fall open) takes the
    // habitat's gravity where it hangs.
    const courseDoors = addCourseDoors(app, document, courseEntities, habitat);
    world.doors = courseDoors;
    if (courseDoors) releases.push(() => courseDoors.destroy());
    // Loose things move, so they and their parts stay out of the static
    // batch. They take the course's gravity where they are. In a room
    // they are shared through the room (page-things.ts).
    const courseLoose = addCourseLooseObjects(
      app,
      document,
      courseEntities,
      habitat,
    );
    world.loose = courseLoose;
    if (courseLoose) releases.push(() => courseLoose.destroy());
    const treeMaterials = createCourseTreeMaterials(
      app.graphicsDevice,
      surfaceImages?.leaves ?? null,
    );
    releases.push(() => treeMaterials.destroy());
    // Low hedges' cores are drawn in their boughs' leaves.
    if (treeMaterials.boughs) {
      courseSurfaces.useHedgeLeaves(treeMaterials.boughs.diffuseMap!, treeMaterials.boughs.opacityMap!);
    }
    const trees = addCourseTrees(app, document, {
      colliders: true,
      indoorKit,
      kit: drawsKit ? courseSurfaces.kitMaterials() : undefined,
      materials: treeMaterials,
      parkLater,
      surfaces: courseSurfaces.materials,
    });
    world.trees = trees;
    releases.push(() => trees.destroy());

    // Static course visuals batch by finish. Authored entities and colliders
    // remain intact; the test-adapter barrels stay movable, and the editor
    // keeps separate meshes for live editing.
    const courseBatch = app.batcher.addGroup(
      "course-static",
      false,
      Number.POSITIVE_INFINITY,
    );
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
        ? app.batcher.addGroup("course-loose", true, Number.POSITIVE_INFINITY)
        : null;
    // A chair drawn as its model leaves its back's and legs' boxes out:
    // the batcher would draw them, hidden or not.
    [...(courseLoose?.roots ?? []), ...modelledLeaves].forEach((root) => joinCourseBatchGroup(root, looseBatch!.id));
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
    const clearing = addCourseClearing(app, document, {
      asphalt: courseSurfaces.materials.asphalt,
      lawn: orchard ? courseSurfaces.materials.orchardGrass : courseSurfaces.materials.baseLawn,
      leafCoat: hasCourseClearingGateDoor(document.objects) && drawsKit ? courseSurfaces.kitMaterials().coat : undefined,
      steel: courseSurfaces.materials.steel,
      surfaceResolver,
      timber: courseSurfaces.materials.timber,
    });
    clearingNow = clearing;
    if (clearing) {
      releases.push(() => clearing.destroy());
      // A gate hung as doors swings its two five-bar leaves.
      clearing.gateLeaves.forEach(({ entity, id }) => courseDoors?.dress(id, entity));
      clearing.batched.forEach((entity) => {
        if (entity.render) entity.render.batchGroupId = courseBatch.id;
      });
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
      clearing && (hasCourseClearingGateDoor(document.objects) || hasRiverRoad(document.enclosure))
        ? addCourseBackRoad(app, document, {
            asphalt: courseSurfaces.materials.asphalt,
            fence: clearing.fence,
            kit: () => courseSurfaces.kitMaterials(),
            orchardGrass: courseSurfaces.materials.orchardGrass,
            pipe: () => world.pipeInside,
            riverWater: () => courseSurfaces.riverWater(),
            lamps: enclosureDefinition
              ? { exposure: EXPOSURE * habitatLight.adaptation, lux: sceneLux(enclosureDefinition), on: habitatLight.lampsOn }
              : undefined,
            surfaceResolver,
            trees: treeMaterials,
          })
        : null;
    world.backRoad = backRoad;
    if (backRoad) releases.push(() => backRoad.destroy());
    if (document.objects.some((object) => object.indoors)) {
      releases.push(warmIndoorShaders(app, courseSurfaces, courseBatch.id, looseBatch?.id ?? null));
    }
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
      const staticShadow = addCourseStaticShadow(app, stillVisuals);
      if (staticShadow) releases.push(() => staticShadow.destroy());
    }
    world.sounds = createCourseSounds(document, courseLoose);
    world.collisionEntityNames = new Set([
      ...course.cameraFixtureEntities.map((entity) => entity.name),
      ...course.collisionFixtureEntities.map((entity) => entity.name),
      ...obstacleEntities.keys(),
    ]);
  }

  /** Its sun, sky, and exposure, and the pipe's inside, seen by the kart's camera. */
  function light({ camera, finishes }: CourseLitKart) {
    const lights = buildCourseLighting(app, { document });
    world.lights = lights;
    lights.forEach((entity) => {
      if (entity.light?.castShadows) applyShadowPolicy(entity.light);
    });
    releases.push(applySceneLook(app, camera.camera!, habitatLight));
    world.lookExposure = app.scene.exposure;
    if (world.backRoad && pipeOpen) {
      const inside = createPipeInside(app, camera, {
        daylight: () => EXPOSURE / (world.lookExposure * eyeGain),
        dusk: habitatLight.lampsOn,
        kartFinishes: finishes.values(),
      });
      releases.push(() => inside.destroy());
      world.pipeInside = inside;
    }
  }

  /** The kart's light on it, and the habitat about it. */
  function surround(kart: CourseLitKart) {
    const isUnderRoof = createCourseInteriorTest(document);
    world.isUnderRoof = isUnderRoof;
    const habitatAtlas = app.scene.envAtlas;
    const indoors =
      interiorAtlas && isUnderRoof && habitatAtlas
        ? { adaptation: habitatLight.adaptation, habitatAtlas, interiorAtlas, isUnderRoof }
        : null;
    world.kartAtlases = indoors && { habitat: indoors.habitatAtlas, interior: indoors.interiorAtlas };
    lightKartNow = createKartCourseLight(app, kart, {
      covered,
      indoors,
      sunLight: world.lights.get(ENCLOSURE_SUN_ID)?.light,
    });
    if (drawsEnclosure()) {
      releases.push(
        createEnclosureView(
          app,
          kart.camera,
          document,
          habitatLight,
          // Trees on the back road's ground stand on it once it has started;
          // once its ground stands, the hills give way to it, its trees
          // join the rest, and no shade is painted where it left no tree.
          {
            backRoad: () => {
              const trees = world.backRoad?.trees;
              const road = world.backRoad?.road;
              // The river road's ground lies on the land, which gives way to it nowhere.
              return trees && road ? { ...trees, band: road.kind === "lane" ? road.band : null } : null;
            },
            treeFeet: () => world.backRoad?.road?.trees ?? null,
            // Its beeches take their trees' places.
            beeches: () => world.backRoad?.beeches ?? [],
          },
        ),
      );
    }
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

  /** The river beside the river road, once it stands. */
  const river = () => (world.backRoad?.road?.kind === "river" ? world.backRoad.road : null);

  const parts = {
    /**
     * Out on the river road at dusk eyes adjust, by place (RIVER_ROAD_EYES):
     * how many times brighter than its look they have it at `position`, near
     * its path.
     */
    adjustEyes(position: pc.Vec3) {
      const road = river();
      let gain = 1;
      if (road && isOutsideParkWalls(document.enclosure, position)) {
        const { s, t } = road.toRoad(position);
        const near = 1 - Math.min(1, Math.max(0, (Math.abs(t) - 25) / 35));
        gain = 1 + (riverRoadEyeGain(s, habitatLight.lampsOn) - 1) * near;
      }
      eyeGain = gain;
      return gain;
    },
    destroy() {
      releases
        .splice(0)
        .reverse()
        .forEach((release) => release());
    },
    document,
    /** How far it is to its own water, or to the river. */
    getWaterDistance: (point: Point) =>
      Math.min(getCourseWaterDistance(world.water, point), river()?.waterDistance(point) ?? Infinity),
    grow,
    interiorKind,
    /** Under its own water, or the river. */
    isUnderWater: (point: Point) =>
      isUnderCourseWater(world.water, point) || (river()?.isUnderWater(point) ?? false),
    layGround,
    light,
    /** Lights the kart for where it is, each frame before it is drawn. */
    lightKart: () => lightKartNow?.(),
    /** Its light relative to a low sun's (at most 1), for what is drawn unlit. */
    lightLevel: habitatLight.lightLevel,
    river,
    surround,
  };
  // One object, so what a reader holds is always the course as it is now.
  return Object.assign(world, parts) as Readonly<CourseWorldNow> & typeof parts;
}

export type CourseWorld = ReturnType<typeof createCourseWorld>;
