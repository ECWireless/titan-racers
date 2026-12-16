import { ZodError } from "zod";

import type { CourseArc } from "../course/course-arc";
import { getCrowdBarrierCollisionBox } from "../course/course-kits";
import { COURSE_MODELS } from "../course/course-models";
import {
  COURSE_CHECKPOINT_LIMIT,
  COURSE_LAMP_LIMIT,
  COURSE_STREET_LAMP_LIMIT,
  COURSE_HEDGE_SPRAY_LIMIT,
  COURSE_TREE_LIMIT,
  countCourseHedgeSprays,
  countCourseTrees,
  COURSE_INDOOR_LAMP_LIMIT,
  countCourseIndoorLamps,
  getCourseInteriorKind,
  countCourseLamps,
  type CourseDocument,
  type CourseObject,
  type CoursePrimitiveObject,
  isCourseBuildingKit,
  isCoursePrimitiveObject,
  isCourseRoundCylinder,
  parseCourseDocument,
  rotateCourseDirection,
} from "../course/course-document";

export const COURSE_OBJECT_PRESETS = [
  "block",
  "barrier",
  "curve",
  "barrel",
  "ramp",
  "platform",
  "lamp",
  "street-lamp",
  "tunnel-lamp",
  "work-light",
  "tree-bed",
  "hedge",
  "water",
] as const;
export const COURSE_EDITOR_OBJECT_LIMIT = 2_000;
export const COURSE_EDITOR_CHECKPOINT_LIMIT = COURSE_CHECKPOINT_LIMIT;

export type CourseObjectPreset = (typeof COURSE_OBJECT_PRESETS)[number];

export const COURSE_OBJECT_PRESET_LABELS: Record<CourseObjectPreset, string> = {
  barrel: "barrel",
  barrier: "barrier",
  block: "block",
  curve: "curve",
  lamp: "floodlight",
  "street-lamp": "street lamp",
  platform: "platform",
  ramp: "ramp",
  "tunnel-lamp": "tunnel lamp",
  "work-light": "work light",
  "tree-bed": "tree bed",
  hedge: "hedge",
  water: "water",
};

export type CourseEditorSelection =
  | { id: string; kind: "checkpoint" }
  | { id: string; kind: "object" }
  | { id: string; kind: "start" };

export type CourseEditorSelections = readonly [
  CourseEditorSelection,
  ...CourseEditorSelection[],
];

export function updateCourseEditorSelections(
  current: CourseEditorSelections,
  candidate: CourseEditorSelection,
  additive: boolean,
): CourseEditorSelections {
  if (!additive || candidate.kind !== "object") {
    return [candidate];
  }

  const existingIndex = current.findIndex(
    (selection) =>
      selection.kind === candidate.kind && selection.id === candidate.id,
  );
  if (existingIndex === -1) {
    const objectSelections = current.filter(
      (selection): selection is Extract<CourseEditorSelection, { kind: "object" }> =>
        selection.kind === "object",
    );
    return objectSelections.length > 0
      ? [objectSelections[0], ...objectSelections.slice(1), candidate]
      : [candidate];
  }

  if (current.length === 1) {
    return current;
  }

  const remaining = current.filter((_, index) => index !== existingIndex);
  return [remaining[0], ...remaining.slice(1)];
}

export function reconcileCourseEditorSelections(
  document: CourseDocument,
  selections: CourseEditorSelections,
): CourseEditorSelections {
  const retained = selections.filter((selection) => {
    if (selection.kind === "start") {
      return selection.id === document.start.id;
    }
    if (selection.kind === "checkpoint") {
      return document.checkpoints.some(({ id }) => id === selection.id);
    }
    return document.objects.some(
      ({ editable, id }) => editable && id === selection.id,
    );
  });
  return retained.length > 0
    ? [retained[0], ...retained.slice(1)]
    : [{ id: document.start.id, kind: "start" }];
}

export type CourseEditorGeometry = {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale?: { x: number; y: number; z: number };
};

const PRESET_OBJECTS: Record<
  CourseObjectPreset,
  Omit<CourseObject, "id" | "transform">
