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
