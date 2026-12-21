import { z } from "zod";

import { kartStableIdSchema } from "./kart-assembly-document";
import { deepFreeze, type DeepReadonly } from "./immutable-registry";

const constructionMaterialSchema = z.strictObject({
  density: z.number().finite().positive(),
  id: kartStableIdSchema,
  label: z.string().trim().min(1).max(80),
  role: z.enum(["structural", "bodywork", "protective"]),
  summary: z.string().trim().min(1).max(200),
  version: z.number().int().positive(),
});

const tireCompoundSchema = z.strictObject({
  id: kartStableIdSchema,
  label: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(1).max(200),
  version: z.number().int().positive(),
});

const surfaceMaterialSchema = z.strictObject({
  id: kartStableIdSchema,
  label: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(1).max(200),
  version: z.number().int().positive(),
});

const tireSurfaceInteractionSchema = z.strictObject({
  derivationVersion: z.number().int().positive(),
  peakGripCoefficient: z.number().finite().positive(),
  peakSlipAngleDegrees: z.number().finite().positive().max(90),
  rollingResistanceCoefficient: z.number().finite().nonnegative().max(1),
  slidingGripCoefficient: z.number().finite().positive(),
  slidingSlipAngleDegrees: z.number().finite().positive().max(90),
  // Standing stems a kart pushes through: a drag on each wheel, per newton
  // of its load and per m/s of its travel over the ground, that its tire's
  // grip does not bound (s/m). Mown ground has none.
  stemDragCoefficient: z.number().finite().nonnegative().max(1).optional(),
  surfaceMaterial: z.strictObject({
    id: kartStableIdSchema,
    version: z.number().int().positive(),
  }),
  tireCompound: z.strictObject({
    id: kartStableIdSchema,
    version: z.number().int().positive(),
  }),
});

export type ConstructionMaterialDefinition = z.infer<
  typeof constructionMaterialSchema
>;
export type TireCompoundDefinition = z.infer<typeof tireCompoundSchema>;
export type SurfaceMaterialDefinition = z.infer<typeof surfaceMaterialSchema>;
export type TireSurfaceInteractionDefinition = z.infer<
  typeof tireSurfaceInteractionSchema
>;

export const APPROVED_CONSTRUCTION_MATERIALS = deepFreeze(
  z.array(constructionMaterialSchema).parse([
    {
      density: 2_700,
      id: "material.structural-aluminum",
      label: "Structural aluminum",
      role: "structural",
      summary: "Light, stiff construction for chassis rails, plates, and mounts.",
      version: 1,
    },
    {
      density: 7_850,
      id: "material.steel",
      label: "Steel",
      role: "protective",
      summary: "Dense construction for compact mounts and protective guards.",
      version: 1,
    },
    {
      density: 1_050,
      id: "material.engineering-polymer",
      label: "Engineering polymer",
      role: "structural",
      summary: "Low-mass construction for flexible brackets and electronics trays.",
      version: 1,
    },
    {
      density: 1_200,
      id: "material.polycarbonate-shell",
      label: "Polycarbonate shell",
      role: "bodywork",
      summary: "Thin impact-resistant bodywork with low construction mass.",
      version: 1,
    },
  ]),
);

export const APPROVED_TIRE_COMPOUNDS = deepFreeze(
  z.array(tireCompoundSchema).parse([
    {
      id: "tire-compound.standard-rubber",
      label: "Standard rubber",
      summary: "The common sealed tire construction used by the initial wheel options.",
      version: 1,
    },
    {
      id: "tire-compound.soft-rubber",
      label: "Soft rubber",
      summary: "A softer sealed tire that grips pavement harder and rolls on it with twice the drag.",
      version: 1,
    },
  ]),
);

