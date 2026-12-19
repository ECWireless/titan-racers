import { getApprovedTireSurfaceInteraction } from "./kart-material-registry";

export type SurfaceMaterialReference = Readonly<{
  id: string;
  version: number;
}>;

export type TireCompoundReference = Readonly<{
  id: string;
  version: number;
}>;

export const STANDARD_TIRE_COMPOUND: TireCompoundReference = Object.freeze({
  id: "tire-compound.standard-rubber",
  version: 1,
});

export const STANDARD_COURSE_SURFACE: SurfaceMaterialReference = Object.freeze({
  id: "surface.standard-course",
  version: 1,
});

// A kart's wheels share one tire compound, named by its resolved snapshot.
// This is contact evidence, never a modification to that snapshot.
export function resolveTireSurfaceInteraction(
  surfaceMaterial: SurfaceMaterialReference,
  tireCompound: TireCompoundReference,
) {
  const interaction = getApprovedTireSurfaceInteraction({
    derivationVersion: 1,
    surfaceMaterial,
    tireCompound,
  });
  if (!interaction)
    throw new Error("The tire and surface interaction is unavailable.");
  return interaction;
}

export type TireSurfaceInteractionProfile = {
  peakGripCoefficient: number;
  peakSlipAngleDegrees: number;
  rollingResistanceCoefficient: number;
  slidingGripCoefficient: number;
  slidingSlipAngleDegrees: number;
  /** Standing stems' drag on a wheel's travel, s/m (none on mown ground). */
  stemDragCoefficient?: number;
};

const defaultInteraction = getApprovedTireSurfaceInteraction({
  derivationVersion: 1,
  surfaceMaterial: STANDARD_COURSE_SURFACE,
  tireCompound: STANDARD_TIRE_COMPOUND,
});

if (!defaultInteraction) {
  throw new Error("The default tire and surface interaction is unavailable.");
}

export const DEFAULT_TIRE_SURFACE_INTERACTION: TireSurfaceInteractionProfile =
  Object.freeze({
    peakGripCoefficient: defaultInteraction.peakGripCoefficient,
    peakSlipAngleDegrees: defaultInteraction.peakSlipAngleDegrees,
    rollingResistanceCoefficient:
      defaultInteraction.rollingResistanceCoefficient,
    slidingGripCoefficient: defaultInteraction.slidingGripCoefficient,
    slidingSlipAngleDegrees: defaultInteraction.slidingSlipAngleDegrees,
  });
