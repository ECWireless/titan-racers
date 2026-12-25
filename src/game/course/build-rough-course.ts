import * as pc from "playcanvas";

import type { CourseTestObstacleId } from "../contracts";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import { registerDrivableSurfaceSupportShape } from "../physics/drivable-surface-support";
import { finishSteps, type Steps } from "../runtime/frame-jobs";
import type {
  CourseDocument,
  CourseObject,
  CourseVisualMaterial,
} from "./course-document";
import { isDrawnByCourseKit, ROUGH_COURSE_DOCUMENT } from "./course-document";
import {
  type CourseArc,
  createCourseArcGeometry,
  getCourseArcCollisionBoxes,
} from "./course-arc";
import {
  COURSE_CLEARING_LANE_SURFACE,
  COURSE_CLEARING_SURFACE,
  COURSE_VILLAGE_GRASS_SURFACE,
  COURSE_FENCE_MESH,
  type CourseClearingGeometry,
  getCourseClearingFence,
  getCourseClearingGateLeaves,
  getCourseClearingPieceSurface,
  getCourseClearingGround,
  getCourseFenceMeshCoverage,
} from "./course-clearing";
import { createCourseBevelGeometry, type CourseMeshGeometry } from "./course-bevel";
import {
  type CourseHedgeJoin,
  createCourseHedgeCoreGeometry,
  getCourseHedgeJoins,
  isCourseHedge,
  isLowCourseHedge,
} from "./course-hedge-geometry";
import {
  type CourseKitBox,
  createCourseElbowGeometry,
  createCourseHandwheelGeometry,
  createCourseKitGeometry,
  getCourseElbowCollisionCylinders,
  getCourseKit,
} from "./course-kits";
import { areCourseModelMeshesLoaded, getCourseModelMesh } from "./course-model-meshes";
import {
  type CourseMovingModelPlacement,
  getCourseMovingModels,
  isCourseMovingModelMirrored,
  mirrorCourseModelMesh,
  offsetCourseModelMesh,
} from "./course-moving-models";
import { createCourseSignGeometry, type CourseSignGlyphs } from "./course-sign";
import {
  createCoursePosterGeometry,
  type CoursePosterReference,
} from "./course-posters";
import { CourseSurfaceResolver } from "./course-surface-resolver";
import { getCourseOrchardLane } from "./course-orchard";
import { createCourseFenceGeometry } from "./course-fence";
import { createCourseTimberGeometry } from "./course-timber";
import { dropChildren } from "./course-drop";
import { createKitMesh } from "./course-trees";
import {
  createCourseWaterSurfaceGeometry,
  isCourseWater,
} from "./course-water";
import {
  COURSE_FLAG_SIZE,
  drawsCourseAsphaltUnlayered,
  drawsCourseFlags,
  drawsCourseGroundTopOnly,
  drawsCourseGrassUnlayered,
  drawsCourseTopFaceOnly,
} from "./course-visual-policy";

export type CollisionObstacle = {
  id: CourseTestObstacleId;
  radius: number;
  x: number;
  z: number;
};

export type RoughCourseMaterials = Record<
  CourseVisualMaterial,
  pc.StandardMaterial
> & {
  // The base ground draws under every coplanar surface layer.
  baseGround: pc.StandardMaterial;
  baseLawn: pc.StandardMaterial;
  orchardGrass: pc.StandardMaterial;
  // Solid asphalt decks, which draw with no layer bias.
  baseAsphalt: pc.StandardMaterial;
  // A village's paved ground, as precast flags (drawsCourseFlags).
  flags: pc.StandardMaterial;
  // Soil and earth in a thin layer on the ground, which lies over it. A
  // solid of the same finish draws with no layer bias, which would pull its
  // side faces through the walls beside it.
  mulchLayer: pc.StandardMaterial;
  earthLayer: pc.StandardMaterial;
  // A low hedge's core, drawn in its boughs' leaves (isLowCourseHedge).
  hedgeLeafy: pc.StandardMaterial;
};

const LAYER_FINISHES = { earth: "earthLayer", mulch: "mulchLayer" } as const;

export type CourseTopFaceMeshes = Record<"box" | "cylinder", pc.Mesh>;

export type CourseObjectProjection = ReturnType<typeof projectCourseObject>;

// Custom factories must return an unattached entity. The builder owns scene
// attachment so the complete course batch can be committed atomically. A
// generated mesh replaces the visual primitive: an arc's surface, a timber
// box or round with its grain laid along it, a bevelled solid, a handwheel, a
// sign's lettering, a poster's print, a water surface, a modelled moving
// thing, or the top face of a thin surface layer.
type CourseEntityFactory = (
  projection: CourseObjectProjection,
  material: pc.StandardMaterial,
  visual?: CourseObjectMesh,
) => pc.Entity;

/**
 * A generated mesh, and whether it casts as its primitive would: a solid's
 * does; a thin layer's top face, a water surface, and lettering do not. One
 * built to its real size (`toSize`) is not scaled by its entity.
 */
export type CourseObjectMesh = { castShadows: boolean; mesh: pc.Mesh; toSize?: true };