export const APPROVED_SURFACE_MATERIALS = deepFreeze(
  z.array(surfaceMaterialSchema).parse([
    {
      id: "surface.standard-course",
      label: "Standard course surface",
      summary: "The baseline dry course surface used by the Demo v1 environment.",
      version: 1,
    },
    {
      id: "surface.short-grass",
      label: "Short grass",
      summary: "Dry, closely mown grass over firm soil.",
      version: 1,
    },
    {
      id: "surface.lawn-grass",
      label: "Lawn grass",
      summary: "Dry, longer uncut lawn grass over firm soil.",
      version: 1,
    },
    {
      id: "surface.sand",
      label: "Sand",
      summary: "Dry, loose play sand a wheel sinks into.",
      version: 1,
    },
    {
      id: "surface.meadow-grass",
      label: "Meadow grass",
      summary: "Uncut meadow grass taller than a kart, over firm soil.",
      version: 1,
    },
  ]),
);

export const APPROVED_TIRE_SURFACE_INTERACTIONS = deepFreeze(
  z.array(tireSurfaceInteractionSchema).parse([
    {
      derivationVersion: 1,
      peakGripCoefficient: 1.42,
      peakSlipAngleDegrees: 5,
      rollingResistanceCoefficient: 0.025,
      slidingGripCoefficient: 0.98,
      slidingSlipAngleDegrees: 18,
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      tireCompound: { id: "tire-compound.standard-rubber", version: 1 },
    },
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.85,
      peakSlipAngleDegrees: 8,
      rollingResistanceCoefficient: 0.12,
      slidingGripCoefficient: 0.65,
      slidingSlipAngleDegrees: 24,
      surfaceMaterial: { id: "surface.short-grass", version: 1 },
      tireCompound: { id: "tire-compound.standard-rubber", version: 1 },
    },
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.85,
      peakSlipAngleDegrees: 8,
      rollingResistanceCoefficient: 0.28,
      slidingGripCoefficient: 0.65,
      slidingSlipAngleDegrees: 24,
      surfaceMaterial: { id: "surface.lawn-grass", version: 1 },
      tireCompound: { id: "tire-compound.standard-rubber", version: 1 },
    },
    // Sand drags as lawn grass does and grips less. Its grip bounds its
    // drag: the official karts drive only their rear wheels, which at this
    // grip push with about four tenths of the kart's weight, and rolling
    // resistance close to that leaves a kart stuck. At 0.28, by calculation,
    // every official kart still pulls away at 1.5 m/s² or more.
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.7,
      peakSlipAngleDegrees: 10,
      rollingResistanceCoefficient: 0.28,
      slidingGripCoefficient: 0.58,
      slidingSlipAngleDegrees: 28,
      surfaceMaterial: { id: "surface.sand", version: 1 },
      tireCompound: { id: "tire-compound.standard-rubber", version: 1 },
    },
    // Uncut meadow grass, 0.75 m tall over a 0.19 m kart: its stems wrap
    // the wheels and drag the kart's front and floor, harder the faster it
    // goes, as wading does. Its tires grip as on grass and roll on the firm
    // soil beneath as on short grass, the stems' drag counted apart. The
    // stems' drag, 0.19 s/m, takes 1.83 m/s off each second per m/s (with
    // the rolling drag, 13 m/s falls to a crawl in about 6 m), and leaves
    // an official kart's rear-wheel push holding about 1.5 m/s: it can
    // steer and drive out, slowly.
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.85,
      peakSlipAngleDegrees: 8,
      rollingResistanceCoefficient: 0.12,
      slidingGripCoefficient: 0.65,
      slidingSlipAngleDegrees: 24,
      stemDragCoefficient: 0.19,
      surfaceMaterial: { id: "surface.meadow-grass", version: 1 },
      tireCompound: { id: "tire-compound.standard-rubber", version: 1 },
    },
    // Soft rubber: 30% more grip on pavement, peak and sliding alike, for
    // twice the rolling drag there. On grass and sand the ground gives way
    // first, so it matches standard rubber in every value.
    {
      derivationVersion: 1,
      peakGripCoefficient: 1.85,
      peakSlipAngleDegrees: 5,
      rollingResistanceCoefficient: 0.05,
      slidingGripCoefficient: 1.28,
      slidingSlipAngleDegrees: 18,
      surfaceMaterial: { id: "surface.standard-course", version: 1 },
      tireCompound: { id: "tire-compound.soft-rubber", version: 1 },
    },
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.85,
      peakSlipAngleDegrees: 8,
      rollingResistanceCoefficient: 0.12,
      slidingGripCoefficient: 0.65,
      slidingSlipAngleDegrees: 24,
      surfaceMaterial: { id: "surface.short-grass", version: 1 },
      tireCompound: { id: "tire-compound.soft-rubber", version: 1 },
    },
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.85,
      peakSlipAngleDegrees: 8,
      rollingResistanceCoefficient: 0.28,
      slidingGripCoefficient: 0.65,
      slidingSlipAngleDegrees: 24,
      surfaceMaterial: { id: "surface.lawn-grass", version: 1 },
      tireCompound: { id: "tire-compound.soft-rubber", version: 1 },
    },
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.7,
      peakSlipAngleDegrees: 10,
      rollingResistanceCoefficient: 0.28,
      slidingGripCoefficient: 0.58,
      slidingSlipAngleDegrees: 28,
      surfaceMaterial: { id: "surface.sand", version: 1 },
      tireCompound: { id: "tire-compound.soft-rubber", version: 1 },
    },
    // Meadow grass holds soft rubber as it holds standard rubber.
    {
      derivationVersion: 1,
      peakGripCoefficient: 0.85,
      peakSlipAngleDegrees: 8,
      rollingResistanceCoefficient: 0.12,
      slidingGripCoefficient: 0.65,
      slidingSlipAngleDegrees: 24,
      stemDragCoefficient: 0.19,
      surfaceMaterial: { id: "surface.meadow-grass", version: 1 },
      tireCompound: { id: "tire-compound.soft-rubber", version: 1 },
    },
  ]),
);

