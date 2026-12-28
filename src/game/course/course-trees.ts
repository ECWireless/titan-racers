import * as pc from "playcanvas";

import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import { finishSteps, type Steps } from "../runtime/frame-jobs";
import { growLast } from "../runtime/keep-last";
import { type createBicycleGeometry, growBicycleGeometry } from "./course-bicycle-geometry";
import type { CourseBicycle, CourseDocument } from "./course-document";
import { createCourseHedgeCutGeometry, growCourseHedgeGeometry } from "./course-hedge-geometry";
import { growCourseKitGeometry, KIT_INDOORS } from "./course-building-kit";
import { KIT_FINISHES, type KitMeshData } from "./course-building-kit-geometry";
import type { CourseKitIndoorMaterials, CourseKitMaterials } from "./course-building-kit-materials";
import { dropChildren } from "./course-drop";
import { createPoolMesh, growPoolGeometry, type PoolGeometry } from "./course-light-pools";
import { growCourseParkGeometry } from "./course-park";
import { BOUGHS_CUT, type CrownCoverageLevels } from "./course-crown-coverage";
import { PARK_FINISHES } from "./course-park-geometry";
import type { KeepTexture } from "./course-textures";
import {
  createNurseryStakeGeometry,
  createNurseryTreeGeometry,
  getCourseTreeCollider,
  getCourseTreeInstances,
  NURSERY_TREE_VARIANTS,
  type TreeMeshData,
} from "./course-tree-geometry";

type LeafImages = { colour: HTMLImageElement; coverage: HTMLImageElement };
/** The nursery's leaf sprays, and the park's boughs of them. */
export type CourseLeafImages = LeafImages & { boughs: LeafImages & { crowns: CrownCoverageLevels | null } };

export type CourseTreeMaterials = ReturnType<typeof createCourseTreeMaterials>;

// Young bark, smooth and grey-brown.
const BARK_COLOR = "#6b6254";
// The scanned leaves, muted toward the course's olive turf.
const LEAF_TINT = [0.95, 1, 0.85] as const;

/** A leaf image as a clamped, mipmapped texture; the caller destroys it. */
export function createLeafTexture(
  device: pc.GraphicsDevice,
  name: string,
  image: HTMLImageElement,
  format: number,
) {
  const result = new pc.Texture(device, {
    addressU: pc.ADDRESS_CLAMP_TO_EDGE,
    addressV: pc.ADDRESS_CLAMP_TO_EDGE,
    format,
    magFilter: pc.FILTER_LINEAR,
    minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
    mipmaps: true,
    name,
  });
  result.setSource(image);
  return result;
}

/**
 * Bark, the trees' leaf sprays, the boughs of them that the park and the
 * hedges carry (and great trees' crowns), the parked bicycles' two
 * finishes, and the park's coated solids, for one scene. Without the leaf
 * images there are no leaves: trees stand bare, and hedges show their
 * cores. The caller destroys them, and any textures it gives a place to be
 * kept in (`keep`), which are then not theirs.
 */
