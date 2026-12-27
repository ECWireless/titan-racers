import * as pc from "playcanvas";

import type { Steps } from "../runtime/frame-jobs";

/**
 * The batches a course's things draw in, built and taken away one at a time.
 *
 * PlayCanvas merges a whole batch group in one go, on the next frame drawn
 * after anything joins or leaves it, which for a course is far too long for
 * one frame. So a course's group is kept from it: things join it out of
 * sight, and the course has the same batches made here, a step each. This is
 * the one place that uses the batch manager's private members; read them
 * again on an engine upgrade (tests/course-batches.spec.ts fails on one).
 */
export const COURSE_BATCHES_ENGINE = "2.20.6";

// Both kinds put themselves in their layers and take themselves out; the
// engine types one of the four as its own.
type Layered = { addToLayers(): void };
type Visual = pc.ModelComponent | pc.RenderComponent;
type BatchManagerParts = {
  _batchGroups: Record<number, pc.BatchGroup | undefined>;
  _batchList: pc.Batch[];
  _collectAndRemoveMeshInstances(found: Record<number, pc.MeshInstance[]>, ids: number[]): void;
  _dirtyGroups: number[];
  create(parts: pc.MeshInstance[], dynamic: boolean, id: number): (pc.Batch & { addToLayers(scene: pc.Scene, layers: number[]): void }) | null;
  destroyBatch(batch: pc.Batch): void;
  prepare(parts: pc.MeshInstance[], dynamic: boolean, maxAabbSize: number): pc.MeshInstance[][];
};
const partsOf = (app: pc.AppBase) => app.batcher as unknown as BatchManagerParts;

/** The members above that this engine's batch manager is without: none, or this file must change. */
export function getMissingBatchManagerParts(app: pc.AppBase) {
  const batcher = partsOf(app) as unknown as Record<string, unknown>;
  const fields = ["_batchGroups", "_batchList", "_dirtyGroups"].filter((name) => typeof batcher[name] !== "object");
  const methods = ["_collectAndRemoveMeshInstances", "create", "destroyBatch", "prepare"].filter((name) => typeof batcher[name] !== "function");
  return [...fields, ...methods];
}

const getVisual = (node: pc.GraphNode): Visual | undefined => (node as pc.Entity).render ?? (node as pc.Entity).model;
/** Takes a visual out of the layers it draws in, or puts it back; twice over is harmless. */
function setInLayers(visual: Visual, inLayers: boolean) {
  if (visual instanceof pc.ModelComponent) {
    if (!visual.model) return;
    if (inLayers) visual.addModelToLayers();
    else visual.removeModelFromLayers();
  } else if (visual.meshInstances?.length) {
    if (inLayers) (visual as unknown as Layered).addToLayers();
    else visual.removeFromLayers();
  }
}

/** A course's batch groups, still and moving. */
export function createCourseBatches(app: pc.AppBase) {
  const batcher = partsOf(app);
  const groups: pc.BatchGroup[] = [];
  const hidden = new Set<Visual>();

  /** Keeps the batch manager from merging a course's groups itself. */
  const settle = () => {
    const mine = new Set(groups.map(({ id }) => id));
    batcher._dirtyGroups = batcher._dirtyGroups.filter((id) => !mine.has(id));
  };

  return {
    addGroup(name: string, dynamic: boolean) {
      const group = app.batcher.addGroup(name, dynamic, Number.POSITIVE_INFINITY)!;
      groups.push(group);
      return group;
    },
    /**
     * Merges its groups' things, a batch a step, and shows what joined none
     * of them. Nothing may join or leave a group after this.
     */
    *buildSteps(): Steps {
      for (const { dynamic, id, layers, maxAabbSize } of groups) {
        yield "batch lists";
        const found: Record<number, pc.MeshInstance[]> = {};
        batcher._collectAndRemoveMeshInstances(found, [id]);
        yield "batch lists";
        const lists = batcher.prepare(found[id] ?? [], dynamic, maxAabbSize);
        settle();
        for (const parts of lists) {
          yield "batch";
          batcher.create(parts, dynamic, id)?.addToLayers(app.scene, layers);
        }
      }
      yield "unbatched";
      for (const visual of hidden) {
        if (visual.batchGroupId < 0 && visual.enabled && visual.entity.enabled) setInLayers(visual, true);
      }
      hidden.clear();
    },
    /** Takes its batches away, one a step, then its groups. What was in them is not drawn again. */
    *dropSteps(): Steps {
      for (const group of groups) {
        for (const batch of batcher._batchList.filter(({ batchGroupId }) => batchGroupId === group.id)) {
          yield "drop batch";
          // A moving batch draws with a copy of its finish, which is its own.
          // One whose making failed part way is in the list with nothing drawn.
          const drawn = batch.meshInstance as pc.MeshInstance | null;
          const material = group.dynamic ? drawn?.material : null;
          batcher._batchList = batcher._batchList.filter((other) => other !== batch);
          batcher.destroyBatch(batch);
          material?.destroy();
        }
      }
      settle();
      for (const { id } of groups.splice(0)) delete batcher._batchGroups[id];
      hidden.clear();
    },
    /** Keeps what is in and under `root` out of sight until its batches stand. */
    hide(root: pc.GraphNode) {
      root.forEach((node) => {
        const visual = getVisual(node);
        if (!visual) return;
        hidden.add(visual);
        setInLayers(visual, false);
      });
    },
    settle,
  };
}

export type CourseBatches = ReturnType<typeof createCourseBatches>;
