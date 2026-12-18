/**
 * Turns where the kart is into ambience levels. Pure, like the kart sound
 * mapping: it reads positions and never feeds anything back.
 */

/** Seconds for the ambience to cross a tunnel portal, to 1/e. */
const PORTAL_SECONDS = 0.35;

/**
 * Eases how far the listener is inside, 0 outdoors to 1 in the tunnel, so
 * crossing a portal crossfades rather than cuts.
 */
export function approachIndoors(
  previous: number,
  indoors: boolean,
  deltaSeconds: number,
) {
  const target = indoors ? 1 : 0;
  const settle = Math.exp(-Math.max(deltaSeconds, 0) / PORTAL_SECONDS);
  const next = target + (Math.min(Math.max(previous, 0), 1) - target) * settle;
  // Land on the target, so the levels stop being rewritten every frame.
  return Math.abs(next - target) < 1e-3 ? target : next;
}

/** How a course's indoors sounds: a tunnel's, or a house's rooms'. */
export type AmbienceInterior = "room" | "tunnel";

/**
 * The ambience's gains, `indoors` 0 outdoors to 1 inside. In a tunnel the
 * habitat's bed gives way to the tunnel's closer hum, equal power (the two
 * beds are unrelated noise, so equal gains would dip about 3 dB halfway
 * through a portal), and the kart's echo comes in. Under a house's roof
 * there is no hum: the bed outside, heard through the walls and the open
 * window and doors, drops to half its gain, and the rooms give back only a
 * touch of echo, a quarter of the tunnel's.
 */
export function getAmbienceMix(indoors: number, interior: AmbienceInterior = "tunnel") {
  const inside = Math.min(Math.max(indoors, 0), 1);
  return interior === "room"
    ? { echo: inside * ROOM_ECHO, habitatBed: 1 - inside * (1 - ROOM_BED), tunnelTone: 0 }
    : { echo: inside * TUNNEL_ECHO, habitatBed: Math.sqrt(1 - inside), tunnelTone: Math.sqrt(inside) };
}
/** The kart's echo's level in a tunnel. */
const TUNNEL_ECHO = 0.22;
/** In a house's rooms: a quarter of the tunnel's. */
const ROOM_ECHO = TUNNEL_ECHO / 4;
/** The habitat's bed's gain under a house's roof: about half as loud. */
const ROOM_BED = 0.5;

/** Within this many metres of the water, the stream plays at full level. */
const STREAM_FULL_METRES = 3;
/** Beyond this, the stream is silent and stops playing. */
export const STREAM_SILENT_METRES = 30;

/**
 * How loud the stream is at a distance from its water: full up close, then
 * falling off as a real source does (level ∝ 1 / distance), faded linearly
 * to silence over the last 30% before `STREAM_SILENT_METRES`.
 */
export function getStreamLevel(distance: number) {
  if (!(distance < STREAM_SILENT_METRES)) return 0;
  const falloff = STREAM_FULL_METRES / Math.max(distance, STREAM_FULL_METRES);
  const edge = Math.min(
    1,
    (STREAM_SILENT_METRES - distance) / (STREAM_SILENT_METRES * 0.3),
  );
  return falloff * edge;
}
