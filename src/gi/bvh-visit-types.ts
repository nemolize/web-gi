export const BVH_RAY_TYPES = [
  "primaryClosest",
  "secondaryClosest",
  "finiteVisibility",
  "environmentVisibility",
] as const;
export type BvhRayType = (typeof BVH_RAY_TYPES)[number];

export type BvhVisitCount = {
  readonly rays: number;
  readonly visits: number;
  readonly visitsPerRay: number;
};