/** Signs' letters and their paint, from the course's finishes. */
type CourseSignFinishes = {
  glyphs(): Pick<CourseSignGlyphs, "capHeight" | "cell" | "glyphs" | "space">;
  material(finish: CourseVisualMaterial, indoors: boolean): pc.StandardMaterial;
};

/** Posters' prints, each its own texture. */
type CoursePosterFinishes = {
  material(poster: CoursePosterReference, indoors: boolean): pc.StandardMaterial;
};

type BuildRoughCourseOptions = {
  createEntity?: CourseEntityFactory;
  document?: CourseDocument;
  includeCollisionFixtures?: boolean;
  /**
   * Finishes lit by an interior's environment. Given them, indoor objects
   * use them and take light only from lights that reach indoors.
   */
  indoorMaterials?: RoughCourseMaterials | null;
  materials: RoughCourseMaterials;
  /**
   * The kit's coat, which modelled moving things (crockery, a gate's leaf, a
   * chair) are drawn in: outdoors, or, for one indoors, its indoor copy.
   * Without it, each draws as its plain boxes.
   */
  movingCoat?: (indoors: boolean) => pc.StandardMaterial;
  /** Told of each thing as it is put in the scene. */
  onStanding?: (entity: pc.Entity) => void;
  /** Without them, a poster draws as its plain box. */
  posters?: CoursePosterFinishes;
  /** Without them, a sign draws as its plain box. */
  signs?: CourseSignFinishes;
  topFaces?: CourseTopFaceMeshes;
};

function isCourseTestObstacleId(id: string): id is CourseTestObstacleId {
  return id === "obstacle-barrel-a" || id === "obstacle-barrel-b";
}

function toVec3(vector: { x: number; y: number; z: number }) {
  return new pc.Vec3(vector.x, vector.y, vector.z);
}

/**
 * A fixed solid's rolling friction. This Bullet multiplies the two bodies'
 * (calculateCombinedRollingFriction), so the course passes a round loose
 * thing's own rolling resistance through; a kart and a door have none.
 */
export const COURSE_ROLLING_FRICTION = 1;

export function selectCourseObjectsForBuild(
  document: CourseDocument,
  includeCollisionFixtures: boolean,
) {
  return document.objects.filter(
    (object) =>
      object.availability === "standard" || includeCollisionFixtures,
  );
}

export function projectCourseObject(object: CourseObject) {
  const collision = object.collision;
  const supportsKart = collision?.role === "drivable-surface";

  return {
    availability: object.availability,
    category: object.category,
    collision,
    editable: object.editable,
    id: object.id,
    physics: collision
      ? {
          friction: collision.friction,
          group: supportsKart
            ? PHYSICS_GROUP.drivableSurface
            : PHYSICS_GROUP.solidObstacle,
          mask: supportsKart
            ? PHYSICS_MASK.drivableSurface
            : PHYSICS_MASK.solidObstacle,
          restitution: collision.restitution,
          tag: supportsKart ? "drivable-surface" : "obstacle",
        }
      : null,
    transform: object.transform,
    visual: object.visual,
  } as const;
}

/**
 * What each of a course's things is drawn in: for its build, and for its
 * shaders' linking ahead of it (course-shaders-ahead.ts).
 */
export function dressCourse(
  document: CourseDocument,
  objects: readonly CourseObject[],
  { indoorMaterials, materials, movingCoat, posters, signs }: Pick<BuildRoughCourseOptions, "indoorMaterials" | "materials" | "movingCoat" | "posters" | "signs">,
) {
  const village = document.enclosure.clearing?.setting === "village";
  // Moving things drawn as models, and the parts those models draw too.
  const movingModels = movingCoat ? getCourseMovingModels(objects) : null;
  // Hedge boxes whose ends meet grow as one hedge.
  const hedgeJoins = getCourseHedgeJoins(objects.filter(isCourseHedge));
  return {
    hedgeJoins,
    movingModels,
    village,
    /** Whether something else draws it whole: a building, a model, or the piece it is part of. */
    isDrawnWhole: (object: CourseObject) =>
      isDrawnByCourseKit(object) || Boolean(object.part) || movingModels?.drawnByModel.has(object.id) === true,
    materialOf(object: CourseObject): pc.StandardMaterial {
      const finishes = (object.indoors && indoorMaterials) || materials;
      const indoors = finishes !== materials;
      const { material, shape } = object.visual;
      if (movingModels?.placements.has(object.id)) return movingCoat!(Boolean(object.indoors));
      if (object.poster && posters) return posters.material(object.poster, indoors);
      if (object.sign && signs) return signs.material(material, indoors);
      if (drawsCourseFlags(object, village)) return finishes.flags;
      if (drawsCourseGrassUnlayered(object)) return material === "lawn" ? finishes.baseLawn : finishes.baseGround;
      if (drawsCourseAsphaltUnlayered(object)) return finishes.baseAsphalt;
      if (material in LAYER_FINISHES && drawsCourseTopFaceOnly(object)) {
        return finishes[LAYER_FINISHES[material as keyof typeof LAYER_FINISHES]];
      }
      if (shape !== "arc" && isCourseHedge(object) && isLowCourseHedge(object.visual.scale, hedgeJoins.get(object.id))) {
        return finishes.hedgeLeafy;
      }
      return finishes[material];
    },
  };
}

