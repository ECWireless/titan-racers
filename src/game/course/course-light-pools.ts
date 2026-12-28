import * as pc from "playcanvas";

import { type CourseDocument, type CourseObject, rotateByEulerAngles } from "./course-document";
import { KIT_WALL_FILL_SHARE, type KitLight, VILLAGE_LAMP } from "./course-village-lamps";

type V = [number, number, number];

// Longeron Crossing's light pools at dusk (PR 8.10): where each lit lamp's
// light falls, one batched mesh of soft quads laid just proud of what it
// lights, a round pool on the ground under each lamp and a smaller one
// before each lit ground-floor window, a scallop on the wall behind each
// wall lamp, and a pool on any broad raised floor under a lamp (the Long
// Table under the hall's pendants). Its shader works out each lamp's light
// as the engine would (its falloff, 1 / (d² + 1), windowed to its reach,
// times the surface's facing and the lamp's cone) over the dusk's fill on
// that surface, and brightens what is drawn under it in proportion
// (destination × (1 + pool)): asphalt and timber light up, pale paving does
// not turn white. Drawn only while the habitat's lamps are on; by day it is
// never built.

/** How far each quad lies proud of what it lights. */
export const POOL_PROUD = 0.015;
/** Floors are boxes whose tops are this near the ground; above it a floor is raised. */
const FLOOR_TOP = 0.1;
/** A raised floor smaller than this takes no pool of its own. */
const RAISED_AREA = 1;
/** How far a scallop reaches along its wall at most, either side of its lamp. */
const SCALLOP_HALF = 2.6;
/** How far above its glow a wall lantern's scallop reaches, and a shade's (whose light leaves only below its rim). */
const SCALLOP_ABOVE = { lantern: 1, shade: 0.1 } as const;

type Box = { cos: number; hx: number; hy: number; hz: number; sin: number; x: number; y: number; z: number; drivable: boolean; solid: boolean; reach: number };

const insideBox = (box: Box, x: number, y: number, z: number) => {
  const dx = x - box.x;
  const dz = z - box.z;
  return (
    Math.abs(dx * box.cos - dz * box.sin) <= box.hx &&
    Math.abs(dx * box.sin + dz * box.cos) <= box.hz &&
    Math.abs(y - box.y) <= box.hy
  );
};

/** A drivable box's top face, turned as it is: its corners, its normal, its middle, and its area. */
type Top = { corners: V[]; normal: V; middle: V; area: number; reach: number };

/** The course's drivable boxes' tops that face up, at any turn: raised floors, ramps and slopes. */
function drivableTops(objects: readonly CourseObject[]): Top[] {
  const tops: Top[] = [];
  for (const object of objects) {
    if (object.visual.shape !== "box" || object.model || object.collision?.role !== "drivable-surface") continue;
    const { position: c, rotation } = object.transform;
    const { x: sx, y: sy, z: sz } = object.visual.scale;
    const axis = (x: number, y: number, z: number) => {
      const p = rotateByEulerAngles(rotation, { x, y, z });
      return [p.x, p.y, p.z] as V;
    };
    const [right, up, forward] = [axis(sx / 2, 0, 0), axis(0, sy / 2, 0), axis(0, 0, sz / 2)];
    if (up[1] < 0.7 * (sy / 2)) continue;
    const middle: V = [c.x + up[0], c.y + up[1], c.z + up[2]];
    const corner = (i: number, j: number): V => [0, 1, 2].map((k) => middle[k]! + right[k]! * i + forward[k]! * j) as V;
    const normal = up.map((value) => value / (sy / 2)) as V;
    tops.push({ area: sx * sz, corners: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], middle, normal, reach: Math.hypot(sx, sz) / 2 });
  }
  return tops;
}

/** Whether a top's footprint covers (x, z). */
function covers({ corners }: Top, x: number, z: number) {
  let sign = 0;
  for (let k = 0; k < corners.length; k++) {
    const [a, b] = [corners[k]!, corners[(k + 1) % corners.length]!];
    const side = Math.sign((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]));
    if (side === 0) continue;
    if (sign !== 0 && side !== sign) return false;
    sign = side;
  }
  return true;
}

