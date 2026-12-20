export const MAP_X = 82;
export const MAP_Z_NORTH = -112;
export const MAP_Z_SOUTH = 52;

export const AVENUE = {
  z: 3,
  halfWidth: 3.5,
  x0: -MAP_X,
  x1: MAP_X,
} as const;

export const MILLS: readonly (readonly [number, number])[] = [
  [-36.5, 12],
  [36.5, 12],
];

export const MILL_WIDTH = 6.4;
export const MILL_DEPTH = 5;

export const MILL_HILL = {
  x: 50,
  z: 16,
  rx: 13,
  rz: 16,
  height: 5.5,
} as const;

export const millHillRaw = (x: number, z: number): number => {
  const t = Math.hypot(
    (Math.abs(x) - MILL_HILL.x) / MILL_HILL.rx,
    (z - MILL_HILL.z) / MILL_HILL.rz,
  );
  return t >= 1 ? 0 : MILL_HILL.height * 0.5 * (1 + Math.cos(Math.PI * t));
};