export function buildRoughCourse(app: pc.AppBase, options: BuildRoughCourseOptions) {
  return finishSteps(roughCourseSteps(app, options));
}

export type RoughCourse = ReturnType<typeof buildRoughCourse>;

/** The same, a thing a step. Let go of part way, or failing, it leaves nothing. */
export function* roughCourseSteps(
  app: pc.AppBase,
  {
    createEntity = createCourseEntity,
    document = ROUGH_COURSE_DOCUMENT,
    includeCollisionFixtures = false,
    indoorMaterials = null,
    materials,
    movingCoat,
    onStanding,
    posters,
    signs,
    topFaces,
  }: BuildRoughCourseOptions,
) {
  const obstacleEntities = new Map<CourseTestObstacleId, pc.Entity>();
  const collisionObstacles: CollisionObstacle[] = [];
  const courseEntities = new Map<string, pc.Entity>();
  const cameraFixtureEntities: pc.Entity[] = [];
  const collisionFixtureEntities: pc.Entity[] = [];
  const rampEntities: pc.Entity[] = [];
  const stagedEntities: pc.Entity[] = [];
  const objects = selectCourseObjectsForBuild(document, includeCollisionFixtures);
  const surfaceResolver = new CourseSurfaceResolver(objects);
  const dressing = dressCourse(document, objects, { indoorMaterials, materials, movingCoat, posters, signs });
  const { hedgeJoins, movingModels, village } = dressing;
  let whole = false;

  try {
    for (const object of objects) {
      yield "course thing";
      const projection = projectCourseObject(object);
      const finishes = (object.indoors && indoorMaterials) || materials;
      const indoors = finishes !== materials;
      const printed = object.poster !== undefined && posters !== undefined;
      const flags = drawsCourseFlags(object, village);
      const topOnly = drawsCourseTopFaceOnly(object) || drawsCourseGroundTopOnly(object, village);
      const movingModel = movingModels?.placements.get(object.id) ?? null;
      const generated = movingModel
        ? createCourseMovingMesh(app.graphicsDevice, movingModel, isCourseMovingModelMirrored(object))
        : flags
        ? createCourseFlagsMesh(app.graphicsDevice, object, topOnly)
        : createCourseObjectMesh(app.graphicsDevice, object, signs, printed, hedgeJoins.get(object.id));
      let entity: pc.Entity;
      try {
        entity = createEntity(
          projection,
          dressing.materialOf(object),
          generated ??
            (object.visual.shape !== "arc" &&
            object.visual.shape !== "sphere" &&
            topOnly &&
            topFaces
              ? { castShadows: false, mesh: topFaces[object.visual.shape] }
              : undefined),
        );
      } catch (error) {
        // Free the mesh the entity never took; destroying it twice is safe.
        generated?.mesh.destroy();
        throw error;
      }

      // Staged first, so a kit that fails to build is freed with it.
      stagedEntities.push(entity);
      const kit = getCourseKit(object);
      if (kit) {
        const frame = addCourseKit(
          app.graphicsDevice,
          entity,
          kit.scale,
          kit.boxes,
          finishes.steel,
        );
        if (indoors) keepCourseVisualIndoors(frame);
      }
      if (indoors) keepCourseVisualIndoors(entity);
      // Bicycles and park pieces draw with the trees; only the editor
      // keeps their unseen selection boxes.
      if (object.bicycle || object.park) entity.enabled = false;
      // A building of the kit draws with them too, but keeps its box's
      // collision: only its box's visual goes. So does a modelled object,
      // and a part, which a kit piece or modelled object draws whole.
      // So does a part attached to a loose thing drawn as its model, which
      // draws it whole (a chair's back and legs).
      if (dressing.isDrawnWhole(object)) {
        const visual = entity.render ?? entity.model;
        if (visual) visual.enabled = false;
      }
      // A pane of glass casts no shadow.
      if (object.visual.material === "glass") {
        const visual = entity.render ?? entity.model;
        if (visual) visual.castShadows = false;
      }
      courseEntities.set(object.id, entity);

      if (object.availability === "collision-test") {
        collisionFixtureEntities.push(entity);
      } else if (object.category === "fixture") {
        cameraFixtureEntities.push(entity);
      }

      if (object.visual.material === "ramp") {
        rampEntities.push(entity);
      }

      if (
        object.category === "obstacle" &&
        object.visual.shape !== "arc" &&
        isCourseTestObstacleId(object.id)
      ) {
        obstacleEntities.set(object.id, entity);
        collisionObstacles.push({
          id: object.id,
          // Preserve the deterministic reset-clearance and runtime test
          // footprint. Physics consumes the independent collision radius.
          radius: Math.max(object.visual.scale.x, object.visual.scale.z),
          x: object.transform.position.x,
          z: object.transform.position.z,
        });
      }
    }

    for (const entity of stagedEntities) {
      yield "course thing standing";
      app.root.addChild(entity);
      onStanding?.(entity);
    }
    whole = true;
  } finally {
    if (!whole) stagedEntities.forEach((entity) => entity.destroy());
  }

  return {
    cameraFixtureEntities,
    collisionFixtureEntities,
    collisionObstacles,
    courseEntities,
    obstacleEntities,
    rampEntities,
    surfaceResolver,
  };
}

