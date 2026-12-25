import * as pc from "playcanvas";

import type { Steps } from "../runtime/frame-jobs";

type Visual = pc.RenderComponent | pc.ModelComponent;

type MeshTriangles = {
  /** Corner indices into `positions`, three to a triangle. */
  corners: Uint32Array;
  /** The mesh's own vertex positions, three numbers each. */
  positions: Float32Array;
};

/**
 * One shadow caster for the course's still things. Left to themselves they
 * draw into every shadow cascade once per finish, and a finish's casting
 * and non-casting parts cannot share a batch. A shadow needs no finish, so
 * one mesh of every still caster's triangles, where each stands, draws once
 * per cascade instead, and the visuals themselves stop casting.
 *
 * It takes a visual only when every part of it is a plain solid: a finish
 * that cuts holes or blends keeps casting for itself, since its shadow
 * needs its own image. A triangle faces as its own finish would have drawn
 * it, so the shadow is the same one. Call it before the first frame, once
 * the visuals stand where they will stay. Null when nothing qualifies. A
 * visual a step.
 */
export function* courseStaticShadowSteps(
  app: pc.AppBase,
  visuals: Iterable<Visual>,
): Steps<{ destroy(): void; triangles: number } | null> {
  const layer = app.scene.layers.getLayerById(pc.LAYERID_WORLD);
  if (!layer) return null;
  const read = new Map<pc.Mesh, MeshTriangles | null>();
  const positions: number[] = [];
  const indices: number[] = [];
  const point = new pc.Vec3();
  const taken: Visual[] = [];

  for (const visual of visuals) {
    yield "still shadow";
    const meshInstances = visual.meshInstances;
    if (
      !visual.enabled ||
      !visual.entity.enabled ||
      !visual.castShadows ||
      !visual.layers.includes(pc.LAYERID_WORLD) ||
      !meshInstances ||
      meshInstances.length === 0
    ) {
      continue;
    }
    const parts = meshInstances.map((meshInstance) => {
      if (!castsPlainShadow(meshInstance.material)) return null;
      let triangles = read.get(meshInstance.mesh);
      if (triangles === undefined) {
        triangles = readMeshTriangles(meshInstance.mesh);
        read.set(meshInstance.mesh, triangles);
      }
      return triangles && { meshInstance, triangles };
    });
    if (parts.some((part) => part === null)) continue;

    for (const part of parts) {
      const { meshInstance, triangles } = part!;
      const { cull, frontFace } = meshInstance.material;
      const world = meshInstance.node.getWorldTransform();
      const base = positions.length / 3;
      for (let at = 0; at < triangles.positions.length; at += 3) {
        point.set(triangles.positions[at]!, triangles.positions[at + 1]!, triangles.positions[at + 2]!);
        world.transformPoint(point, point);
        positions.push(point.x, point.y, point.z);
      }
      // The engine turns a mirrored node's faces round, and a finish may
      // wind its own the other way; the caster's triangles are wound to
      // match, since it draws them all one way with their backs culled.
      const turned =
        (meshInstance.node.worldScaleSign < 0) !==
        (meshInstance.flipFacesFactor < 0) !==
        (frontFace === pc.FRONTFACE_CW);
      const front = cull !== pc.CULLFACE_FRONT;
      const back = cull !== pc.CULLFACE_BACK;
      const { corners } = triangles;
      for (let at = 0; at < corners.length; at += 3) {
        const a = base + corners[at]!;
        const b = base + corners[at + 1]!;
        const c = base + corners[at + 2]!;
        if (front) {
          if (turned) indices.push(a, c, b);
          else indices.push(a, b, c);
        }
        if (back) {
          if (turned) indices.push(a, b, c);
          else indices.push(a, c, b);
        }
      }
    }
    taken.push(visual);
  }
  if (indices.length === 0) return null;

  yield "still shadow mesh";
  const mesh = new pc.Mesh(app.graphicsDevice);
  mesh.setPositions(positions);
  mesh.setIndices(indices);
  mesh.update();
  const material = new pc.StandardMaterial();
  material.name = "course-static-shadow";
  material.update();
  const node = new pc.Entity("course-static-shadow");
  app.root.addChild(node);
  const meshInstance = new pc.MeshInstance(mesh, material, node);
  meshInstance.castShadow = true;
  layer.addShadowCasters([meshInstance]);
  // Only now: a visual's own shadow goes once the caster stands in for it.
  taken.forEach((visual) => {
    visual.castShadows = false;
  });

  return {
    destroy() {
      layer.removeShadowCasters([meshInstance]);
      node.destroy();
      // Its mesh goes with it, its last reference.
      meshInstance.destroy();
      material.destroy();
    },
    triangles: indices.length / 3,
  };
}

/** Whether a finish's shadow is its mesh's alone: solid, with no holes. */
function castsPlainShadow(material: pc.Material) {
  if (material.blendType !== pc.BLEND_NONE || material.alphaTest > 0) return false;
  // Culled on both sides, it draws nothing, and so casts nothing.
  if (material.cull === pc.CULLFACE_FRONTANDBACK) return false;
  return !(material instanceof pc.StandardMaterial && material.opacityMap);
}

/** A mesh's triangles, or null if it is not a single list of triangles. */
function readMeshTriangles(mesh: pc.Mesh): MeshTriangles | null {
  const primitive = mesh.primitive[0];
  const buffer = mesh.vertexBuffer;
  if (!primitive || primitive.type !== pc.PRIMITIVE_TRIANGLES || !buffer) return null;
  const element = buffer
    .getFormat()
    .elements.find(({ name }) => name === pc.SEMANTIC_POSITION);
  if (!element || element.numComponents !== 3) return null;
  const positions = new Float32Array(buffer.numVertices * 3);
  if (mesh.getPositions(positions) !== buffer.numVertices) return null;

  const corners = new Uint32Array(primitive.count);
  if (primitive.indexed) {
    const indexBuffer = mesh.indexBuffer[0];
    if (!indexBuffer) return null;
    const all = new Uint32Array(indexBuffer.numIndices);
    mesh.getIndices(all);
    const baseVertex = primitive.baseVertex ?? 0;
    for (let at = 0; at < primitive.count; at += 1) {
      corners[at] = all[primitive.base + at]! + baseVertex;
    }
  } else {
    for (let at = 0; at < primitive.count; at += 1) corners[at] = primitive.base + at;
  }
  return { corners, positions };
}
