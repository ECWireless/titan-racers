import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { buildLongeronCrossingBlockout } from "../src/game/course/longeron-crossing-blockout";

/**
 * Rebuilds Longeron Crossing's bundled seed from its layout:
 *
 *   pnpm course:longeron-crossing
 *
 * The seed is written first, in key order, so the course schema (which loads
 * every bundled seed) can validate it; then it is rewritten in the schema's
 * canonical form, which also normalizes gate directions. A layout the schema
 * refuses puts the previous seed back.
 */
const SEED = path.resolve(
  import.meta.dirname,
  "../src/game/course/longeron-crossing.v13.json",
);

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, child]) => [key, sorted(child)]),
    );
  }
  return value;
}

async function main() {
  const document = buildLongeronCrossingBlockout();
  const previous = existsSync(SEED) ? readFileSync(SEED, "utf8") : null;
  writeFileSync(SEED, `${JSON.stringify(sorted(document), null, 2)}\n`);
  let written: string;
  try {
    const { serializeCourseDocument } = await import(
      "../src/game/course/course-document"
    );
    written = serializeCourseDocument(document);
    // Canonical form is a fixed point: serializing it again changes nothing.
    if (serializeCourseDocument(JSON.parse(written)) !== written) {
      throw new Error("The seed's canonical form is not stable.");
    }
    writeFileSync(SEED, written);
  } catch (error) {
    if (previous !== null) writeFileSync(SEED, previous);
    throw error;
  }
  console.log(
    `${path.relative(process.cwd(), SEED)}: ${document.objects.length} objects, ` +
      `${document.checkpoints.length} checkpoints${previous === written ? " (unchanged)" : ""}`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