> = {
  block: {
    availability: "standard",
    category: "obstacle",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      friction: 0.8,
      halfExtents: { x: 1, y: 0.5, z: 1 },
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      restitution: 0,
      role: "solid-obstacle",
      shape: "box",
    },
    editable: true,
    visual: {
      material: "obstacleBlock",
      scale: { x: 2, y: 1, z: 2 },
      shape: "box",
    },
  },
  barrier: {
    availability: "standard",
    category: "obstacle",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      friction: 0.8,
      halfExtents: { x: 2, y: 0.6, z: 0.25 },
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      restitution: 0,
      role: "solid-obstacle",
      shape: "box",
    },
    editable: true,
    visual: {
      material: "obstacleBlock",
      scale: { x: 4, y: 1.2, z: 0.5 },
      shape: "box",
    },
  },
  // A quarter-circle 0.5 m race barrier, smooth and sized by its arc.
  curve: {
    availability: "standard",
    category: "obstacle",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      friction: 0.8,
      restitution: 0,
      role: "solid-obstacle",
      shape: "arc",
    },
    editable: true,
    visual: {
      arc: { height: 0.5, innerRadius: 4, sweep: 90, width: 0.3 },
      material: "obstacleBlock",
      shape: "arc",
    },
  },
  barrel: {
    availability: "standard",
    category: "obstacle",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      axis: 1,
      friction: 0.8,
      height: 1.4,
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      radius: 0.5,
      restitution: 0,
      role: "solid-obstacle",
      shape: "cylinder",
    },
    editable: true,
    visual: {
      material: "obstacleBarrel",
      scale: { x: 1, y: 1.4, z: 1 },
      shape: "cylinder",
    },
  },
  ramp: {
    availability: "standard",
    category: "feature",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      friction: 1.1,
      halfExtents: { x: 2, y: 0.25, z: 3 },
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      restitution: 0,
      role: "drivable-surface",
      shape: "box",
    },
    editable: true,
    visual: {
      material: "ramp",
      scale: { x: 4, y: 0.5, z: 6 },
      shape: "box",
    },
  },
  // A full-size floodlight: a 12 m steel mast with its luminaire on top.
  lamp: {
    availability: "standard",
    category: "obstacle",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      axis: 1,
      friction: 0.5,
      height: 12,
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      radius: 0.15,
      restitution: 0,
      role: "solid-obstacle",
      shape: "cylinder",
    },
    editable: true,
    lamp: "floodlight",
    visual: {
      material: "steel",
      scale: { x: 0.3, y: 12, z: 0.3 },
      shape: "cylinder",
    },
  },
  "street-lamp": {
    availability: "standard",
    category: "obstacle",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      axis: 1,
      friction: 0.5,
      height: 6,
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      radius: 0.075,
      restitution: 0,
      role: "solid-obstacle",
      shape: "cylinder",
    },
    editable: true,
    lamp: "street",
    visual: {
      material: "steel",
      scale: { x: 0.15, y: 6, z: 0.15 },
      shape: "cylinder",
    },
  },
  // A tunnel's LED luminaire housing; the race hangs its lens and light
  // beneath it. Tunnel lamps stand indoors.
  "tunnel-lamp": {
    availability: "standard",
    category: "feature",
    collision: null,
    editable: true,
    indoors: true,
    lamp: "tunnel",
    visual: {
      material: "steel",
      scale: { x: 1.2, y: 0.12, z: 0.36 },
      shape: "box",
    },
  },
  // The youth's battery LED work light, about 4,700 lm, hung where the park
  // has no lamps; the race hangs its lens and light beneath it.
  "work-light": {
    availability: "standard",
    category: "feature",
    collision: null,
    editable: true,
    indoors: true,
    lamp: "work",
    visual: {
      material: "hazard",
      scale: { x: 0.22, y: 0.06, z: 0.16 },
      shape: "box",
    },
  },
  platform: {
    availability: "standard",
    category: "surface",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      friction: 1.1,
      halfExtents: { x: 3, y: 0.25, z: 3 },
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      restitution: 0,
      role: "drivable-surface",
      shape: "box",
    },
    editable: true,
    visual: {
      material: "asphalt",
      scale: { x: 6, y: 0.5, z: 6 },
      shape: "box",
    },
  },
  // A raised bed of young trees, mulched, four rows of five.
  "tree-bed": {
    availability: "standard",
    category: "feature",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      friction: 0.8,
      halfExtents: { x: 3, y: 0.1, z: 3 },
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      restitution: 0,
      role: "solid-obstacle",
      shape: "box",
    },
    editable: true,
    planting: { across: 1.5, along: 1.2 },
    visual: {
      material: "mulch",
      scale: { x: 6, y: 0.2, z: 6 },
      shape: "box",
    },
  },
  // A clipped windbreak hedge, at head height.
  hedge: {
    availability: "standard",
    category: "obstacle",
    collision: {
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      friction: 0.8,
      halfExtents: { x: 0.6, y: 1.2, z: 3 },
      offset: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      restitution: 0,
      role: "solid-obstacle",
      shape: "box",
    },
    editable: true,
    visual: {
      material: "hedge",
      scale: { x: 1.2, y: 2.4, z: 6 },
      shape: "box",
    },
  },
  // Water 0.3 m deep, flowing along its length (local +X).
  water: {
    availability: "standard",
    category: "feature",
    collision: null,
    editable: true,
    visual: {
      material: "water",
      scale: { x: 6, y: 0.3, z: 3 },
      shape: "box",
    },
  },
};

