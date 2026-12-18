// Which of a course entity's visuals join a batch group. PlayCanvas 2.20's
// batcher takes every mesh instance of a render or model component in the
// group, enabled or not, and draws it in the batch: so a visual the course
// hides (a kit piece's box, a part, a loose thing's attached part its model
// draws) must never be put in one. No PlayCanvas import, so the rule is
// tested apart from a browser.

type BatchableVisual = { enabled: boolean; batchGroupId: number };
type BatchableNode = { render?: BatchableVisual | null; model?: BatchableVisual | null };

/** Puts each shown visual in and under `root` in the batch group `id`, and leaves the hidden ones out of every group. */
export function joinCourseBatchGroup(root: { forEach(visit: (node: unknown) => void): void }, id: number) {
  root.forEach((node) => {
    const visual = (node as BatchableNode).render ?? (node as BatchableNode).model;
    if (visual?.enabled) visual.batchGroupId = id;
  });
}
