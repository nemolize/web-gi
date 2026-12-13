import { expect, test } from "@playwright/test";

import { giShader, RESERVOIR_FLOATS, runGiPass } from "./gi-pass";

const CAPACITY = 8;
const PIXELS = CAPACITY * CAPACITY;
const FLAG_GI_ENABLED = 8;
const FLAG_GI_TEMPORAL = 16;
const FLAG_GI_SPATIAL = 32;
const NEIGHBOURS = 8;
const CENTRE = 4 * CAPACITY + 4;
const EMPTY_M = 30;

const CAMERA = [0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, -1, 0];
const fill = (value) => Array.from({ length: PIXELS }, () => value).flat();
const textures = {
  depth: fill([2, 0, 0, 0]),
  normal: fill([0, 0, 1, 0]),
  albedo: fill([1, 1, 1, 0]),
};

const reservoir = ({ position = [0, 0, 0], m, wSum = 0, target = 0 }) => [
  ...position,
  m,
  0,
  0,
  -1,
  wSum,
  target,
  target,
  target,
  target,
];
const empty = reservoir({ m: EMPTY_M });
const lit = reservoir({ position: [0, 0, -1], m: 1, wSum: 1, target: 1 });
const behindTheWall = reservoir({
  position: [0, 0, -3],
  m: EMPTY_M,
  wSum: 1,
  target: 1,
});

const uniforms = (flags) => ({
  floats: [
    [0, CAMERA],
    [16, CAMERA],
    [43, [1.5]],
  ],
  integers: [
    [32, [CAPACITY, CAPACITY, 0, 1]],
    [39, [NEIGHBOURS]],
    [42, [flags]],
    [50, [CAPACITY, CAPACITY]],
  ],
});

const centreM = (result) => result.data[CENTRE * RESERVOIR_FLOATS + 3];

for (const [name, other] of Object.entries({
  "hold no sample": empty,
  "hold a sample that adds nothing here": behindTheWall,
})) {
  test(`GI spatial reuse counts neighbours that ${name}`, async ({ page }) => {
    await page.goto("/");
    const result = await runGiPass(page, {
      code: giShader(
        "restir-gi-spatial",
        `const MAX_NEIGHBORS: u32 = ${String(NEIGHBOURS)}u;`,
      ),
      capacity: CAPACITY,
      textures: [textures.depth, textures.normal, textures.albedo],
      reservoirs: Array.from({ length: PIXELS }, (_, i) =>
        i === CENTRE ? lit : other,
      ).flat(),
      ...uniforms(FLAG_GI_ENABLED | FLAG_GI_SPATIAL),
    });
    test.skip(result === null, "requires a WebGPU adapter");
    expect(result.errors).toEqual([]);
    const m = centreM(result);
    expect(m).toBeGreaterThan(1);
    expect((m - 1) % EMPTY_M).toBe(0);
  });
}

test("GI temporal reuse counts a history that holds no sample", async ({
  page,
}) => {
  await page.goto("/");
  const result = await runGiPass(page, {
    code: giShader("restir-gi"),
    capacity: CAPACITY,
    textures: [
      textures.depth,
      textures.normal,
      textures.albedo,
      textures.depth,
      textures.normal,
    ],
    reservoirs: Array.from({ length: PIXELS }, () => empty).flat(),
    ...uniforms(FLAG_GI_ENABLED | FLAG_GI_TEMPORAL),
  });
  test.skip(result === null, "requires a WebGPU adapter");
  expect(result.errors).toEqual([]);
  // This frame's one ray misses the empty scene, and is counted too.
  expect(centreM(result)).toBe(1 + EMPTY_M);
});
