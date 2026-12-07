"use client";

import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useState,
  useSyncExternalStore,
} from "react";

import {
  readSoundOn,
  readVolume,
  writeSoundOn,
  writeVolume,
} from "@/game/audio/race-audio";
import {
  readFirstPersonView,
  writeFirstPersonView,
} from "@/game/camera/first-person-setting";
import {
  type GhostSetting as GhostSettingValue,
  readGhostSetting,
  subscribeGhostSetting,
  writeGhostSetting,
} from "@/game/ghost/device-ghost";

type StoredSwitchProps = {
  on: boolean;
  onChange: (on: boolean) => void;
};

/** The player's Sound effects switch, saved on this device as it changes. */
export function SoundToggle({
  icon,
  on,
  onChange,
}: StoredSwitchProps & { icon?: ReactNode }) {
  return (
    <SettingSwitch
      icon={icon}
      label="Sound effects"
      on={on}
      onToggle={() => {
        writeSoundOn(!on);
        onChange(!on);
      }}
    />
  );
}

// The Ghost setting's choices, in order. A choice is a radio, so a screen
// reader hears one setting; each is also a button a controller reaches as a
// menu item and confirms.
const GHOST_SETTING_CHOICES: ReadonlyArray<{
  label: string;
  value: GhostSettingValue;
}> = [
  { label: "Course best", value: "course_best" },
  { label: "Your best", value: "own_best" },
  { label: "Off", value: "off" },
];

const GHOST_CHOICE =
  "grid min-h-11 min-w-0 place-items-center border px-1 py-1.5 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-titan-hazard motion-reduce:transition-none";

/**
 * A choice in the Ghost setting: the saved setting, or, in a race from a
 * ghost link or a leaderboard row, that racer's ghost ("racer").
 */
export type GhostSettingChoice = GhostSettingValue | "racer";

/**
 * The player's Ghost setting for every course, saved on this device as it
 * changes. `note` says when a choice takes effect later. A race from a
 * ghost link or a leaderboard row offers that racer first (`racer`, their
 * username); choosing them saves nothing.
 */
export function GhostSetting({
  note = null,
  onChange,
  racer = null,
  setting,
}: {
  note?: string | null;
  onChange?: (setting: GhostSettingChoice) => void;
  racer?: string | null;
  setting: GhostSettingChoice;
}) {
  const labelId = useId();
  const choose = (next: GhostSettingChoice) => {
    // The choice already saved still reaches a race, where it may replace
    // the racer's ghost or a change waiting for the next restart.
    if (next !== "racer" && next !== setting) writeGhostSetting(next);
    onChange?.(next);
  };
  // Arrows move the choice along, as in any radio group.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const radios = Array.from(
      event.currentTarget
        .closest('[role="radiogroup"]')
        ?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [],
    );
    const index = radios.indexOf(event.currentTarget);
    const next = radios[(index + step + radios.length) % radios.length];
    next?.focus();
    // A click, so it sounds as a pointer's does.
    next?.click();
  };
  const ghostChoiceButton = (label: string, value: GhostSettingChoice) => {
    const checked = value === setting;
    return (
      <button
        aria-checked={checked}
        className={`${GHOST_CHOICE} ${
          checked
            ? "border-titan-hazard bg-titan-hazard/10 text-titan-hazard"
            : "border-titan-ice/24 text-titan-ice/80 hover:border-titan-hazard hover:text-titan-hazard"
        }`}
        data-ui-sound="toggle"
        key={value}
        role="radio"
        // One stop for Tab, on the choice; arrows move within.
        tabIndex={checked ? 0 : -1}
        type="button"
        onClick={() => choose(value)}
        onKeyDown={onKeyDown}
      >
        {/* On a span: the global `button { font: inherit }` would
            override these on the button itself. */}
        <span
          className={`max-w-full text-center font-mono text-[0.68rem] font-bold leading-4 tracking-[0.1em] ${
            // A username keeps its own case.
            value === "racer" ? "truncate" : "uppercase"
          }`}
        >
          {label}
        </span>
      </button>
    );
  };
  return (
    <div
      aria-labelledby={labelId}
      className="grid w-full gap-2 border border-titan-ice/20 bg-titan-black/60 px-4 py-3 text-titan-ice/85"
      role="radiogroup"
    >
      <span
        className="text-left font-mono text-xs font-bold uppercase tracking-[0.14em]"
        id={labelId}
      >
        Ghost
      </span>
      {/* The racer's own row: a username may be long, and four across
          would not fit a phone. */}
      {racer !== null ? ghostChoiceButton(`@${racer}`, "racer") : null}
      <span className="grid grid-cols-3 gap-2">
        {GHOST_SETTING_CHOICES.map(({ label, value }) =>
          ghostChoiceButton(label, value),
        )}
      </span>
      <p
        aria-live="polite"
        className={
          note ? "text-left text-xs leading-5 text-titan-ice/70" : "sr-only"
        }
      >
        {note}
      </p>
    </div>
  );
}

