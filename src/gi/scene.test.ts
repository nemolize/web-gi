import { describe, expect, it } from "vitest";

import { checksum } from "@/gi/checksum.test-helper";
import type { Vec3 } from "@/gi/math";
import { add, dot, length, normalize, scale, sub, vec3 } from "@/gi/math";
import { makeSceneMesh, MESH_TRIANGLE_RECORDS } from "@/gi/mesh";
import { meshLayout } from "@/gi/mesh-pack";
import { intersectQuad } from "@/gi/ray-quad.test-helper";
import type { Quad, Scene } from "@/gi/scene";
import {
  BLACK_SKY,
  buildFurnaceScene,
  buildMeshScene,
  buildScene,
  CLUSTER_STRIDE_BYTES,
  DIFFUSE_SPHERE_KIND,
  FURNACE_SPHERE,
  GLASS_SHAPE_STRIDE_BYTES,
  isInsideRoom,
  LIGHT_STRIDE_BYTES,
  makeBox,
  makeQuad,
  packClusters,
  packGlassShapes,
  packLights,
  packQuads,
  QUAD_STRIDE_BYTES,
  quadCorners,
  SCENE_LABELS,
  SCENE_VARIANTS,
  shapeCount,
  skyRadiance,
  sunDirection,
} from "@/gi/scene";
import { DEFAULT_SETTINGS } from "@/gi/settings";

const NO_EMISSION = { albedo: vec3(1, 1, 1), emission: vec3(0, 0, 0) };

const centreOf = (quad: Quad) =>
  add(quad.origin, scale(add(quad.u, quad.v), 0.5));

const requireAt = <T>(items: readonly T[], index: number): T => {
  const value = items[index];
  if (value === undefined) throw new Error(`missing item at ${String(index)}`);
  return value;
};

describe("makeQuad", () => {
  it("derives the normal from the edge cross product", () => {
    const quad = makeQuad(
      vec3(0, 0, 0),
      vec3(0, 0, 1),
      vec3(1, 0, 0),
      NO_EMISSION,
    );
    expect(quad.normal).toEqual(vec3(0, 1, 0));
    expect(quad.area).toBeCloseTo(1);
  });

  // The shader inverts `p = a*u + b*v` with two independent projections, which
  // is only correct while the edges stay perpendicular.
  it("rejects non-perpendicular edges", () => {
    expect(() =>
      makeQuad(vec3(0, 0, 0), vec3(1, 0, 0), vec3(1, 1, 0), NO_EMISSION),
    ).toThrow("perpendicular");
  });
});

describe("makeBox", () => {
  const centre = vec3(0.4, 0.3, 0.5);
  const half = vec3(0.15, 0.3, 0.12);
  const faces = makeBox(centre, half, 23, NO_EMISSION);

  it("emits six faces", () => {
    expect(faces).toHaveLength(6);
  });

  it("orients every face outwards", () => {
    for (const face of faces) {
      expect(dot(face.normal, sub(centreOf(face), centre))).toBeGreaterThan(0);
    }
  });

  it("keeps every corner on the box surface", () => {
    for (const face of faces) {
      for (const corner of quadCorners(face)) {
        const offset = sub(corner, centre);
        const radius = Math.hypot(half.x, half.y, half.z);
        expect(length(offset)).toBeLessThanOrEqual(radius + 1e-6);
      }
    }
  });
});

const CLOSED_VARIANTS = SCENE_VARIANTS.filter(
  (variant) => buildScene(variant).closed,
);
const OPEN_VARIANTS = SCENE_VARIANTS.filter(
  (variant) => !buildScene(variant).closed,
);

const firstQuadHit = (scene: Scene, origin: Vec3, direction: Vec3) => {
  let bestT = 1e20;
  let best: Quad | null = null;
  for (const quad of scene.quads) {
    const t = intersectQuad(quad, origin, direction, bestT);
    if (t > 0) {
      bestT = t;
      best = quad;
    }
  }
  return best;
};

