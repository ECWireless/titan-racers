import * as pc from "playcanvas";

import { add, cross, scaled, type Vector3, WARM_WHITE } from "../enclosure/island-three";
import type { BackRoadGeometry } from "./course-back-road";
import { RIVER_ROAD_BRIDGE } from "./course-river-road-plan";

/**
 * The river road's path lamps, in meters: each a painted iron lantern on a
 * post (the path-lamp model, PR 8.9.2), drawn near the kart, over the plain
 * one this file draws, which keeps inside it and stands for it from afar:
 * a dark post `post` square, `height` to its cap's top, solid as the
 * model's own post (`solid` square), `apart` from the path's middle on the
 * side away from the river, its lantern's glass glowing under a cap; the
 * bridge's a low lamp (path-lamp-low) `low` tall on its rail. One stands at the wall's `corner`, the one thing of the road
 * a kart sees from the storm drain's mouth. The glass is this file's
 * always, where the models leave it open, its middle at the models' own
 * (2.25 m, and 0.40 m on the rail).
 *
 * Each lamp is a warm one of `candela`, reaching `range`: ten times a real
 * path lamp, since the habitat's dusk is far brighter than a real night and
 * a real lamp's pool would not show in it; so its pool, about 6 m across,
 * reads from 30 m. Only `lights` of them light the scene for real, those
 * nearest the kart, each fading in or out over `fade` seconds as it moves
 * from lamp to lamp; every other lamp's pool is painted on the road's
 * ground, as the real light would light it.
 *
 * A lantern is drawn warm (`kelvin`), not as bright as it is: its
 * brightest channel `shown` on screen at the eyes' full gain, where its
 * true brightness would clip it to white. The bridge's low one on its rail
 * has a smaller lantern (`lowHead`) on a thin stem (`lowPost`), dimmer by
 * `lowGlow`, and a fifth of a lamp's light (`lowLight`): so near the deck,
 * its pool is no brighter.
 */
export const RIVER_ROAD_LAMP = {
  apart: 2.2,
  candela: 2600,
  cap: { height: 0.015, width: 0.19 },
  corner: [146, -69.6] as const,
  fade: 0.6,
  head: { height: 0.15, width: 0.148 },
  kelvin: 2700,
  lights: 4,
  low: 0.437,
  lowCap: { height: 0.002, width: 0.1 },
  lowGlow: 0.6,
  lowHead: { height: 0.07, width: 0.068 },
  lowLight: 0.2,
  lowPost: 0.034,
  post: { height: 2.34, width: 0.08 },
  range: 11,
  shown: 1.25,
  solid: 0.09,
} as const;

/** A lantern's glow at `kelvin` (2,700 K), linear, its brightest channel 1. */
const LANTERN_WARM = [1, 0.4, 0.095] as const;

/** How many lamps the road's ground can paint the pools of (its shader's array). */
export const RIVER_ROAD_LAMP_MOST = 48;

/** The stations the lamps are set out from (getRiverRoad's). */
type Stations = { board: number; bridge: number; end: number; gateway: number; landing: number; last: number; turn: number };

/**
 * Where the lamps stand: at the places people need one (just inside the
 * gateway, each end of the bridge, the boardwalk's and the landing's, the
 * last bend), and between them about 28 m apart, one on the bridge's rail
 * at its middle, and one at the road's end; each `apart` from the path's
 * middle, left of it (t > 0) on the meadow and right of it beside the
 * river, the bridge's on the middle of its top rail. And the corner's, at
 * its plan point.
 */
export function getRiverRoadLampPlaces(S: Stations): Array<{ at?: readonly [number, number]; s: number; t: number }> {
  const keys = [S.gateway - 1.5, S.bridge - 2, S.turn + 3, S.board - 2, S.landing + 2, S.last - 32];
  const stops = [...keys, S.end - 4];
  const along: number[] = [];
  for (let k = 0; k < stops.length - 1; k++) {
    const [a, c] = [stops[k]!, stops[k + 1]!];
    const n = k === 1 ? 2 : Math.max(1, Math.round((c - a) / 28));
    for (let i = 0; i < n; i++) along.push(a + ((c - a) * i) / n);
  }
  along.push(S.end - 4);
  return [
    { at: RIVER_ROAD_LAMP.corner, s: Number.NaN, t: Number.NaN },
    ...along.map((s) => {
      const onBridge = s > S.bridge && s < S.turn;
      const t = onBridge ? -(RIVER_ROAD_BRIDGE.width / 2 + 0.031) : s < S.bridge - 1 ? RIVER_ROAD_LAMP.apart : -RIVER_ROAD_LAMP.apart;
      return { s, t };
    }),
  ];
}

/** A lamp as the scene draws and lights it: its foot, its up, and its lantern's middle. */
export type RiverRoadLamp = { foot: Vector3; head: Vector3; low: boolean; s: number; t: number; up: Vector3; headHeight: number };