/** The Ghost setting outside a race, kept in step with any other copy. */
export function StoredGhostSetting() {
  const setting = useSyncExternalStore(
    subscribeGhostSetting,
    readGhostSetting,
    () => "course_best" as const,
  );
  return <GhostSetting setting={setting} />;
}

/** The player's First-person view switch, saved on this device as it changes. */
export function FirstPersonToggle({ on, onChange }: StoredSwitchProps) {
  return (
    <SettingSwitch
      label="First-person view"
      on={on}
      onToggle={() => {
        writeFirstPersonView(!on);
        onChange(!on);
      }}
    />
  );
}

/** The First-person view switch outside a race, as StoredSoundToggle. */
export function StoredFirstPersonToggle() {
  const [on, setOn] = useState(readFirstPersonView);
  return <FirstPersonToggle on={on} onChange={setOn} />;
}

function SettingSwitch({
  icon,
  label,
  on,
  onToggle,
}: {
  icon?: ReactNode;
  label: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      aria-checked={on}
      className="flex min-h-[3.25rem] w-full items-center justify-between gap-4 border border-titan-ice/20 bg-titan-black/60 px-4 py-3 text-titan-ice/85 transition hover:border-titan-hazard hover:text-titan-ice focus-visible:border-titan-hazard focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-titan-hazard motion-reduce:transition-none"
      role="switch"
      type="button"
      onClick={onToggle}
    >
      {/* The global `button { font: inherit }` would override these on the
          button itself. */}
      <span className="flex items-center gap-3 whitespace-nowrap text-left font-mono text-xs font-bold uppercase tracking-[0.14em]">
        {icon}
        {label}
      </span>
      <span
        aria-hidden="true"
        className={`relative h-5 w-10 shrink-0 border transition-colors motion-reduce:transition-none ${
          on
            ? "border-titan-hazard bg-titan-hazard/25"
            : "border-titan-ice/30 bg-titan-black"
        }`}
      >
        <span
          className={`absolute top-[3px] size-3 transition-[left,background-color] motion-reduce:transition-none ${
            on ? "left-[23px] bg-titan-hazard" : "left-[3px] bg-titan-ice/45"
          }`}
        />
      </span>
    </button>
  );
}

/**
 * The switch outside a race, such as in the home menu. It mounts only after
 * a click opens its menu, so reading storage at once is safe.
 */
export function StoredSoundToggle({ icon }: { icon?: ReactNode }) {
  const [on, setOn] = useState(readSoundOn);
  return <SoundToggle icon={icon} on={on} onChange={setOn} />;
}

const VOLUME_BUTTON =
  "grid size-9 place-items-center border border-titan-ice/24 font-mono text-base font-bold text-titan-ice/85 transition hover:border-titan-hazard hover:text-titan-hazard focus-visible:border-titan-hazard focus-visible:text-titan-hazard focus-visible:outline-none";

/**
 * The player's volume for race and menu sound, in tenths, saved on this
 * device. Buttons rather than a slider, so a controller adjusts it in every
 * menu. Each step plays a tick at the new level; a step past either end
 * says it is unavailable.
 */
export function VolumeControl() {
  const labelId = useId();
  // Mounts only inside a menu opened in the browser, so storage is there.
  const [level, setLevel] = useState(readVolume);
  const percent = Math.round(level * 100);
  const change = (tenths: number) => {
    const next = Math.min(1, Math.max(0, Math.round(level * 10 + tenths) / 10));
    setLevel(next);
    writeVolume(next);
  };
  return (
    <div
      aria-labelledby={labelId}
      className="flex min-h-[3.25rem] w-full items-center justify-between gap-4 border border-titan-ice/20 bg-titan-black/60 px-4 py-2 text-titan-ice/85"
      role="group"
    >
      <span
        className="font-mono text-xs font-bold uppercase tracking-[0.14em]"
        id={labelId}
      >
        Volume
      </span>
      <span className="flex items-center gap-2">
        <button
          aria-disabled={percent === 0 ? "true" : undefined}
          aria-label="Lower volume"
          className={VOLUME_BUTTON}
          data-ui-sound="toggle"
          type="button"
          onClick={() => change(-1)}
        >
          −
        </button>
        <output
          aria-live="polite"
          className="w-12 text-center font-mono text-xs font-bold tabular-nums"
        >
          {percent}%
        </output>
        <button
          aria-disabled={percent === 100 ? "true" : undefined}
          aria-label="Raise volume"
          className={VOLUME_BUTTON}
          data-ui-sound="toggle"
          type="button"
          onClick={() => change(1)}
        >
          +
        </button>
      </span>
    </div>
  );
}