function createCourseEntity(
  projection: CourseObjectProjection,
  material: pc.StandardMaterial,
  generated?: CourseObjectMesh,
) {
  const entity = new pc.Entity(projection.id);

  try {
    return configureCourseEntity(entity, projection, material, generated);
  } catch (error) {
    entity.destroy();
    throw error;
  }
}

function configureCourseEntity(
  entity: pc.Entity,
  projection: CourseObjectProjection,
  material: pc.StandardMaterial,
  generated?: CourseObjectMesh,
) {
  const { visual } = projection;
  addCourseVisual(entity, visual.shape, material, generated);
  entity.setPosition(toVec3(projection.transform.position));
  entity.setEulerAngles(toVec3(projection.transform.rotation));
  // An arc's mesh is built to size.
  if (visual.shape !== "arc" && !generated?.toSize) entity.setLocalScale(toVec3(visual.scale));

  const collision = projection.collision;
  const physics = projection.physics;

  if (collision?.shape === "arc" && physics) {
    if (visual.shape !== "arc") throw new Error("Arcs collide as arcs");
    addCourseArcCollision(entity, visual.arc, physics);
  } else if (collision?.shape === "elbow" && physics) {
    if (visual.shape === "arc") throw new Error("Elbows collide as elbows");
    addCourseElbowCollision(entity, visual.scale, physics);
  } else if (
    collision &&
    collision.shape !== "arc" &&
    collision.shape !== "elbow" &&
    physics
  ) {
    const angularOffset = new pc.Quat().setFromEulerAngles(
      collision.offset.rotation.x,
      collision.offset.rotation.y,
      collision.offset.rotation.z,
    );
    const linearOffset = toVec3(collision.offset.position);

    entity.tags.add(physics.tag);

    if (collision.role === "drivable-surface") {
      registerDrivableSurfaceSupportShape(entity, {
        ...collision,
        angularOffset: collision.offset.rotation,
        linearOffset: collision.offset.position,
      });
    }

    if (collision.shape === "box") {
      entity.addComponent("collision", {
        angularOffset,
        halfExtents: toVec3(collision.halfExtents),
        linearOffset,
        type: "box",
      });
    } else if (collision.shape === "sphere") {
      entity.addComponent("collision", {
        angularOffset,
        linearOffset,
        radius: collision.radius,
        type: "sphere",
      });
    } else {
      entity.addComponent("collision", {
        angularOffset,
        axis: collision.axis,
        height: collision.height,
        linearOffset,
        radius: collision.radius,
        type: "cylinder",
      });
    }

    entity.addComponent("rigidbody", {
      friction: physics.friction,
      group: physics.group,
      mask: physics.mask,
      restitution: physics.restitution,
      rollingFriction: COURSE_ROLLING_FRICTION,
      type: pc.BODYTYPE_STATIC,
    });
  }

  return entity;
}

export function addCourseVisual(
  entity: pc.Entity,
  shape: "arc" | "box" | "cylinder" | "sphere",
  material: pc.StandardMaterial,
  generated?: CourseObjectMesh,
) {
  if (generated) {
    entity.addComponent("render", {
      castShadows: generated.castShadows,
      meshInstances: [new pc.MeshInstance(generated.mesh, material)],
    });
    return;
  }
  if (shape === "arc") throw new Error("An arc needs its generated mesh");
  entity.addComponent("model", { type: shape });
  entity.model?.meshInstances?.forEach((meshInstance) => {
    meshInstance.material = material;
  });
  // The engine takes such a model off its entity and forgets to free it. Its
  // material would keep it, and on going hand it to the engine's own default
  // material, which never goes.
  const { model } = entity.model!;
  entity.once("destroy", () => model!.destroy());
}

/**
 * Draws a kit's boxes as one mesh under its object's entity, undoing the
 * object's scale; the mesh instance frees the mesh on destroy.
 */
function addCourseKit(
  device: pc.GraphicsDevice,
  entity: pc.Entity,
  scale: { x: number; y: number; z: number },
  boxes: CourseKitBox[],
  material: pc.StandardMaterial,
) {
  const mesh = createCourseMesh(device, createCourseKitGeometry(boxes));
  const frame = new pc.Entity(`${entity.name}-kit`);
  frame.setLocalScale(1 / scale.x, 1 / scale.y, 1 / scale.z);
  frame.addComponent("render", {
    meshInstances: [new pc.MeshInstance(mesh, material)],
  });
  entity.addChild(frame);
  return frame;
}

/**
 * The mesh an object draws in place of its primitive, if any (see
 * CourseEntityFactory). Given `signs`, a sign draws its lettering, and
 * `printed`, a poster its print; its mesh instance frees the mesh on
 * destroy.
 */
