import type { RoomThingRecord, RoomThingReport } from "./room-protocol";

/**
 * This page's book of a room race's loose things (protocol 7): for each
 * thing the room or a rival has spoken of, or this page has taken, its
 * count, whose it is, and where it rests or its owner's recent reports. It
 * is state, not a queue: a page paused or still loading loses nothing, and
 * it holds at most one entry a thing, with two seconds of reports.
 *
 * A thing is at rest and no one's, this page's own, or a rival's. This page
 * takes a thing its kart touches, one count up. A rival's report at a
 * higher count, or at the same count while this page thinks it its own,
 * makes it the rival's; a lower one is stale. The room's record always
 * wins. Rest comes only from an owner's report without motion, or from a
 * record, never from a state that leaves a thing out (room-things.ts).
 * Times named `t` are race microseconds.
 */

type Triple = [number, number, number];
type Quad = [number, number, number, number];

/** Where a thing stands, and its motion if it moves. */
type PageThingPose = { p: Triple; q: Quad; v?: Triple; w?: Triple };
type Sample = PageThingPose & { t: number };

type PageThingRole = "rest" | "mine" | "theirs";

export type PageThing = {
  role: PageThingRole;
  n: number;
  /** A rival's thing: its owner. */
  by: string | null;
  /** Changes with each change the page must apply, so it applies each once. */
  change: number;
  /**
   * Where to put it as the change is applied: at rest, there (null: where
   * it was authored); this page's, there moving as given (null: where it
   * is, as taken). A rival's is placed from its samples.
   */
  pose: PageThingPose | null;
};

type Entry = PageThing & {
  samples: Sample[];
  /** This page's own, come to rest here: listed once more, without motion. */
  rested: boolean;
};

/** A rival's thing carries on at its velocity this long past its newest report... */
const PAGE_THING_CARRY_US = 100_000;
/** ...and its reports older than this behind the newest are dropped. */
const PAGE_THING_KEEP_US = 2_000_000;

/** What `sample` gives for a rival's thing at a race time. */
export type PageThingMotion = {
  p: Triple;
  q: Quad;
  v: Triple;
  w: Triple;
};

export class PageThings {
  private readonly entries = new Map<number, Entry>();
  /** The numbers of this page's things and rivals', so a step walks only those. */
  readonly mine = new Set<number>();
  readonly theirs = new Set<number>();
  private changes = 0;

  /** `you`: this page's player, once the room has said. */
  constructor(private readonly you: () => string | null) {}

  /** Changes with any change to apply, so a page at rest checks nothing. */
  get version() {
    return this.changes;
  }

  /** A thing's entry; none means it stands where the course placed it. */
  get(i: number): PageThing | undefined {
    return this.entries.get(i);
  }

  /** Every thing with an entry, by number. */
  all(): ReadonlyMap<number, PageThing> {
    return this.entries;
  }

  /** Starts afresh, for a new race. */
  clear() {
    this.entries.clear();
    this.mine.clear();
    this.theirs.clear();
    this.changes += 1;
  }

  /** A rival's relayed state, at race time `t`, with the things it listed. */
  relayed(from: string, t: number, things: readonly RoomThingReport[]) {
    if (from === this.you()) return;
    for (const { i, n, p, q, v, w } of things) {
      const sample: Sample = v && w ? { t, p, q, v, w } : { t, p, q };
      const entry = this.entries.get(i);
      const count = entry?.n ?? 0;
      if (entry && n === count && entry.by === from) {
        const newest = entry.samples.at(-1);
        if (newest && t <= newest.t) continue;
        entry.samples.push(sample);
        while (entry.samples[0]!.t < t - PAGE_THING_KEEP_US) {
          entry.samples.shift();
        }
        continue;
      }
      // Above this page's count, or level with a take of its own that the
      // room heard second: the rival's. Anything else is stale.
      if (n > count || (n === count && entry?.by === this.you())) {
        this.set(i, { n, by: from, pose: null }, [sample]);
      }
    }
  }