describe("buildScene", () => {
  it("covers every closed variant and the open ones separately", () => {
    expect(CLOSED_VARIANTS).toHaveLength(7);
    expect(OPEN_VARIANTS).toEqual([
      "windowRoom",
      "sunThroughBlinds",
      "outdoor",
      "sphereField",
      "whiteFurnace",
    ]);
  });

  it("closes the room with inward-facing walls in every closed variant", () => {
    for (const variant of CLOSED_VARIANTS) {
      const { quads, occluderCount } = buildScene(variant);
      const walls = quads.slice(occluderCount);
      expect(walls).toHaveLength(6);
      const interior = vec3(0.5, 0.5, 0.5);
      for (const wall of walls) {
        expect(dot(wall.normal, sub(interior, centreOf(wall)))).toBeGreaterThan(
          0,
        );
      }
    }
  });

  // `traceOccluded` stops at `occluderCount`, so anything a shadow ray must be
  // able to hit has to sort before the walls.
  it("sorts every occluder before the walls in every closed variant", () => {
    for (const variant of CLOSED_VARIANTS) {
      const { quads, occluderCount, lights } = buildScene(variant);
      expect(occluderCount).toBe(quads.length - 6);
      for (const light of lights) {
        expect(light.quadIndex).toBeLessThan(occluderCount);
      }
      for (const occluder of quads.slice(0, occluderCount)) {
        expect(occluder.area).toBeLessThan(1);
        expect(isInsideRoom(centreOf(occluder), 0)).toBe(true);
      }
    }
  });

  it("has no closed shell in an open scene: every quad is an occluder", () => {
    for (const variant of OPEN_VARIANTS) {
      const scene = buildScene(variant);
      expect(scene.occluderCount).toBe(scene.quads.length);
      expect(scene.occluderClusterCount).toBe(scene.clusters.length);
    }
  });

  it("lights every variant with an emissive quad, a sun or a sky", () => {
    for (const variant of SCENE_VARIANTS) {
      const scene = buildScene(variant);
      const sunLit = Math.max(...Object.values(scene.sun.irradiance)) > 0;
      const skyLit =
        Math.max(
          ...Object.values(scene.sky.horizon),
          ...Object.values(scene.sky.zenith),
        ) > 0;
      expect(scene.lights.length > 0 || sunLit || skyLit).toBe(true);
    }
  });

  it("keeps the sky black and the sun off in the existing variants", () => {
    for (const variant of CLOSED_VARIANTS) {
      const { sky, sun } = buildScene(variant);
      expect(sky).toEqual(BLACK_SKY);
      expect(sun.irradiance).toEqual(vec3(0, 0, 0));
    }
  });

  // Recorded from the build before the sky and sun existed; a changed byte here
  // means an existing scene's image can change.
  it.each([
    ["classic", "182c6b1f7e706"],
    ["glassShapes", "17872557c1d8f6"],
    ["manyLights", "1bbd4dbd73b84a"],
    ["doorway", "148b45f9f2c979"],
    ["cove", "14854daf2c6ae9"],
    ["pillars", "125caad747fb68"],
  ] as const)("packs %s to byte-identical buffers", (variant, expected) => {
    const scene = buildScene(variant);
    expect(
      checksum([
        packQuads(scene),
        packClusters(scene),
        packLights(scene),
        packGlassShapes(scene),
      ]),
    ).toBe(expected);
  });

  it("stages clear dielectric sphere and boxes inside the glass scene", () => {
    const scene = buildScene("glassShapes");
    expect(scene.glassShapes).toHaveLength(3);
    const sphere = requireAt(scene.glassShapes, 0);
    const pedestalBox = requireAt(scene.glassShapes, 1);
    const backdropBox = requireAt(scene.glassShapes, 2);
    if (
      sphere.kind !== "sphere" ||
      pedestalBox.kind !== "box" ||
      backdropBox.kind !== "box"
    ) {
      throw new Error("Glass scene must contain the sphere and both boxes");
    }
    expect(sphere.ior).toBeCloseTo(1.52);
    expect(sphere.tint.x).toBeGreaterThan(0.9);
    expect(backdropBox.center).toEqual(vec3(0.5, 0.35, 0.12));
    expect(backdropBox.halfExtents).toEqual(vec3(0.08, 0.34, 0.035));
    expect(backdropBox.tint).toEqual(vec3(1, 1, 1));
    expect(backdropBox.ior).toBeCloseTo(1.52);
    const boxes = [pedestalBox, backdropBox];
    for (const axis of ["x", "y", "z"] as const) {
      expect(sphere.center[axis] - sphere.radius).toBeGreaterThanOrEqual(0);
      expect(sphere.center[axis] + sphere.radius).toBeLessThanOrEqual(1);
      for (const box of boxes) {
        expect(box.center[axis] - box.halfExtents[axis]).toBeGreaterThanOrEqual(
          0,
        );
        expect(box.center[axis] + box.halfExtents[axis]).toBeLessThanOrEqual(1);
      }
    }
    const pedestalTop = Math.max(
      ...scene.quads
        .slice(0, 6)
        .flatMap(quadCorners)
        .map((corner) => corner.y),
    );
    expect(
      pedestalBox.center.y - pedestalBox.halfExtents.y - pedestalTop,
    ).toBeGreaterThan(0.005);
    expect(backdropBox.center.y - backdropBox.halfExtents.y).toBeGreaterThan(
      0.005,
    );
    for (const variant of SCENE_VARIANTS.filter(
      (candidate) =>
        candidate !== "glassShapes" &&
        candidate !== "causticsStage" &&
        candidate !== "sphereField",
    )) {
      expect(buildScene(variant).glassShapes).toEqual([]);
    }
  });

  it("rests the caustics stage sphere on a diffuse floor below its only light", () => {
    const scene = buildScene("causticsStage");
    expect(scene.glassShapes).toHaveLength(1);
    expect(scene.lights).toHaveLength(1);
    const sphere = requireAt(scene.glassShapes, 0);
    if (sphere.kind !== "sphere") throw new Error("Expected a glass sphere");
    const light = requireAt(scene.quads, requireAt(scene.lights, 0).quadIndex);
    const lightCenter = centreOf(light);
    expect(lightCenter.x).toBeCloseTo(sphere.center.x);
    expect(lightCenter.z).toBeCloseTo(sphere.center.z);
    expect(lightCenter.y).toBeGreaterThan(sphere.center.y + sphere.radius);
    expect(light.normal.y).toBe(-1);

    const floor = requireAt(scene.quads, scene.occluderCount);
    expect(floor.normal.y).toBe(1);
    expect(floor.origin.y).toBeCloseTo(sphere.center.y - sphere.radius);
    expect(floor.material.albedo.x).toBeGreaterThan(0);
  });

  // The cove emitter is the one that does not face the room: it points at the
  // ceiling, and a flipped normal would light nothing a shadow ray can reach.
  it("aims the cove emitter at the ceiling", () => {
    const scene = buildScene("cove");
    expect(scene.lights).toHaveLength(1);
    const light = requireAt(scene.quads, requireAt(scene.lights, 0).quadIndex);
    expect(light.normal.y).toBeCloseTo(1);
    expect(light.origin.y).toBeLessThan(0.7);
  });

  it("blocks the doorway partition everywhere but the opening", () => {
    const { quads, occluderCount } = buildScene("doorway");
    const occluders = quads.slice(0, occluderCount);
    const crosses = (from: Vec3, to: Vec3): boolean => {
      const delta = sub(to, from);
      const distance = length(delta);
      const direction = scale(delta, 1 / distance);
      return !occluders.some(
        (quad) => intersectQuad(quad, from, direction, distance) > 0,
      );
    };
    expect(crosses(vec3(0.7, 0.3, 0.25), vec3(0.7, 0.3, 0.8))).toBe(true);
    expect(crosses(vec3(0.2, 0.3, 0.25), vec3(0.2, 0.3, 0.8))).toBe(false);
    expect(crosses(vec3(0.7, 0.85, 0.25), vec3(0.7, 0.85, 0.8))).toBe(false);
  });

  it("puts a single emitter on the ceiling in the classic variant", () => {
    const scene = buildScene("classic");
    expect(scene.lights).toHaveLength(1);
    const light = requireAt(scene.quads, requireAt(scene.lights, 0).quadIndex);
    expect(light.normal.y).toBeCloseTo(-1);
    expect(isInsideRoom(centreOf(light), 0)).toBe(true);
  });

  // `pickLight` in scene.wgsl binary-searches this CDF instead of scanning it,
  // which only agrees with the scan while the CDF stays non-decreasing.
  it("picks the same light by binary search as by a front-to-back scan", () => {
    const { lights } = buildScene("manyLights");
    const scan = (u: number) =>
      lights.findIndex((l) => u < l.cdf) === -1
        ? lights.length - 1
        : lights.findIndex((l) => u < l.cdf);
    const search = (u: number) => {
      let lo = 0;
      let hi = lights.length - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (u < requireAt(lights, mid).cdf) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    };
    const probes = [0, 1, ...lights.flatMap((l) => [l.cdf, l.cdf - 1e-7])];
    for (let i = 0; i < 2000; i++) probes.push(i / 2000);
    for (const u of probes) expect(search(u)).toBe(scan(u));
  });

  it("normalises the light selection CDF", () => {
    const scene = buildScene("manyLights");
    expect(scene.lights.length).toBeGreaterThan(1);
    const total = scene.lights.reduce((sum, l) => sum + l.selectPdf, 0);
    expect(total).toBeCloseTo(1);
    expect(scene.lights.at(-1)?.cdf).toBe(1);

    let previous = 0;
    for (const light of scene.lights) {
      expect(light.cdf).toBeGreaterThanOrEqual(previous);
      previous = light.cdf;
    }
  });
});