export function addCourseObjectPreset(
  document: CourseDocument,
  preset: CourseObjectPreset,
  reservedIds: ReadonlySet<string> = new Set(),
) {
  if (
    document.objects.length >= COURSE_EDITOR_OBJECT_LIMIT ||
    coursePresetLimitReached(document, preset)
  ) {
    return document;
  }

  const id = nextStableId(document, preset, reservedIds);
  const index = document.objects.filter((object) =>
    object.id.startsWith(`${preset}-`),
  ).length;
  const template = PRESET_OBJECTS[preset];
  // Boxes and cylinders stand on their centres, arcs on their bases; a
  // tunnel lamp hangs from a 3.6 m tunnel's roof, a work light from a 1.2 m
  // culvert's, and water fills to its surface from the ground.
  const y =
    preset === "tunnel-lamp"
      ? 3.6 - 0.06
      : preset === "work-light"
        ? 1.2 - 0.03
        : preset === "water"
          ? 0.15
          : template.collision?.shape === "box"
            ? template.collision.halfExtents.y
            : template.collision?.shape === "cylinder"
              ? template.collision.height / 2
              : 0;
  const object: CourseObject = {
    ...structuredClone(template),
    id,
    transform: {
      position: {
        x: roundEditorValue(document.start.position.x + (index % 4) * 2.5),
        y: roundEditorValue(y),
        z: roundEditorValue(
          document.start.position.z + 5 + Math.floor(index / 4) * 3,
        ),
      },
      rotation: preset === "ramp" ? { x: -8, y: 0, z: 0 } : { x: 0, y: 0, z: 0 },
    },
  };

  return parseCourseDocument({
    ...document,
    objects: [...document.objects, object],
  });
}

/**
 * The lamp, tree, or hedge limit a preset has reached, if any; or "rooms"
 * for a tunnel or work lamp on a course whose indoors is a house's rooms,
 * lit by household lamps, which never share a course with them.
 */
export function coursePresetLimitReached(
  document: CourseDocument,
  preset: CourseObjectPreset,
): number | "rooms" | null {
  if ((preset === "tunnel-lamp" || preset === "work-light") && getCourseInteriorKind(document) === "room") {
    return "rooms";
  }
  if (
    preset === "lamp" &&
    countCourseLamps(document, "floodlight") >= COURSE_LAMP_LIMIT
  ) {
    return COURSE_LAMP_LIMIT;
  }
  if (preset === "street-lamp" && countCourseLamps(document, "street") >= COURSE_STREET_LAMP_LIMIT) return COURSE_STREET_LAMP_LIMIT;
  if (
    (preset === "tunnel-lamp" || preset === "work-light") &&
    countCourseIndoorLamps(document) >= COURSE_INDOOR_LAMP_LIMIT
  ) {
    return COURSE_INDOOR_LAMP_LIMIT;
  }
  if (
    preset === "hedge" &&
    countCourseHedgeSprays(document) +
      countCourseHedgeSprays({ objects: [PRESET_OBJECTS.hedge] }) >
      COURSE_HEDGE_SPRAY_LIMIT
  ) {
    return COURSE_HEDGE_SPRAY_LIMIT;
  }
  if (
    preset === "tree-bed" &&
    countCourseTrees(document) +
      countCourseTrees({ objects: [PRESET_OBJECTS["tree-bed"]] }) >
      COURSE_TREE_LIMIT
  ) {
    return COURSE_TREE_LIMIT;
  }
  return null;
}