export function createCourseTreeMaterials(
  device: pc.GraphicsDevice,
  leafImages: CourseLeafImages | null,
  keep?: KeepTexture,
) {
  const bark = new pc.StandardMaterial();
  bark.diffuse = new pc.Color().fromString(BARK_COLOR);
  bark.useMetalness = true;
  bark.metalness = 0;
  bark.gloss = 0.15;
  bark.update();

  const textures: pc.Texture[] = [];
  const shared: KeepTexture = keep ?? ((_, make) => {
    const made = make();
    textures.push(made);
    return made;
  });
  const texture = (name: string, image: HTMLImageElement, format: number) =>
    shared(name, () => createLeafTexture(device, name, image, format));
  const foliage = (name: string, images: LeafImages, alphaTest: number) => {
    const leaves = new pc.StandardMaterial();
    leaves.diffuseMap = texture(
      `${name}-colour`,
      images.colour,
      pc.PIXELFORMAT_SRGBA8,
    );
    leaves.diffuse = new pc.Color(...LEAF_TINT);
    // Vertex colours carry how much of the crown shades each spray.
    leaves.diffuseVertexColor = true;
    leaves.opacityMap = texture(
      `${name}-coverage`,
      images.coverage,
      pc.PIXELFORMAT_RGBA8,
    );
    leaves.opacityMapChannel = "r";
    leaves.alphaTest = alphaTest;
    leaves.alphaToCoverage = true;
    leaves.cull = pc.CULLFACE_NONE;
    leaves.useMetalness = true;
    leaves.metalness = 0;
    leaves.gloss = 0.3;
    leaves.update();
    return leaves;
  };
  const leaves = leafImages && foliage("course-leaves", leafImages, 0.5);
  // A bough's leaves are a few pixels each, and fewer in the distance: a
  // lower threshold keeps a far crown as full as a near one.
  const boughs = leafImages && foliage("course-boughs", leafImages.boughs, BOUGHS_CUT);
  // A great tree's crown, the park's shade trees' and a back road's beech's:
  // the boughs again, each spray covering its pixels whole from a few tens
  // of metres. Alpha to coverage drops a part-covered pixel's samples in a
  // pattern fixed to the screen, the same in every layer of leaves, so a
  // deep crown never closes and the land shows through it in a fine grain
  // where the coverage's smaller levels leave most of a spray part covered.
  // Its own coverage (createCrownCoverage) is the boughs' up close and
  // fuller farther off, in the same shader as the boughs.
  // Without its coverage, great trees' crowns draw in the plain boughs.
  const crownLevels = leafImages?.boughs.crowns ?? null;
  const crowns = (crownLevels && boughs?.clone()) || null;
  if (crowns && boughs && crownLevels) {
    crowns.name = "course-crowns";
    crowns.opacityMap = shared("course-crowns-coverage", () => createCrownCoverage(device, "course-crowns-coverage", crownLevels));
    crowns.update();
  }
  // A bicycle's coated and rubber parts, and its bare metal, coloured per
  // vertex in linear albedo (see course-bicycle-geometry.ts).
  const bicycle = (metal: boolean) => {
    const material = new pc.StandardMaterial();
    material.diffuseVertexColor = true;
    material.useMetalness = true;
    material.metalness = metal ? 1 : 0;
    material.gloss = metal ? 0.65 : 0.4;
    material.update();
    return material;
  };
  const bicycleCoat = bicycle(false);
  const bicycleMetal = bicycle(true);
  // The park's coated solids. Flower rays and stalks are single sheets,
  // lit on both faces.
  const parkCoat = bicycle(false);
  parkCoat.cull = pc.CULLFACE_NONE;
  parkCoat.twoSidedLighting = true;
  parkCoat.update();
  return {
    bark,
    bicycleCoat,
    bicycleMetal,
    boughs,
    crowns,
    leaves,
    parkCoat,
    destroy() {
      bark.destroy();
      bicycleCoat.destroy();
      bicycleMetal.destroy();
      boughs?.destroy();
      crowns?.destroy();
      leaves?.destroy();
      parkCoat.destroy();
      textures.forEach((texture) => texture.destroy());
    },
  };
}

/**
 * The boughs' coverage for great trees' crowns (`crowns`), from its levels
 * made once a page (createCrownCoverageLevels). The caller destroys it.
 */
function createCrownCoverage(device: pc.GraphicsDevice, name: string, { levels, size }: CrownCoverageLevels) {
  return new pc.Texture(device, {
    addressU: pc.ADDRESS_CLAMP_TO_EDGE,
    addressV: pc.ADDRESS_CLAMP_TO_EDGE,
    format: pc.PIXELFORMAT_RGBA8,
    height: size,
    levels,
    magFilter: pc.FILTER_LINEAR,
    minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR,
    mipmaps: true,
    name,
    width: size,
  });
}

/** A tree's mesh in its streams (the park's draws, and a back road's beech). */
export function createMesh(device: pc.GraphicsDevice, data: TreeMeshData) {
  const mesh = new pc.Mesh(device);
  mesh.setPositions(data.positions);
  mesh.setNormals(data.normals);
  if (data.uvs) mesh.setUvs(0, data.uvs);
  if (data.colors) mesh.setColors(data.colors);
  mesh.setIndices(data.indices);
  mesh.update();
  return mesh;
}

// The kit's vertex streams: positions, normals, colours, and two UV sets.
export function createKitMesh(device: pc.GraphicsDevice, data: KitMeshData) {
  const mesh = new pc.Mesh(device);
  mesh.setPositions(data.positions);
  mesh.setNormals(data.normals);
  mesh.setColors(data.colors);
  mesh.setUvs(0, data.uvs);
  mesh.setUvs(1, data.uvs1);
  mesh.setIndices(data.indices);
  mesh.update();
  return mesh;
}