  /**
   * The room's records, which replace what this page has whatever the
   * counts; with `whole`, every thing not listed stands where it was
   * authored.
   */
  records(things: readonly RoomThingRecord[], whole = false) {
    const listed = new Set<number>();
    for (const { i, n, by, t, p, q, v, w } of things) {
      listed.add(i);
      if (by === null) {
        this.set(i, { n, by: null, pose: n === 0 ? null : { p, q } });
      } else if (by === this.you()) {
        this.set(i, { n, by, pose: v && w ? { p, q, v, w } : { p, q } });
      } else {
        this.set(i, { n, by, pose: null }, [
          v && w ? { t, p, q, v, w } : { t, p, q },
        ]);
      }
    }
    if (!whole) return;
    for (const i of [...this.entries.keys()]) {
      if (!listed.has(i)) this.set(i, { n: 0, by: null, pose: null });
    }
  }

  /** This page's kart, or a thing of its own, touched a thing: it is this page's now. */
  take(i: number) {
    const you = this.you();
    const entry = this.entries.get(i);
    if (!you || entry?.by === you) return;
    this.set(i, { n: (entry?.n ?? 0) + 1, by: you, pose: null });
  }

  /** A thing of this page's came to rest at a pose (or left the world there). */
  rest(i: number, p: Triple, q: Quad) {
    const entry = this.entries.get(i);
    if (!entry || entry.by !== this.you()) return;
    this.set(i, { n: entry.n, by: null, pose: { p, q } });
    this.entries.get(i)!.rested = true;
  }

  /**
   * The things to list on this page's next live state: each of its own as
   * `motion` reads it, and each come to rest since the last, once. Rounded
   * as the room rounds them; undefined with none.
   */
  report(
    motion: (i: number) => { p: Triple; q: Quad; v: Triple; w: Triple } | null,
  ): RoomThingReport[] | undefined {
    if (this.mine.size === 0 && !this.anyRested()) return undefined;
    const list: RoomThingReport[] = [];
    for (const [i, entry] of this.entries) {
      if (entry.rested) {
        entry.rested = false;
        const { p, q } = entry.pose!;
        list.push({ i, n: entry.n, p: p.map(meters) as Triple, q: q.map(turn) as Quad });
        continue;
      }
      if (!this.mine.has(i)) continue;
      const now = motion(i);
      if (!now) continue;
      list.push({
        i,
        n: entry.n,
        p: now.p.map(meters) as Triple,
        q: now.q.map(turn) as Quad,
        v: now.v.map(speed) as Triple,
        w: now.w.map(speed) as Triple,
      });
    }
    return list.length > 0 ? list : undefined;
  }

  /**
   * Writes a rival's thing's pose and motion at race time `atUs` into
   * `out` (null `atUs`: its owner isn't drawn, so at its newest report).
   * Before its first report it holds where it is ("hold"); between reports
   * it is interpolated, past the newest it carries on at its velocity for a
   * tenth of a second, then holds there. Once the time reaches its owner's
   * report of it at rest, it is at rest there, no one's ("rest").
   */
  sample(i: number, atUs: number | null, out: PageThingMotion): "hold" | "move" | "rest" {
    const entry = this.entries.get(i);
    if (!entry || entry.by === null || entry.by === this.you()) return "hold";
    const { samples } = entry;
    const newest = samples.at(-1);
    if (!newest) return "hold";
    const time = atUs ?? newest.t;
    if (time < samples[0]!.t) return "hold";
    let at = samples.length - 1;
    while (samples[at]!.t > time) at -= 1;
    const a = samples[at]!;
    if (!a.v || !a.w) {
      this.set(i, { n: entry.n, by: null, pose: { p: a.p, q: a.q } });
      return "rest";
    }
    const b = samples[at + 1];
    if (b) {
      const share = (time - a.t) / (b.t - a.t);
      for (let axis = 0; axis < 3; axis += 1) {
        out.p[axis] = a.p[axis]! + (b.p[axis]! - a.p[axis]!) * share;
        out.v[axis] = a.v[axis]! + ((b.v ?? a.v)[axis]! - a.v[axis]!) * share;
        out.w[axis] = a.w[axis]! + ((b.w ?? a.w)[axis]! - a.w[axis]!) * share;
      }
      slerp(a.q, b.q, share, out.q);
      return "move";
    }
    const ahead = Math.min(time - a.t, PAGE_THING_CARRY_US) / 1e6;
    const holding = time - a.t >= PAGE_THING_CARRY_US;
    for (let axis = 0; axis < 3; axis += 1) {
      out.p[axis] = a.p[axis]! + a.v[axis]! * ahead;
      out.v[axis] = holding ? 0 : a.v[axis]!;
      out.w[axis] = holding ? 0 : a.w[axis]!;
    }
    spun(a.q, a.w, ahead, out.q);
    return "move";
  }

