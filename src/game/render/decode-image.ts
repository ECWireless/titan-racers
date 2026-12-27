const waiting = new Set<() => void>();

/**
 * Decodes an image element. Image elements, not ImageBitmaps: PlayCanvas
 * avoids ImageBitmap uploads on Safari.
 */
export async function decodeImage(url: string) {
  const image = new Image();
  image.src = url;
  let letGo = () => {};
  const gone = new Promise<never>((_, reject) => {
    letGo = () => {
      reject(new Error(`Gave up waiting for ${url}`));
      // Its request too, or the next for the same picture would share it.
      image.src = "";
    };
  });
  waiting.add(letGo);
  try {
    await Promise.race([image.decode(), gone]);
  } finally {
    waiting.delete(letGo);
  }
  return image;
}

/** Fails every picture still waited for, so that whoever asks next asks afresh: one that never answers would keep them all waiting. */
export function letGoOfImages() {
  [...waiting].forEach((letGo) => letGo());
}