type Placed = {
  at: [number, number, number];
  size: number;
  transform: pc.Mat4;
};

function place(
  at: [number, number, number],
  yaw: number,
  size: number,
): Placed {
  return {
    at,
    size,
    transform: new pc.Mat4().setTRS(
      new pc.Vec3(...at),
      new pc.Quat().setFromEulerAngles(0, yaw, 0),
      new pc.Vec3(size, size, size),
    ),
  };
}

type Vec3 = [number, number, number];
type BicyclePart = { centre: Vec3; halfExtents: Vec3 };

// What a kart can hit of each bicycle, as boxes about its footprint's
// centre, on its floor: one around what lies below 0.35 m (as high as even a
// bouncing kart reaches) in each cell of a 3 x 3 grid over its footprint,
// none thinner than the kart's substeps allow for (0.1 m). Worked out once,
// offline, from points every 5 cm along its mesh edges, so a race builds
// none; the spec checks they still hold every vertex below 0.35 m.
const BICYCLE_PARTS: Record<CourseBicycle, BicyclePart[]> = {
  hardtail: [
    { centre: [-0.464, 0.175, 0.027], halfExtents: [0.149, 0.176, 0.063] },
    { centre: [-0.584, 0.175, 0.149], halfExtents: [0.294, 0.176, 0.063] },
    { centre: [-0.519, 0.173, 0.221], halfExtents: [0.228, 0.174, 0.051] },
    { centre: [-0.19, 0.149, 0.027], halfExtents: [0.103, 0.15, 0.063] },
    { centre: [-0.001, 0.175, 0.149], halfExtents: [0.292, 0.176, 0.063] },
    { centre: [-0.066, 0.164, 0.272], halfExtents: [0.181, 0.165, 0.063] },
    { centre: [0.53, 0.171, 0.074], halfExtents: [0.051, 0.172, 0.051] },
    { centre: [0.585, 0.175, 0.15], halfExtents: [0.293, 0.176, 0.062] },
    { centre: [0.532, 0.056, 0.221], halfExtents: [0.215, 0.057, 0.051] },
  ],
  bmx: [
    { centre: [-0.409, 0.175, 0.085], halfExtents: [0.189, 0.176, 0.051] },
    { centre: [-0.442, 0.175, 0.194], halfExtents: [0.223, 0.176, 0.089] },
    { centre: [-0.433, 0.081, 0.336], halfExtents: [0.206, 0.082, 0.056] },
    { centre: [-0.055, 0.175, 0.018], halfExtents: [0.168, 0.176, 0.088] },
    { centre: [-0.052, 0.175, 0.193], halfExtents: [0.169, 0.176, 0.088] },
    { centre: [-0.124, 0.115, 0.373], halfExtents: [0.096, 0.116, 0.086] },
    { centre: [0.496, 0.174, 0.047], halfExtents: [0.166, 0.176, 0.06] },
    { centre: [0.447, 0.175, 0.194], halfExtents: [0.218, 0.176, 0.089] },
    { centre: [0.415, 0.168, 0.353], halfExtents: [0.187, 0.17, 0.073] },
  ],
};

// Each bicycle variant's geometry, built once (it takes 5 to 40 ms) and
// only for the variants a course parks, with its footprint's centre.
const bicycleGeometry = new Map<
  CourseBicycle,
  ReturnType<typeof createBicycleGeometry> & { centre: [number, number] }
>();
function* growBicycle(bicycle: CourseBicycle) {
  let geometry = bicycleGeometry.get(bicycle);
  if (!geometry) {
    const built = yield* growBicycleGeometry(bicycle);
    const extent = { far: -Infinity, left: Infinity, near: Infinity, right: -Infinity };
    for (const { positions } of [built.dielectric, built.metal]) {
      yield;
      for (let index = 0; index < positions.length; index += 3) {
        extent.left = Math.min(extent.left, positions[index]!);
        extent.right = Math.max(extent.right, positions[index]!);
        extent.near = Math.min(extent.near, positions[index + 2]!);
        extent.far = Math.max(extent.far, positions[index + 2]!);
      }
    }
    const centre: [number, number] = [(extent.left + extent.right) / 2, (extent.near + extent.far) / 2];
    geometry = { ...built, centre };
    bicycleGeometry.set(bicycle, geometry);
  }
  return geometry;
}

