import { describe, expect, it } from "vitest";

// Skipping room walls in traceOccluded relies on the room being the convex hull.
// Validate that scene-data invariant independently of the shader.
import type { Vec3 } from "@/gi/math";
import { add, normalize, scale, sub, vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import { makeCornellKnotMesh } from "@/gi/mesh-shapes";
import { traceMeshOccluded } from "@/gi/mesh-trace";
import {
  intersectQuad,
  originOffset,
  visibleSegmentLength,
} from "@/gi/ray-quad.test-helper";
import type { Quad } from "@/gi/scene";
import {
  BLACK_SKY,
  buildCornellKnotScene,
  buildScene,
  CORNELL_KNOT_PEDESTAL_TOP,
  NO_SUN,
  SCENE_VARIANTS,
  sceneBounds,
  sunDirection,
} from "@/gi/scene";

const SEGMENTS = 200_000;
const T_FAR = 1e20;

const requireQuad = (quads: readonly Quad[], index: number): Quad => {
  const quad = quads[index];
  if (quad === undefined) throw new Error(`missing quad at ${String(index)}`);
  return quad;
};

/** Mirrors `safeInverse` / `segmentHitsBounds` in `scene.wgsl`. */
const safeInverse = (v: number) =>
  Math.abs(v) < 1e-30 ? (v < 0 ? -1e30 : 1e30) : 1 / v;

const segmentHitsBounds = (
  lo: Vec3,
  hi: Vec3,
  ro: Vec3,
  invRd: Vec3,
  tMax: number,
): boolean => {
  const axes = ["x", "y", "z"] as const;
  let enter = originOffset(ro);
  let exit = tMax;
  for (const axis of axes) {
    const a = (lo[axis] - ro[axis]) * invRd[axis];
    const b = (hi[axis] - ro[axis]) * invRd[axis];
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  return enter <= exit;
};

/** Fixed sequence so a counter-example is reproducible from the seed. */
const lcg = (state: number) => () => {
  state = (state * 1103515245 + 12345) & 0x7fffffff;
  return state / 0x7fffffff;
};

/** Starts the probe far enough above the quad to clear the nearest hit a ray accepts. */
const CLEARANCE_IN_OFFSETS = 4;

const CLOSED_VARIANTS = SCENE_VARIANTS.filter(
  (variant) => buildScene(variant).closed,
);
const QUAD_VARIANTS = SCENE_VARIANTS.filter(
  (variant) => buildScene(variant).quads.length > 0,
);

describe("clustered traversal", () => {
  // Only a closed scene declares walls a shadow ray may skip; an open scene
  // tests every quad, so there is nothing to prove for it here.
  it.each([...CLOSED_VARIANTS])(
    "never lets a wall block a surface-to-surface segment (%s)",
    (variant) => {
      const { quads, occluderCount } = buildScene(variant);
      const walls = quads.slice(occluderCount);
      const rnd = lcg(123456789);
      // A ray can only leave a face whose outward normal points into the room;
      // the block faces lying flat on the floor are unreachable.
      const reachable = quads.filter((q) => {
        const centre = add(q.origin, scale(add(q.u, q.v), 0.5));
        const lifted = add(centre, scale(q.normal, originOffset(centre)));
        return (
          lifted.x > 0 &&
          lifted.x < 1 &&
          lifted.y > 0 &&
          lifted.y < 1 &&
          lifted.z > 0 &&
          lifted.z < 1
        );
      });
      const pointOn = (q: Quad) =>
        add(q.origin, add(scale(q.u, rnd()), scale(q.v, rnd())));
      const pick = () => {
        const quad = reachable[Math.floor(rnd() * reachable.length)];
        if (quad === undefined) throw new Error("no reachable faces");
        return quad;
      };

      // Counted rather than asserted per wall: 1.2M assertions time out, and
      // the first counter-example is what the failure needs to report anyway.
      let tested = 0;
      let blocked: string | null = null;
      for (let i = 0; i < SEGMENTS; i++) {
        const from = pick();
        const surfacePoint = pointOn(from);
        const origin = add(
          surfacePoint,
          scale(from.normal, originOffset(surfacePoint)),
        );
        const destination = pointOn(pick());
        const delta = sub(destination, origin);
        const distance = Math.hypot(delta.x, delta.y, delta.z);
        const tMax = visibleSegmentLength(surfacePoint, destination);
        if (distance < 1e-5 || tMax <= originOffset(origin)) continue;
        const direction = normalize(delta);
        tested++;
        for (const wall of walls) {
          if (
            intersectQuad(wall, origin, direction, tMax) > 0 &&
            blocked === null
          ) {
            blocked = `${JSON.stringify(origin)} -> ${JSON.stringify(destination)}`;
          }
        }
      }
      expect(blocked).toBeNull();
      expect(tested).toBeGreaterThan(SEGMENTS / 2);
    },
  );

  it.each(QUAD_VARIANTS)(
    "answers exactly as an unclustered sweep would (%s)",
    (variant) => {
      const { quads, occluderCount, clusters, occluderClusterCount } =
        buildScene(variant);
      const occluders = quads.slice(0, occluderCount);
      const occluderClusters = clusters.slice(0, occluderClusterCount);
      const rnd = lcg(987654321);
      const anyHit = (ro: Vec3, rd: Vec3, tMax: number) =>
        occluders.some((q) => intersectQuad(q, ro, rd, tMax) > 0);
      const clusteredHit = (ro: Vec3, rd: Vec3, tMax: number) => {
        const invRd = vec3(
          safeInverse(rd.x),
          safeInverse(rd.y),
          safeInverse(rd.z),
        );
        return occluderClusters.some((c) => {
          if (!segmentHitsBounds(c.min, c.max, ro, invRd, tMax)) return false;
          return quads
            .slice(c.start, c.start + c.count)
            .some((q) => intersectQuad(q, ro, rd, tMax) > 0);
        });
      };

      // Aim a segment through each quad so sparse occluders are exercised too.
      for (const quad of occluders) {
        const center = add(quad.origin, scale(add(quad.u, quad.v), 0.5));
        const height = CLEARANCE_IN_OFFSETS * originOffset(center);
        const origin = add(center, scale(quad.normal, height));
        const direction = scale(quad.normal, -1);
        expect(clusteredHit(origin, direction, 2 * height)).toBe(true);
      }

      let disagreements = 0;
      for (let i = 0; i < SEGMENTS; i++) {
        // Free-flying segments, not just surface pairs: the bound has to be
        // right for grazing and axis-aligned directions too.
        const ro = vec3(rnd(), rnd(), rnd());
        const to = vec3(rnd(), rnd(), rnd());
        const delta = sub(to, ro);
        const distance = Math.hypot(delta.x, delta.y, delta.z);
        if (distance < 1e-5) continue;
        const rd = normalize(delta);
        if (anyHit(ro, rd, distance) !== clusteredHit(ro, rd, distance)) {
          disagreements++;
        }
      }
      expect(disagreements).toBe(0);
    },
  );

  // Closest hit rejects a cluster against the running best `t`, not just the
  // ray line, so the comparison has to be against a flat nearest-hit sweep.
  it.each(QUAD_VARIANTS)(
    "finds the same nearest hit as an unclustered sweep would (%s)",
    (variant) => {
      const { quads, clusters, closed } = buildScene(variant);
      const rnd = lcg(24681357);
      const flatNearest = (ro: Vec3, rd: Vec3) => {
        let best = -1;
        let bestT = T_FAR;
        quads.forEach((q, i) => {
          const t = intersectQuad(q, ro, rd, bestT);
          if (t > 0) {
            bestT = t;
            best = i;
          }
        });
        return best;
      };
      const clusteredNearest = (ro: Vec3, rd: Vec3) => {
        const invRd = vec3(
          safeInverse(rd.x),
          safeInverse(rd.y),
          safeInverse(rd.z),
        );
        let best = -1;
        let bestT = T_FAR;
        for (const c of clusters) {
          if (!segmentHitsBounds(c.min, c.max, ro, invRd, bestT)) continue;
          for (let i = c.start; i < c.start + c.count; i++) {
            const t = intersectQuad(requireQuad(quads, i), ro, rd, bestT);
            if (t > 0) {
              bestT = t;
              best = i;
            }
          }
        }
        return best;
      };

      let hits = 0;
      let disagreements = 0;
      for (let i = 0; i < SEGMENTS; i++) {
        const ro = vec3(rnd(), rnd(), rnd());
        const delta = vec3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5);
        const distance = Math.hypot(delta.x, delta.y, delta.z);
        if (distance < 1e-5) continue;
        const rd = normalize(delta);
        const flat = flatNearest(ro, rd);
        if (flat !== clusteredNearest(ro, rd)) disagreements++;
        else if (flat >= 0) hits++;
      }
      expect(disagreements).toBe(0);
      expect(hits).toBeGreaterThan(SEGMENTS * (closed ? 0.5 : 0.4));
    },
  );

  it.each([...CLOSED_VARIANTS])(
    "keeps every quad inside the room, which is what makes it convex (%s)",
    (variant) => {
      for (const quad of buildScene(variant).quads) {
        for (const corner of [
          quad.origin,
          add(quad.origin, quad.u),
          add(quad.origin, quad.v),
          add(quad.origin, add(quad.u, quad.v)),
        ]) {
          for (const axis of ["x", "y", "z"] as const) {
            expect(corner[axis]).toBeGreaterThanOrEqual(
              sceneBounds.min[axis] - 1e-9,
            );
            expect(corner[axis]).toBeLessThanOrEqual(
              sceneBounds.max[axis] + 1e-9,
            );
          }
        }
      }
    },
  );
});

/** Mirrors `traceEnvironmentOccluded`: every quad, no closed-room shortcut. */
const sunOccluded = (quads: readonly Quad[], origin: Vec3, toSun: Vec3) =>
  quads.some((quad) => intersectQuad(quad, origin, toSun, T_FAR) > 0);

/** What `traceOccluded` tests: the occluders only, the walls dropped. */
const occludedByOccluders = (
  scene: ReturnType<typeof buildScene>,
  origin: Vec3,
  direction: Vec3,
) =>
  scene.quads
    .slice(0, scene.occluderCount)
    .some((quad) => intersectQuad(quad, origin, direction, T_FAR) > 0);

describe("sun shadow ray", () => {
  const up = vec3(0, 1, 0);

  it("is blocked by the ceiling of a closed room, which the wall shortcut would skip", () => {
    const classic = buildScene("classic");
    const origin = vec3(0.2, 0.5, 0.8);
    expect(sunOccluded(classic.quads, origin, up)).toBe(true);
    expect(occludedByOccluders(classic, origin, up)).toBe(false);
  });

  it("is not blocked through the window of windowRoom", () => {
    const { quads } = buildScene("windowRoom");
    const origin = vec3(0.5, 0.55, 0.5);
    const toWindow = normalize(sub(vec3(0, 0.55, 0.5), origin));
    expect(sunOccluded(quads, origin, toWindow)).toBe(false);
  });

  it("is blocked by the window-side wall away from the opening", () => {
    const { quads } = buildScene("windowRoom");
    const origin = vec3(0.5, 0.55, 0.5);
    const towardWall = normalize(sub(vec3(0, 0.1, 0.5), origin));
    expect(sunOccluded(quads, origin, towardWall)).toBe(true);
    const oblique = normalize(sub(vec3(0, 0.55, 0.05), origin));
    expect(sunOccluded(quads, origin, oblique)).toBe(true);
  });

  it("reaches the floor only through the window at the default sun", () => {
    const scene = buildScene("windowRoom");
    const toSun = sunDirection(scene.sun.azimuthDeg, scene.sun.elevationDeg);
    const lit = vec3(0.4, 1e-3, 0.68);
    expect(sunOccluded(scene.quads, lit, toSun)).toBe(false);
    const behindWall = vec3(0.95, 1e-3, 0.1);
    expect(sunOccluded(scene.quads, behindWall, toSun)).toBe(false);
    if (scene.mesh === undefined) throw new Error("Expected the mirror walls");
    expect(traceMeshOccluded(scene.mesh, behindWall, toSun, T_FAR)).toBe(true);
    expect(traceMeshOccluded(scene.mesh, lit, toSun, T_FAR)).toBe(false);
  });
});

it("keeps the ceiling light in the shadow traversal and skips the six walls with a mesh inside", () => {
  const mesh = makeSceneMesh(makeCornellKnotMesh(CORNELL_KNOT_PEDESTAL_TOP));
  const scene = buildCornellKnotScene(mesh);
  const classic = buildScene("classic");
  expect(scene.mesh).toBe(mesh);
  expect(scene.closed).toBe(true);
  expect(scene.sky).toEqual(BLACK_SKY);
  expect(scene.sun).toEqual(NO_SUN);
  expect(scene.lights).toEqual([{ quadIndex: 6, selectPdf: 1, cdf: 1 }]);
  expect(scene.occluderCount).toBe(7);
  expect(scene.occluderClusterCount).toBe(2);
  expect(scene.clusters.map(({ start, count }) => ({ start, count }))).toEqual([
    { start: 0, count: 6 },
    { start: 6, count: 1 },
    { start: 7, count: 6 },
  ]);
  expect(scene.quads.slice(-7)).toEqual(classic.quads.slice(-7));
  expect(mesh.mesh.positions.every((v) => v >= 0 && v <= 1)).toBe(true);

  const up = vec3(0, 1, 0);
  const underCeiling = vec3(0.2, 0.5, 0.8);
  expect(sunOccluded(scene.quads, underCeiling, up)).toBe(true);
  expect(occludedByOccluders(scene, underCeiling, up)).toBe(false);
  expect(occludedByOccluders(scene, vec3(0.5, 0.8, 0.5), up)).toBe(true);
});