/** The lamps' drawing, one mesh: posts and caps dark, lanterns glowing (their colors' fourth). */
export function buildRiverRoadLampGeometry(lamps: readonly RiverRoadLamp[]): BackRoadGeometry {
  const out: BackRoadGeometry = { colors: [], indices: [], normals: [], positions: [], uvs: [], uvs1: [] };
  const L = RIVER_ROAD_LAMP;
  const DARK = [0.018, 0.017, 0.016] as const;
  const GLASS = [0.85, 0.8, 0.68] as const;
  for (const lamp of lamps) {
    const up = lamp.up;
    // Any level direction will do for a square post.
    const side = Math.abs(up.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const right = unit(cross(side, up));
    const forward = cross(right, up);
    const tall = lamp.low ? L.low : L.post.height;
    const [head, cap] = lamp.low ? [L.lowHead, L.lowCap] : [L.head, L.cap];
    const headLow = tall - cap.height - head.height;
    // `skip`: faces no one sees (0 its top, 1 its bottom).
    const box = (from: number, to: number, width: number, color: readonly [number, number, number], glow: number, skip: readonly number[] = []) => {
      const [hw, hh] = [width / 2, (to - from) / 2];
      const middle = add(lamp.foot, up, (from + to) / 2);
      // Each face: its normal, its two edges' directions, how far out it lies, and its half-sizes along them.
      const faces: Array<[Vector3, Vector3, Vector3, number, number, number]> = [
        [up, right, forward, hh, hw, hw],
        [scaled(up, -1), right, forward, hh, hw, hw],
        [right, up, forward, hw, hh, hw],
        [scaled(right, -1), up, forward, hw, hh, hw],
        [forward, right, up, hw, hw, hh],
        [scaled(forward, -1), right, up, hw, hw, hh],
      ];
      for (const [face, [normal, a, b, away, ea, eb]] of faces.entries()) {
        if (skip.includes(face)) continue;
        const center = add(middle, normal, away);
        const first = out.positions.length / 3;
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const p = add(add(center, a, i * ea), b, j * eb);
          out.positions.push(p.x, p.y, p.z);
          out.normals.push(normal.x, normal.y, normal.z);
          out.colors.push(color[0], color[1], color[2], glow);
          out.uvs.push(0, 0);
          out.uvs1.push(0, 0);
        }
        // Wound to face out along `normal`.
        const n = cross(a, b);
        const outward = n.x * normal.x + n.y * normal.y + n.z * normal.z > 0;
        out.indices.push(...(outward ? [first, first + 1, first + 2, first, first + 2, first + 3] : [first, first + 2, first + 1, first, first + 3, first + 2]));
      }
    };
    // The post's ends are in the ground and the lantern, and the lantern's top under its cap.
    box(lamp.low ? -0.02 : -0.15, headLow, lamp.low ? L.lowPost : L.post.width, DARK, 0, [0, 1]);
    box(headLow, headLow + head.height, head.width, GLASS, lamp.low ? L.lowGlow : 1, [0]);
    box(headLow + head.height, tall, cap.width, DARK, 0);
  }
  return out;
}

/** A lamp's lantern, from its foot: the middle of its glowing part. */
export function riverRoadLampHead(low: boolean) {
  const L = RIVER_ROAD_LAMP;
  return low ? L.low - L.lowCap.height - L.lowHead.height / 2 : L.post.height - L.cap.height - L.head.height / 2;
}

/**
 * The lamps' finish: their vertex colors, the lanterns glowing warm
 * (riverRoadLanternGlow), scaled by how far the habitat's lamps are on.
 */
export function createRiverRoadLampMaterial(on: number, exposure: number) {
  const material = new pc.StandardMaterial();
  material.name = "river-road-lamps";
  material.diffuse = new pc.Color(1, 1, 1);
  material.diffuseVertexColor = true;
  material.diffuseVertexColorChannel = "rgb";
  material.useMetalness = false;
  material.specular = new pc.Color(0.04, 0.04, 0.04);
  material.gloss = 0.35;
  material.emissive = new pc.Color(...LANTERN_WARM).gamma();
  material.emissiveVertexColor = true;
  material.emissiveVertexColorChannel = "a";
  material.emissiveIntensity = riverRoadLanternGlow(on, exposure);
  material.update();
  return material;
}

/**
 * How bright a lantern glows, `on` how far the habitat's lamps are on (0
 * by day) and `exposure` the race's own before the eyes adjust: `shown` on
 * screen at the eyes' full gain (RIVER_ROAD_EYES), less nearer the park.
 */
export function riverRoadLanternGlow(on: number, exposure: number) {
  return (RIVER_ROAD_LAMP.shown * Math.min(1, Math.max(0, on))) / (exposure * RIVER_ROAD_EYES.gain);
}

/** One lamp's light, linear, as the engine's falloff takes it (16 / (d² + 1)), while the lamps are fully on. */
export function riverRoadLampLight(lux: number): [number, number, number] {
  return WARM_WHITE.map((channel) => (channel * RIVER_ROAD_LAMP.candela * lux) / 16) as [number, number, number];
}