function createCourseObjectMesh(
  device: pc.GraphicsDevice,
  object: CourseObject,
  signs?: CourseSignFinishes,
  printed = false,
  hedgeJoin?: CourseHedgeJoin,
): CourseObjectMesh | undefined {
  const { visual } = object;
  const solid = (geometry: CourseMeshGeometry) => ({
    castShadows: true,
    mesh: createCourseMesh(device, geometry),
  });
  if (visual.shape === "arc") return solid(createCourseArcGeometry(visual.arc));
  if (isCourseWater(object)) {
    return {
      castShadows: false,
      mesh: createCourseMesh(device, createCourseWaterSurfaceGeometry(visual.scale)),
    };
  }
  if (printed) {
    return { castShadows: false, mesh: createCourseMesh(device, createCoursePosterGeometry()) };
  }
  if (signs && object.sign !== undefined) {
    return {
      castShadows: false,
      mesh: createCourseMesh(
        device,
        createCourseSignGeometry(object.sign, visual.scale, signs.glyphs()),
      ),
    };
  }
  if (object.kit === "handwheel") return solid(createCourseHandwheelGeometry(visual.scale));
  if (object.kit === "elbow") return solid(createCourseElbowGeometry(visual.scale));
  // A sphere is the engine's own (course-document.ts keeps it plain).
  if (visual.shape === "sphere") return undefined;
  if (visual.material === "timber") {
    return solid(createCourseTimberGeometry(visual.shape, visual.scale, object.transform));
  }
  // A close-board fence's pieces tell its finish what each is.
  if (visual.material === "fence" && visual.shape === "box") {
    return solid(createCourseFenceGeometry(visual.scale, object.transform.rotation));
  }
  if (visual.bevel) {
    return solid(createCourseBevelGeometry(visual.shape, visual.scale, visual.bevel));
  }
  // A hedge draws its dark core; course-trees.ts covers it in boughs.
  if (isCourseHedge(object)) return solid(createCourseHedgeCoreGeometry(visual.scale, hedgeJoin));
  return undefined;
}

/**
 * A modelled moving thing's mesh, in meters about its box's center, its
 * model standing at its placement's center (a chair's, over its seat). It is
 * built to size because the moving batch that draws loose things turns their
 * normals by their entities' matrices as they are, which a squashed one
 * would bend. It casts its own shadow, since the kit's shadow stand-in is
 * fixed in place (indoors, keepCourseVisualIndoors stops it). `mirrored`
 * draws its mirror image (a door hung on its left, a right foot).
 */
function createCourseMovingMesh(
  device: pc.GraphicsDevice,
  { center, model }: CourseMovingModelPlacement,
  mirrored = false,
): CourseObjectMesh {
  const { coat } = getCourseModelMesh(model).meshes;
  const mesh = offsetCourseModelMesh(mirrored ? mirrorCourseModelMesh(coat) : coat, center);
  return { castShadows: true, mesh: createKitMesh(device, mesh), toSize: true };
}

// A unit box's faces: each outward normal, then two edges whose cross
// product it is, so its triangles wind outward.
const BOX_FACES = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
] as const;

type Vector3 = { x: number; y: number; z: number };

/**
 * A flagged box, unit-sized for its entity to scale: the whole box, or its
 * top face alone (`topOnly`: a thin layer, `strip`, or a slab set in the
 * ground). Its first UVs are the flags' own
 * coordinates in meters, along the rows and across them, anchored to the
 * world so neighboring pieces stay continuous; its second, the rows'
 * direction on the ground (world x, z). A solid slab's rows run along its
 * own x, so a cut grid of ground stays one pavement; a strip's along its
 * longer side, with whole flags at its edge, as a footway is laid.
 */
export function getCourseFlagsGeometry(
  transform: { position: Vector3; rotation: Vector3 },
  scale: Vector3,
  strip: boolean,
  topOnly = strip,
) {
  const yaw = (transform.rotation.y * Math.PI) / 180;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  // A turn about y takes the object's +x to (cos, -sin) and +z to (sin, cos).
  const rows = strip && scale.z > scale.x ? { x: sin, z: cos } : { x: cos, z: -sin };
  const flagAt = (x: number, z: number) => {
    const worldX = transform.position.x + x * scale.x * cos + z * scale.z * sin;
    const worldZ = transform.position.z - x * scale.x * sin + z * scale.z * cos;
    return [worldX * rows.x + worldZ * rows.z, worldZ * rows.x - worldX * rows.z];
  };
  let offset = 0;
  if (strip) {
    const edge = Math.min(
      ...[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, z]) => flagAt(x!, z!)[1]!),
    );
    offset = (((-edge) % COURSE_FLAG_SIZE) + COURSE_FLAG_SIZE) % COURSE_FLAG_SIZE;
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const rowUvs: number[] = [];
  const indices: number[] = [];
  for (const [normal, a, b] of topOnly ? [BOX_FACES[2]] : BOX_FACES) {
    const base = positions.length / 3;
    for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const corner = [0, 1, 2].map((axis) => (normal[axis]! + sa * a[axis]! + sb * b[axis]!) / 2);
      positions.push(...corner);
      normals.push(...normal);
      const [along, across] = flagAt(corner[0]!, corner[2]!);
      uvs.push(along!, across! + offset);
      rowUvs.push(rows.x, rows.z);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { indices, normals, positions, rowUvs, uvs };
}

