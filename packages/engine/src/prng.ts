/** Small deterministic PRNG (mulberry32); returns a function yielding floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic integer in [0, n) derived from `seed` and a `salt` (e.g. the leg number). */
export function seededIndex(seed: number, salt: number, n: number): number {
  const rnd = mulberry32((seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0);
  rnd(); // discard first value: nearby seeds give correlated first outputs
  return Math.floor(rnd() * n);
}
