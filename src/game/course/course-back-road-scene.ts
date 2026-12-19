import * as pc from "playcanvas";

import {
  CYLINDER_GLSL,
  glslFloat,
  HABITAT_COURSE_GLSL,
  HABITAT_PARKLAND_GLSL,
  HABITAT_PATTERN_GLSL,
} from "../enclosure/habitat-glsl";
import { roadAcross } from "../enclosure/habitat-land";
import { getEnclosureFrame } from "../enclosure/island-three";
import { ORCHARD_GLSL } from "../enclosure/orchard-glsl";
import { getVillageLane } from "../enclosure/village-orchard";
import { PHYSICS_GROUP, PHYSICS_MASK } from "../physics/collision-groups";
import { registerDrivableSurfaceSupportShape } from "../physics/drivable-surface-support";
import { COURSE_ROLLING_FRICTION } from "./build-rough-course";
import {
  addBackRoadBox,
  BACK_ROAD,
  type BackRoadBox,
  type BackRoadGeometry,
  type BackRoadSlab,
  type BackRoadSurface,
  getBackRoad,
} from "./course-back-road";
import {
  COURSE_CLEARING_LANE_SURFACE,
  COURSE_CLEARING_SURFACE,
  COURSE_VILLAGE_GRASS_SURFACE,
  isCourseClearingGateDoor,
} from "./course-clearing";
import type { CourseDocument } from "./course-document";
import { areCourseModelMeshesLoaded, getCourseModelMesh } from "./course-model-meshes";
import type { CourseSurfaceResolver } from "./course-surface-resolver";

/** Meadow grass beyond the road's mown strip, which bogs a kart down. */
export const COURSE_MEADOW_SURFACE = {
  friction: 0.7,
  restitution: 0,
  surfaceMaterial: { id: "surface.meadow-grass", version: 1 },
} as const;

/** How each surface of the road drives: paving and concrete as the village's smooth asphalt. */
const PHYSICS: Record<BackRoadSurface, { friction: number; restitution: number; surfaceMaterial: { id: string; version: number } }> = {
  asphalt: COURSE_CLEARING_LANE_SURFACE,
  concrete: COURSE_CLEARING_LANE_SURFACE,
  lawn: COURSE_CLEARING_SURFACE,
  meadow: COURSE_MEADOW_SURFACE,
  paving: COURSE_CLEARING_LANE_SURFACE,
  "short-grass": COURSE_VILLAGE_GRASS_SURFACE,
};

// The road's grass in the land's own paint, worked out per pixel by the
// land's own shader text (habitat-glsl.ts, and the orchard's lane in
// enclosure-view.ts): the hill's meadow, the orchard's grass near the gate,
// and the paler mown verge either side of the lane, as the land paints them
// from afar. It is lit as the course is (the habitat's sun, with its
// shadows, and its fill), which is the land's own light, and has no gloss,
// as the land has none; so the two meet with no seam at any time of day.
// Where the lawn by the old lane gives way to it (BACK_ROAD_LAWN_GIVES), it
// lies just over the lawn in patches that grow along the lane.
const GRASS_ALBEDO = /* glsl */ `
${CYLINDER_GLSL}
${HABITAT_PATTERN_GLSL}
${HABITAT_PARKLAND_GLSL}
${HABITAT_COURSE_GLSL}
${ORCHARD_GLSL}
uniform vec4 uLane;
uniform float uLaneRoad;
#ifdef BACK_ROAD_LAWN_GIVES
uniform vec2 uLawnGives;
#endif
void getAlbedo() {
  vec3 c = cylinderCoordinates(vPositionW);
  vec3 fromAxis = vPositionW - uAxisMid;
  float axial = dot(fromAxis, uSunward);
  vec2 f = vec2(fwidth(axial), length(fwidth(fromAxis - axial * uSunward)));
  float valley = floor(c.y / VALLEY_SPACING + 0.5);
  float seed = mod(valley, 3.0) + 1.0;
  vec2 q = vec2(c.x, radians(c.y - valley * VALLEY_SPACING) * RADIUS);
  // The woods and fine variation as landAt finds them.
  float wood = valueNoiseGradient(q / 520.0 + seed * 9.0).x
    + 0.45 * valueNoiseGradient(q / 150.0 + seed).x;
  float fine = valueNoise(q / 160.0 + seed);
  vec2 offset = fromClearing(c.x, c.y);
  float road = q.y - roadAcross(q.x, seed);
#ifdef BACK_ROAD_LAWN_GIVES
  // Along the lane past the gate, and across it.
  vec2 rel = offset - uLane.xy;
  float b = dot(uLane.xy, uLane.zw);
  float fence = -b + sqrt(max(b * b - dot(uLane.xy, uLane.xy) + LANE_FENCE * LANE_FENCE, 0.0));
  float along = dot(rel, uLane.zw);
  vec2 lane = vec2(along, dot(rel, vec2(-uLane.w, uLane.z)));
  float patches = 0.65 * valueNoise(lane * 2.5) + 0.35 * valueNoise(lane * 9.0 + 7.0);
  if (patches > 1.2 * smoothstep(uLawnGives.x, uLawnGives.y, along - fence) - 0.1) discard;
#endif
  dAlbedo = orchard(parkland(q, f, seed, fine, wood), offset, max(f.x, f.y), road, uLane, uLaneRoad);
}
`;