/**
 * Marks an object indoors (lit only by indoor light) or overhead (a roof the
 * editor can cut away; beneath an indoor one, the race counts a kart
 * indoors). The schema's rules hold: tunnel, work, and household lamps
 * stand indoors and floodlights outdoors, and an indoor roof never supports a kart
 * (outdoor earthworks over one may). A change that breaks one leaves the
 * course unchanged.
 */
export function updateSelectionPlacement(
  document: CourseDocument,
  selection: CourseEditorSelection,
  { indoors, overhead }: { indoors: boolean; overhead: boolean },
) {
  const object =
    selection.kind === "object"
      ? document.objects.find(({ id }) => id === selection.id)
      : undefined;
  if (
    !object ||
    (Boolean(object.indoors) === indoors &&
      Boolean(object.overhead) === overhead)
  ) {
    return document;
  }
  return parseOrKeep(document, {
    ...document,
    objects: document.objects.map((candidate) => {
      if (candidate.id !== selection.id) {
        return candidate;
      }
      const placed = { ...candidate };
      delete placed.indoors;
      delete placed.overhead;
      if (indoors) placed.indoors = true;
      if (overhead) placed.overhead = true;
      return placed;
    }),
  });
}

export function addCourseCheckpoint(
  document: CourseDocument,
  reservedIds: ReadonlySet<string> = new Set(),
) {
  if (document.checkpoints.length >= COURSE_EDITOR_CHECKPOINT_LIMIT) {
    return document;
  }
  const order = document.checkpoints.length + 1;
  const previous = document.checkpoints.at(-1);
  const routeRotation = previous?.recovery.rotation ?? document.start.rotation;
  const yawRadians = (routeRotation.y * Math.PI) / 180;
  const routeForward = {
    x: -Math.sin(yawRadians),
    y: 0,
    z: -Math.cos(yawRadians),
  };
  const previousGroundPosition = previous?.recovery.position ?? document.start.position;
  const position = {
    x: roundEditorValue(previousGroundPosition.x + routeForward.x * 8),
    y: roundEditorValue(previousGroundPosition.y + 1.5),
    z: roundEditorValue(previousGroundPosition.z + routeForward.z * 8),
  };
  const checkpoint = {
    forward: routeForward,
    halfExtents: { x: 3, y: 1.5, z: 0.5 },
    id: nextStableId(document, "checkpoint", reservedIds),
    order,
    position,
    recovery: {
      position: {
        x: position.x,
        y: roundEditorValue(position.y - 1.5),
        z: position.z,
      },
      rotation: { ...routeRotation },
    },
    rotation: { ...routeRotation },
  };

  return parseCourseDocument({
    ...document,
    checkpoints: [...document.checkpoints, checkpoint],
  });
}

export function deleteCourseSelection(
  document: CourseDocument,
  selection: CourseEditorSelection,
) {
  if (selection.kind === "start") {
    return document;
  }

  if (selection.kind === "object") {
    // A door goes with the parts drawn on it. A deletion another object
    // still needs, such as the lamp a door lights, keeps the course.
    return parseOrKeep(document, {
      ...document,
      objects: document.objects.filter(
        (object) =>
          object.id !== selection.id && object.attachedTo !== selection.id,
      ),
    });
  }

  if (document.checkpoints.length <= 1) {
    return document;
  }

  return parseCourseDocument({
    ...document,
    checkpoints: document.checkpoints
      .filter((checkpoint) => checkpoint.id !== selection.id)
      .map((checkpoint, index) => ({ ...checkpoint, order: index + 1 })),
  });
}

export function getSelectionGeometry(
  document: CourseDocument,
  selection: CourseEditorSelection,
): CourseEditorGeometry | null {
  if (selection.kind === "start") {
    return {
      position: { ...document.start.position },
      rotation: { ...document.start.rotation },
    };
  }

  if (selection.kind === "checkpoint") {
    const checkpoint = document.checkpoints.find(({ id }) => id === selection.id);
    return checkpoint
      ? {
          position: { ...checkpoint.position },
          rotation: { ...checkpoint.rotation },
          scale: {
            x: checkpoint.halfExtents.x * 2,
            y: checkpoint.halfExtents.y * 2,
            z: checkpoint.halfExtents.z * 2,
          },
        }
      : null;
  }

  const object = document.objects.find(({ id }) => id === selection.id);
  if (!object) return null;
  return {
    position: { ...object.transform.position },
    rotation: { ...object.transform.rotation },
    ...(object.visual.shape === "arc"
      ? {}
      : { scale: { ...object.visual.scale } }),
  };
}

