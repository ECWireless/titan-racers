/**
 * Keeps the last few things made, by key: for a page's working out that is
 * slow but small, so a kart that goes from one course to the other and back
 * waits for it once.
 */
export function keepLast<Value>(count: number) {
  let kept: Array<{ key: string; value: Value }> = [];
  return (key: string, make: () => Value): Value => {
    const found = kept.find((entry) => entry.key === key) ?? { key, value: make() };
    kept = [found, ...kept.filter((entry) => entry !== found)].slice(0, count);
    return found.value;
  };
}

/** Work done a part at a time, each its own to end wherever it likes, and what it made once all are done. */
export type Parts<Made> = Generator<unknown, Made>;

/** Does all of it at once. */
export function finishParts<Made>(parts: Parts<Made>): Made {
  for (;;) {
    const part = parts.next();
    if (part.done) return part.value;
  }
}

/**
 * Keeps the last few things worked out from a source, each a part at a time
 * and whole or not: so that two courses worked out in turns each go on where
 * they left off. What it gives does more of one for up to `budgetMs` and
 * hands it over once it is whole, undefined until then. A source is the
 * things it is worked out from, never changed: the same ones are known at a
 * glance, others by their `key`.
 */
export function growLast<Source extends readonly unknown[], Made>(
  count: number,
  { grow, key }: { grow: (...source: Source) => Parts<Made>; key: (...source: Source) => string },
) {
  type Entry = { key: string; left: Parts<Made> | null; made: Made | undefined; source: Source };
  let kept: Entry[] = [];
  return (source: Source, budgetMs = Infinity): Made | undefined => {
    let entry = kept.find((one) => one.source.every((part, at) => part === source[at]));
    if (!entry) {
      const wanted = key(...source);
      entry = kept.find((one) => one.key === wanted) ?? { key: wanted, left: grow(...source), made: undefined, source };
      entry.source = source;
    }
    if (kept[0] !== entry) kept = [entry, ...kept.filter((one) => one !== entry)].slice(0, count);
    if (entry.left) {
      const until = performance.now() + budgetMs;
      try {
        for (;;) {
          const part = entry.left.next();
          if (part.done) {
            entry.left = null;
            entry.made = part.value;
            break;
          }
          if (performance.now() >= until) return undefined;
        }
      } catch (error) {
        // Part done for good: the next to ask begins again.
        kept = kept.filter((one) => one !== entry);
        throw error;
      }
    }
    return entry.made;
  };
}
