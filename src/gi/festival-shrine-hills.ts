export type Hill = readonly [
  cx: number,
  cz: number,
  radius: number,
  height: number,
];

export const HILLS: readonly Hill[] = [
  [-70, -100, 26, 20],
  [-40, -104, 24, 18],
  [-8, -106, 28, 24],
  [26, -102, 26, 20],
  [58, -100, 26, 19],
  [80, -96, 18, 15],
];

export const HILL_BASE = -2;
export const HILL_TOP_RATIO = 0.18;

export const hillHeight = (x: number, z: number): number => {
  let best = 0;
  for (const [cx, cz, radius, height] of HILLS) {
    const d = Math.hypot(x - cx, z - cz);
    const t = (radius - d) / (radius * (1 - HILL_TOP_RATIO));
    if (t <= 0) continue;
    best = Math.max(best, HILL_BASE + (height - HILL_BASE) * Math.min(1, t));
  }
  return best;
};
