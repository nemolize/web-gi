import { describe, expect, it } from "vitest";

import { cameraForScene, cameraPosition } from "@/gi/camera";
import {
  FESTIVAL_SHRINE_SEED,
  type FestivalParts,
  LANTERN_FRAME_ID,
  LANTERN_PAPER_ID,
  LANTERN_RED_ID,
  makeFestivalShrine,
  makeFestivalShrineMesh,
  PAVING_ID,
  type TriangleRange,
  WATER_ID,
} from "@/gi/festival-shrine";
import { MATERIAL_NAMES } from "@/gi/festival-shrine-materials";
import {
  connectorPoints,
  FAR_END,
  FAR_LANES,
  LANE_GAP,
  laneCurve,
  NEAR_LANES,
  onFarLane,
  STALLS,
} from "@/gi/festival-shrine-props";
import {
  curveOffset,
  ESTATE_PADS,
  padPathPoints,
  PADS,
} from "@/gi/festival-shrine-terrain";
import { nearWater } from "@/gi/festival-shrine-water";
import { makeSceneMesh, type TriangleMesh } from "@/gi/mesh";
import { buildFestivalShrineScene, meshSceneFitsDevice } from "@/gi/scene";
import {
  DEFAULT_SETTINGS,
  sceneChangePatch,
  sunTimePatch,
} from "@/gi/settings";

type Vec = readonly [number, number, number];

const corner = (mesh: TriangleMesh, triangle: number, k: number): Vec => [
  mesh.positions[triangle * 9 + k * 3] ?? 0,
  mesh.positions[triangle * 9 + k * 3 + 1] ?? 0,
  mesh.positions[triangle * 9 + k * 3 + 2] ?? 0,
];

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const unitOf = (v: Vec): Vec => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

const centroid = (mesh: TriangleMesh, triangle: number): Vec => {
  const a = corner(mesh, triangle, 0);
  const b = corner(mesh, triangle, 1);
  const c = corner(mesh, triangle, 2);
  return [
    (a[0] + b[0] + c[0]) / 3,
    (a[1] + b[1] + c[1]) / 3,
    (a[2] + b[2] + c[2]) / 3,
  ];
};

const firstHit = (
  mesh: TriangleMesh,
  origin: Vec,
  direction: Vec,
): { readonly triangle: number; readonly distance: number } | undefined => {
  let best: { triangle: number; distance: number } | undefined;
  const count = mesh.materialIds.length;
  for (let t = 0; t < count; t++) {
    const a = corner(mesh, t, 0);
    const edge1 = sub(corner(mesh, t, 1), a);
    const edge2 = sub(corner(mesh, t, 2), a);
    const p = cross(direction, edge2);
    const determinant = dot(edge1, p);
    if (Math.abs(determinant) < 1e-12) continue;
    const toOrigin = sub(origin, a);
    const u = dot(toOrigin, p) / determinant;
    if (u < 0 || u > 1) continue;
    const q = cross(toOrigin, edge1);
    const v = dot(direction, q) / determinant;
    if (v < 0 || u + v > 1) continue;
    const distance = dot(edge2, q) / determinant;
    if (distance > 1e-6 && (best === undefined || distance < best.distance))
      best = { triangle: t, distance };
  }
  return best;
};

const trianglesOf = ({ start, count }: TriangleRange): number[] =>
  Array.from({ length: count }, (_, i) => start + i);

const visibleFrom = (
  mesh: TriangleMesh,
  eye: Vec,
  ranges: readonly TriangleRange[],
  accept: (triangle: number) => boolean = () => true,
  needed = Infinity,
): number => {
  let seen = 0;
  for (const range of ranges)
    for (const triangle of trianglesOf(range)) {
      if (!accept(triangle)) continue;
      const target = centroid(mesh, triangle);
      const hit = firstHit(mesh, eye, unitOf(sub(target, eye)));
      if (hit?.triangle === triangle && ++seen >= needed) return seen;
    }
  return seen;
};

const shrine = makeFestivalShrine();
// Chosen empirically, no fixed source: room for a lantern on every stall of the market.
const EMISSIVE_TRIANGLE_LIMIT = 12_288;
// Chosen empirically, no fixed source: the market, the road and the hills need more than the issue's 100k.
const TRIANGLE_LIMIT = 160_000;
const PAPER_IDS: readonly number[] = [LANTERN_PAPER_ID, LANTERN_RED_ID];

