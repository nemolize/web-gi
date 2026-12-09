const lattice = (x: number, z: number, seed: number): number => {
  const key = Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^ seed;
  const mixed = Math.imul(key ^ (key >>> 16), 0x45d9f3b);
  const hash = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 0x80000000 - 1;
};

export const smoothstep = (t: number): number => t * t * (3 - 2 * t);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Value noise in [-1, 1]. Only integer hashing and arithmetic, so a seed gives the same bits everywhere. */
export const valueNoise = (x: number, z: number, seed: number): number => {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const tx = smoothstep(x - ix);
  const tz = smoothstep(z - iz);
  return mix(
    mix(lattice(ix, iz, seed), lattice(ix + 1, iz, seed), tx),
    mix(lattice(ix, iz + 1, seed), lattice(ix + 1, iz + 1, seed), tx),
    tz,
  );
};

const OCTAVE_WEIGHT_SUM = 1.75;

export const fractalNoise = (x: number, z: number, seed: number): number =>
  (valueNoise(x, z, seed) +
    0.5 * valueNoise(x * 2, z * 2, seed + 1) +
    0.25 * valueNoise(x * 4, z * 4, seed + 2)) /
  OCTAVE_WEIGHT_SUM;