describe("GPU packing", () => {
  const scene = buildScene("classic");

  it("matches the WGSL struct strides", () => {
    expect(packQuads(scene).byteLength).toBe(
      scene.quads.length * QUAD_STRIDE_BYTES,
    );
    expect(packLights(scene).byteLength).toBe(
      scene.lights.length * LIGHT_STRIDE_BYTES,
    );
  });

  it("writes quad fields at the offsets the shader reads", () => {
    const view = new DataView(packQuads(scene));
    const first = requireAt(scene.quads, 0);
    expect(view.getFloat32(0, true)).toBeCloseTo(first.origin.x);
    expect(view.getFloat32(12, true)).toBeCloseTo(first.area);
    expect(view.getFloat32(48, true)).toBeCloseTo(first.normal.x);
    expect(view.getFloat32(52, true)).toBeCloseTo(first.normal.y);
  });

  it("writes glass shape fields at the offsets the shader reads", () => {
    const glassScene = buildScene("glassShapes");
    const sphere = requireAt(glassScene.glassShapes, 0);
    const box = requireAt(glassScene.glassShapes, 1);
    const backdropBox = requireAt(glassScene.glassShapes, 2);
    if (
      sphere.kind !== "sphere" ||
      box.kind !== "box" ||
      backdropBox.kind !== "box"
    ) {
      throw new Error("Glass shapes are not staged in the expected order");
    }
    const view = new DataView(packGlassShapes(glassScene));
    expect(view.byteLength).toBe(GLASS_SHAPE_STRIDE_BYTES * 3);
    expect(view.getFloat32(0, true)).toBeCloseTo(sphere.center.x);
    expect(view.getFloat32(12, true)).toBe(0);
    expect(view.getFloat32(28, true)).toBeCloseTo(sphere.radius);
    expect(view.getFloat32(32, true)).toBeCloseTo(sphere.tint.x);
    expect(view.getFloat32(44, true)).toBeCloseTo(sphere.ior);
    expect(view.getFloat32(60, true)).toBe(1);
    expect(view.getFloat32(64, true)).toBeCloseTo(box.halfExtents.x);
    expect(view.getFloat32(92, true)).toBeCloseTo(box.ior);
    expect(view.getFloat32(108, true)).toBe(1);
    expect(view.getFloat32(128, true)).toBeCloseTo(backdropBox.tint.x);
    expect(view.getFloat32(140, true)).toBeCloseTo(backdropBox.ior);
    expect(packGlassShapes(scene).byteLength).toBe(GLASS_SHAPE_STRIDE_BYTES);
  });

  // `intersectQuad` multiplies by these instead of dividing by the edge lengths
  // it would otherwise recompute per ray. Dropping them here reads as a black
  // screen, not as a packing error.
  it("packs the inverse squared edge lengths into the u and v w lanes", () => {
    const view = new DataView(packQuads(scene));
    for (const [i, quad] of scene.quads.entries()) {
      const base = i * QUAD_STRIDE_BYTES;
      expect(view.getFloat32(base + 28, true)).toBeCloseTo(
        1 / dot(quad.u, quad.u),
      );
      expect(view.getFloat32(base + 44, true)).toBeCloseTo(
        1 / dot(quad.v, quad.v),
      );
    }
  });

  // Both traversals skip a cluster's whole run when they miss its bound, so the
  // bound containing every corner is what keeps that skip exact.
  it("bounds every quad inside its cluster and covers them all", () => {
    for (const variant of SCENE_VARIANTS) {
      const { quads, clusters } = buildScene(variant);
      let expectedStart = 0;
      for (const cluster of clusters) {
        expect(cluster.start).toBe(expectedStart);
        expect(cluster.count).toBeGreaterThan(0);
        for (const quad of quads.slice(
          cluster.start,
          cluster.start + cluster.count,
        )) {
          for (const corner of quadCorners(quad)) {
            for (const axis of ["x", "y", "z"] as const) {
              expect(corner[axis]).toBeGreaterThanOrEqual(cluster.min[axis]);
              expect(corner[axis]).toBeLessThanOrEqual(cluster.max[axis]);
            }
          }
        }
        expectedStart += cluster.count;
      }
      expect(expectedStart).toBe(quads.length);
    }
  });

  it("packs cluster bounds and runs at the offsets the shader reads", () => {
    const scene = buildScene("manyLights");
    const view = new DataView(packClusters(scene));
    expect(view.byteLength).toBe(scene.clusters.length * CLUSTER_STRIDE_BYTES);
    scene.clusters.forEach((cluster, i) => {
      const base = i * CLUSTER_STRIDE_BYTES;
      expect(view.getFloat32(base, true)).toBeCloseTo(cluster.min.x);
      expect(view.getFloat32(base + 12, true)).toBe(cluster.start);
      expect(view.getFloat32(base + 16, true)).toBeCloseTo(cluster.max.x);
      expect(view.getFloat32(base + 28, true)).toBe(cluster.count);
    });
  });

  it("writes the light index as an unsigned integer", () => {
    const view = new DataView(packLights(scene));
    expect(view.getUint32(0, true)).toBe(requireAt(scene.lights, 0).quadIndex);
    expect(view.getFloat32(4, true)).toBeCloseTo(1);
  });

  it("packs mixed lights by emitted power and resolves emissive BVH records to their sampling surfaces", () => {
    const greyLight = (value: number) => ({
      ...NO_EMISSION,
      emission: vec3(value, value, value),
    });
    const rectangle = makeQuad(
      vec3(0, 3, 0),
      vec3(1, 0, 0),
      vec3(0, 0, 1),
      greyLight(1),
    );
    const built = makeSceneMesh({
      positions: new Float32Array([
        0,
        2,
        0,
        2,
        2,
        0,
        0,
        2,
        1, // area 1, radiance 4
        0,
        2,
        0,
        4,
        2,
        0,
        0,
        2,
        1, // area 2, radiance 2
        0,
        2,
        0,
        1,
        2,
        0,
        2,
        2,
        0, // degenerate
        0,
        1,
        0,
        2,
        1,
        0,
        0,
        1,
        1, // diffuse
      ]),
      materialIds: new Uint32Array([0, 1, 0, 2]),
      materials: [greyLight(4), greyLight(2), NO_EMISSION],
    });
    const mesh = {
      ...built,
      bvh: { ...built.bvh, order: new Uint32Array([3, 1, 2, 0]) },
    };
    const mixed = buildMeshScene(mesh, [[rectangle]]);
    expect(mixed.quads).toHaveLength(1);
    expect(mixed.lights).toHaveLength(3);
    const lights = new DataView(packLights(mixed));
    const surfaces = new DataView(packQuads(mixed));
    const clusters = new Float32Array(packClusters(mixed));
    const { triangles } = meshLayout(mesh, mixed.clusters.length);
    expect(surfaces.byteLength).toBe(3 * QUAD_STRIDE_BYTES);
    expect(lights.getFloat32(8, true)).toBeCloseTo(1 / 9);
    expect(lights.getFloat32(2 * LIGHT_STRIDE_BYTES + 4, true)).toBe(1);

    mesh.bvh.order.forEach((source, index) => {
      const material =
        clusters[(triangles + index * MESH_TRIANGLE_RECORDS) * 8 + 3];
      if (source >= 2) {
        expect(material).toBe(source === 2 ? 0 : 2);
        return;
      }
      const packedIndex = source === 1 ? 1 : 2;
      expect(material).toBe(-(packedIndex + 1));
      expect(lights.getUint32(packedIndex * LIGHT_STRIDE_BYTES, true)).toBe(
        packedIndex,
      );
      expect(
        lights.getFloat32(packedIndex * LIGHT_STRIDE_BYTES + 8, true),
      ).toBeCloseTo(4 / 9);
      const base = packedIndex * QUAD_STRIDE_BYTES;
      expect(surfaces.getFloat32(base + 12, true)).toBe(source + 1);
      expect(surfaces.getFloat32(base + 52, true)).toBe(-1);
      expect(surfaces.getFloat32(base + 60, true)).toBe(1);
      expect(surfaces.getFloat32(base + 80, true)).toBe(source === 0 ? 4 : 2);
    });
  });
});

