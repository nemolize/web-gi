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