/**
 * Resizes an arc wall. Its collision boxes follow from these dimensions, and
 * the schema keeps them in range: an edit beyond it leaves the arc unchanged.
 */
export function updateSelectionArc(
  document: CourseDocument,
  selection: CourseEditorSelection,
  arc: CourseArc,
) {
  const rounded = {
    height: roundEditorValue(arc.height),
    innerRadius: roundEditorValue(arc.innerRadius),
    sweep: roundEditorValue(arc.sweep),
    width: roundEditorValue(arc.width),
  };
  const current = document.objects.find(({ id }) => id === selection.id);
  const visual = current?.visual;
  if (
    visual?.shape !== "arc" ||
    (Object.keys(rounded) as (keyof CourseArc)[]).every(
      (key) => visual.arc[key] === rounded[key],
    )
  ) {
    return document;
  }
  return parseOrKeep(document, {
    ...document,
    objects: document.objects.map((object) =>
      object === current
        ? { ...object, visual: { ...visual, arc: rounded } }
        : object,
    ),
  });
}

export function updateSelectionGeometry(
  document: CourseDocument,
  selection: CourseEditorSelection,
  geometry: CourseEditorGeometry,
) {
  const position = mapVector(geometry.position, roundEditorValue);
  const rotation = mapVector(geometry.rotation, roundEditorValue);

  if (selection.kind === "start") {
    return parseCourseDocument({
      ...document,
      start: { ...document.start, position, rotation },
    });
  }

  if (selection.kind === "checkpoint") {
    return parseCourseDocument({
      ...document,
      checkpoints: document.checkpoints.map((checkpoint) =>
        checkpoint.id === selection.id
          ? {
              ...checkpoint,
              forward: rotateCourseDirection(
                checkpoint.forward,
                checkpoint.rotation,
                rotation,
              ),
              halfExtents: geometry.scale
                ? mapVector(geometry.scale, (value) =>
                    Math.max(0.05, roundEditorValue(value / 2)),
                  )
                : checkpoint.halfExtents,
              position,
              recovery: {
                ...checkpoint.recovery,
                position: {
                  x: roundEditorValue(
                    checkpoint.recovery.position.x +
                      position.x -
                      checkpoint.position.x,
                  ),
                  y: roundEditorValue(
                    checkpoint.recovery.position.y +
                      position.y -
                      checkpoint.position.y,
                  ),
                  z: roundEditorValue(
                    checkpoint.recovery.position.z +
                      position.z -
                      checkpoint.position.z,
                  ),
                },
              },
              rotation,
            }
          : checkpoint,
      ),
    });
  }

  // A scale that breaks a course rule, such as its tree limit, changes
  // nothing.
  return parseOrKeep(document, {
    ...document,
    objects: document.objects.map((object) => {
      if (object.id !== selection.id) {
        return object;
      }
      // An arc is sized by its own dimensions; see updateSelectionArc.
      if (!isCoursePrimitiveObject(object)) {
        return { ...object, transform: { position, rotation } };
      }

      // A move or turn leaves every size as it was. A size the gesture
      // changes stays at least 5 cm, or its own size where it is already
      // thinner, as a sign, door leaf, or flange is.
      const requestedScale = geometry.scale
        ? mapVectorByAxis(geometry.scale, (axis, value) => {
            const current = object.visual.scale[axis];
            return Math.abs(value - current) < 1e-9
              ? current
              : Math.max(Math.min(0.05, current), roundEditorValue(value));
          })
        : object.visual.scale;
      // A crowd barrier is drawn to its plank's length on a fixed section,
      // so it scales only along its length; a sign keeps its thickness; an
      // elbow scales as a whole, by its most changed size; a turret stays
      // square in plan.
      const nextScale =
        object.kit === "crowd-barrier"
          ? { ...object.visual.scale, x: requestedScale.x }
          : object.sign !== undefined
            ? { ...requestedScale, z: object.visual.scale.z }
            : object.kit === "elbow" || object.visual.shape === "sphere"
              ? scaleUniformly(object.visual.scale, requestedScale)
              : object.kit === "turret"
                ? pairTurretScale(object.visual.scale, requestedScale)
                : normalizeCylinderScale(object, requestedScale);
      const scaleRatio = mapVectorByAxis(nextScale, (axis, value) =>
        Math.max(0.01, value / object.visual.scale[axis]),
      );
      // A collider's size along an axis the object keeps is left exactly
      // as it was.
      const rescale = (value: number, ratio: number) =>
        ratio === 1 ? value : roundEditorValue(value * ratio);
      // An elbow's collision follows its size, and a crowd barrier's its
      // frame, unless its plank keeps its length.
      const barrier =
        object.kit === "crowd-barrier" &&
        object.collision?.shape === "box" &&
        scaleRatio.x !== 1
          ? getCrowdBarrierCollisionBox(nextScale)
          : null;
      const collision =
        object.collision?.shape === "elbow"
          ? object.collision
          : // A building kit's box is its collision, to the last digit.
            isCourseBuildingKit(object) && object.collision?.shape === "box"
            ? {
                ...object.collision,
                halfExtents: mapVectorByAxis(nextScale, (_, value) => value / 2),
              }
          : barrier && object.collision?.shape === "box"
            ? {
                ...object.collision,
                halfExtents: barrier.halfExtents,
                offset: { ...object.collision.offset, position: barrier.center },
              }
            : object.collision
        ? {
            ...object.collision,
            ...(object.collision.shape === "box"
              ? {
                  halfExtents: mapVectorByAxis(
                    object.collision.halfExtents,
                    (axis, value) => rescale(value, scaleRatio[axis]),
                  ),
                }
              : object.collision.shape === "sphere"
                ? { radius: rescale(object.collision.radius, scaleRatio.x) }
                : {
                    height: rescale(
                      object.collision.height,
                      scaleRatio[axisName(object.collision.axis)],
                    ),
                    radius: rescale(
                      object.collision.radius,
                      scaleRatio[radialAxes(object.collision.axis)[0]],
                    ),
                  }),
            offset: {
              ...object.collision.offset,
              position: mapVectorByAxis(
                object.collision.offset.position,
                (axis, value) => rescale(value, scaleRatio[axis]),
              ),
            },
          }
        : null;

      return {
        ...object,
        collision,
        transform: { position, rotation },
        visual: { ...object.visual, scale: nextScale },
      };
    }),
  });
}