/**
 * Every bicycle's colliders in course space, as static boxes: one around
 * what a kart can reach in each cell of a grid over it, turned with it.
 */
export function getCourseBicycleColliders(document: CourseDocument) {
  return document.objects.flatMap(({ bicycle, transform, visual }) => {
    if (!bicycle || visual.shape !== "box") return [];
    const parts = BICYCLE_PARTS[bicycle];
    const yaw = (transform.rotation.y * Math.PI) / 180;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const floor = transform.position.y - visual.scale.y / 2;
    return parts.map(({ centre: [x, y, z], halfExtents }) => ({
      halfExtents,
      position: [
        transform.position.x + x * cos + z * sin,
        floor + y,
        transform.position.z - x * sin + z * cos,
      ] as Vec3,
      yaw: transform.rotation.y,
    }));
  });
}

/**
 * Both finishes of every parked bicycle, each merged into one mesh in course
 * space: a bicycle stands centred in its box, on its floor, turned with it.
 */
export function createCourseBicycleGeometry(document: CourseDocument) {
  return growCourseBicycleGeometry([document])!;
}

/**
 * The same for up to so many milliseconds; undefined until they are all
 * built. Kept for the last two courses, as the park and hedges are.
 */
export const growCourseBicycleGeometry = growLast(2, {
  grow: buildCourseBicycles,
  key: ({ objects }: CourseDocument) =>
    JSON.stringify(objects.flatMap(({ bicycle, transform, visual }) => (bicycle ? [[bicycle, transform, visual]] : []))),
});

function* buildCourseBicycles(document: CourseDocument) {
  const merged = {
    coat: {
      colors: [],
      indices: [],
      normals: [],
      positions: [],
    } as TreeMeshData,
    metal: {
      colors: [],
      indices: [],
      normals: [],
      positions: [],
    } as TreeMeshData,
  };
  for (const { bicycle, transform, visual } of document.objects) {
    if (!bicycle || visual.shape !== "box") continue;
    const bike = yield* growBicycle(bicycle);
    yield;
    const [cx, cz] = bike.centre;
    const yaw = (transform.rotation.y * Math.PI) / 180;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const { x, z } = transform.position;
    const y = transform.position.y - visual.scale.y / 2;
    for (const [part, data] of [
      [merged.coat, bike.dielectric],
      [merged.metal, bike.metal],
    ] as const) {
      const first = part.positions.length / 3;
      const { colors, indices, normals, positions } = data;
      for (let index = 0; index < positions.length; index += 3) {
        const px = positions[index]! - cx;
        const pz = positions[index + 2]! - cz;
        const [nx, nz] = [normals[index]!, normals[index + 2]!];
        // A turn about +Y by the yaw, as the engine's Euler angles turn.
        part.positions.push(
          x + px * cos + pz * sin,
          y + positions[index + 1]!,
          z - px * sin + pz * cos,
        );
        part.normals.push(
          nx * cos + nz * sin,
          normals[index + 1]!,
          -nx * sin + nz * cos,
        );
      }
      for (const value of colors!) part.colors!.push(value);
      for (const corner of indices) part.indices.push(corner + first);
      yield;
    }
  }
  return merged;
}

/**
 * Plants the course's trees, dresses its hedges, and parks its bicycles
 * under one root entity: each tree variant's bark and leaves, and every
 * stake, as one instanced draw each, culled as a whole, the hedges' boughs
 * as one mesh, the bicycles' two finishes as one mesh each, and the park's
 * furniture and planting as one mesh per finish. With `colliders`, each
 * tree also gets a static box taking in its stem and stake, each bicycle
 * boxes around what a kart can reach of it, and each park piece its own
 * boxes; untagged as obstacles, trees and bicycles leave the chase
 * camera's view clear.
 */
export function addCourseTrees(app: pc.AppBase, document: CourseDocument, options: CourseTreesOptions) {
  return finishSteps(courseTreesSteps(app, document, options));
}

export type CourseTrees = ReturnType<typeof addCourseTrees>;