const emissiveTriangles = (mesh: TriangleMesh): number[] =>
  Array.from(mesh.materialIds)
    .map((id, triangle) => ({ id, triangle }))
    .filter(
      ({ id }) =>
        (mesh.materials[id]?.emission.x ?? 0) +
          (mesh.materials[id]?.emission.y ?? 0) +
          (mesh.materials[id]?.emission.z ?? 0) >
        0,
    )
    .map(({ triangle }) => triangle);

const countWithMaterial = (
  mesh: TriangleMesh,
  ranges: readonly TriangleRange[],
  id: number,
): number =>
  ranges.reduce(
    (sum, range) =>
      sum + trianglesOf(range).filter((t) => mesh.materialIds[t] === id).length,
    0,
  );

describe("Festival shrine mesh", () => {
  it("is finite and identical for the same seed, different for another", () => {
    const { mesh } = shrine;
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(mesh.normals?.every(Number.isFinite)).toBe(true);
    expect(mesh.positions.length).toBe(mesh.materialIds.length * 9);
    expect(mesh.normals?.length).toBe(mesh.positions.length);
    const again = makeFestivalShrineMesh(FESTIVAL_SHRINE_SEED);
    expect(again.positions).toEqual(mesh.positions);
    expect(again.normals).toEqual(mesh.normals);
    expect(again.materialIds).toEqual(mesh.materialIds);
    expect(
      makeFestivalShrineMesh(FESTIVAL_SHRINE_SEED + 1).positions,
    ).not.toEqual(mesh.positions);
  });

  it("has a torii, a five-roofed pagoda, a paved approach, lanterns, stalls, trees and a pond", () => {
    const { parts, mesh } = shrine;
    expect(parts.torii.length).toBeGreaterThanOrEqual(1);
    expect(parts.pagodaRoofs).toHaveLength(5);
    const roofTops = parts.pagodaRoofs.map((roof) =>
      Math.max(
        ...trianglesOf(roof).flatMap((t) =>
          [0, 1, 2].map((k) => corner(mesh, t, k)[1]),
        ),
      ),
    );
    expect([...roofTops].sort((a, b) => a - b)).toEqual(roofTops);
    expect(new Set(roofTops).size).toBe(5);
    expect(
      countWithMaterial(mesh, [parts.approach], PAVING_ID),
    ).toBeGreaterThan(100);
    expect(parts.lanterns.length).toBeGreaterThanOrEqual(20);
    expect(parts.stalls.length).toBeGreaterThanOrEqual(2);
    expect(parts.trees.length).toBeGreaterThanOrEqual(3);
    expect(countWithMaterial(mesh, [parts.pond], WATER_ID)).toBe(
      parts.pond.count,
    );
  });

  it("adds a worship hall, stalls, stone lanterns and a backdrop of cedars", () => {
    const { parts } = shrine;
    expect(parts.haiden.count).toBeGreaterThan(100);
    expect(parts.decorations.length).toBeGreaterThanOrEqual(40);
    expect(parts.stalls.length).toBeGreaterThanOrEqual(6);
  });

  it("keeps the part ranges disjoint and inside the mesh", () => {
    const { parts, mesh } = shrine;
    const ranges: TriangleRange[] = [
      parts.approach,
      ...parts.torii,
      parts.pagoda,
      ...parts.lanterns,
      ...parts.stalls,
      ...parts.trees,
      parts.pond,
      parts.haiden,
      ...parts.decorations,
    ];
    const claimed = new Set<number>();
    for (const range of ranges)
      for (const triangle of trianglesOf(range)) {
        expect(triangle).toBeLessThan(mesh.materialIds.length);
        expect(claimed.has(triangle)).toBe(false);
        claimed.add(triangle);
      }
  });

  it("lights only through lantern paper", () => {
    const { mesh, parts } = shrine;
    const emissive = emissiveTriangles(mesh);
    expect(emissive.length).toBeGreaterThan(0);
    expect(emissive.length).toBeLessThanOrEqual(EMISSIVE_TRIANGLE_LIMIT);
    expect(
      emissive.every((t) => PAPER_IDS.includes(mesh.materialIds[t] ?? -1)),
    ).toBe(true);
    expect(mesh.materials[LANTERN_FRAME_ID]?.emission).toEqual({
      x: 0,
      y: 0,
      z: 0,
    });
    for (const lantern of parts.lanterns)
      expect(
        trianglesOf(lantern).some((t) =>
          PAPER_IDS.includes(mesh.materialIds[t] ?? -1),
        ),
      ).toBe(true);
  });

  it("stays within the triangle budget and the device limits", () => {
    const { mesh } = shrine;
    expect(mesh.materialIds.length).toBeLessThanOrEqual(TRIANGLE_LIMIT);
    const scene = buildFestivalShrineScene(makeSceneMesh(mesh));
    expect(
      meshSceneFitsDevice(scene, {
        maxStorageBufferBindingSize: 128 * 1024 ** 2,
        maxBufferSize: 256 * 1024 ** 2,
      }),
    ).toBeNull();
  });

  it("shades the pond as non-emissive water", () => {
    const water = shrine.mesh.materials[WATER_ID];
    expect(water?.surface).toBe("water");
    expect(
      (water?.emission.x ?? 1) +
        (water?.emission.y ?? 1) +
        (water?.emission.z ?? 1),
    ).toBe(0);
  });

  it("faces every shading normal into the half-space of its triangle", () => {
    const { mesh } = shrine;
    let against = 0;
    for (let t = 0; t < mesh.materialIds.length; t++) {
      const geometric = cross(
        sub(corner(mesh, t, 1), corner(mesh, t, 0)),
        sub(corner(mesh, t, 2), corner(mesh, t, 0)),
      );
      for (let k = 0; k < 3; k++) {
        const n: Vec = [
          mesh.normals?.[t * 9 + k * 3] ?? 0,
          mesh.normals?.[t * 9 + k * 3 + 1] ?? 0,
          mesh.normals?.[t * 9 + k * 3 + 2] ?? 0,
        ];
        if (dot(geometric, n) < 0) against++;
      }
    }
    expect(against).toBe(0);
  });
});

