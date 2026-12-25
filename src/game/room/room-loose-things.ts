import type { CourseLooseObjects, CourseLooseRivalBox } from "../course/course-loose-objects";
import type { Vector3 } from "../enclosure/island-three";
import type { PageThingMotion, PageThings } from "./page-things";

/**
 * A room race's loose things on this page: what the book (page-things.ts)
 * says of each, done to the bodies of the course built now, and what those
 * bodies do, told to the book. This page moves the ones its kart touches
 * and reports them on its states; a rival's are placed each step from its
 * reports, as late as its kart is drawn; and each rival drawn here is a
 * solid box that this page's own moving things bounce off.
 *
 * A thing's number is its place among the loose objects of the room's own
 * course, in the document's order, whichever course is built now. While
 * this page's kart is in the other course (PR 8.9.3), the book goes on being
 * kept, and all of it is applied afresh once the room's course stands again.
 */

/** A rival as the race draws it. */
export type LooseRival = {
  contact: { halfExtents: Vector3 };
  /** Where its box was drawn last frame; `fresh` until a step has placed it there. */
  drawn: { fresh: boolean; position: Vector3; rotation: Vector3 & { w: number }; shown: boolean };
  heard: { velocity: Vector3 };
};

/**
 * Whether the other course's things are the room's: its records are of its
 * own course's alone, so each page moves the other's for itself.
 */
const SHARES_ACROSS = false;

const wirePose = ({ p, q }: { p: number[]; q: number[] }) => ({
  position: { x: p[0]!, y: p[1]!, z: p[2]! },
  rotation: { x: q[0]!, y: q[1]!, z: q[2]!, w: q[3]! },
});
const wireVector = (value: number[]) => ({ x: value[0]!, y: value[1]!, z: value[2]! });

