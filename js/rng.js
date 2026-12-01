// Randomness helpers.
// World generation MUST be deterministic (same seed -> same world), so it uses hash2/seeded.
// Moment-to-moment gameplay rolls (damage, drops) just use Math.random.

function mix(h) {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** Deterministic hash of an integer coordinate -> float in [0, 1). */
export function hash2(x, y, seed) {
  let h = mix((seed | 0) + 0x9e3779b9);
  h = mix(h ^ (x | 0));
  h = mix(h + Math.imul(y | 0, 0x27d4eb2d));
  return (h >>> 0) / 4294967296;
}

/** Deterministic string hash -> uint32. */
export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Seeded PRNG (mulberry32). Returns a function like Math.random. */
export function seeded(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];
export const ri = (a, b, r = Math.random) => a + Math.floor(r() * (b - a + 1));

export function shuffle(arr, r = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
