import type { OpponentStats } from "@/game/room/room-race";
import type { FrameBudgetSummary } from "@/game/runtime/frame-budget";
import { ARRIVED_SECONDS, type RoadReadoutFigures } from "@/game/runtime/road-readout";

export type FrameBudgetReport = {
  backBuffer: { height: number; width: number };
  /** Race mount to first rendered frame. */
  firstFrameMs: number | null;
  recording: boolean;
  /** Once a solo race's kart has taken a back road, that drive's own record. */
  road?: RoadReadoutFigures | null;
  /**
   * The first frame's parts: waiting for physics and the surface scans,
   * then building the scene; the rest is its first render.
   */
  startup: { buildMs: number; waitMs: number };
  summary: FrameBudgetSummary | null;
  /** In a room, how opponents drew: how often past their newest state. */
  opponents?: OpponentStats;
  /** In a room, this kart's contacts with them, and their slowest step. */
  contacts?: { touchingSteps: number; fills: number; maxStepMs: number };
};

/** Loading-screen milestones, each from the tap that started the race. */
export type CourseLoadTimings = {
  /** The exterior's first frame on screen. */
  coverFirstFrameMs: number | null;
  /** The race scene built behind the loading screen. */
  raceReadyMs: number | null;
  /** The loading screen lifting and the countdown starting. */
  revealedMs: number | null;
};

const milliseconds = (value: number | null) =>
  value === null ? "—" : `${Math.round(value)} ms`;

const pair = (a: number, b: number) => `${a.toFixed(1)} / ${b.toFixed(1)}`;
const meters = (along: number | null) => (along === null ? "" : `@${Math.round(along)}m`);
const megabytes = (bytes: number) => Math.round(bytes / 1_048_576);

/** A crossing's rows, in the order the drive goes. */
function getRoadRows({ arrived, crossing, heap, longFrames, pipe, ready, road, stepMaxMs }: RoadReadoutFigures) {
  const rows: Array<[string, string]> = [
    [`Crossing ${crossing}`, `${road.frames} frames`],
    ["Road p50/p95", pair(road.medianMs, road.p95Ms)],
    ["· Worst, >50 ms", `${Math.round(road.worstMs)} ms, ${road.over50}`],
    ["Long frames", longFrames.map(({ along, ms }) => `${Math.round(ms)}${meters(along)}`).join(" ") || "—"],
    ["Build step max", `${stepMaxMs.toFixed(1)} ms`],
    [
      "Ready after",
      !ready
        ? "—"
        : ready.seconds === 0
          ? "At once"
          : `${ready.seconds.toFixed(1)} s ${ready.heldSeconds > 0 ? `at the mouth, held ${ready.heldSeconds.toFixed(1)} s` : meters(ready.along)}`,
    ],
  ];
  rows.push(
    ["Pipe", pipe && pipe.seconds > 0 ? `${pipe.seconds.toFixed(1)} s, ${pipe.sections} sections` : pipe ? "Recording" : "—"],
  );
  if (pipe && pipe.seconds > 0) {
    rows.push(
      ["· Worst, >50 ms", `${Math.round(pipe.worstMs)} ms, ${pipe.over50}`],
      ["· Held to", pipe.heldTo === null ? "Not held" : `${pipe.heldTo.toFixed(1)} m/s`],
    );
  }
  if (!arrived || arrived.seconds === 0) rows.push(["Arrived", arrived ? "Recording" : "—"]);
  else {
    rows.push(
      ["Arrived p50/p95", pair(arrived.medianMs, arrived.p95Ms)],
      ["· Worst, >50 ms", `${Math.round(arrived.worstMs)} ms, ${arrived.over50}`],
      ["· CPU p50/p95", pair(arrived.workMs.median, arrived.workMs.p95)],
      ["· Draws p50/max", `${arrived.drawCalls.median} / ${arrived.drawCalls.maximum}`],
    );
    if (arrived.seconds < ARRIVED_SECONDS) rows.push(["· Covers only", `${arrived.seconds.toFixed(1)} s`]);
  }
  rows.push(["Memory", heap ? `${megabytes(heap.start)} > ${megabytes(heap.now)} MB` : "n/a"]);
  return rows;
}

/** Local `?perf=1` readout for the phone performance budget. */
export function FrameBudgetOverlay({
  loadTimings,
  report,
}: {
  loadTimings?: CourseLoadTimings;
  report: FrameBudgetReport;
}) {
  const {
    backBuffer,
    contacts,
    firstFrameMs,
    opponents,
    recording,
    road,
    startup,
    summary,
  } = report;
  let rows: Array<[string, string]> = [
    ["Buffer", `${backBuffer.width}×${backBuffer.height}`],
    ["First frame", milliseconds(firstFrameMs)],
    ["· Wait", milliseconds(startup.waitMs)],
    ["· Build", milliseconds(startup.buildMs)],
    [
      "· Render",
      milliseconds(
        firstFrameMs === null ? null : firstFrameMs - startup.waitMs - startup.buildMs,
      ),
    ],
  ];
  if (loadTimings) {
    rows.push(
      ["Cover frame", milliseconds(loadTimings.coverFirstFrameMs)],
      ["Race ready", milliseconds(loadTimings.raceReadyMs)],
      ["Revealed", milliseconds(loadTimings.revealedMs)],
    );
  }
  if (road) {
    rows = getRoadRows(road);
    if (summary) rows.push(["Race p50/p95", pair(summary.frameIntervalMs.median, summary.frameIntervalMs.p95)]);
  } else if (recording || !summary) {
    rows.push(["Status", recording ? "Recording" : "Waiting for race"]);
  } else {
    rows.push(
      ["Frames", String(summary.frames)],
      [
        "Frame p50/p95",
        `${summary.frameIntervalMs.median.toFixed(1)} / ${summary.frameIntervalMs.p95.toFixed(1)}`,
      ],
      [
        "CPU p50/p95",
        `${summary.workMs.median.toFixed(1)} / ${summary.workMs.p95.toFixed(1)}`,
      ],
      ["Hitches", String(summary.hitches)],
      [
        "Draws p50/max",
        `${summary.drawCalls.median} / ${summary.drawCalls.maximum}`,
      ],
      [
        "Fwd/shd max",
        `${summary.forwardDrawCalls.maximum} / ${summary.shadowDrawCalls.maximum}`,
      ],
      ["Shadow maps p50", String(summary.shadowMapUpdates.median)],
    );
    if (opponents) {
      rows.push(
        ["Opp starved", `${opponents.starvedFrames} / ${opponents.frames}`],
        ["Opp delay", milliseconds(opponents.delayMs)],
      );
    }
    if (contacts) {
      rows.push(
        ["Touch steps", `${contacts.touchingSteps} · ${contacts.fills} filled`],
        ["Touch max", `${contacts.maxStepMs.toFixed(2)} ms`],
      );
    }
  }
  return (
    <dl
      className="pointer-events-none absolute left-3 top-28 z-40 grid grid-cols-[auto_auto] gap-x-3 border border-titan-ice/25 bg-black/80 px-3 py-2 font-mono text-[0.6rem] uppercase tracking-[0.08em] text-titan-ice"
      data-testid="frame-budget"
    >
      {rows.map(([label, value], row) => (
        <div className="contents" key={row}>
          <dt className="text-titan-ice/60">{label}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
