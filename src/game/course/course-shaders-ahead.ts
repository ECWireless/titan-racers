import * as pc from "playcanvas";

import { createShellMaterial, drawsEnclosure } from "../enclosure/enclosure-view";
import { getHabitatLight } from "../enclosure/habitat-light";
import { getApprovedEnclosure } from "../enclosure/island-three";
import { askForShaders, type Casts } from "../render/ask-for-shaders";
import type { ShaderLinks } from "../render/shader-links";
import type { Steps } from "../runtime/frame-jobs";
import { projectCourseLighting } from "./build-course-lighting";
import { createClearingFenceMesh, dressCourse, selectCourseObjectsForBuild } from "./build-rough-course";
import { createBackRoadGrassMaterial, createMeadowMaterial } from "./course-back-road-scene";
import { growCourseKitGeometry, KIT_INDOORS } from "./course-building-kit";
import { KIT_FINISHES } from "./course-building-kit-geometry";
import { getCourseClearingLane, hasCourseClearingGateDoor } from "./course-clearing";
import type { CourseDocument } from "./course-document";
import { growCourseHedgeCutGeometry, isCourseHedge } from "./course-hedge-geometry";
import { courseLampLux, createLensMaterial } from "./course-lamps";
import { createPoolMaterial } from "./course-light-pools";
import { drawsCourseIndoorModels } from "./course-model-meshes";
import { createOrchardCardFinish, shadeOrchardGrass } from "./course-orchard-scene";
import { growCourseParkGeometry } from "./course-park";
import { PARK_FINISHES } from "./course-park-geometry";
import type { CourseParts } from "./course-parts";
import { createRiverRoadLampMaterial } from "./course-river-road-lamps";
import { createRiverRoadMaterials } from "./course-river-road-materials";
import { hasRiverRoad } from "./course-river-road-plan";
import { createCourseSurfaceMaterials } from "./course-surface-materials";
import type { KeepTexture } from "./course-textures";
import { getCourseTreeInstances } from "./course-tree-geometry";
import { createCourseTreeMaterials } from "./course-trees";

// A course's shaders, asked for before there is anything of it to draw: its
// real finishes, on meshes of one triangle nothing draws, each asked what
// shader it would be drawn with under the race's own light and camera. The
// graphics card is given only the shaders' text: no picture of the course's
// own goes to it. The engine keeps what has linked for the race, by what it
// was made from, so the course finds them when it is built.
//
// tests/course-shaders-ahead.spec.ts builds each course after, and fails if
// that asks for a shader not asked for here, or never asks for one that was.

/** What a mesh holds at each corner, and the shapes of mesh a course draws in, by what draws them. */
type Stream = "color" | "normal" | "relief" | "uv0" | "uv1";
const SHAPES = {
  bark: ["normal"],
  bicycle: ["normal", "color"],
  kit: ["normal", "color", "uv0", "uv1"],
  land: ["relief"],
  meadow: ["normal", "color"],
  plain: ["normal", "uv0", "uv1"],
  silhouette: [],
  stake: ["normal", "uv0"],
  tree: ["normal", "uv0", "color"],
} as const satisfies Record<string, readonly Stream[]>;
type Shape = keyof typeof SHAPES;

type Drawn = {
  /** Joined with others of its finish: still ones into one mesh, or moving ones, each corner numbered by its thing. */
  batch?: "moving" | "still";
  /** Whether it casts a shadow, or does nothing but cast. */
  casts?: Casts;
  indoors?: boolean;
  /** Drawn many times over, each where a buffer says. */
  instanced?: boolean;
  /** Takes no shadow. */
  unshaded?: boolean;
};

/** The engine's own bits for how a mesh is drawn (scene/constants.js), which it does not hand out. */
const DRAWN_SKINNED = 2;
const DRAWN_INSTANCED = 32;