/**
 * The material the road's grass is drawn in (GRASS_ALBEDO), for a village
 * course: `gives` for where the old lane's lawn gives way to it.
 */
function createBackRoadGrassMaterial(document: CourseDocument, gives: boolean) {
  const enclosure = document.enclosure;
  const frame = getEnclosureFrame(enclosure);
  const { radius, valleyCount } = frame.definition;
  const spacing = 360 / valleyCount;
  const { axial, azimuth } = enclosure.placement;
  const valley = Math.round(azimuth / spacing);
  const seed = (((valley % valleyCount) + valleyCount) % valleyCount) + 1;
  const across = ((azimuth - valley * spacing) * Math.PI * radius) / 180;
  const material = new pc.StandardMaterial();
  material.diffuse = new pc.Color(1, 1, 1);
  material.useMetalness = false;
  material.specular = new pc.Color(0, 0, 0);
  material.gloss = 0;
  material.fresnelModel = pc.FRESNEL_NONE;
  material.shaderChunks.version = "2.20";
  material.shaderChunks.glsl.set(
    "diffusePS",
    `${gives ? "#define BACK_ROAD_LAWN_GIVES\n" : ""}#define LANE_UNPAINTED\n#define RADIUS ${glslFloat(radius)}\n#define VALLEY_SPACING ${glslFloat(spacing)}\n${GRASS_ALBEDO}`,
  );
  const vector = ({ x, y, z }: { x: number; y: number; z: number }) => [x, y, z];
  material.setParameter("uAxisMid", vector(frame.point(0, 0, 0)));
  material.setParameter("uSunward", vector(frame.sunward));
  material.setParameter("uOutward0", vector(frame.outward(0)));
  material.setParameter("uOutward90", vector(frame.outward(90)));
  material.setParameter("uClearing", [axial, azimuth]);
  const lane = getVillageLane(enclosure);
  if (lane) {
    material.setParameter("uLane", [lane.start.a, lane.start.s, lane.direction.a, lane.direction.s]);
    material.setParameter("uLaneRoad", Math.sign(across + lane.start.s - roadAcross(axial + lane.start.a, seed)));
  }
  if (gives) material.setParameter("uLawnGives", [...BACK_ROAD.lawnGives]);
  material.update();
  return material;
}

/**
 * Ground ahead of a kart on the road is built at once, whatever the
 * frame's budget, until it reaches this far ahead of it (metres along the
 * lane): a kart never reaches ground not yet built.
 */
export const BACK_ROAD_AHEAD = 40;

/**
 * How near its gate a kart inside the fence starts the road (metres): a
 * few seconds short of the gate at any kart's speed, and well clear of the
 * village, so a race that never leaves it builds nothing.
 */
export const BACK_ROAD_NEAR = 55;