/** A polygon cut to the upright octagon about (x, z) circumscribing a circle of `radius`. */
function clipToDisc(polygon: V[], x: number, z: number, radius: number) {
  let cut = polygon;
  for (let k = 0; k < 8 && cut.length >= 3; k++) {
    const a = (k * Math.PI) / 4;
    const outward: V = [Math.cos(a), 0, -Math.sin(a)];
    cut = clip(cut, [x + outward[0] * radius, 0, z + outward[2] * radius], [-outward[0], 0, -outward[2]]);
  }
  return cut;
}

/** The course's level boxes, as the pools find floors and walls among them. */
function levelBoxes(objects: readonly CourseObject[]): Box[] {
  const boxes: Box[] = [];
  for (const object of objects) {
    const { position, rotation } = object.transform;
    if (object.visual.shape !== "box" || Math.abs(rotation.x) > 0.5 || Math.abs(rotation.z) > 0.5) continue;
    // A modelled object's box is not its surface.
    if (object.model) continue;
    const role = object.collision?.role;
    const { x: sx, y: sy, z: sz } = object.visual.scale;
    const yaw = (rotation.y * Math.PI) / 180;
    boxes.push({
      cos: Math.cos(yaw),
      drivable: role === "drivable-surface" || (!role && sy < 0.05),
      hx: sx / 2,
      hy: sy / 2,
      hz: sz / 2,
      reach: Math.hypot(sx, sz) / 2,
      sin: Math.sin(yaw),
      solid: role === "solid-obstacle",
      x: position.x,
      y: position.y,
      z: position.z,
    });
  }
  return boxes;
}

