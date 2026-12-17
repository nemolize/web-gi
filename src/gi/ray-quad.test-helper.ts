import type { Vec3 } from "@/gi/math";
import { add, dot, scale, sub } from "@/gi/math";
import type { Quad } from "@/gi/scene";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

const F32_ULP = wgslConstant(commonWgsl, "F32_ULP");
const ORIGIN_OFFSET_ULPS = wgslConstant(commonWgsl, "ORIGIN_OFFSET_ULPS");
const ORIGIN_MIN_MAGNITUDE = wgslConstant(commonWgsl, "ORIGIN_MIN_MAGNITUDE");
const ORIGIN_MIN_COSINE = wgslConstant(commonWgsl, "ORIGIN_MIN_COSINE");

/** Mirrors `originOffset` in `common.wgsl`. */
export const originOffset = (p: Vec3): number =>
  ORIGIN_OFFSET_ULPS *
  F32_ULP *
  Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z), ORIGIN_MIN_MAGNITUDE);

/** Mirrors `offsetAlongRay` in `common.wgsl`. */
export const offsetAlongRay = (p: Vec3, n: Vec3, dir: Vec3): Vec3 =>
  add(
    p,
    scale(
      dir,
      originOffset(p) / Math.max(Math.abs(dot(n, dir)), ORIGIN_MIN_COSINE),
    ),
  );

/** Mirrors `visibleSegmentLength` in `common.wgsl`. */
export const visibleSegmentLength = (a: Vec3, b: Vec3): number =>
  Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) -
  originOffset(a) -
  originOffset(b);

/** Mirrors `intersectQuad` in `scene.wgsl`. */
export const intersectQuad = (
  q: Quad,
  ro: Vec3,
  rd: Vec3,
  tMax: number,
): number => {
  const denom = dot(q.normal, rd);
  if (Math.abs(denom) < 1e-9) return -1;
  const t = dot(q.normal, sub(q.origin, ro)) / denom;
  if (t <= originOffset(ro) || t >= tMax) return -1;
  const p = sub(add(ro, scale(rd, t)), q.origin);
  const a = dot(p, q.u) / dot(q.u, q.u);
  if (a < 0 || a > 1) return -1;
  const b = dot(p, q.v) / dot(q.v, q.v);
  if (b < 0 || b > 1) return -1;
  return t;
};