/**
 * A village course's back road in the race (course-back-road.ts): nothing
 * until `start`, when a kart nears its gate (`nears`) or the gate opens;
 * then its slices, nearest the gate first, a few each frame within
 * `grow`'s budget, and always far enough ahead of the kart. Each drawn chunk appears once its slices
 * stand. Null for a course with no back road.
 */
export function addCourseBackRoad(
  app: pc.AppBase,
  document: CourseDocument,
  {
    asphalt,
    kit,
    orchardGrass,
    surfaceResolver,
  }: {
    asphalt: pc.Material;
    /** The kit's coat and mineral finishes, asked for only once it starts. */
    kit: () => { coat: pc.Material; mineral: pc.Material };
    orchardGrass: pc.Material;
    surfaceResolver: CourseSurfaceResolver;
  },
) {
  if (document.enclosure.clearing?.setting !== "village") return null;
  let road: ReturnType<typeof getBackRoad> | undefined;
  let root: pc.Entity | null = null;
  let next = 0;
  let chunks: Array<{ gives: BackRoadGeometry[]; grass: BackRoadGeometry[]; meadow: BackRoadGeometry[]; orchard: BackRoadGeometry[]; left: number }> = [];
  const meshes: pc.Mesh[] = [];
  const timings: number[] = [];
  // What each timed step was (`slice 12`, `bodies`, `ring 3`).
  const timingKinds: string[] = [];
  let coat: pc.Material;
  let mineral: pc.Material;
  // The grass's own materials, made once it starts.
  const grass: pc.StandardMaterial[] = [];
  // Its meshes take new shaders: the grass's, which hold the land's whole
  // paint, and new variants of the village's own for its meshes. Waiting
  // for one to link stops the race for a third of a second on a desktop.
  // The device can go on without it (setShader's asyncCompile, which the
  // engine's forward pass never asks for): until a shader of the road's
  // has linked its draws are skipped, and the land's own paint shows
  // there, the same ground from as far off as a kart can be.
  const drawnWith: pc.Material[] = [];
  const isRoadShader = (shader: pc.Shader) => drawnWith.some((material) => [...material.variants.values()].includes(shader));
  // Puts the device's own setShader back.
  let linkSeen: (() => void) | null = null;
  const linkUnseen = () => {
    const device = app.graphicsDevice as pc.GraphicsDevice & { setShader(shader: pc.Shader, asyncCompile?: boolean): void };
    const setShader = device.setShader;
    device.setShader = function (shader: pc.Shader, asyncCompile?: boolean) {
      return setShader.call(this, shader, asyncCompile || (!shader.ready && isRoadShader(shader)));
    };
    linkSeen = () => (device.setShader = setShader);
  };
  // The middle of its gate, from the gate's own leaves.
  const leaves = document.objects.filter((object) => isCourseClearingGateDoor(object.id));
  const gate = leaves.length > 0
    ? { x: leaves.reduce((sum, leaf) => sum + leaf.transform.position.x, 0) / leaves.length, z: leaves.reduce((sum, leaf) => sum + leaf.transform.position.z, 0) / leaves.length }
    : null;
  const zero = { x: 0, y: 0, z: 0 };
  const surfaces = new Map(
    Object.entries(PHYSICS).map(([surface, physics]) => [
      surface,
      {
        center: zero,
        collision: {
          ...physics,
          halfExtents: zero,
          offset: { position: zero, rotation: zero },
          role: "drivable-surface",
          shape: "box",
        },
        forward: { x: 0, y: 0, z: 1 },
        name: "course-back-road",
        normal: { x: 0, y: 1, z: 0 },
        right: { x: 1, y: 0, z: 0 },
      } as const,
    ]),
  );
  // Made on first use: nothing of the road is made before it starts.
  let axes: pc.Mat4;
  let rotation: pc.Quat;
  const addBody = (name: string, item: BackRoadSlab, drivable: boolean) => {
    const { center, forward, halfExtents, right, up } = item;
    const entity = new pc.Entity(name);
    axes.data.set([right.x, right.y, right.z, 0, up.x, up.y, up.z, 0, forward.x, forward.y, forward.z, 0, 0, 0, 0, 1]);
    entity.setPosition(center.x, center.y, center.z);
    entity.setRotation(rotation.setFromMat4(axes));
    entity.tags.add(drivable ? "drivable-surface" : "obstacle");
    entity.addComponent("collision", { halfExtents: new pc.Vec3(halfExtents.x, halfExtents.y, halfExtents.z), type: "box" });
    const physics = PHYSICS[item.surface];
    entity.addComponent("rigidbody", {
      friction: drivable ? physics.friction : 0.6,
      group: drivable ? PHYSICS_GROUP.drivableSurface : PHYSICS_GROUP.solidObstacle,
      mask: drivable ? PHYSICS_MASK.drivableSurface : PHYSICS_MASK.solidObstacle,
      restitution: 0,
      rollingFriction: COURSE_ROLLING_FRICTION,
      type: pc.BODYTYPE_STATIC,
    });
    root!.addChild(entity);
    if (drivable) {
      registerDrivableSurfaceSupportShape(entity, { angularOffset: zero, halfExtents, linearOffset: zero, shape: "box" });
      surfaceResolver.addStandaloneSurface(name, surfaces.get(item.surface)!);
    }
  };
  const addMesh = (name: string, parts: BackRoadGeometry[], material: pc.Material) => {
    const merged: BackRoadGeometry = { colors: [], indices: [], normals: [], positions: [], uvs: [] };
    for (const part of parts) {
      const offset = merged.positions.length / 3;
      merged.positions.push(...part.positions);
      merged.normals.push(...part.normals);
      merged.colors.push(...part.colors);
      merged.uvs.push(...part.uvs);
      merged.indices.push(...part.indices.map((index) => index + offset));
    }
    if (merged.indices.length === 0) return;
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(merged.positions);
    mesh.setNormals(merged.normals);
    mesh.setColors(merged.colors);
    // The kit's streams, so the kit's own materials draw it unchanged.
    mesh.setUvs(0, merged.uvs);
    mesh.setUvs(1, merged.uvs);
    mesh.setIndices(merged.indices);
    mesh.update();
    meshes.push(mesh);
    const entity = new pc.Entity(name);
    entity.addComponent("render", { castShadows: false, meshInstances: [new pc.MeshInstance(mesh, material)] });
    root!.addChild(entity);
  };

  /** The village's bench model at the lay-by, in the kit's finishes. */
  const addBench = () => {
    if (!road || !areCourseModelMeshesLoaded()) return;
    const { at, forward, up } = road.bench;
    const right = { x: up.y * forward.z - up.z * forward.y, y: up.z * forward.x - up.x * forward.z, z: up.x * forward.y - up.y * forward.x };
    const { meshes: kit } = getCourseModelMesh("bench");
    const height = 0.45 / 2;
    for (const [finish, material] of [["mineral", mineral], ["coat", coat]] as const) {
      const source = kit[finish];
      if (source.indices.length === 0) continue;
      const positions: number[] = [];
      const normals: number[] = [];
      for (let i = 0; i < source.positions.length; i += 3) {
        const [x, y, z] = [source.positions[i]!, source.positions[i + 1]! + height, source.positions[i + 2]!];
        positions.push(at.x + right.x * x + up.x * y + forward.x * z, at.y + right.y * x + up.y * y + forward.y * z, at.z + right.z * x + up.z * y + forward.z * z);
        const [nx, ny, nz] = [source.normals[i]!, source.normals[i + 1]!, source.normals[i + 2]!];
        normals.push(right.x * nx + up.x * ny + forward.x * nz, right.y * nx + up.y * ny + forward.y * nz, right.z * nx + up.z * ny + forward.z * nz);
      }
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(positions);
      mesh.setNormals(normals);
      mesh.setColors(source.colors);
      mesh.setUvs(0, source.uvs);
      mesh.setUvs(1, source.uvs1);
      mesh.setIndices(source.indices);
      mesh.update();
      meshes.push(mesh);
      const entity = new pc.Entity(`course-back-road-bench-${finish}`);
      entity.addComponent("render", { castShadows: true, meshInstances: [new pc.MeshInstance(mesh, material)] });
      root!.addChild(entity);
    }
  };

  const buildSlice = (index: number) => {
    const started = performance.now();
    const { boxes, drawn, slabs } = road!.slice(index);
    const at = road!.slices[index]!.s[0];
    slabs.forEach((slab, k) => pending.push({ at, body: () => addBody(`course-back-road-ground-${index + 1}-${k + 1}`, slab, true) }));
    const shapes: BackRoadGeometry = { colors: [], indices: [], normals: [], positions: [], uvs: [] };
    boxes.forEach((item: BackRoadBox) => {
      if (item.kind !== "drawn") pending.push({ at, body: () => addBody(`course-${item.name}`, item, item.kind === "drivable") });
      if (!item.hidden) addBackRoadBox(shapes, item);
    });
    const chunk = chunks[road!.chunkOf[index]!]!;
    chunk.meadow.push(drawn.meadow, shapes);
    chunk.orchard.push(drawn.orchard);
    chunk.grass.push(drawn.grass);
    chunk.gives.push(drawn.gives);
    chunk.left -= 1;
    timings.push(performance.now() - started);
    timingKinds.push(`slice ${index}`);
    // A finished chunk's meshes are their own steps, from the next turn.
    if (chunk.left === 0) meshesDue.push([road!.chunkOf[index]!, 0]);
  };
  const meshesDue: Array<[number, number]> = [];
  // A chunk's meshes are a step each (its coat's, its orchard lawn's and
  // the lawn giving way, its grass's last), so none takes a frame's budget.
  const buildMeshes = ([number, part]: [number, number]) => {
    const started = performance.now();
    if (number < 0) {
      addMesh("course-back-road-ring", [road!.ring.drawn], grass[0]!);
      meshTimings.push(performance.now() - started);
      return;
    }
    const chunk = chunks[number]!;
    if (part === 0) {
      addMesh(`course-back-road-${number + 1}`, chunk.meadow, coat);
      chunk.meadow = [];
      meshesDue.unshift([number, 1]);
    } else if (part === 1) {
      addMesh(`course-back-road-orchard-${number + 1}`, chunk.orchard, orchardGrass);
      addMesh(`course-back-road-lawn-gives-${number + 1}`, chunk.gives, grass[1]!);
      chunk.orchard = [];
      chunk.gives = [];
      meshesDue.unshift([number, 2]);
    } else {
      addMesh(`course-back-road-grass-${number + 1}`, chunk.grass, grass[0]!);
      chunk.grass = [];
    }
    meshTimings.push(performance.now() - started);
  };
  const meshTimings: number[] = [];
  // The ring outside the fence: its slices among the road's, by distance
  // from the gate; drawn as one mesh once it all stands.
  let nextRing = 0;
  // Bodies waiting to be added, a batch a step (adding one costs about a
  // tenth of a millisecond); each with the road distance it stands at.
  const pending: Array<{ at: number; body: () => void }> = [];
  const BODY_BATCH = 20;
  const BODY_BUDGET = 2.5;
  const addPending = () => {
    const started = performance.now();
    // At most a batch, and no more once BODY_BUDGET has gone (a drain
    // bar's few bodies cost far more than plain slabs).
    const batch: typeof pending = [];
    while (pending.length > 0 && batch.length < BODY_BATCH && (batch.length === 0 || performance.now() - started < BODY_BUDGET)) {
      const waiting = pending.shift()!;
      waiting.body();
      batch.push(waiting);
    }
    timings.push(performance.now() - started);
    timingKinds.push(`bodies at ${batch[0]?.at.toFixed(0)}`);
  };
  const buildRing = (index: number) => {
    const started = performance.now();
    road!.ring.slices[index]!.slabs.forEach((slab, k) => addBody(`course-back-road-ring-${index + 1}-${k + 1}`, slab, true));
    timings.push(performance.now() - started);
    timingKinds.push(`ring ${index}`);
    // Its mesh is a step of its own, after its last slice.
    if (index === road!.ring.slices.length - 1) meshesDue.push([-1, 0]);
  };

  return {
    /** Whether its building has begun. */
    get started() {
      return root !== null;
    },
    /** Whether a kart at a course position is near enough its gate to start it. */
    nears(kartAt: { x: number; z: number }) {
      return gate !== null && Math.hypot(kartAt.x - gate.x, kartAt.z - gate.z) < BACK_ROAD_NEAR;
    },
    /** Whether all of it stands. */
    get built() {
      return road !== undefined && road !== null && next >= road.sliceCount && nextRing >= road.ring.slices.length && meshesDue.length === 0 && pending.length === 0;
    },
    /** The road's frame and shape, once started (null if the course has none). */
    get road() {
      return road ?? null;
    },
    /** Each slice's build time so far, ms. */
    timings,
    /** What each of `timings` was. */
    timingKinds,
    /** Each finished chunk's mesh build time, ms. */
    meshTimings,
    /**
     * Begins it: works out its shape (a few milliseconds) and lays its
     * asphalt and bench, the rest to follow in `grow`.
     */
    start() {
      if (root) return;
      road = getBackRoad(document);
      ({ coat, mineral } = kit());
      axes = new pc.Mat4();
      rotation = new pc.Quat();
      root = new pc.Entity("course-back-road");
      app.root.addChild(root);
      if (!road) return;
      grass.push(createBackRoadGrassMaterial(document, false), createBackRoadGrassMaterial(document, true));
      drawnWith.push(...grass, asphalt, coat, mineral, orchardGrass);
      linkUnseen();
      chunks = Array.from({ length: road.chunkCount }, () => ({ gives: [], grass: [], left: 0, meadow: [], orchard: [] }));
      road.chunkOf.forEach((chunk) => (chunks[chunk]!.left += 1));
      addMesh("course-back-road-asphalt", [road.asphalt()], asphalt);
      addBench();
    },
    /**
     * Builds its next slices while `budgetMs` lasts (at least one a call),
     * and always on until the ground stands BACK_ROAD_AHEAD past `kartAt`, a
     * kart's course position.
     */
    grow(budgetMs: number, kartAt?: { x: number; y: number; z: number }) {
      if (!road) return;
      const ring = road.ring.slices;
      const left = () => next < road!.sliceCount || nextRing < ring.length || meshesDue.length > 0 || pending.length > 0;
      if (!left()) return;
      const begun = performance.now();
      const here = kartAt ? road.toRoad(kartAt) : null;
      const ahead = here ? here.s + BACK_ROAD_AHEAD : -Infinity;
      const ringAhead = here ? Math.hypot(here.s, here.t) + BACK_ROAD_AHEAD : -Infinity;
      const roadNeeded = () => next < road!.sliceCount && road!.slices[next]!.s[0] < ahead;
      const ringNeeded = () => nextRing < ring.length && ring[nextRing]!.key < ringAhead;
      const bodiesNeeded = () => pending.length > 0 && pending[0]!.at < ahead;
      let last = 0;
      // One step a call at least, and another only while the last one's
      // time still fits the budget; ground the kart nears always.
      do {
        const stepBegun = performance.now();
        const roadKey = next < road.sliceCount ? road.slices[next]!.s[0] - road.slices[0]!.s[0] : Infinity;
        const ringKey = nextRing < ring.length ? ring[nextRing]!.key : Infinity;
        if (pending.length > 0) addPending();
        else if (ringNeeded() && (!roadNeeded() || ringKey < roadKey)) buildRing(nextRing++);
        else if (roadNeeded()) buildSlice(next++);
        else if (meshesDue.length > 0) buildMeshes(meshesDue.shift()!);
        else if (ringKey < roadKey) buildRing(nextRing++);
        else if (next < road.sliceCount) buildSlice(next++);
        last = performance.now() - stepBegun;
      } while (left() && (bodiesNeeded() || roadNeeded() || ringNeeded() || performance.now() - begun + last < budgetMs));
    },
    destroy() {
      linkSeen?.();
      linkSeen = null;
      root?.destroy();
      root = null;
      meshes.forEach((mesh) => mesh.destroy());
      meshes.length = 0;
      grass.forEach((material) => material.destroy());
      grass.length = 0;
    },
  };
}