/** A flagged object's mesh; its mesh instance frees it on destroy. */
function createCourseFlagsMesh(device: pc.GraphicsDevice, object: CourseObject, topOnly: boolean): CourseObjectMesh {
  if (object.visual.shape !== "box") throw new Error("Flags are laid on boxes");
  const geometry = getCourseFlagsGeometry(object.transform, object.visual.scale, drawsCourseTopFaceOnly(object), topOnly);
  const mesh = new pc.Mesh(device);
  mesh.setPositions(geometry.positions);
  mesh.setNormals(geometry.normals);
  mesh.setUvs(0, geometry.uvs);
  mesh.setUvs(1, geometry.rowUvs);
  mesh.setIndices(geometry.indices);
  mesh.update();
  // A slab casts as its primitive would; a lone top face does not.
  return { castShadows: !topOnly, mesh };
}

// The engine primitives' streams (positions, normals, two UV sets), so the
// mesh joins its finish's static batch.
function createCourseMesh(device: pc.GraphicsDevice, geometry: CourseMeshGeometry) {
  const mesh = new pc.Mesh(device);
  mesh.setPositions(geometry.positions);
  mesh.setNormals(geometry.normals);
  mesh.setUvs(0, geometry.uvs);
  mesh.setUvs(1, geometry.uvs1 ?? geometry.uvs);
  mesh.setIndices(geometry.indices);
  mesh.update();
  return mesh;
}

/**
 * An arc's smooth surface, with the box primitive's vertex streams so it
 * joins its finish's static batch. Its mesh instance frees it on destroy.
 */
export function createCourseArcMesh(device: pc.GraphicsDevice, arc: CourseArc) {
  return createCourseMesh(device, createCourseArcGeometry(arc));
}

/**
 * A pipe elbow, fitted to the unit primitive its entity scales by `scale`;
 * its mesh instance frees it on destroy.
 */
export function createCourseElbowMesh(
  device: pc.GraphicsDevice,
  scale: { x: number; y: number; z: number },
) {
  return createCourseMesh(device, createCourseElbowGeometry(scale));
}

// Each collision box is its own static body, as authored boxes are, under
// the arc's entity; contacts and the chase camera's ray see their tags.
function addCourseArcCollision(
  entity: pc.Entity,
  arc: CourseArc,
  physics: NonNullable<CourseObjectProjection["physics"]>,
) {
  getCourseArcCollisionBoxes(arc).forEach((box, index) => {
    const part = new pc.Entity(`${entity.name}-collision-${index + 1}`);
    part.tags.add(physics.tag);
    part.setLocalPosition(box.center.x, box.center.y, box.center.z);
    part.setLocalEulerAngles(0, box.yaw, 0);
    part.addComponent("collision", {
      halfExtents: toVec3(box.halfExtents),
      type: "box",
    });
    part.addComponent("rigidbody", {
      friction: physics.friction,
      group: physics.group,
      mask: physics.mask,
      restitution: physics.restitution,
      type: pc.BODYTYPE_STATIC,
    });
    entity.addChild(part);
  });
}

// An elbow collides as cylinders along its bend, each its own static body,
// under a child that undoes the elbow's scale so they are laid out in metres.
function addCourseElbowCollision(
  entity: pc.Entity,
  scale: { x: number; y: number; z: number },
  physics: NonNullable<CourseObjectProjection["physics"]>,
) {
  const root = new pc.Entity(`${entity.name}-collision`);
  root.setLocalScale(1 / scale.x, 1 / scale.y, 1 / scale.z);
  getCourseElbowCollisionCylinders(scale.x).forEach((cylinder, index) => {
    const part = new pc.Entity(`${entity.name}-collision-${index + 1}`);
    part.tags.add(physics.tag);
    part.setLocalPosition(cylinder.center.x, cylinder.center.y, cylinder.center.z);
    part.setLocalEulerAngles(0, 0, cylinder.roll);
    part.addComponent("collision", {
      axis: 1,
      height: cylinder.height,
      radius: cylinder.radius,
      type: "cylinder",
    });
    part.addComponent("rigidbody", {
      friction: physics.friction,
      group: physics.group,
      mask: physics.mask,
      restitution: physics.restitution,
      type: pc.BODYTYPE_STATIC,
    });
    root.addChild(part);
  });
  entity.addChild(root);
}

/**
 * The habitat floor of a course's clearing outside its footprint, and the
 * park fence ringing it. The ground is one lawn mesh, with a static slab
 * for each piece, which supports karts as lawn and resolves straight to it.
 * The fence's posts are one steel mesh and its weld-mesh panels one
 * see-through mesh, with static obstacle colliders. `batched` lists the
 * entities drawn in course finishes, to join their static batch. Null for
 * a course without a clearing. Built in steps; let go of part way, or
 * failing, it leaves nothing.
 */