/**
 * Asks for every shader a course and its back road will be drawn with, a
 * finish a step, from its document and what has been fetched and worked out
 * for it (its park's, hedges', and kit's geometry must all be whole). It must
 * be lit as the course now standing is: at the same hour. Let go of part way,
 * it leaves nothing but what it has asked for.
 */
export function* courseShaderSteps(
  app: pc.AppBase,
  document: CourseDocument,
  { drawsKit, kitImages, orchardImages, surfaceImages }: CourseParts,
  { camera, keepTexture, links }: { camera: pc.Entity; keepTexture: KeepTexture; links: Pick<ShaderLinks, "ahead"> },
): Steps {
  const device = app.graphicsDevice;
  const owned: Array<{ destroy(): void }> = [];
  const own = <Thing extends { destroy(): void }>(thing: Thing) => {
    owned.push(thing);
    return thing;
  };
  /** A picture of one pixel in place of one of the course's own: a shader is told only what kind it is. */
  const pixel = (options: { format?: number; projection?: string; type?: string } = {}) =>
    own(new pc.Texture(device, { format: pc.PIXELFORMAT_RGBA8, height: 1, mipmaps: false, name: "course-shader-pixel", width: 1, ...options }));
  const meshes = new Map<string, pc.Mesh>();
  const meshOf = (shape: Shape, numbered: boolean) => {
    const key = `${shape} ${numbered}`;
    let mesh = meshes.get(key);
    if (mesh) return mesh;
    mesh = own(new pc.Mesh(device));
    // Ours however many draw it, and gone with the last of them.
    mesh.incRefCount();
    mesh.setPositions(new Array(9).fill(0));
    for (const stream of SHAPES[shape] as readonly Stream[]) {
      if (stream === "normal") mesh.setNormals(new Array(9).fill(0));
      else if (stream === "color") mesh.setColors(new Array(12).fill(0));
      else if (stream === "relief") mesh.setVertexStream(pc.SEMANTIC_ATTR8, [0, 0, 0], 1);
      else mesh.setUvs(stream === "uv0" ? 0 : 1, new Array(6).fill(0));
    }
    if (numbered) mesh.setVertexStream(pc.SEMANTIC_BLENDINDICES, [0, 0, 0], 1);
    mesh.setIndices([0, 1, 2]);
    mesh.update();
    meshes.set(key, mesh);
    return mesh;
  };
  const asked = new Set<string>();
  const ask = (material: pc.Material | null | undefined, shape: Shape, drawn: Drawn = {}) => {
    if (!material) return;
    const { batch, casts, indoors, instanced, unshaded } = drawn;
    const key = [material.id, shape, batch, casts, indoors, instanced, unshaded].join();
    if (asked.has(key)) return;
    asked.add(key);
    const instance = new pc.MeshInstance(meshOf(shape, batch === "moving"), material);
    const bits = instance as unknown as { _shaderDefs: number; batching: boolean };
    if (batch) bits.batching = true;
    if (batch === "moving") bits._shaderDefs |= DRAWN_SKINNED;
    if (instanced) bits._shaderDefs |= DRAWN_INSTANCED;
    if (indoors) instance.mask = pc.MASK_AFFECT_LIGHTMAPPED;
    if (unshaded) instance.receiveShadow = false;
    askForShaders(app, links, camera, instance, casts);
    instance.destroy();
  };

  try {
    yield "finishes ahead";
    const objects = selectCourseObjectsForBuild(document, false);
    const { adaptation, lampsOn } = getHabitatLight(document.enclosure, courseLampLux(document));
    const hasIndoors = Boolean(getApprovedEnclosure(document.enclosure)) && document.objects.some((object) => object.indoors);
    const interior = hasIndoors
      ? { adaptation, atlas: pixel({ projection: pc.TEXTUREPROJECTION_EQUIRECT, type: pc.TEXTURETYPE_RGBP }) }
      : undefined;
    // Its kit glows at dusk as the race's does (course-world.ts).
    const kitLamps = drawsKit && Boolean(getApprovedEnclosure(document.enclosure)) && lampsOn > 0;
    const surfaces = own(createCourseSurfaceMaterials(device, interior, keepTexture, kitLamps));
    const { indoorMaterials, materials, signs } = surfaces;
    yield "scanned finishes ahead";
    if (surfaceImages) surfaces.useScans(surfaceImages);
    if (kitImages) surfaces.useKitScans(kitImages);
    yield "tree finishes ahead";
    const trees = own(createCourseTreeMaterials(device, surfaceImages?.leaves ?? null, keepTexture));
    if (trees.boughs) surfaces.useHedgeLeaves(trees.boughs.diffuseMap!, trees.boughs.opacityMap!);
    if (orchardImages) shadeOrchardGrass(materials.orchardGrass, pixel({ format: pc.PIXELFORMAT_R8 }));
    yield "kit finishes ahead";
    const indoorKit = drawsCourseIndoorModels(document) ? surfaces.indoorKitMaterials() : null;
    const kit = surfaces.kitMaterials();
    const prints = [false, true].map((indoors) => own(surfaces.printed(pixel({ format: pc.PIXELFORMAT_SRGBA8 }), indoors)));

    // The course's things: still ones in their finishes' batches, loose ones
    // in theirs, and doors and what they carry each by itself.
    const { isDrawnWhole, materialOf, movingModels } = dressCourse(document, objects, {
      indoorMaterials,
      materials,
      movingCoat: (indoors) => (indoors ? indoorKit?.coat : undefined) ?? kit.coat,
      posters: { material: (_, indoors) => prints[indoors ? 1 : 0]! },
      signs,
    });
    const byId = new Map(objects.map((object) => [object.id, object]));
    const doorLamps = new Set(objects.flatMap(({ door }) => (door?.lamp ? [door.lamp] : [])));
    for (const object of objects) {
      if (object.bicycle || object.park || isDrawnWhole(object)) continue;
      const mover = (object.attachedTo !== undefined && byId.get(object.attachedTo)) || object;
      const modelled = movingModels?.placements.has(object.id);
      const loose = mover.loose !== undefined || modelled;
      const batch = loose ? "moving" : mover.door || doorLamps.has(object.id) ? undefined : "still";
      yield "shader ahead";
      const indoors = Boolean(object.indoors && indoorMaterials);
      // What is still casts as one mesh (course-static-shadow.ts).
      ask(materialOf(object), modelled ? "kit" : "plain", { batch, casts: !indoors && loose && object.visual.material !== "glass", indoors });
    }
    if (objects.some((object) => object.lamp !== undefined)) {
      const lens = own(createLensMaterial(1, 1, 1));
      for (const indoors of [false, true]) {
        const isLamp = objects.some((object) => object.lamp !== undefined && (object.lamp === "floodlight" || object.lamp === "street") !== indoors);
        if (isLamp) ask(lens, "plain", { batch: "still", indoors });
      }
    }
    if (projectCourseLighting(document).directionalLights.some((light) => light.shadows)) {
      const plain = own(new pc.StandardMaterial());
      plain.update();
      ask(plain, "silhouette", { casts: "only" });
      if (drawsKit) ask(kit.shadow, "bark", { casts: "only" });
    }

    yield "shader ahead";
    const lane = getCourseClearingLane(document.enclosure);
    const river = hasRiverRoad(document.enclosure);
    ask(lane ? materials.orchardGrass : materials.baseLawn, "plain", { batch: "still" });
    ask(materials.steel, "plain", { batch: "still" });
    const wire = own(createClearingFenceMesh(materials.steel, pixel()));
    ask(wire, "plain");
    if (lane) {
      ask(materials.asphalt, "plain", { batch: "still" });
      if (hasCourseClearingGateDoor(document.objects) && drawsKit) ask(kit.coat, "kit", { batch: "moving", casts: true });
      if (orchardImages) {
        yield "shader ahead";
        const card = own(createOrchardCardFinish(document, pixel({ format: pc.PIXELFORMAT_SRGBA8 }), pixel()));
        ask(card, "tree", { unshaded: true });
      }
    }

    // Its planting.
    if (getCourseTreeInstances(document).length > 0) {
      for (const [material, shape] of [[trees.bark, "bark"], [trees.leaves, "tree"], [materials.timber, "stake"]] as const) {
        yield "shader ahead";
        ask(material, shape, { casts: true, instanced: true });
      }
    }
    yield "shader ahead";
    if (document.objects.some((object) => object.bicycle)) {
      ask(trees.bicycleCoat, "bicycle", { casts: true });
      ask(trees.bicycleMetal, "bicycle");
    }
    if (document.objects.some(isCourseHedge)) {
      ask(trees.boughs, "tree");
      if (growCourseHedgeCutGeometry([document])!.indices.length > 0) ask(trees.parkCoat, "tree");
    }
    const park = growCourseParkGeometry(document, Infinity)!;
    const parkFinishes = {
      bark: trees.bark,
      boughs: trees.boughs,
      kerb: materials.kerb,
      leaves: trees.leaves,
      mulch: materials.mulch,
      solid: trees.parkCoat,
      timber: materials.timber,
    };
    for (const finish of PARK_FINISHES) {
      if (park.meshes[finish].indices.length === 0) continue;
      yield "shader ahead";
      ask(parkFinishes[finish], "tree", { casts: finish === "timber" || finish === "bark" || finish === "boughs" });
    }
    if (park.crowns.length > 0) ask(trees.crowns ?? trees.boughs, "tree");

    // Its buildings and modelled things.
    if (drawsKit) {
      const kitGeometry = growCourseKitGeometry(document, Infinity)!;
      // Its lit lamps' pools, at dusk (course-light-pools.ts).
      if (lampsOn > 0 && getApprovedEnclosure(document.enclosure) && kitGeometry.lights.length > 0) {
        yield "shader ahead";
        ask(own(createPoolMaterial([0, 0, 0])), "plain");
      }
      for (const { key, meshes: made } of kitGeometry.blocks) {
        const indoors = key.endsWith(KIT_INDOORS) && indoorKit !== null;
        for (const finish of KIT_FINISHES) {
          if (made[finish].indices.length === 0) continue;
          yield "shader ahead";
          ask(indoors && finish !== "window" ? indoorKit![finish] : kit[finish], "kit", { indoors });
        }
      }
    }

    // Its back road, and its beeches.
    if (lane || river) {
      yield "road finishes ahead";
      const grass = river ? createRiverRoadMaterials(document, device) : [false, true].map((gives) => createBackRoadGrassMaterial(document, gives, device));
      grass.forEach(own);
      for (const material of grass) {
        yield "shader ahead";
        ask(material, "kit");
      }
      yield "shader ahead";
      ask(own(createMeadowMaterial(document, pixel({ format: pc.PIXELFORMAT_RGBA32F }), river)), "meadow");
      for (const material of [kit.coat, kit.mineral]) {
        yield "shader ahead";
        ask(material, "kit", { casts: true });
      }
      yield "shader ahead";
      ask(materials.steel, "plain");
      if (river) {
        ask(own(createRiverRoadLampMaterial(lampsOn, 1)), "kit");
        yield "shader ahead";
        ask(surfaces.riverWater(), "kit");
      } else {
        ask(materials.asphalt, "kit");
        ask(materials.orchardGrass, "kit");
      }
      yield "shader ahead";
      ask(trees.bark, "tree", { casts: true });
      ask(trees.crowns ?? trees.boughs, "tree", { casts: true });
      ask(trees.leaves, "tree");
    }

    if (drawsEnclosure()) {
      yield "shader ahead";
      ask(own(createShellMaterial(document)), "land", { unshaded: true });
    }
  } finally {
    owned.reverse().forEach((thing) => thing.destroy());
  }
}
