/** The coverage a bough's leaf spray is drawn to, of its coverage image's red. */
export const BOUGHS_CUT = 0.3;
/**
 * How many times over each level of a crown's coverage covers (`crowns`),
 * full size first; the last, all smaller levels. The three largest, which
 * a crown within some 10 m is drawn from, as the boughs' own.
 */
const CROWN_FILL = [1, 1, 1, 2, 3] as const;

/** A crown's coverage, every level's pixels, full size first. */
export type CrownCoverageLevels = { levels: Uint8Array[]; size: number };

/**
 * The boughs' coverage for great trees' crowns, made once a page with the
 * images (loadCourseSurfaceImages; at home, or in the race's load on a
 * page opened straight into a race): the levels it
 * covers as the boughs do (CROWN_FILL's leading 1s), the image and the
 * browser's own halvings of it; each smaller one box-filtered from the
 * last of those, every texel over BOUGHS_CUT covering CROWN_FILL times as
 * much, up to whole, and those under it as they were, so the same sprays
 * are kept at every distance. Only levels of 64 × 64 and less pass through
 * script. Read back as bytes, which upload unchanged, and kept for a lost
 * WebGL context. Null if the page cannot draw them, and great trees' crowns
 * draw in the plain boughs.
 */
export function createCrownCoverageLevels(image: HTMLImageElement): CrownCoverageLevels | null {
  try {
    return createLevels(image);
  } catch (error) {
    console.error("Unable to make the crowns' coverage", error);
    return null;
  }
}

function createLevels(image: HTMLImageElement): CrownCoverageLevels {
  const kept = CROWN_FILL.findIndex((fill) => fill !== 1);
  const levels: Uint8Array[] = [];
  let size = image.width;
  let shrunk: CanvasImageSource = image;
  let coverage = new Float32Array(0);
  for (let level = 0; level <= kept; level++) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("No 2D canvas");
    context.drawImage(shrunk, 0, 0, size, size);
    const pixels = context.getImageData(0, 0, size, size).data;
    if (level < kept) levels.push(new Uint8Array(pixels.buffer));
    else {
      coverage = new Float32Array(size * size);
      for (let index = 0; index < coverage.length; index++) coverage[index] = pixels[index * 4]!;
    }
    shrunk = canvas;
    if (level < kept) size = Math.max(1, size >> 1);
  }
  const over = BOUGHS_CUT * 255;
  for (let level = kept; ; level++) {
    const fill = CROWN_FILL[Math.min(level, CROWN_FILL.length - 1)]!;
    const bytes = new Uint8Array(size * size * 4);
    for (let index = 0; index < coverage.length; index++) {
      const value = coverage[index]!;
      const covered = Math.round(value >= over ? Math.min(255, value * fill) : value);
      bytes[index * 4] = bytes[index * 4 + 1] = bytes[index * 4 + 2] = covered;
      bytes[index * 4 + 3] = 255;
    }
    levels.push(bytes);
    if (size === 1) break;
    const half = size >> 1;
    const next = new Float32Array(half * half);
    for (let y = 0; y < half; y++) {
      for (let x = 0; x < half; x++) {
        const at = 2 * y * size + 2 * x;
        next[y * half + x] = (coverage[at]! + coverage[at + 1]! + coverage[at + size]! + coverage[at + size + 1]!) / 4;
      }
    }
    [size, coverage] = [half, next];
  }
  return { levels, size: image.width };
}