describe("sky and sun", () => {
  const sky = {
    horizon: vec3(1, 0.5, 0.25),
    zenith: vec3(0.1, 0.2, 0.9),
  };

  it("is the horizon colour at and below the horizon", () => {
    expect(skyRadiance(sky, vec3(1, 0, 0))).toEqual(sky.horizon);
    expect(skyRadiance(sky, normalize(vec3(0.3, -0.6, 0.2)))).toEqual(
      sky.horizon,
    );
    expect(skyRadiance(sky, vec3(0, -1, 0))).toEqual(sky.horizon);
  });

  it("is the zenith colour straight up", () => {
    expect(skyRadiance(sky, vec3(0, 1, 0))).toEqual(sky.zenith);
  });

  it("mixes linearly in between", () => {
    const mid = skyRadiance(sky, vec3(0, 0.5, 0));
    expect(mid.x).toBeCloseTo(0.55);
    expect(mid.y).toBeCloseTo(0.35);
    expect(mid.z).toBeCloseTo(0.575);
  });

  it("is uniform when the horizon and zenith colours match", () => {
    const flat = { horizon: vec3(0.25, 0.5, 1), zenith: vec3(0.25, 0.5, 1) };
    for (const direction of [vec3(0, 1, 0), vec3(0, -1, 0), vec3(1, 0, 0)]) {
      expect(skyRadiance(flat, direction)).toEqual(flat.horizon);
    }
  });

  it("points the sun at the given azimuth and elevation", () => {
    expect(length(sunDirection(37, 52))).toBeCloseTo(1);
    expect(sunDirection(0, 90).y).toBeCloseTo(1);
    expect(sunDirection(0, 0)).toEqual(vec3(0, 0, 1));
    expect(sunDirection(90, 0).x).toBeCloseTo(1);
  });
});