export function createRoomLooseThings({
  book,
  numbers,
  rivalMaterial,
  rivals,
  shownUs,
}: {
  book: PageThings;
  /** The room's course's loose objects' ids, in order. */
  numbers: readonly string[];
  rivalMaterial: Parameters<CourseLooseObjects["addRivalBox"]>[1];
  rivals: readonly LooseRival[];
  /** The race time an opponent was shown at last frame; null while it isn't. */
  shownUs: (id: string) => number | null;
}) {
  // The course's things now; and whether they are the room's.
  let loose: CourseLooseObjects | null = null;
  let shared = false;
  // A number's body, by its index among the bodies (-1: none), and back.
  let thingIndex: number[] = [];
  let looseNumbers: number[] = [];
  let boxes: CourseLooseRivalBox[] = [];
  // The book's change each thing last had applied, and the book's.
  const applied = numbers.map(() => 0);
  let version = -1;
  // Rivals' things just theirs, to ease onto their first placing.
  const easing = new Set<number>();
  // Each rival's thing's velocity as placed, to tell a touch after the step.
  const placedVelocity = new Float64Array(3 * numbers.length);
  const motion: PageThingMotion = { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0] };
  const pose = { position: { x: 0, y: 0, z: 0 }, rotation: { w: 1, x: 0, y: 0, z: 0 } };
  const velocity = { x: 0, y: 0, z: 0 };
  const spin = { x: 0, y: 0, z: 0 };
  let taking = false;

  // Each change in the book, once: whose each thing is, and where a
  // record or a rest put it. A room's race mounts its own canvas, which
  // starts by applying whatever the book already holds.
  const applyBook = () => {
    if (!loose || book.version === version) return;
    version = book.version;
    for (const [i, thing] of book.all()) {
      const id = numbers[i];
      if (!id || thingIndex[i]! < 0 || applied[i] === thing.change) continue;
      applied[i] = thing.change;
      loose.setRole(id, thing.role);
      const { pose: at } = thing;
      if (thing.role === "theirs") {
        easing.add(i);
      } else if (thing.role === "rest") {
        loose.setPose(id, at ? wirePose(at) : loose.authored(id)!, undefined, undefined, true);
      } else if (at?.v && at.w) {
        loose.setPose(id, wirePose(at), wireVector(at.v), wireVector(at.w), true);
      }
    }
  };
  const dropBoxes = () => {
    for (const box of boxes) box.destroy();
    boxes = [];
  };

  return {
    /**
     * Takes up a course's things, once it stands: the room's own (`home`),
     * put as the book has them, or the other's.
     */
    bind(next: CourseLooseObjects | null, home: boolean) {
      dropBoxes();
      loose = next;
      shared = home || SHARES_ACROSS;
      const ids = loose?.ids() ?? [];
      thingIndex = numbers.map((id) => (shared ? ids.indexOf(id) : -1));
      looseNumbers = ids.map((id) => (shared ? numbers.indexOf(id) : -1));
      applied.fill(0);
      version = -1;
      easing.clear();
      if (!loose) return;
      // This page's own, so rivals' boxes move them here as they do on theirs.
      if (!shared) for (const id of ids) loose.setRole(id, "mine");
      boxes = rivals.map(({ contact }) => loose!.addRivalBox(contact.halfExtents, rivalMaterial));
      // Drawn in the last course's place: each waits for its next frame.
      for (const { drawn } of rivals) drawn.fresh = false;
    },
    /**
     * The course is about to be taken away: whatever of this page's still
     * moves is at rest where it is, before its floor goes, and its next
     * state says so.
     */
    leave() {
      if (loose && shared) {
        for (const i of [...book.mine]) {
          const at = numbers[i] ? loose.getPose(numbers[i]!) : null;
          if (!at) continue;
          const { position: p, rotation: q } = at;
          book.rest(i, [p.x, p.y, p.z], [q.x, q.y, q.z, q.w]);
        }
      }
      dropBoxes();
      loose = null;
      shared = false;
      taking = false;
    },
    // Before each step: every rival's thing where its owner is drawn
    // (or, its owner not drawn, its newest report), and every rival's box.
    beforeStep() {
      if (!loose) return;
      if (shared) applyBook();
      if (shared && book.theirs.size > 0) {
        for (const i of book.theirs) {
          const id = numbers[i];
          if (!id || thingIndex[i]! < 0) continue;
          const sampled = book.sample(i, shownUs(book.get(i)!.by!), motion);
          if (sampled === "rest") continue;
          if (sampled === "hold") {
            // Before its first report it stays where it is, still.
            velocity.x = velocity.y = velocity.z = 0;
            spin.x = spin.y = spin.z = 0;
            loose.setPose(id, loose.getPose(id)!, velocity, spin);
          } else {
            const { p, q, v, w } = motion;
            [pose.position.x, pose.position.y, pose.position.z] = p;
            [pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w] = q;
            [velocity.x, velocity.y, velocity.z] = v;
            [spin.x, spin.y, spin.z] = w;
            loose.setPose(id, pose, velocity, spin, easing.delete(i));
          }
          placedVelocity[3 * i] = velocity.x;
          placedVelocity[3 * i + 1] = velocity.y;
          placedVelocity[3 * i + 2] = velocity.z;
        }
        // Rests the samples reached.
        applyBook();
      }
      for (let index = 0; index < boxes.length; index += 1) {
        const { drawn, heard } = rivals[index]!;
        const box = boxes[index]!;
        if (!drawn.shown) {
          box.remove();
        } else if (drawn.fresh) {
          drawn.fresh = false;
          box.place(drawn.position, drawn.rotation, heard.velocity);
        }
      }
    },
    // While racing, this page takes each thing at rest that its kart, a
    // tire, or one of its own moving things set moving, as `woke` finds them
    // through the step. A finished kart moves nothing more: the room hands
    // its things on.
    beginTaking(racing: boolean, finished: boolean) {
      taking = racing;
      loose?.setKartPasses(finished);
    },
    /**
     * A body is awake after a step. That alone is not enough to take it:
     * Bullet wakes a thing whose bounds a passing kart's only overlap, and
     * that near miss must not take it from a rival who hits it.
     */
    woke(index: number) {
      const i = looseNumbers[index] ?? -1;
      if (taking && loose && i >= 0 && loose.role(index) === "rest" && loose.moving(index)) book.take(i);
    },
    // After each step, while racing: a rival's thing whose velocity this
    // step changed was touched by this kart or a tire (nothing else meets
    // it here), so this page takes it; one of its own that fell asleep or
    // left the world has come to rest.
    afterStep() {
      if (!loose || !shared || !taking) return;
      for (const i of book.theirs) {
        const id = numbers[i];
        const at = thingIndex[i];
        if (!id || at === undefined || at < 0 || loose.state(at) !== "awake") continue;
        const { velocity: now } = loose.getMotion(id)!;
        if (
          Math.abs(now.x - placedVelocity[3 * i]!) > 0.01 ||
          Math.abs(now.y - placedVelocity[3 * i + 1]!) > 0.01 ||
          Math.abs(now.z - placedVelocity[3 * i + 2]!) > 0.01
        ) {
          book.take(i);
        }
      }
      for (const i of book.mine) {
        const id = numbers[i];
        const at = thingIndex[i];
        if (!id || at === undefined || at < 0 || loose.state(at) === "awake") continue;
        const { position: p, rotation: q } = loose.getPose(id)!;
        book.rest(i, [p.x, p.y, p.z], [q.x, q.y, q.z, q.w]);
      }
    },
    /**
     * This page's own things, as they stand now, for its next state. Away
     * from them it has only those it left at rest to tell of: one the room
     * hands it meanwhile goes unlisted, and the room rests it.
     */
    report() {
      return book.report((i) => {
        const id = shared ? numbers[i] : undefined;
        const at = id ? loose!.getPose(id) : null;
        const moving = id ? loose!.getMotion(id) : null;
        if (!at || !moving) return null;
        const { position: p, rotation: q } = at;
        const { velocity: v, spin: w } = moving;
        return { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w], v: [v.x, v.y, v.z], w: [w.x, w.y, w.z] };
      });
    },
    destroy: dropBoxes,
  };
}

export type RoomLooseThings = ReturnType<typeof createRoomLooseThings>;
