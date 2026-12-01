// Deterministic 32-bit PRNG and partial Fisher-Yates sampling.
// Pure functions with boundary validation.

/**
 * Mulberry32 deterministic PRNG returning values in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let state = Number.isFinite(seed) ? seed >>> 0 : 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic sampling without replacement using sparse partial Fisher-Yates.
 * Returns indices sorted in ascending order, bounded to [0, total - 1].
 */
export function sampleIndices(total: number, size: number, seed: number): number[] {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const safeSize = Number.isFinite(size)
    ? Math.max(0, Math.min(safeTotal, Math.floor(size)))
    : 0;

  if (safeSize === 0) {
    return [];
  }

  if (safeSize === safeTotal) {
    const all = new Array<number>(safeTotal);
    for (let i = 0; i < safeTotal; i++) {
      all[i] = i;
    }
    return all;
  }

  const rng = mulberry32(seed);
  const result = new Array<number>(safeSize);
  const swapped = new Map<number, number>();

  for (let i = 0; i < safeSize; i++) {
    const j = i + Math.floor(rng() * (safeTotal - i));
    const valJ = swapped.get(j) ?? j;
    const valI = swapped.get(i) ?? i;
    swapped.set(j, valI);
    result[i] = valJ;
  }

  result.sort((a, b) => a - b);
  return result;
}