export function nudgeSelection(
  document: CourseDocument,
  selection: CourseEditorSelection,
  field: "position" | "rotation",
  axis: "x" | "y" | "z",
  delta: number,
) {
  const geometry = getSelectionGeometry(document, selection);
  if (!geometry) {
    return document;
  }

  return updateSelectionGeometry(document, selection, {
    ...geometry,
    [field]: {
      ...geometry[field],
      [axis]: roundEditorValue(geometry[field][axis] + delta),
    },
  });
}

export function nudgeObjectSelections(
  document: CourseDocument,
  selections: CourseEditorSelections,
  axis: "x" | "y" | "z",
  delta: number,
) {
  const selectedIds = new Set(
    selections
      .filter(
        (selection): selection is Extract<
          CourseEditorSelection,
          { kind: "object" }
        > => selection.kind === "object",
      )
      .map(({ id }) => id),
  );
  if (selectedIds.size !== selections.length) {
    return document;
  }
  const matchedObjects = document.objects.filter(({ editable, id }) =>
    Boolean(editable && selectedIds.has(id)),
  );
  if (matchedObjects.length !== selectedIds.size) {
    return document;
  }

  return parseCourseDocument({
    ...document,
    objects: document.objects.map((object) =>
      selectedIds.has(object.id)
        ? {
            ...object,
            transform: {
              ...object.transform,
              position: {
                ...object.transform.position,
                [axis]: roundEditorValue(
                  object.transform.position[axis] + delta,
                ),
              },
            },
          }
        : object,
    ),
  });
}

export function updateObjectSelectionPositions(
  document: CourseDocument,
  updates: readonly {
    id: string;
    position: { x: number; y: number; z: number };
  }[],
) {
  const positionsById = new Map(
    updates.map(({ id, position }) => [id, position] as const),
  );
  if (positionsById.size === 0) {
    return document;
  }
  const editableIds = new Set(
    document.objects
      .filter(({ editable }) => editable)
      .map(({ id }) => id),
  );
  if (
    positionsById.size !== updates.length ||
    [...positionsById.keys()].some((id) => !editableIds.has(id))
  ) {
    return document;
  }

  return parseCourseDocument({
    ...document,
    objects: document.objects.map((object) => {
      const position = positionsById.get(object.id);
      return position
        ? {
            ...object,
            transform: {
              ...object.transform,
              position: mapVectorByAxis(position, (_, value) =>
                roundEditorValue(value),
              ),
            },
          }
        : object;
    }),
  });
}