  private anyRested() {
    for (const entry of this.entries.values()) if (entry.rested) return true;
    return false;
  }

  private set(
    i: number,
    { n, by, pose }: Pick<PageThing, "n" | "by" | "pose">,
    samples: Sample[] = [],
  ) {
    const you = this.you();
    this.changes += 1;
    this.entries.set(i, {
      role: by === null ? "rest" : by === you ? "mine" : "theirs",
      n,
      by,
      change: this.changes,
      pose,
      samples,
      rested: false,
    });
    if (by !== null && by === you) this.mine.add(i);
    else this.mine.delete(i);
    if (by !== null && by !== you) this.theirs.add(i);
    else this.theirs.delete(i);
  }
}

const places = (digits: number) => (value: number) =>
  Math.round(value * 10 ** digits) / 10 ** digits;
const meters = places(3);
const turn = places(4);
/** Held within the wire's range, as a kart's state is. */
const speed = (value: number) => places(2)(Math.min(99, Math.max(-99, value)));

/** Between two turns `[x, y, z, w]`, by `share`, along the shorter arc. */
function slerp(a: Quad, b: Quad, share: number, out: Quad) {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  let from = 1 - share;
  let to = share * sign;
  if (dot < 0.9995) {
    const angle = Math.acos(Math.min(1, dot));
    const sine = Math.sin(angle);
    from = Math.sin((1 - share) * angle) / sine;
    to = (Math.sin(share * angle) / sine) * sign;
  }
  for (let axis = 0; axis < 4; axis += 1) {
    out[axis] = a[axis]! * from + b[axis]! * to;
  }
  const length = Math.hypot(out[0], out[1], out[2], out[3]);
  for (let axis = 0; axis < 4; axis += 1) out[axis]! /= length;
}

/** A turn `[x, y, z, w]` carried on at spin `w` (rad/s, world axes) for `seconds`. */
function spun(q: Quad, [wx, wy, wz]: Triple, seconds: number, out: Quad) {
  const rate = Math.hypot(wx, wy, wz);
  const angle = rate * seconds;
  if (angle < 1e-9) {
    out[0] = q[0];
    out[1] = q[1];
    out[2] = q[2];
    out[3] = q[3];
    return;
  }
  const s = Math.sin(angle / 2) / rate;
  const dx = wx * s;
  const dy = wy * s;
  const dz = wz * s;
  const dw = Math.cos(angle / 2);
  // d·q: the spin's turn, then the thing's.
  out[0] = dw * q[0] + dx * q[3] + dy * q[2] - dz * q[1];
  out[1] = dw * q[1] - dx * q[2] + dy * q[3] + dz * q[0];
  out[2] = dw * q[2] + dx * q[1] - dy * q[0] + dz * q[3];
  out[3] = dw * q[3] - dx * q[0] - dy * q[1] - dz * q[2];
}
