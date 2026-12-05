import type { KartAssemblyDocument } from "./kart-assembly-document";
import { RATED_SHOCK_INSTALLATION_RADIANS } from "./kart-component-registry";
import {
  createOfficialKartAssembly,
  type OfficialKartAssemblyConfig,
} from "./official-kart-assembly";

export const HANDLING_KART_ID = "handling-kart";

export const HANDLING_KART_CONFIG = {
  armLength: 0.12,
  axleCenterZ: 0.01,
  chassis: {
    armMount: { x: 0.016, z: 0.01 },
    bumperSize: { x: 0.18, y: 0.02, z: 0.03 },
    equipment: {
      "battery-main": { x: -0.055, yawDegrees: 90, z: -0.04 },
      "brakes-main": { x: 0, z: -0.04 },
      "controller-main": { x: 0.055, z: -0.07 },
      "steering-main": { x: 0, z: -0.098 },
    },
    plate: {
      bottomY: 0.044,
      material: "material.engineering-polymer",
      size: { x: 0.244, y: 0.003, z: 0.31 },
    },
    shockTowerThickness: 0.004,
    topDeck: { bottomY: 0.114, size: { x: 0.04, y: 0.002 } },
    // Raises the dogbones' inner ends so they stay in their slots at full
    // bump. The 5:1's outputs sit 2 mm lower than the 8:1's did, so this
    // keeps them at the height they were.
    transmissionRiser: 0.008,
  },
  frontShockLead: 0.01,
  kartId: HANDLING_KART_ID,
  motionRatio: 0.8,
  name: "Handling Kart",
  practicalDescriptor:
    "Soft tires, a wide track, and a short wheelbase favor quick cornering.",
  suspensionComponentPosition: "shock-midpoint",
  suspensionDefinitionId: "suspension.compliant-long",
  suspensionDefinitionVersion: 3,
  // The same wheel sag as before, with the shock at a 30° installation.
  suspensionRestCompression: 0.006 * Math.cos(RATED_SHOCK_INSTALLATION_RADIANS),
  trackWidth: 0.42,
  transmissionDefinitionId: "transmission.balanced-5to1",
  visualIdentity: {
    accentColor: "#7ee081",
    primaryColor: "#176b5b",
  },
  // Soft tires are this kart's edge: it corners harder than the others.
  wheelDefinitionId: "wheel-tire.small-soft",
  wheelbase: 0.28,
} as const satisfies OfficialKartAssemblyConfig;

/** Returns a fresh Handling Kart assembly containing construction inputs only. */
export function createHandlingKartDocument(
  kartId = HANDLING_KART_ID,
): KartAssemblyDocument {
  return createOfficialKartAssembly(HANDLING_KART_CONFIG, kartId);
}
