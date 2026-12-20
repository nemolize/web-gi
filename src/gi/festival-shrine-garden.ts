import {
  LANTERN_PAPER_ID,
  materialId,
  MATERIALS,
} from "@/gi/festival-shrine-materials";
import type { Builder, Point } from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  appendShadedMesh,
  appendTriangleFacing,
  jitter,
} from "@/gi/festival-shrine-shapes";
import {
  GARDEN_PONDS,
  insideBlob,
  ISLANDS,
  nearWater,
  PONDS,
  radiusAt,
  STREAM_PATHS,
  WATER_LEVEL,
} from "@/gi/festival-shrine-water";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

const UP: Point = [0, 1, 0];

type Spot = readonly [number, number];

const rimSpot = (
  pond: (typeof PONDS)[number],
  theta: number,
  reach: number,
): Spot => {
  const r = radiusAt(pond, theta);
  return [
    pond.cx + pond.rx * r * Math.cos(theta) * reach,
    pond.cz + pond.rz * r * Math.sin(theta) * reach,
  ];
};

const onLand = ([x, z]: Spot): boolean => !nearWater(x, z, 0.5);

export const appendToro = ({ sink }: Builder, [x, z]: Spot): void => {
  const stone = materialId("pavingC");
  appendBox(
    sink,
    stone,
    [x - 0.3, 0, z - 0.3],
    [x + 0.3, 0.12, z + 0.3],
    false,
  );
  appendBox(
    sink,
    stone,
    [x - 0.09, 0.12, z - 0.09],
    [x + 0.09, 0.9, z + 0.09],
    false,
  );
  appendBox(
    sink,
    stone,
    [x - 0.26, 0.9, z - 0.26],
    [x + 0.26, 1, z + 0.26],
    false,
  );
  appendBox(
    sink,
    LANTERN_PAPER_ID,
    [x - 0.15, 1, z - 0.15],
    [x + 0.15, 1.3, z + 0.15],
    false,
  );
  appendFrustum(sink, stone, {
    cx: x,
    cz: z,
    y0: 1.3,
    y1: 1.52,
    r0: 0.42,
    r1: 0.06,
    sides: 4,
    rotation: Math.PI / 4,
  });
  appendFrustum(sink, stone, {
    cx: x,
    cz: z,
    y0: 1.52,
    y1: 1.6,
    r0: 0.07,
    r1: 0.03,
    sides: 4,
  });
};

const appendLilyPads = ({ sink, random }: Builder): void => {
  const pad = materialId("lilyPad");
  const flower = materialId("petal");
  for (const [index, pond] of PONDS.entries())
    for (let i = 0; i < 16; i++) {
      const theta = random() * Math.PI * 2;
      const reach = 0.25 + random() * 0.6;
      const [x, z] = rimSpot(pond, theta, reach);
      if (
        ISLANDS.some((island) => insideBlob(island, x, z, 0.6)) ||
        STREAM_PATHS.some(({ path, width }) =>
          path.some(
            ([px, , pz]) => Math.hypot(px - x, pz - z) < width / 2 + 0.8,
          ),
        )
      )
        continue;
      const radius = 0.22 + random() * 0.2;
      const y = WATER_LEVEL + 0.012;
      const turn = random() * Math.PI;
      for (let k = 0; k < 6; k++) {
        const a = turn + (k * Math.PI) / 3;
        const b = turn + ((k + 1) * Math.PI) / 3;
        if (k === 0 && index % 2 === 0) continue;
        appendTriangleFacing(
          sink,
          pad,
          [x, y, z],
          [x + radius * Math.cos(a), y, z + radius * Math.sin(a)],
          [x + radius * Math.cos(b), y, z + radius * Math.sin(b)],
          UP,
        );
      }
      if (i % 5 === 0)
        appendFrustum(sink, flower, {
          cx: x,
          cz: z,
          y0: y,
          y1: y + 0.16,
          r0: 0.11,
          r1: 0.02,
          sides: 5,
        });
    }
};