describe("windowRoom", () => {
  const scene = buildScene("windowRoom");

  it("is a labelled variant of its own", () => {
    expect(SCENE_VARIANTS).toContain("windowRoom");
    expect(SCENE_LABELS.windowRoom).not.toBe("");
  });

  it("has one emissive quad, a sun and a sky", () => {
    expect(
      scene.quads.filter((q) => dot(q.material.emission, vec3(1, 1, 1)) > 0),
    ).toHaveLength(1);
    expect(scene.lights).toHaveLength(1);
    expect(Math.max(...Object.values(scene.sun.irradiance))).toBeGreaterThan(0);
    expect(Math.max(...Object.values(scene.sky.zenith))).toBeGreaterThan(0);
    expect(scene.closed).toBe(false);
  });

  it("lets a ray from the room centre through the window centre escape", () => {
    const origin = vec3(0.5, 0.55, 0.5);
    const direction = normalize(sub(vec3(0, 0.55, 0.5), origin));
    expect(firstQuadHit(scene, origin, direction)).toBeNull();
  });

  it("blocks the same ray where the wall is solid", () => {
    const origin = vec3(0.5, 0.55, 0.5);
    for (const through of [
      vec3(0, 0.1, 0.5),
      vec3(0, 0.9, 0.5),
      vec3(0, 0.55, 0.1),
    ]) {
      expect(
        firstQuadHit(scene, origin, normalize(sub(through, origin))),
      ).not.toBeNull();
    }
  });

  it("puts a sunlit patch on the floor through the window", () => {
    const toSun = sunDirection(
      DEFAULT_SETTINGS.sunAzimuthDeg,
      DEFAULT_SETTINGS.sunElevationDeg,
    );
    let lit = 0;
    let shadowed = 0;
    for (let ix = 0; ix < 20; ix++) {
      for (let iz = 0; iz < 20; iz++) {
        const point = vec3((ix + 0.5) / 20, 1e-3, (iz + 0.5) / 20);
        if (firstQuadHit(scene, point, toSun) === null) lit++;
        else shadowed++;
      }
    }
    expect(lit).toBeGreaterThan(10);
    expect(shadowed).toBeGreaterThan(lit);
  });
});