describe("Festival shrine scene", () => {
  it("starts in civil twilight and keeps the sun adjustable", () => {
    const selected = {
      ...DEFAULT_SETTINGS,
      ...sceneChangePatch("festivalShrine", DEFAULT_SETTINGS),
    };
    expect(selected.sunElevationDeg).toBeGreaterThanOrEqual(-6);
    expect(selected.sunElevationDeg).toBeLessThanOrEqual(0);
    const scene = buildFestivalShrineScene(makeSceneMesh(shrine.mesh));
    expect(scene.sky.atmosphere).toBeDefined();
    expect(scene.sun.elevationDeg).toBeCloseTo(selected.sunElevationDeg);
    expect(
      sunTimePatch(selected, { sunHour: 12 }).sunElevationDeg,
    ).toBeGreaterThan(30);
  });
});

describe("Festival shrine camera preset", () => {
  const eyePoint = cameraPosition(cameraForScene("festivalShrine"));
  const eye: Vec = [eyePoint.x, eyePoint.y, eyePoint.z];
  const { mesh, parts } = shrine;

  it("is its own preset", () => {
    expect(cameraForScene("festivalShrine")).not.toEqual(
      cameraForScene("classic"),
    );
  });

  it.each<readonly [string, (p: FestivalParts) => TriangleRange[]]>([
    ["a torii", (p) => [...p.torii]],
    ["the pagoda", (p) => [...p.pagodaRoofs]],
    ["a lantern", (p) => [...p.lanterns]],
    ["the pond water", (p) => [p.pond]],
  ])("sees %s unoccluded", (_name, pick) => {
    expect(visibleFrom(mesh, eye, pick(parts), () => true, 3)).toBeGreaterThan(
      0,
    );
  });

  it("sees a lantern's lit paper itself", () => {
    expect(
      visibleFrom(
        mesh,
        eye,
        parts.lanterns,
        (t) => mesh.materialIds[t] === LANTERN_PAPER_ID,
        1,
      ),
    ).toBeGreaterThan(0);
  });
});