const appendSteppingStones = ({ sink, random }: Builder): void => {
  const crossings: readonly (readonly [Spot, Spot])[] = [
    [
      [21.4, -13.1],
      [16.3, -13.7],
    ],
    [
      [-25.2, -18.9],
      [-30.6, -19.5],
    ],
  ];
  for (const [from, to] of crossings)
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      appendFrustum(sink, materialId("rock"), {
        cx: from[0] + (to[0] - from[0]) * t + jitter(random, 0.08),
        cz: from[1] + (to[1] - from[1]) * t + jitter(random, 0.08),
        y0: 0,
        y1: 0.1,
        r0: 0.34,
        r1: 0.3,
        sides: 6,
        topCap: true,
      });
    }
};

const appendPine = ({ sink, random }: Builder, [x, z]: Spot): void => {
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: 0,
    y1: 3.2,
    r0: 0.26,
    r1: 0.15,
    sides: 6,
    smooth: true,
  });
  for (const [dx, dz, y, r] of [
    [0.9, 0.2, 2.4, 1.3],
    [-0.8, -0.5, 3.2, 1.1],
    [0.1, 0.7, 3.9, 0.9],
  ] as const)
    appendFrustum(sink, materialId("cedar"), {
      cx: x + dx + jitter(random, 0.1),
      cz: z + dz + jitter(random, 0.1),
      y0: y,
      y1: y + 0.5,
      r0: r,
      r1: r * 0.7,
      sides: 7,
      smooth: true,
      topCap: true,
    });
};

const appendWillow = ({ sink, random }: Builder, [x, z]: Spot): void => {
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: 0,
    y1: 3.4,
    r0: 0.3,
    r1: 0.2,
    sides: 6,
    smooth: true,
  });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    appendFrustum(sink, materialId("reed"), {
      cx: x + 1.2 * Math.cos(a) + jitter(random, 0.15),
      cz: z + 1.2 * Math.sin(a) + jitter(random, 0.15),
      y0: 0.5 + random() * 0.4,
      y1: 3.6,
      r0: 0.02,
      r1: 0.06,
      sides: 3,
    });
  }
  appendShadedMesh(
    sink,
    materialId("reed"),
    icosphere(vec3(0, 0, 0), 1.3, 1, MATERIALS.reed, true),
    [x, 3.7, z],
  );
};

const appendShrub = ({ sink, random }: Builder, [x, z]: Spot): void => {
  const radius = 0.45 + random() * 0.25;
  appendShadedMesh(
    sink,
    materialId("blossomC"),
    icosphere(vec3(0, 0, 0), radius, 1, MATERIALS.blossomC, true),
    [x, radius * 0.55, z],
  );
};

export const appendPondGarden = (builder: Builder): void => {
  appendLilyPads(builder);
  appendSteppingStones(builder);
  PONDS.slice(0, GARDEN_PONDS).forEach((pond, index) => {
    const thetas = [0.4, 1.7, 2.9, 4.1, 5.3].map(
      (theta) => theta + index * 0.35,
    );
    const rim = (theta: number, reach: number): Spot =>
      rimSpot(pond, theta, reach);
    thetas.forEach((theta, k) => {
      const lantern = rim(theta, 1.12);
      if (k % 2 === 0 && onLand(lantern)) appendToro(builder, lantern);
      const shrub = rim(theta + 0.25, 1.1);
      if (onLand(shrub)) appendShrub(builder, shrub);
    });
    const pine = rim(thetas[1] ?? 0, 1.35);
    if (onLand(pine)) appendPine(builder, pine);
    const willow = rim(thetas[3] ?? 0, 1.3);
    if (onLand(willow)) appendWillow(builder, willow);
  });
  for (const island of ISLANDS.slice(1)) {
    const spot: Spot = [
      island.cx + island.rx * 0.2,
      island.cz - island.rz * 0.1,
    ];
    appendPine(builder, spot);
    appendToro(builder, [
      island.cx - island.rx * 0.35,
      island.cz + island.rz * 0.2,
    ]);
  }
};