describe("sunThroughBlinds", () => {
  const scene = buildScene("sunThroughBlinds");

  it("gives each horizontal slat its own shadow-tested cluster", () => {
    const slats = scene.clusters.filter(
      ({ min, max }) =>
        max.x - min.x > 0.01 && max.x - min.x < 0.03 && max.z - min.z > 0.4,
    );
    expect(slats).toHaveLength(9);
    for (const [index, slat] of slats.entries()) {
      expect(slat.count).toBe(6);
      expect(slat.max.y - slat.min.y).toBeLessThan(0.04);
      expect(scene.clusters.indexOf(slat)).toBeLessThan(
        scene.occluderClusterCount,
      );
      if (index > 0) {
        expect(slat.min.y).toBeGreaterThan(requireAt(slats, index - 1).max.y);
      }
    }
  });

  it("alternates direct sun and shadow along the floor and opposite wall", () => {
    const toSun = sunDirection(
      DEFAULT_SETTINGS.sunAzimuthDeg,
      DEFAULT_SETTINGS.sunElevationDeg,
    );
    const countBands = (start: Vec3, end: Vec3) => {
      const lit = Array.from({ length: 80 }, (_, index) => {
        const point = add(start, scale(sub(end, start), index / 79));
        return firstQuadHit(scene, point, toSun) === null;
      });
      return lit.filter((visible, index) => visible && lit[index - 1] !== true)
        .length;
    };
    expect(
      countBands(vec3(0.3, 0.221, 0.5), vec3(0.7, 0.221, 0.5)),
    ).toBeGreaterThanOrEqual(5);
    expect(
      countBands(vec3(0.719, 0.24, 0.5), vec3(0.719, 0.39, 0.5)),
    ).toBeGreaterThanOrEqual(2);
  });
});