/** A convex polygon on a plane, in world points, cut to the side of the plane through `at` that `normal` faces. */
function clip(polygon: V[], at: V, normal: V): V[] {
  const out: V[] = [];
  const side = (p: V) => (p[0] - at[0]) * normal[0] + (p[1] - at[1]) * normal[1] + (p[2] - at[2]) * normal[2];
  for (let k = 0; k < polygon.length; k++) {
    const a = polygon[k]!;
    const b = polygon[(k + 1) % polygon.length]!;
    const [sa, sb] = [side(a), side(b)];
    if (sa >= 0) out.push(a);
    if (sa >= 0 !== sb >= 0) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

/** An octagon about (x, z) at height y, circumscribing a circle of `radius`. */
function octagon(x: number, y: number, z: number, radius: number): V[] {
  const r = radius / Math.cos(Math.PI / 8);
  return Array.from({ length: 8 }, (_, k) => {
    const a = ((k + 0.5) * Math.PI) / 4;
    return [x + Math.cos(a) * r, y, z - Math.sin(a) * r] as V;
  });
}

/**
 * The pools' mesh: each corner's place and the normal of what it lies on;
 * its lamp's middle and candela (`lamps`); its reach, its cone's start and
 * whole (cosines from its axis), and the share of the dusk's fill on what
 * it lies on (`shapes`); and the lamp's axis (`axes`: down, or out from a
 * window). Fanned from each polygon's first corner.
 */
export type PoolGeometry = {
  positions: number[];
  normals: number[];
  lamps: number[];
  shapes: number[];
  axes: number[];
  indices: number[];
  /** How many polygons: ground pools, scallops, and raised floors' pools. */
  quads: { ground: number; raised: number; scallop: number; window: number };
};

export const createEmptyPoolGeometry = (): PoolGeometry => ({
  axes: [],
  indices: [],
  lamps: [],
  normals: [],
  positions: [],
  quads: { ground: 0, raised: 0, scallop: 0, window: 0 },
  shapes: [],
});

const DOWN: V = [0, -1, 0];
const UP: V = [0, 1, 0];

/**
 * Lays the pools of the kit's placed lights (CourseKitGeometry's `lights`)
 * on the course, a light a step: on the floor under each (the highest
 * near-ground top about it), on any broad raised floor under it, and on
 * the wall behind a wall lamp, as far along it as the wall runs solid at a
 * kart's height either side.
 */
export function* growPoolGeometry(document: CourseDocument, lights: readonly KitLight[]): Generator<void, PoolGeometry> {
  const geometry = createEmptyPoolGeometry();
  const boxes = levelBoxes(document.objects);
  const tops = drivableTops(document.objects);
  yield;
  for (const light of lights) {
    if (!light.pool) continue;
    yield;
    const kind = VILLAGE_LAMP[light.kind];
    const candela = light.kind === "window" && light.size ? kind.candela * Math.min(2, Math.max(0.3, light.size[0] * light.size[1])) : kind.candela;
    const [lx, ly, lz] = light.at;
    const near = boxes.filter((box) => Math.hypot(box.x - lx, box.z - lz) <= box.reach + kind.reach);
    const axis = light.kind === "window" ? light.out! : DOWN;
    const add = (polygon: V[], normal: V, fill: number) => {
      if (polygon.length < 3) return false;
      const first = geometry.positions.length / 3;
      for (const p of polygon) {
        geometry.positions.push(...p);
        geometry.normals.push(...normal);
        geometry.lamps.push(lx, ly, lz, candela);
        geometry.shapes.push(kind.reach, kind.cone[0], kind.cone[1], fill);
        geometry.axes.push(axis[0], axis[1], axis[2], 0);
      }
      for (let k = 1; k + 1 < polygon.length; k++) geometry.indices.push(first, first + k, first + k + 1);
      return true;
    };
    const floorAt = (x: number, z: number) => {
      let top = 0;
      for (const box of near) {
        const boxTop = box.y + box.hy;
        if (box.drivable && boxTop <= FLOOR_TOP && boxTop > top && insideBox(box, x, boxTop - 1e-4, z)) top = boxTop;
      }
      return top;
    };
    // The plane a wall lamp or a window's light stays in front of.
    const front = light.wall ?? (light.kind === "window" ? light.at : undefined);
    const keep = (polygon: V[]) => (front && light.out ? clip(polygon, front, light.out) : polygon);

    // The floor under it, at its highest about the lamp's foot.
    const foot: [number, number] = light.out && light.kind !== "window" ? [lx + light.out[0] * 0.3, lz + light.out[2] * 0.3] : [lx, lz];
    const floor = Math.max(floorAt(foot[0], foot[1]), floorAt(lx, lz));
    const height = ly - floor;
    const radius = Math.sqrt(Math.max(0, kind.reach * kind.reach - height * height));
    if (radius > 0.2) {
      const added = add(keep(octagon(lx, floor + POOL_PROUD, lz, radius)), UP, 1);
      if (added) geometry.quads[light.kind === "window" ? "window" : "ground"] += 1;
    }

    // Broad raised floors under it, level or sloping, each its own pool;
    // none for a lamp under a roof, whose eaves keep its light in.
    const roofed = tops.some((top) => top.middle[1] > ly && top.middle[1] < ly + 1.5 && covers(top, lx, lz));
    for (const top of roofed ? [] : tops) {
      if (top.area < RAISED_AREA || top.middle[1] <= floor + FLOOR_TOP) continue;
      if (Math.hypot(top.middle[0] - lx, top.middle[2] - lz) > top.reach + kind.reach) continue;
      if (Math.max(...top.corners.map((corner) => corner[1])) > ly - 0.3) continue;
      const lift = top.normal.map((value) => value * POOL_PROUD);
      const polygon = clipToDisc(keep(top.corners.map((corner) => [0, 1, 2].map((k) => corner[k]! + lift[k]!) as V)), lx, lz, kind.reach);
      if (add(polygon, top.normal, 1)) geometry.quads.raised += 1;
    }

    // The scallop on its wall, as far as the wall runs solid either side.
    if (light.wall && light.out && (light.kind === "lantern" || light.kind === "shade")) {
      const out = light.out;
      const along: V = [out[2], 0, -out[0]];
      const [wx, , wz] = light.wall;
      const scan = Math.min(1, ly - 0.5);
      const solidAt = (s: number) => {
        const [x, z] = [wx + along[0] * s - out[0] * 0.15, wz + along[2] * s - out[2] * 0.15];
        return near.some((box) => box.solid && insideBox(box, x, scan, z));
      };
      const reachTo = (sign: number) => {
        let s = 0;
        while (s < SCALLOP_HALF && solidAt(sign * (s + 0.05))) s += 0.05;
        return s;
      };
      const [s0, s1] = [-reachTo(-1), reachTo(1)];
      const bottom = floorAt(wx + out[0] * 0.3, wz + out[2] * 0.3) + 0.01;
      const top = ly + SCALLOP_ABOVE[light.kind];
      if (s1 - s0 > 0.2 && top > bottom) {
        const corner = (s: number, y: number): V => [wx + along[0] * s + out[0] * POOL_PROUD, y, wz + along[2] * s + out[2] * POOL_PROUD];
        if (add([corner(s0, bottom), corner(s1, bottom), corner(s1, top), corner(s0, top)], out, KIT_WALL_FILL_SHARE)) geometry.quads.scallop += 1;
      }
    }
  }
  return geometry;
}

/** All at once (growPoolGeometry). */
export function getPoolGeometry(document: CourseDocument, lights: readonly KitLight[]) {
  const steps = growPoolGeometry(document, lights);
  for (let step = steps.next(); ; step = steps.next()) if (step.done) return step.value;
}

const POOL_VS = /* glsl */ `
attribute vec3 vertex_position;
attribute vec3 vertex_normal;
attribute vec4 aLamp;
attribute vec4 aShape;
attribute vec4 aAxis;
uniform mat4 matrix_model;
uniform mat4 matrix_viewProjection;
varying vec3 vTo;
varying vec3 vNormal;
varying vec3 vAxis;
varying vec4 vShape;
varying float vCandela;
void main(void) {
  vec4 world = matrix_model * vec4(vertex_position, 1.0);
  // The way to its lamp, which is linear across the quad, so exact once
  // interpolated, and small, so it keeps its precision at mediump.
  vTo = aLamp.xyz - world.xyz;
  vNormal = vertex_normal;
  vAxis = aAxis.xyz;
  vShape = aShape;
  vCandela = aLamp.w;
  gl_Position = matrix_viewProjection * world;
}
`;

// Each fragment's lamp light over the dusk's fill (uPoolLight: a candela's
// light at 1 m over the fill on a floor, per channel), as the engine lights a
// surface, and the gain it puts on what is drawn under it, in the picture's
// gamma: (1 + light)^(1/2.2), less 1, multiplied by the destination and
// added to it.
const POOL_PS = /* glsl */ `
uniform vec3 uPoolLight;
varying vec3 vTo;
varying vec3 vNormal;
varying vec3 vAxis;
varying vec4 vShape;
varying float vCandela;
void main(void) {
  float d2 = dot(vTo, vTo);
  vec3 toLamp = vTo * inversesqrt(d2 + 1e-6);
  float facing = max(dot(vNormal, toLamp), 0.0);
  float cone = smoothstep(vShape.y, vShape.z, dot(-toLamp, vAxis));
  float reach = d2 / (vShape.x * vShape.x);
  float window = clamp(1.0 - reach * reach, 0.0, 1.0);
  vec3 light = uPoolLight * (vCandela * cone * facing * window * window / ((d2 + 1.0) * vShape.w));
  gl_FragColor = vec4(pow(vec3(1.0) + light, vec3(1.0 / 2.2)) - 1.0, 1.0);
}
`;

/**
 * The pools' finish: `pool`, a candela's light at 1 m over the dusk's fill
 * on a floor, per channel (getVillageLampLevels). Depth-tested, writing no
 * depth, and multiplying what is under it.
 */
export function createPoolMaterial(pool: readonly number[]) {
  const material = new pc.ShaderMaterial({
    attributes: {
      aAxis: pc.SEMANTIC_ATTR12,
      aLamp: pc.SEMANTIC_ATTR10,
      aShape: pc.SEMANTIC_ATTR11,
      vertex_normal: pc.SEMANTIC_NORMAL,
      vertex_position: pc.SEMANTIC_POSITION,
    },
    fragmentGLSL: POOL_PS,
    uniqueName: "course-village-pools",
    vertexGLSL: POOL_VS,
  });
  material.name = "course-village-pools";
  // destination × (1 + pool): the source times the destination, plus the destination.
  material.blendState = new pc.BlendState(true, pc.BLENDEQUATION_ADD, pc.BLENDMODE_DST_COLOR, pc.BLENDMODE_ONE, pc.BLENDEQUATION_ADD, pc.BLENDMODE_ZERO, pc.BLENDMODE_ONE);
  material.depthWrite = false;
  material.cull = pc.CULLFACE_NONE;
  material.setParameter("uPoolLight", [...pool]);
  material.update();
  return material;
}

/** The pools' mesh on the device. */
export function createPoolMesh(device: pc.GraphicsDevice, geometry: PoolGeometry) {
  const mesh = new pc.Mesh(device);
  mesh.setPositions(geometry.positions);
  mesh.setNormals(geometry.normals);
  mesh.setVertexStream(pc.SEMANTIC_ATTR10, geometry.lamps, 4);
  mesh.setVertexStream(pc.SEMANTIC_ATTR11, geometry.shapes, 4);
  mesh.setVertexStream(pc.SEMANTIC_ATTR12, geometry.axes, 4);
  mesh.setIndices(geometry.indices);
  mesh.update();
  return mesh;
}
