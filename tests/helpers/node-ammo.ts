import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import type * as pc from "playcanvas";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NodeAmmo = Record<string, any>;

/** The vendored Ammo build, in Node: a new one, with memory of its own, each call. */
export async function loadAmmoForNode(): Promise<NodeAmmo> {
  const vendor = join(process.cwd(), "public/vendor/ammo");
  const factory = createRequire(__filename)(join(vendor, "ammo.wasm.js"));
  // The glue keeps its module on `this`, which a strict-mode call leaves unset.
  return factory.call(globalThis, { wasmBinary: readFileSync(join(vendor, "ammo.wasm.wasm")) });
}

/** Gives a headless app's rigid bodies a physics world, as the race's has: Ammo must be on the global by then. */
export function startPhysics(app: pc.AppBase) {
  (app.systems.rigidbody as unknown as { onLibraryLoaded(): void }).onLibraryLoaded();
}