describe("sphereField", () => {
  const scene = buildScene("sphereField");
  const ground = requireAt(scene.quads, 0);
  const spheres = [...scene.diffuseSpheres, ...scene.glassShapes];

  it("builds the same sunlit field with each selection", () => {
    expect(SCENE_LABELS.sphereField).toBe("Sphere field");
    expect(buildScene("sphereField")).toEqual(scene);
    expect(scene.closed).toBe(false);
    expect(scene.quads).toHaveLength(1);
    expect(ground.normal.y).toBeGreaterThan(0.98);
    expect(scene.lights).toEqual([]);
    expect(scene.sky.atmosphere).toBeDefined();
    expect(scene.sun.irradiance.x).toBeGreaterThan(0);
    expect(scene.diffuseSpheres).toHaveLength(210);
    expect(scene.glassShapes.map((shape) => shape.kind)).toEqual([
      "sphere",
      "sphere",
    ]);
  });

  it("keeps spheres on the ground and clear of one another", () => {
    const check = (sphere: (typeof spheres)[number]) => {
      if (!("radius" in sphere)) throw new Error("Expected a sphere");
      return sphere;
    };
    const bodies = spheres.map(check);
    let smallestGap = Infinity;
    for (const [index, sphere] of bodies.entries()) {
      const height = dot(ground.normal, sub(sphere.center, ground.origin));
      expect(height).toBeCloseTo(sphere.radius, 9);
      for (const other of bodies.slice(index + 1)) {
        const gap =
          length(sub(sphere.center, other.center)) -
          sphere.radius -
          other.radius;
        smallestGap = Math.min(gap, smallestGap);
      }
    }
    expect(smallestGap).toBeGreaterThan(0);
  });
});

