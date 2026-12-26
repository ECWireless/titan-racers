import { BRIDGE, bridgeCableHeight } from "./enclosure-structures";
import { isCoursePrimitiveObject } from "../course/course-document";
import { type CourseSite, getValleyPlace } from "./course-sites";
import { FALLS_LAKE, hash, PARK } from "./habitat-land";
import { getEnclosureFrame, NEUTRAL_WHITE, WARM_WHITE } from "./island-three";
import { getSiteDocument } from "./village-from-afar";

/**
 * Lights seen across Island Three at dusk, drawn as points: the falls
 * bridge's cable necklace, deck lamps, and tower beacons, and a few floodlit
 * sports fields up the valley sides and across the cylinder, and the lamps
 * of the valley's other course: a village's streets', or a park's own
 * floodlights and street lamps. Each instance
 * is (axial, across, height above the ground, candela toward the viewer)
 * and (linear colour at unit luminance, valley index); the land's own
 * street lamps are drawn by the land shader instead. Fields stand on dry
 * land (checked by tests/island-three-enclosure.spec.ts).
 */

// Aviation red, linear at unit luminance.
const RED = [4.7, 0, 0] as const;

// Seen from afar: decorative cable lamps, road lamps on the deck, medium
// aviation beacons, and the spill of a sports floodlight toward the viewer.
const NECKLACE_CANDELA = 1_500;
const DECK_CANDELA = 2_000;
const BEACON_CANDELA = 2_000;
const FIELD_CANDELA = 50_000;
const LAMP_SPACING = 40;

/**
 * Floodlit fields: valley, axial, across, in metres; four masts on each.
 * They stand at least 1,000 m from every course site in their valley
 * (course-sites.ts), clear of its clearing and the land around it.
 */
export const FIELDS = [
  [1, 11_000, 1_250],
  [1, 14_300, -1_400],
  [1, 11_600, -1_650],
  [0, 11_000, 600],
  [0, 4_500, -900],
  [2, 8_000, 1_000],
] as const;
const FIELD = { across: 35, along: 55, height: 18 };

type Light = {
  across: number;
  axial: number;
  candela: number;
  colour: readonly [number, number, number];
  height: number;
  valley: number;
};

function bridgeLights(): Light[] {
  const valley = PARK.seed - 1;
  const lights: Light[] = [];
  const along = (from: number, to: number) => {
    const count = Math.round((to - from) / LAMP_SPACING);
    return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
  };
  [-1, 1].forEach((side) => {
    along(-BRIDGE.anchor[0], BRIDGE.anchor[0]).forEach((across) =>
      lights.push({
        across: FALLS_LAKE.across + across,
        axial: FALLS_LAKE.axial + side * (BRIDGE.halfWidth + 1),
        candela: NECKLACE_CANDELA,
        colour: WARM_WHITE,
        height: bridgeCableHeight(across),
        valley,
      }),
    );
    // Deck lamps stand along its edges, short of the anchorages.
    const deckEnd = BRIDGE.anchor[0] - LAMP_SPACING;
    along(-deckEnd, deckEnd).forEach((across) =>
      lights.push({
        across: FALLS_LAKE.across + across,
        axial: FALLS_LAKE.axial + side * (BRIDGE.halfWidth - 1),
        candela: DECK_CANDELA,
        colour: WARM_WHITE,
        height: BRIDGE.deck + 6,
        valley,
      }),
    );
    [-1, 1].forEach((leg) =>
      lights.push({
        across: FALLS_LAKE.across + side * BRIDGE.tower,
        axial: FALLS_LAKE.axial + leg * (BRIDGE.halfWidth + 3),
        candela: BEACON_CANDELA,
        colour: RED,
        height: BRIDGE.towerTop + 5,
        valley,
      }),
    );
  });
  return lights;
}

function fieldLights(): Light[] {
  return FIELDS.flatMap(([valley, axial, across]) =>
    [-1, 1].flatMap((end) =>
      [-1, 1].map((side) => ({
        across: across + side * FIELD.across,
        axial: axial + end * FIELD.along,
        candela: FIELD_CANDELA,
        colour: NEUTRAL_WHITE,
        height: FIELD.height,
        valley,
      })),
    ),
  );
}

// A village's street lamps, seen from afar: about one to each 30 m square
// of its footprint, on 5 m posts.
const VILLAGE_LAMP = { candela: 2_000, height: 5, spacing: 30 };

/**
 * The street lamps of a village seen from the valley's other course, one
 * in each cell of its footprint; none for a park. Like every light here,
 * drawn only while the lamps are on.
 */
function villageLights(site: CourseSite): Light[] {
  const { clearing } = site.enclosure;
  if (clearing?.setting !== "village") return [];
  const frame = getEnclosureFrame(site.enclosure);
  const { across, axial, valley } = getValleyPlace(site.enclosure);
  const { max, min } = clearing.footprint;
  const columns = Math.max(1, Math.round((max.x - min.x) / VILLAGE_LAMP.spacing));
  const rows = Math.max(1, Math.round((max.z - min.z) / VILLAGE_LAMP.spacing));
  const lights: Light[] = [];
  for (let cx = 0; cx < columns; cx++) {
    for (let cz = 0; cz < rows; cz++) {
      const x = min.x + ((cx + 0.2 + 0.6 * hash(cx + 5, cz)) * (max.x - min.x)) / columns;
      const z = min.z + ((cz + 0.2 + 0.6 * hash(cx, cz + 11)) * (max.z - min.z)) / rows;
      lights.push({
        across: across + x * frame.spinward.x + z * frame.spinward.z,
        axial: axial + x * frame.sunward.x + z * frame.sunward.z,
        candela: VILLAGE_LAMP.candela,
        colour: WARM_WHITE,
        height: VILLAGE_LAMP.height,
        valley,
      });
    }
  }
  return lights;
}

/**
 * A park's floodlights and street lamps seen from the valley's other course,
 * each at the top of its own mast, read from the park's course
 * (course-lamps.ts builds them from the same). Their strengths are not those
 * lamps' own, 250,000 and 1,000 candela straight down: from across the valley
 * a lamp is seen from outside its beam. They are the strengths the points
 * beside them are drawn at, so that like lamps look alike: a sports field's
 * floodlights and a village's street lamps.
 */
function parkLights(site: CourseSite): Light[] {
  if (site.enclosure.clearing?.setting === "village") return [];
  const frame = getEnclosureFrame(site.enclosure);
  const { across, axial, valley } = getValleyPlace(site.enclosure);
  const lift = site.enclosure.placement.height ?? 0;
  return (getSiteDocument(site)?.objects ?? []).flatMap((object) => {
    if ((object.lamp !== "floodlight" && object.lamp !== "street") || !isCoursePrimitiveObject(object)) return [];
    const { x, y, z } = object.transform.position;
    const isStreet = object.lamp === "street";
    return [{
      across: across + x * frame.spinward.x + z * frame.spinward.z,
      axial: axial + x * frame.sunward.x + z * frame.sunward.z,
      candela: isStreet ? VILLAGE_LAMP.candela : FIELD_CANDELA,
      colour: isStreet ? WARM_WHITE : NEUTRAL_WHITE,
      height: y + object.visual.scale.y / 2 + lift,
      valley,
    }];
  });
}

export function createDistantLights(other: CourseSite | null = null) {
  const lights = [...bridgeLights(), ...fieldLights(), ...(other ? [...villageLights(other), ...parkLights(other)] : [])];
  return new Float32Array(
    lights.flatMap((light) => [
      light.axial,
      light.across,
      light.height,
      light.candela,
      ...light.colour,
      light.valley,
    ]),
  );
}