export function* courseClearingSteps(
  app: pc.AppBase,
  document: CourseDocument,
  {
    asphalt,
    lawn,
    leafCoat,
    steel,
    surfaceResolver,
    timber,
  }: {
    // A village's lane, laid over the floor, and its field gate.
    asphalt: pc.Material;
    lawn: pc.Material;
    /**
     * The kit's coat, for a gate hung as doors to draw each leaf as its
     * modelled leaf (field-gate-leaf) once the model files have loaded.
     */
    leafCoat?: pc.Material;
    steel: pc.StandardMaterial;
    surfaceResolver: CourseSurfaceResolver;
    timber: pc.Material;
  },
) {
  yield "clearing ground";
  const ground = getCourseClearingGround(document.enclosure, document.objects);
  yield "clearing fence";
  const fence = getCourseClearingFence(document.enclosure, document.objects);
  const lane = getCourseOrchardLane(document.enclosure);
  if (!ground || !fence) return null;
  yield "clearing fence draws";
  const root = new pc.Entity("course-clearing");
  const meshTexture = new pc.Texture(app.graphicsDevice, {
    addressU: pc.ADDRESS_REPEAT,
    addressV: pc.ADDRESS_REPEAT,
    format: pc.PIXELFORMAT_RGBA8,
    height: COURSE_FENCE_MESH.texels,
    levels: [getCourseFenceMeshCoverage()],
    magFilter: pc.FILTER_LINEAR,
    minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
    mipmaps: true,
    name: "course-fence-mesh",
    width: COURSE_FENCE_MESH.texels,
  });
  const meshMaterial = createClearingFenceMesh(steel, meshTexture);
  function* dropSteps(): Steps {
    yield* dropChildren(root);
    root.destroy();
    meshMaterial.destroy();
    meshTexture.destroy();
  }
  const destroy = () => finishSteps(dropSteps());

  const addMesh = (
    name: string,
    geometry: CourseClearingGeometry,
    material: pc.Material,
    castShadows = false,
  ) => {
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(geometry.positions);
    mesh.setNormals(geometry.normals);
    // The box primitive's streams, so it can join a finish's static batch.
    mesh.setUvs(0, geometry.uvs);
    mesh.setUvs(1, geometry.uvs);
    mesh.setIndices(geometry.indices);
    mesh.update();
    const entity = new pc.Entity(name);
    entity.addComponent("render", {
      castShadows,
      meshInstances: [new pc.MeshInstance(mesh, material)],
    });
    root.addChild(entity);
    return entity;
  };
  const axes = new pc.Mat4();
  const addSlab = (
    name: string,
    { center, forward, halfExtents, right, up }: (typeof ground.pieces)[number],
    physics: { friction: number; group: number; mask: number; restitution: number; tag: string },
  ) => {
    const entity = new pc.Entity(name);
    axes.data.set([right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, forward.x, forward.y, forward.z, 0, 0, 0, 0, 1]);
    entity.setPosition(center.x, center.y, center.z);
    entity.setRotation(new pc.Quat().setFromMat4(axes));
    entity.tags.add(physics.tag);
    entity.addComponent("collision", {
      halfExtents: toVec3(halfExtents),
      type: "box",
    });
    entity.addComponent("rigidbody", {
      friction: physics.friction,
      group: physics.group,
      mask: physics.mask,
      restitution: physics.restitution,
      rollingFriction: COURSE_ROLLING_FRICTION,
      type: pc.BODYTYPE_STATIC,
    });
    root.addChild(entity);
    return entity;
  };

  let whole = false;
  try {
    yield "clearing meshes";
    const batched = [
      addMesh("course-clearing-ground", ground, lawn),
      // Posts cast shadows, as the course's other steel does, so they
      // share its batch.
      addMesh("course-clearing-fence-posts", fence.posts, steel, true),
    ];
    // A village's lane is drawn over the floor, whose slabs beneath it
    // drive as asphalt (getCourseClearingGround).
    if (lane) batched.push(addMesh("course-clearing-lane", lane, asphalt));
    if (fence.gate) batched.push(addMesh("course-clearing-gate", fence.gate, timber, true));
    // A gate hung as doors draws each leaf apart, for its door to carry:
    // as its modelled leaf, set in its door's box (the model is made to
    // it, hung at its −x edge, so a leaf hung on its right is its mirror
    // image), or, without the model files, as plain timber.
    const leafBoxes = leafCoat && areCourseModelMeshesLoaded() ? getCourseClearingGateLeaves(document.enclosure) : [];
    const gateLeaves = fence.gateLeaves.map(({ geometry, id }) => {
      const box = leafBoxes.find((leaf) => leaf.id === id);
      if (!box || !leafCoat) return { entity: addMesh(`course-clearing-gate-leaf-${id}`, geometry, timber, true), id };
      const { coat } = getCourseModelMesh("field-gate-leaf").meshes;
      const entity = new pc.Entity(`course-clearing-gate-leaf-${id}`);
      entity.addComponent("render", {
        castShadows: true,
        meshInstances: [new pc.MeshInstance(createKitMesh(app.graphicsDevice, box.hinge === "right" ? mirrorCourseModelMesh(coat) : coat), leafCoat)],
      });
      entity.setPosition(box.position.x, box.position.y, box.position.z);
      entity.setEulerAngles(box.rotation.x, box.rotation.y, box.rotation.z);
      root.addChild(entity);
      return { entity, id };
    });
    addMesh("course-clearing-fence-mesh", fence.panels, meshMaterial);
    // In the scene before its solids are, so each takes its place in the
    // physics world as it is made.
    yield "clearing standing";
    app.root.addChild(root);

    const zero = { x: 0, y: 0, z: 0 };
    // Every slab resolves to the clearing's lawn, or inside a village's
    // footprint to its short grass; no authored layer lies on the clearing.
    const surfaceOf = (physics: ReturnType<typeof getCourseClearingPieceSurface>) => ({
      center: zero,
      collision: {
        ...physics,
        halfExtents: zero,
        offset: { position: zero, rotation: zero },
        role: "drivable-surface",
        shape: "box",
      },
      forward: { x: 0, y: 0, z: 1 },
      name: "course-clearing",
      normal: { x: 0, y: 1, z: 0 },
      right: { x: 1, y: 0, z: 0 },
    }) as const;
    const surfaces = new Map(
      [COURSE_CLEARING_SURFACE, COURSE_VILLAGE_GRASS_SURFACE, COURSE_CLEARING_LANE_SURFACE].map((physics) => [physics, surfaceOf(physics)]),
    );
    const addGround = (index: number) => {
      const piece = ground.pieces[index]!;
      const name = `course-clearing-ground-${index + 1}`;
      const physics = getCourseClearingPieceSurface(piece);
      const entity = addSlab(name, piece, {
        ...physics,
        group: PHYSICS_GROUP.drivableSurface,
        mask: PHYSICS_MASK.drivableSurface,
        tag: "drivable-surface",
      });
      registerDrivableSurfaceSupportShape(entity, {
        angularOffset: zero,
        halfExtents: piece.halfExtents,
        linearOffset: zero,
        shape: "box",
      });
      surfaceResolver.addStandaloneSurface(name, surfaces.get(physics)!);
    };
    // A village's finely cut verge, and its grass over the footprint, have
    // many slabs; they grow after the first frame, with its orchard, and
    // all stand before the race is ready (no kart starts on grass). A
    // park's stand at once.
    const village = document.enclosure.clearing?.setting === "village";
    let grown = village ? 0 : ground.pieces.length;
    for (let index = 0; index < grown; index++) {
      yield "clearing slab";
      addGround(index);
    }
    for (const [index, collider] of fence.colliders.entries()) {
      yield "clearing fence solid";
      addSlab(`course-clearing-fence-${index + 1}`, collider, {
        friction: 0.6,
        group: PHYSICS_GROUP.solidObstacle,
        mask: PHYSICS_MASK.solidObstacle,
        restitution: 0,
        tag: "obstacle",
      });
    }
    // A hung gate's timber posts: their names sound as wood (race-audio-mapping.ts).
    fence.gatePosts.forEach((post, index) =>
      addSlab(`course-clearing-gate-post-${index + 1}`, post, {
        friction: 0.6,
        group: PHYSICS_GROUP.solidObstacle,
        mask: PHYSICS_MASK.solidObstacle,
        restitution: 0,
        tag: "obstacle",
      }),
    );
    const slab = () => {
      addGround(grown);
      grown += 1;
    };
    whole = true;
    return {
      batched,
      destroy,
      dropSteps,
      /** What draws its fence, for the back road's own by the valley's way. */
      fence: { mesh: meshMaterial, steel },
      /** A gate hung as doors: each leaf, drawn shut, for its door to carry. */
      gateLeaves,
      /**
       * Builds the floor's next slabs while `budgetMs` lasts (at least a
       * chunk a call); true once all of them stand.
       */
      grow(budgetMs = Infinity) {
        const start = performance.now();
        while (grown < ground.pieces.length) {
          const end = Math.min(grown + CLEARING_SLAB_CHUNK, ground.pieces.length);
          while (grown < end) slab();
          if (performance.now() - start >= budgetMs) break;
        }
        return grown >= ground.pieces.length;
      },
      /** The same, to the last, a slab a step. */
      *growSteps(): Steps {
        while (grown < ground.pieces.length) {
          yield "floor slab";
          slab();
        }
      },
    };
  } finally {
    if (!whole) destroy();
  }
}