/** A real light's hold on a lamp: which (−1 for none) and how far faded in. */
export type LampLightHold = { lamp: number; weight: number };

/**
 * Moves the real lights among the lamps (`held`, changed in place): those
 * on a lamp no longer among the `lights` nearest `kartAt` fade out, then
 * are free; a free one takes a near lamp no light holds, and fades in.
 * Returns each lamp's painted share: 1 less the light that holds it.
 */
export function chooseLampLights(
  lamps: readonly Vector3[],
  kartAt: Vector3,
  held: LampLightHold[],
  seconds: number,
  painted: Float32Array = new Float32Array(lamps.length),
) {
  const count = Math.min(held.length, lamps.length);
  // The nearest `count`, by a partial sort.
  const near: number[] = [];
  const far = (k: number) => (lamps[k]!.x - kartAt.x) ** 2 + (lamps[k]!.y - kartAt.y) ** 2 + (lamps[k]!.z - kartAt.z) ** 2;
  for (let k = 0; k < lamps.length; k++) {
    const d = far(k);
    let at = near.length;
    while (at > 0 && far(near[at - 1]!) > d) at -= 1;
    if (at < count) {
      near.splice(at, 0, k);
      if (near.length > count) near.pop();
    }
  }
  const step = seconds / RIVER_ROAD_LAMP.fade;
  for (const hold of held) {
    if (hold.lamp < 0) continue;
    if (near.includes(hold.lamp)) hold.weight = Math.min(1, hold.weight + step);
    else if ((hold.weight -= step) <= 0) Object.assign(hold, { lamp: -1, weight: 0 });
  }
  for (const lamp of near) {
    if (held.some((hold) => hold.lamp === lamp)) continue;
    const free = held.find((hold) => hold.lamp < 0);
    if (!free) break;
    Object.assign(free, { lamp, weight: Math.min(1, step) });
  }
  painted.fill(1);
  for (const { lamp, weight } of held) if (lamp >= 0) painted[lamp] = 1 - weight;
  return painted;
}

/**
 * The lamps' pools, painted on the road's ground where no real light is:
 * its emission chunk (course-river-road-materials.ts), the light each of
 * the two lamps nearest along the path would put on it, as the engine's
 * own falloff (16 / (d² + 1), windowed to the lamp's range) and the
 * ground's facing would light it, times its painted share. Its uniforms:
 * each lamp's place on the road (s, t), its lantern's height over the
 * floor, and its share; one lamp's light (rgb, 0 by day) and range.
 */
export const RIVER_ROAD_LAMP_POOLS_GLSL = /* glsl */ `
uniform vec4 uLamps[${RIVER_ROAD_LAMP_MOST}];
uniform vec4 uLampLight;
uniform float uLampCount;
void getEmission() {
  dEmission = vec3(0.0);
  int count = int(uLampCount);
  if (uLampLight.a <= 0.0 || count == 0) return;
  float s = vVertexColor.g;
  vec3 here = vec3(s, vVertexColor.b, vVertexColor.r);
  // The last lamp at or before s (or the first), by halves.
  int low = 0;
  int high = count - 1;
  for (int k = 0; k < 6; k++) {
    int middle = (low + high + 1) / 2;
    if (uLamps[middle].x <= s) low = middle; else high = middle - 1;
  }
  float light = 0.0;
  float reach = 1.0 / (uLampLight.a * uLampLight.a);
  for (int j = 0; j < 2; j++) {
    if (low + j >= count) break;
    vec4 lamp = uLamps[low + j];
    vec3 to = vec3(lamp.x, lamp.z, lamp.y) - here;
    float d2 = dot(to, to);
    float window = clamp(1.0 - d2 * d2 * reach * reach, 0.0, 1.0);
    light += lamp.w * 16.0 / (d2 + 1.0) * window * window * max(to.y, 0.0) * inversesqrt(d2 + 1e-4);
  }
  dEmission = dAlbedo * uLampLight.rgb * light;
}
`;

/**
 * The eyes' adjustment out on the river road at dusk, by place, not time:
 * the picture's exposure, 1× at the wall's corner (`from`, meters along the
 * road), eased up to `gain` times by `to`, beyond the trees, as eyes adjust
 * from the park's floodlit lawn to the dark meadow; and back on the way
 * home. Scaled by how far the habitat's lamps are on, so by day it is
 * nothing.
 */
export const RIVER_ROAD_EYES = { from: 95.8, gain: 1.6, to: 260 } as const;

/** The exposure's gain at road distance `s`, `lampsOn` the habitat's (RIVER_ROAD_EYES). */
export function riverRoadEyeGain(s: number, lampsOn: number, gain: number = RIVER_ROAD_EYES.gain) {
  const { from, to } = RIVER_ROAD_EYES;
  const u = Math.min(1, Math.max(0, (s - from) / (to - from)));
  return 1 + (gain - 1) * u * u * (3 - 2 * u) * Math.min(1, Math.max(0, lampsOn));
}

function unit(a: Vector3) {
  return scaled(a, 1 / Math.hypot(a.x, a.y, a.z));
}