export function renameCourseObject(
  document: CourseDocument,
  selection: CourseEditorSelection,
  label: string,
) {
  if (selection.kind !== "object") {
    return document;
  }

  const trimmedLabel = label.trim();
  if (!trimmedLabel) {
    return document;
  }

  const object = document.objects.find(({ id }) => id === selection.id);
  if (!object?.editable || (object.label ?? object.id) === trimmedLabel) {
    return document;
  }

  return parseCourseDocument({
    ...document,
    objects: document.objects.map((candidate) =>
      candidate.id === selection.id
        ? {
            ...candidate,
            label: trimmedLabel === candidate.id ? undefined : trimmedLabel,
          }
        : candidate,
    ),
  });
}

/**
 * How an object turns and resizes in the editor: the axes it turns about,
 * the scale axes the inspector offers, and the inspector's note on them.
 */
export function getCourseEditorTransformRule(object: CourseObject | undefined) {
  const turns = ["x", "y", "z"] as const;
  if (object?.kit === "crowd-barrier") {
    return {
      note: "A crowd barrier stands upright and scales only along its length.",
      scales: ["x"] as const,
      turns: ["y"] as const,
    };
  }
  if (object?.sign !== undefined) {
    return {
      note: "A sign scales across its face; its thickness stays.",
      scales: ["x", "y"] as const,
      turns,
    };
  }
  if (object?.kit === "elbow") {
    return { note: "An elbow scales as a whole.", scales: ["x"] as const, turns };
  }
  if (object?.kit === "turret") {
    return {
      note: "A turret stands upright, square in plan; its width and height keep to the kit's limits.",
      scales: ["x", "y"] as const,
      turns: ["y"] as const,
    };
  }
  if (object && isCourseBuildingKit(object)) {
    return {
      note: "A building of the kit stands upright; its size keeps to the kit's limits.",
      scales: ["x", "y", "z"] as const,
      turns: ["y"] as const,
    };
  }
  if (object?.model) {
    const { standing } = COURSE_MODELS[object.model];
    return {
      note: "A modelled object keeps its real size.",
      scales: [] as const,
      turns: standing ? (["y"] as const) : turns,
    };
  }
  if (object?.park) {
    return {
      note: "A park piece stands upright at its real size.",
      scales: [] as const,
      turns: ["y"] as const,
    };
  }
  if (object && isCourseRoundCylinder(object)) {
    return {
      note: "X and Z stay paired as one diameter; Y changes thickness.",
      scales: ["x", "y"] as const,
      turns,
    };
  }
  return {
    note:
      object?.collision?.shape === "cylinder"
        ? "Cylinder X/Z stay paired as one collision radius; Y changes height."
        : "Each axis updates its matching visual and collision dimension.",
    scales: ["x", "y", "z"] as const,
    turns,
  };
}

/** A turret's plan stays square: X and Z take whichever of them changed. */
function pairTurretScale(
  current: { x: number; y: number; z: number },
  requested: { x: number; y: number; z: number },
) {
  const width = requested.x !== current.x ? requested.x : requested.z;
  return { x: width, y: requested.y, z: width };
}

export function scaleSelectionUniformly(
  document: CourseDocument,
  selection: CourseEditorSelection,
  multiplier: number,
) {
  const geometry = getScalableGeometry(document, selection);
  if (!geometry?.scale) {
    return document;
  }

  return updateSelectionGeometry(document, selection, {
    ...geometry,
    scale: mapVector(geometry.scale, (value) => value * multiplier),
  });
}

// What a scale can change: not the start, which has no size, nor a bicycle,
// a park piece, or a modelled object, which keep their real size.
function getScalableGeometry(
  document: CourseDocument,
  selection: CourseEditorSelection,
) {
  const realSize =
    selection.kind === "object" &&
    document.objects.some(
      ({ bicycle, id, model, park }) => (bicycle || park || model) && id === selection.id,
    );
  return selection.kind === "start" || realSize
    ? null
    : getSelectionGeometry(document, selection);
}