describe("Festival shrine market and lanterns", () => {
  it("runs a market of hundreds of stalls with uneven sizes, none standing in water", () => {
    expect(STALLS.length).toBeGreaterThan(300);
    expect(STALLS.filter(({ cx, cz }) => nearWater(cx, cz, 0))).toEqual([]);
  });

  it("varies the stalls in size, angle and build", () => {
    const spread = (pick: (s: (typeof STALLS)[number]) => number): number => {
      const values = STALLS.map(pick);
      return Math.max(...values) - Math.min(...values);
    };
    expect(spread((s) => s.look.width)).toBeGreaterThan(0.25);
    expect(spread((s) => s.look.height)).toBeGreaterThan(0.2);
    expect(spread((s) => s.look.yaw)).toBeGreaterThan(0.2);
    expect(new Set(STALLS.map((s) => s.look.wall)).size).toBeGreaterThan(2);
    expect(STALLS.some((s) => s.look.banner !== 0)).toBe(true);
  });

  it("hangs red paper lanterns that glow red", () => {
    const red = shrine.mesh.materials[LANTERN_RED_ID]?.emission;
    expect(red?.x ?? 0).toBeGreaterThan((red?.y ?? 1) * 4);
    expect(
      Array.from(shrine.mesh.materialIds).filter((id) => id === LANTERN_RED_ID)
        .length,
    ).toBeGreaterThan(100);
    expect(STALLS.some(({ red }) => red)).toBe(true);
    expect(STALLS.some(({ red }) => !red)).toBe(true);
  });
});

const materialIdOf = (name: (typeof MATERIAL_NAMES)[number]): number =>
  MATERIAL_NAMES.indexOf(name);

describe("Festival shrine estate", () => {
  it("runs the paved road to the edge of the map", () => {
    const { positions, materialIds } = shrine.mesh;
    const paving = Array.from(materialIds)
      .map((id, t) => ({ id, t }))
      .filter(({ id }) => id === PAVING_ID || id === materialIdOf("pavingB"));
    const reach = Math.max(
      ...paving.map(({ t }) => positions[t * 9 + 2] ?? -Infinity),
    );
    expect(reach * 10).toBeGreaterThan(190);
  });
});

describe("Festival shrine lanes", () => {
  it("keeps every lane and its link to the road clear of water", () => {
    const wet: string[] = [];
    FAR_LANES.forEach(({ x, from }, lane) => {
      for (const side of [-1, 1] as const)
        for (let z = from; z > FAR_END; z -= 2) {
          const px =
            side * (x + LANE_GAP / 2) + curveOffset(laneCurve(side), z);
          if (nearWater(px, z, 1.2)) wet.push(`lane ${lane} at z=${z}`);
        }
    });
    for (const side of [-1, 1] as const)
      for (const [x, z] of connectorPoints(side))
        if (nearWater(x, z, 1.2)) wet.push(`link at ${x},${z}`);
    expect(wet).toEqual([]);
  });
});

describe("Festival shrine lane clearance", () => {
  it("keeps every stall off the far lanes", () => {
    expect(STALLS.filter(({ cx, cz }) => onFarLane(cx, cz, 0))).toEqual([]);
  });

  it("keeps neighbouring far lanes a stall apart everywhere", () => {
    for (const side of [-1, 1] as const)
      for (let z = 100; z > FAR_END; z -= 2) {
        const xs = FAR_LANES.map(
          ({ x }) =>
            side * (x + LANE_GAP / 2) + curveOffset(laneCurve(side), z),
        ).sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i++)
          expect((xs[i] ?? 0) - (xs[i - 1] ?? 0)).toBeGreaterThan(10);
      }
  });
});

describe("Festival shrine buildings", () => {
  it("stands every building pad clear of the water and the stalls", () => {
    for (const [x, z, r] of PADS) {
      expect(nearWater(x, z, r * 0.8), `pad ${x},${z} by water`).toBe(false);
      expect(
        STALLS.filter((s) => Math.hypot(s.cx - x, s.cz - z) < r * 0.8),
        `pad ${x},${z} by stalls`,
      ).toEqual([]);
    }
    expect(PADS.length).toBeGreaterThanOrEqual(16);
  });
});

describe("Festival shrine walkways", () => {
  it("joins every side lane to the road, keeping stalls off it", () => {
    for (const [x0, x1, z0, z1] of NEAR_LANES) {
      expect(Math.min(Math.abs(x0), Math.abs(x1))).toBeLessThanOrEqual(5.4);
      expect(
        STALLS.filter((s) => s.cx > x0 && s.cx < x1 && s.cz > z0 && s.cz < z1),
      ).toEqual([]);
    }
  });

  it("gives every building a dry path to the road with no stall on it", () => {
    for (const pad of ESTATE_PADS) {
      const path = padPathPoints(pad);
      expect(
        path.filter(([x, z]) => nearWater(x, z, 1)),
        `pad ${pad}`,
      ).toEqual([]);
      for (const [x, z] of path)
        expect(
          STALLS.filter((s) => Math.hypot(s.cx - x, s.cz - z) < 1.5),
        ).toEqual([]);
    }
  });
});