type CourseTreesOptions = {
  colliders: boolean;
  /**
   * The kit's indoor mineral and coat, which models standing indoors draw
   * in, taking only indoor light. Without them (the editor) they draw in
   * the kit's own.
   */
  indoorKit?: CourseKitIndoorMaterials | null;
  /** The kit's materials, which its buildings draw in. */
  kit?: CourseKitMaterials;
  /**
   * The finish of the light pools its lit lamps lay at dusk
   * (course-light-pools.ts), drawn with the kit; none by day.
   */
  kitPools?: pc.Material | null;
  materials: CourseTreeMaterials;
  /**
   * Leaves the hedges' boughs and the park out until `growPark` has
   * built them, for a race, which grows them behind its loading screen.
   */
  parkLater?: boolean;
  /** The course finishes that stakes and park pieces are made of. */
  surfaces: Record<"kerb" | "mulch" | "timber", pc.Material>;
};

/** How much of a frame the park's pieces are built for at a time, in milliseconds, in steps. */
const GROW_STEP_MS = 3;

/** The same (addCourseTrees), in steps. Let go of part way, or failing, it leaves nothing. */
export function* courseTreesSteps(app: pc.AppBase, document: CourseDocument, options: CourseTreesOptions) {
  const made: TreesMade = { drop: null };
  try {
    const trees = yield* plantSteps(app, document, options, made);
    made.drop = null;
    return trees;
  } finally {
    if (made.drop) finishSteps(made.drop());
  }
}

/** How to take away what trees are planted so far, until they are handed on. */
type TreesMade = { drop: (() => Steps) | null };