describe("whiteFurnace", () => {
  it("registers a labelled analytic furnace with a visible sphere", () => {
    expect(SCENE_VARIANTS).toContain("whiteFurnace");
    expect(SCENE_LABELS.whiteFurnace).toBe("White furnace");

    const scene = buildScene("whiteFurnace");
    expect(scene).toEqual(
      buildFurnaceScene(vec3(0.5, 0.5, 0.5), vec3(1, 1, 1)),
    );
    expect(scene.mesh).toBeUndefined();
    const packed = new Float32Array(packGlassShapes(scene));
    expect([...packed.slice(0, 4)]).toEqual([
      0.5,
      0.5,
      0.5,
      DIFFUSE_SPHERE_KIND,
    ]);
    expect(packed[7]).toBeCloseTo(0.3);
    expect([...packed.slice(8)]).toEqual([0.5, 0.5, 0.5, 0]);
  });
});

describe("furnace fixture", () => {
  const albedo = vec3(1, 1, 1);
  const flatSky = vec3(0.25, 0.5, 1);
  const scene = buildFurnaceScene(albedo, flatSky);

  it("is one diffuse sphere and no quad", () => {
    expect(scene.quads).toHaveLength(0);
    expect(scene.glassShapes).toHaveLength(0);
    expect(scene.diffuseSpheres).toEqual([{ ...FURNACE_SPHERE, albedo }]);
    expect(scene.lights).toHaveLength(0);
  });

  it("has a uniform sky and no sun", () => {
    expect(scene.sky.horizon).toEqual(flatSky);
    expect(scene.sky.zenith).toEqual(flatSky);
    expect(scene.sun.irradiance).toEqual(vec3(0, 0, 0));
  });

  it("packs the sphere after the glass shapes with its own kind", () => {
    const view = new DataView(packGlassShapes(scene));
    expect(view.getFloat32(12, true)).toBe(DIFFUSE_SPHERE_KIND);
    expect(view.getFloat32(28, true)).toBeCloseTo(FURNACE_SPHERE.radius);
    expect(view.getFloat32(32, true)).toBe(1);
  });

  it("counts the glass shapes and the spheres together for the shaders", () => {
    expect(shapeCount(scene)).toBe(1);
    expect(shapeCount(buildScene("glassShapes"))).toBe(3);
    expect(shapeCount(buildScene("classic"))).toBe(0);
  });

  it("keeps a diffuse sphere clear of the glass shapes' slots", () => {
    const mixed: Scene = {
      ...buildScene("glassShapes"),
      diffuseSpheres: scene.diffuseSpheres,
    };
    const glass = mixed.glassShapes.length;
    const view = new DataView(packGlassShapes(mixed));
    expect(view.byteLength).toBe((glass + 1) * GLASS_SHAPE_STRIDE_BYTES);
    expect(view.getFloat32(glass * GLASS_SHAPE_STRIDE_BYTES + 12, true)).toBe(
      DIFFUSE_SPHERE_KIND,
    );
  });
});

describe("outdoor", () => {
  const scene = buildScene("outdoor");

  it("is open ground under a sun and a sky, with no emitter", () => {
    expect(scene.closed).toBe(false);
    expect(scene.lights).toHaveLength(0);
    expect(Math.max(...Object.values(scene.sun.irradiance))).toBeGreaterThan(0);
    expect(Math.max(...Object.values(scene.sky.zenith))).toBeGreaterThan(0);
    expect(scene.diffuseSpheres.length).toBeGreaterThan(0);
  });

  it("lets a ray straight up from the middle of the ground escape", () => {
    expect(firstQuadHit(scene, vec3(0.9, 0.5, 0.1), vec3(0, 1, 0))).toBeNull();
    expect(
      firstQuadHit(scene, vec3(0.9, 0.5, 0.1), vec3(0, -1, 0)),
    ).not.toBeNull();
  });

  it("casts the sun's shadows on the ground", () => {
    const toSun = sunDirection(scene.sun.azimuthDeg, scene.sun.elevationDeg);
    let lit = 0;
    let shadowed = 0;
    for (let ix = 0; ix < 20; ix++) {
      for (let iz = 0; iz < 20; iz++) {
        const point = vec3((ix + 0.5) / 20, 1e-3, (iz + 0.5) / 20);
        if (firstQuadHit(scene, point, toSun) === null) lit++;
        else shadowed++;
      }
    }
    expect(lit).toBeGreaterThan(shadowed);
    expect(shadowed).toBeGreaterThan(10);
  });
});