/** A clearing fence's weld mesh: galvanised wire in the posts' finish (`steel`), seen from either side, cut out by `coverage`. */
export function createClearingFenceMesh(steel: pc.StandardMaterial, coverage: pc.Texture) {
  const wire = new pc.StandardMaterial();
  wire.diffuse = steel.diffuse.clone();
  wire.useMetalness = true;
  wire.metalness = 0;
  wire.gloss = steel.gloss;
  wire.opacityMap = coverage;
  wire.opacityMapChannel = "r";
  // Wire covers about a ninth of a panel; a low threshold lets alpha to
  // coverage thin it to a haze at distance rather than cut it off.
  wire.alphaTest = 0.05;
  wire.alphaToCoverage = true;
  wire.cull = pc.CULLFACE_NONE;
  wire.twoSidedLighting = true;
  wire.update();
  return wire;
}

/** How many of a village's floor slabs grow at a time. */
const CLEARING_SLAB_CHUNK = 100;

/**
 * Lights an indoor object only with lights that reach indoors (whose mask
 * includes MASK_AFFECT_LIGHTMAPPED), so the sun and outdoor lamps never shine
 * through a roof. It casts no sun shadow: nothing it could shade is lit by
 * the sun. Set after the visual exists, since assigning a render
 * component's mesh instances resets their masks.
 */
export function keepCourseVisualIndoors(entity: pc.Entity) {
  const visual = entity.render ?? entity.model;
  if (!visual) return;
  visual.castShadows = false;
  visual.meshInstances?.forEach((meshInstance) => {
    meshInstance.mask = pc.MASK_AFFECT_LIGHTMAPPED;
  });
}