function* plantSteps(
  app: pc.AppBase,
  document: CourseDocument,
  { colliders, indoorKit, kit, kitPools, materials, parkLater = false, surfaces }: CourseTreesOptions,
  made: TreesMade,
) {
  const device = app.graphicsDevice;
  const root = new pc.Entity("course-trees");
  const buffers: pc.VertexBuffer[] = [];
  // The kit's shadow stand-in casts in the world layer's shadow pass and is
  // never drawn in the main view.
  let standIn: { layer: pc.Layer; meshInstance: pc.MeshInstance } | null = null;
  // The park's boughs' shadow caster (addParkDraws), the same.
  const shadowsOnly: Array<{ layer: pc.Layer; meshInstance: pc.MeshInstance }> = [];
  // Draws of a range of another mesh's buffers, which go with that one.
  const borrowed: Array<{ entity: pc.Entity; mesh: pc.Mesh }> = [];
  const warming = new Set<() => void>();
  /** Takes it all away, a draw or a solid a step. */
  function* dropSteps(): Steps {
    yield "drop trees";
    warming.forEach((coolDown) => app.off("postrender", coolDown));
    warming.clear();
    if (standIn) {
      standIn.layer.removeShadowCasters([standIn.meshInstance]);
      // Its mesh goes with it, its last reference.
      standIn.meshInstance.destroy();
      standIn = null;
    }
    // Gone with their buffers, before the next frame would draw them.
    for (const { entity, mesh } of borrowed.splice(0)) {
      mesh.vertexBuffer = null!;
      mesh.indexBuffer = [];
      entity.destroy();
    }
    for (const { layer, meshInstance } of shadowsOnly.splice(0)) {
      layer.removeShadowCasters([meshInstance]);
      meshInstance.destroy();
    }
    yield* dropChildren(root);
    root.destroy();
    buffers.splice(0).forEach((buffer) => buffer.destroy());
  }
  made.drop = dropSteps;
  const trees = getCourseTreeInstances(document);

  const addDraw = (
    name: string,
    data: TreeMeshData,
    material: pc.Material,
    placed?: Placed[],
    castShadows = true,
  ) => {
    if ((placed && placed.length === 0) || data.indices.length === 0) return null;
    const meshInstance = new pc.MeshInstance(
      createMesh(device, data),
      material,
    );
    let bounds: pc.BoundingBox | null = null;
    if (placed) {
      const matrices = new Float32Array(placed.length * 16);
      placed.forEach(({ transform }, index) =>
        matrices.set(transform.data, index * 16),
      );
      const buffer = new pc.VertexBuffer(
        device,
        pc.VertexFormat.getDefaultInstancingFormat(device),
        placed.length,
        { data: matrices.buffer },
      );
      buffers.push(buffer);
      meshInstance.setInstancing(buffer, true);
      // Culled as one: every instance, turned any way, from its foot to
      // its top and out to its widest reach.
      let top = 0;
      let reach = 0;
      const { positions } = data;
      for (let index = 0; index < positions.length; index += 3) {
        top = Math.max(top, positions[index + 1]!);
        reach = Math.max(
          reach,
          Math.hypot(positions[index]!, positions[index + 2]!),
        );
      }
      const min = new pc.Vec3(Infinity, Infinity, Infinity);
      const max = new pc.Vec3(-Infinity, -Infinity, -Infinity);
      placed.forEach(({ at: [x, y, z], size }) => {
        const out = reach * size;
        min.min(new pc.Vec3(x - out, y, z - out));
        max.max(new pc.Vec3(x + out, y + top * size, z + out));
      });
      bounds = new pc.BoundingBox();
      bounds.setMinMax(min, max);
    }
    const entity = new pc.Entity(name);
    entity.addComponent("render", {
      castShadows,
      meshInstances: [meshInstance],
    });
    // The render component owns its mesh instances' bounds.
    if (bounds) entity.render!.customAabb = bounds;
    root.addChild(entity);
    return meshInstance;
  };
  // Drawn whole for their first frame, wherever they stand, as the kit's
  // blocks are (addKit): so the hedges' leaves and cut stems and the
  // park's finishes (a pergola's climber among them) compile their shaders
  // and upload behind the loading screen, not when the kart first sees them.
  const warmOnce = (drawn: (pc.MeshInstance | null)[]) => {
    const warmed = drawn.filter((meshInstance) => meshInstance !== null);
    if (warmed.length === 0) return;
    warmed.forEach((meshInstance) => (meshInstance.cull = false));
    const coolDown = () => {
      warming.delete(coolDown);
      warmed.forEach((meshInstance) => (meshInstance.cull = true));
    };
    warming.add(coolDown);
    app.once("postrender", coolDown);
  };

  for (let variant = 0; variant < NURSERY_TREE_VARIANTS; variant++) {
    const placed = trees
      .filter((tree) => tree.variant === variant)
      .map((tree) => place(tree.position, tree.yaw, tree.scale));
    if (placed.length === 0) continue;
    yield "nursery tree";
    const geometry = createNurseryTreeGeometry(variant);
    addDraw(
      `course-tree-bark-${variant}`,
      geometry.bark,
      materials.bark,
      placed,
    );
    if (materials.leaves) {
      addDraw(
        `course-tree-leaves-${variant}`,
        geometry.leaves,
        materials.leaves,
        placed,
      );
    }
  }
  if (trees.length > 0) {
    addDraw(
      "course-tree-stakes",
      createNurseryStakeGeometry(),
      surfaces.timber,
      trees.map((tree) => place(tree.stake, 0, 1)),
    );
  }
  yield "bicycles";
  const bicycles = createCourseBicycleGeometry(document);
  addDraw("course-bicycle-coat", bicycles.coat, materials.bicycleCoat);
  yield "bicycles";
  // Spokes and chain are too fine for a shadow map to draw.
  addDraw(
    "course-bicycle-metal",
    bicycles.metal,
    materials.bicycleMetal,
    undefined,
    false,
  );

  const addCollider = (
    name: string,
    { halfExtents, position, yaw }: ReturnType<typeof getCourseTreeCollider>,
    obstacle = false,
  ) => {
    const collider = new pc.Entity(name);
    collider.setPosition(...position);
    collider.setEulerAngles(0, yaw, 0);
    // The chase camera keeps clear of what is tagged, and looks past
    // trees and bicycles.
    if (obstacle) collider.tags.add("obstacle");
    collider.addComponent("collision", {
      halfExtents: new pc.Vec3(...halfExtents),
      type: "box",
    });
    collider.addComponent("rigidbody", {
      friction: 0.6,
      group: PHYSICS_GROUP.solidObstacle,
      mask: PHYSICS_MASK.solidObstacle,
      restitution: 0,
      type: pc.BODYTYPE_STATIC,
    });
    root.addChild(collider);
  };
  if (colliders) {
    yield "bicycle solids";
    for (const [index, box] of getCourseBicycleColliders(document).entries()) {
      yield "tree solid";
      addCollider(`course-bicycle-collider-${index + 1}`, box);
    }
    for (const [index, tree] of trees.entries()) {
      yield "tree solid";
      addCollider(`course-tree-collider-${index + 1}`, getCourseTreeCollider(tree));
    }
  }

  // The park's furniture and planting, one mesh per finish. Its slats,
  // trunks, and crowns cast shadows; its low kerbs, steel, and flowers
  // would add a draw to each shadow cascade for shadows too small to see.
  const parkFinishes = {
    timber: surfaces.timber,
    solid: materials.parkCoat,
    bark: materials.bark,
    boughs: materials.boughs,
    leaves: materials.leaves,
    kerb: surfaces.kerb,
    mulch: surfaces.mulch,
  };
  let hedgesStand = !materials.boughs;
  let parkStands = false;
  let kitStands = !kit;
  // Drawn whole for their first frame, so every block's shaders compile
  // and its buffers upload before the race is ready, then culled. This
  // first frame alone warms the kit, its indoor finishes too: the scene's
  // one-a-frame warm-up leaves the kit out, as it may stand after that
  // warm-up has finished.
  function* kitSteps(kitMaterials: CourseKitMaterials): Steps {
    const geometry = growCourseKitGeometry(document, Infinity)!;
    for (const block of geometry.blocks) {
      // Models indoors draw apart, one draw a finish, in the room's light.
      const indoors = block.key.endsWith(KIT_INDOORS);
      for (const finish of KIT_FINISHES) {
        const data = block.meshes[finish];
        if (data.indices.length === 0) continue;
        yield "kit block";
        const meshInstance = new pc.MeshInstance(
          createKitMesh(device, data),
          indoors && indoorKit && finish !== "window" ? indoorKit[finish] : kitMaterials[finish],
        );
        const entity = new pc.Entity(`course-kit-${finish}-${block.key}`);
        entity.addComponent("render", {
          castShadows: false,
          meshInstances: [meshInstance],
        });
        // Lit only by lights that reach indoors, set once the render
        // component has its mesh instances (keepCourseVisualIndoors).
        if (indoors && indoorKit) meshInstance.mask = pc.MASK_AFFECT_LIGHTMAPPED;
        root.addChild(entity);
        warmOnce([meshInstance]);
      }
    }
    // Its lit lamps' pools at dusk: one draw, built with it.
    if (kitPools && geometry.lights.length > 0) {
      const pools = yield* poolSteps(geometry.lights);
      if (pools.indices.length > 0) {
        yield "kit pools";
        const meshInstance = new pc.MeshInstance(createPoolMesh(device, pools), kitPools);
        const entity = new pc.Entity("course-kit-pools");
        entity.addComponent("render", { castShadows: false, meshInstances: [meshInstance] });
        root.addChild(entity);
        warmOnce([meshInstance]);
      }
    }
    yield "kit shadow";
    const layer = app.scene.layers.getLayerById(pc.LAYERID_WORLD);
    if (layer && geometry.standIn.indices.length > 0) {
      const mesh = new pc.Mesh(device);
      mesh.setPositions(geometry.standIn.positions);
      mesh.setNormals(geometry.standIn.normals);
      mesh.setIndices(geometry.standIn.indices);
      mesh.update();
      const node = new pc.GraphNode("course-kit-shadow");
      root.addChild(node);
      const meshInstance = new pc.MeshInstance(mesh, kitMaterials.shadow, node);
      meshInstance.castShadow = true;
      layer.addShadowCasters([meshInstance]);
      standIn = { layer, meshInstance };
    }
  }
  function* poolSteps(lights: Parameters<typeof growPoolGeometry>[1]): Steps<PoolGeometry> {
    const steps = growPoolGeometry(document, lights);
    for (let step = steps.next(); ; step = steps.next()) {
      if (step.done) return step.value;
      yield "kit pool";
    }
  }
  function* hedgeSteps(boughs: TreeMeshData): Steps {
    yield "hedge leaves";
    // The hedge's core beneath already casts its shadow.
    warmOnce([addDraw("course-hedge-leaves", boughs, materials.boughs!, undefined, false)]);
    yield "hedge cuts";
    // Where a hedge's boxes meet, the stems cut through at its cut ends
    // (none on a course whose hedges meet no other).
    warmOnce([addDraw("course-hedge-cuts", createCourseHedgeCutGeometry(document), materials.parkCoat, undefined, false)]);
  }
  /**
   * The next of the hedges, then of the park, then of the kit, worked out for
   * up to `budgetMs` each: the steps that draw one once it is whole, none
   * while there is more of it to work out, and null once all stand.
   */
  const growNext = (budgetMs: number): Steps | "more" | null => {
    if (!hedgesStand) {
      const boughs = growCourseHedgeGeometry(document, budgetMs);
      if (!boughs) return "more";
      hedgesStand = true;
      return hedgeSteps(boughs);
    }
    if (!parkStands) {
      const park = growCourseParkGeometry(document, budgetMs);
      if (!park) return "more";
      parkStands = true;
      return parkSteps(park);
    }
    if (!kitStands) {
      if (!growCourseKitGeometry(document, budgetMs)) return "more";
      kitStands = true;
      return kitSteps(kit!);
    }
    return null;
  };
  const growPark = (budgetMs: number) => {
    for (let next = growNext(budgetMs); next; next = growNext(budgetMs)) {
      if (next === "more") return false;
      finishSteps(next);
    }
    return true;
  };
  function* parkSteps(
    park: NonNullable<ReturnType<typeof growCourseParkGeometry>>,
  ): Steps {
    // All the park's boughs are one mesh, the shade trees' triangles last.
    // Without crowns' material it draws whole and casts, as the rest do;
    // with it, the rest and the crowns (`crowns`) draw as ranges of it,
    // neither casting, and the whole casts, never drawn in view: one draw
    // and no shadow pass more, and no vertex twice.
    const boughs = park.meshes.boughs;
    const rest = boughs.indices.length;
    const layer = app.scene.layers.getLayerById(pc.LAYERID_WORLD);
    const ranges = materials.boughs && materials.crowns && layer && park.crowns.length > 0;
    if (materials.boughs && rest + park.crowns.length > 0) {
      yield "park boughs";
      const whole = { ...boughs, indices: park.crowns.length > 0 ? boughs.indices.concat(park.crowns) : boughs.indices };
      if (!ranges) {
        warmOnce([addDraw("course-park-boughs", whole, materials.boughs)]);
      } else {
        const mesh = createMesh(device, whole);
        const node = new pc.GraphNode("course-park-boughs-shadow");
        root.addChild(node);
        const caster = new pc.MeshInstance(mesh, materials.boughs, node);
        caster.castShadow = true;
        layer.addShadowCasters([caster]);
        shadowsOnly.push({ layer, meshInstance: caster });
        const range = (name: string, material: pc.Material, base: number, count: number) => {
          if (count === 0) return null;
          const part = new pc.Mesh(device);
          part.vertexBuffer = mesh.vertexBuffer;
          part.indexBuffer[0] = mesh.indexBuffer[0]!;
          part.primitive[0] = { type: pc.PRIMITIVE_TRIANGLES, base, baseVertex: 0, count, indexed: true };
          part.aabb = mesh.aabb;
          const meshInstance = new pc.MeshInstance(part, material);
          const entity = new pc.Entity(name);
          entity.addComponent("render", { castShadows: false, meshInstances: [meshInstance] });
          root.addChild(entity);
          borrowed.push({ entity, mesh: part });
          return meshInstance;
        };
        warmOnce([
          range("course-park-boughs", materials.boughs, 0, rest),
          range("course-park-crowns", materials.crowns!, rest, park.crowns.length),
        ]);
      }
    }
    for (const finish of PARK_FINISHES) {
      const material = parkFinishes[finish];
      if (!material || finish === "boughs") continue;
      yield "park finish";
      warmOnce([
        addDraw(`course-park-${finish}`, park.meshes[finish], material, undefined, finish === "timber" || finish === "bark"),
      ]);
    }
    if (!colliders) return;
    // Named for its object, which gives a hit its sound.
    for (const [index, box] of park.colliders.entries()) {
      yield "park solid";
      addCollider(`${box.id}-collision-${index + 1}`, box, !box.tree);
    }
  }
  if (!parkLater) growPark(Infinity);

  yield "trees";
  app.root.addChild(root);
  return {
    root,
    /**
     * Builds more of the hedges' boughs, then of the park, then of the
     * kit's buildings, for up to `budgetMs` each, and adds each one's
     * draws (and colliders) once it is whole. True once all stand.
     */
    growPark,
    /** The same, to its end, in steps. */
    *growSteps(): Steps {
      for (;;) {
        yield !hedgesStand ? "grow hedges" : !parkStands ? "grow park" : "grow kit";
        const next = growNext(GROW_STEP_MS);
        if (!next) return;
        if (next !== "more") yield* next;
      }
    },
    dropSteps,
    destroy() {
      finishSteps(dropSteps());
    },
  };
}