function registryKey(definition: { id: string; version: number }) {
  return `${definition.id}@${definition.version}`;
}

const constructionMaterialByKey = new Map(
  APPROVED_CONSTRUCTION_MATERIALS.map((definition) => [
    registryKey(definition),
    definition,
  ]),
);

const tireCompoundByKey = new Map(
  APPROVED_TIRE_COMPOUNDS.map((definition) => [
    registryKey(definition),
    definition,
  ]),
);

const surfaceMaterialByKey = new Map(
  APPROVED_SURFACE_MATERIALS.map((definition) => [
    registryKey(definition),
    definition,
  ]),
);
const tireSurfaceInteractionByKey = new Map(
  APPROVED_TIRE_SURFACE_INTERACTIONS.map((definition) => [
    `${registryKey(definition.tireCompound)}:${registryKey(definition.surfaceMaterial)}@${definition.derivationVersion}`,
    definition,
  ]),
);

export function getApprovedConstructionMaterial(
  reference: { id: string; version: number },
): DeepReadonly<ConstructionMaterialDefinition> | undefined {
  return constructionMaterialByKey.get(registryKey(reference));
}

export function getApprovedTireCompound(
  reference: { id: string; version: number },
): DeepReadonly<TireCompoundDefinition> | undefined {
  return tireCompoundByKey.get(registryKey(reference));
}

export function getApprovedSurfaceMaterial(
  reference: { id: string; version: number },
): DeepReadonly<SurfaceMaterialDefinition> | undefined {
  return surfaceMaterialByKey.get(registryKey(reference));
}

export function getApprovedTireSurfaceInteraction(input: {
  derivationVersion: number;
  surfaceMaterial: { id: string; version: number };
  tireCompound: { id: string; version: number };
}): DeepReadonly<TireSurfaceInteractionDefinition> | undefined {
  const key = `${registryKey(input.tireCompound)}:${registryKey(input.surfaceMaterial)}@${input.derivationVersion}`;
  return tireSurfaceInteractionByKey.get(key);
}