export function scaleSelectionAxis(
  document: CourseDocument,
  selection: CourseEditorSelection,
  axis: "x" | "y" | "z",
  multiplier: number,
) {
  const geometry = getScalableGeometry(document, selection);
  if (!geometry?.scale) {
    return document;
  }

  return updateSelectionGeometry(document, selection, {
    ...geometry,
    scale: {
      ...geometry.scale,
      [axis]: geometry.scale[axis] * multiplier,
    },
  });
}

export function collectCourseDocumentIds(document: CourseDocument) {
  return new Set([
    document.start.id,
    ...document.objects.map(({ id }) => id),
    ...document.checkpoints.map(({ id }) => id),
  ]);
}

export function updateMirrorAngle(
  document: CourseDocument,
  mirrorAngle: number,
) {
  return parseCourseDocument({
    ...document,
    enclosure: { ...document.enclosure, mirrorAngle },
  });
}

function nextStableId(
  document: CourseDocument,
  prefix: string,
  reservedIds: ReadonlySet<string>,
) {
  const used = collectCourseDocumentIds(document);
  reservedIds.forEach((id) => used.add(id));
  let suffix = 1;

  while (used.has(`${prefix}-${suffix}`)) {
    suffix += 1;
  }

  return `${prefix}-${suffix}`;
}

function mapVector(
  vector: { x: number; y: number; z: number },
  map: (value: number) => number,
) {
  return { x: map(vector.x), y: map(vector.y), z: map(vector.z) };
}

function mapVectorByAxis(
  vector: { x: number; y: number; z: number },
  map: (axis: "x" | "y" | "z", value: number) => number,
) {
  return {
    x: map("x", vector.x),
    y: map("y", vector.y),
    z: map("z", vector.z),
  };
}

function axisName(axis: 0 | 1 | 2) {
  return (["x", "y", "z"] as const)[axis];
}

function radialAxes(axis: 0 | 1 | 2) {
  const heightAxis = axisName(axis);
  return (["x", "y", "z"] as const).filter(
    (candidate) => candidate !== heightAxis,
  );
}

function normalizeCylinderScale(
  object: CoursePrimitiveObject,
  requestedScale: { x: number; y: number; z: number },
) {
  // A round visual (a handwheel, or a bevelled cylinder) stands on its
  // local Y, whatever its collider's axis.
  const axis = isCourseRoundCylinder(object)
    ? 1
    : object.collision?.shape === "cylinder"
      ? object.collision.axis
      : null;
  if (axis === null) {
    return requestedScale;
  }

  const [firstRadiusAxis, secondRadiusAxis] = radialAxes(axis);
  const firstRatio = requestedScale[firstRadiusAxis] / object.visual.scale[firstRadiusAxis];
  const secondRatio = requestedScale[secondRadiusAxis] / object.visual.scale[secondRadiusAxis];
  const radiusRatio =
    Math.abs(firstRatio - 1) >= Math.abs(secondRatio - 1)
      ? firstRatio
      : secondRatio;
  // A diameter the gesture leaves alone stays exactly as it was.
  if (radiusRatio === 1) {
    return requestedScale;
  }

  return {
    ...requestedScale,
    [firstRadiusAxis]: roundEditorValue(
      object.visual.scale[firstRadiusAxis] * radiusRatio,
    ),
    [secondRadiusAxis]: roundEditorValue(
      object.visual.scale[secondRadiusAxis] * radiusRatio,
    ),
  };
}

function scaleUniformly(
  current: { x: number; y: number; z: number },
  requested: { x: number; y: number; z: number },
) {
  const ratio = (["x", "y", "z"] as const)
    .map((axis) => requested[axis] / current[axis])
    .reduce((most, next) => (Math.abs(next - 1) > Math.abs(most - 1) ? next : most), 1);
  return ratio === 1 ? current : mapVector(current, (value) => roundEditorValue(value * ratio));
}

// An edit's result when valid, or the document it would have changed.
function parseOrKeep(document: CourseDocument, candidate: unknown) {
  try {
    return parseCourseDocument(candidate);
  } catch (error) {
    if (error instanceof ZodError) return document;
    throw error;
  }
}

function roundEditorValue(value: number) {
  const rounded = Number(value.toFixed(3));
  return Object.is(rounded, -0) ? 0 : rounded;
}
