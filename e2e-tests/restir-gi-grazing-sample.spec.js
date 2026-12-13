import { expect, test } from "@playwright/test";

import { giShader, RESERVOIR_FLOATS, runGiPass } from "./gi-pass";

const CAPACITY = 8;
const PIXELS = CAPACITY * CAPACITY;
const FLAG_GI_ENABLED = 8;
const SURFACE_EPS = 1e-3;

const CAMERA = [0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, -1, 0];
const fill = (value) => Array.from({ length: PIXELS }, () => value).flat();
const depth = fill([2, 0, 0, 0]);
const normal = fill([0, 0, 1, 0]);
const albedo = fill([1, 1, 1, 0]);

// A white ceiling so close over the surfaces that most rays reach it grazing.
const CEILING = -2 + 3 * SURFACE_EPS;
const quad = [
  [-100, -100, CEILING, 40000],
  [200, 0, 0, 1 / 40000],
  [0, 200, 0, 1 / 40000],
  [0, 0, -1, 0],
  [1, 1, 1, 0],
  [0, 0, 0, 0],
].flat();
const cluster = [
  [-101, -101, CEILING - SURFACE_EPS, 0],
  [101, 101, CEILING + SURFACE_EPS, 1],
].flat();

test("a ReSTIR GI candidate's weight stays bounded for a grazing ray", async ({
  page,
}) => {
  await page.goto("/");
  const result = await runGiPass(page, {
    code: giShader("restir-gi"),
    capacity: CAPACITY,
    textures: [depth, normal, albedo, depth, normal],
    reservoirs: fill(new Array(RESERVOIR_FLOATS).fill(0)),
    scene: { quads: quad, clusters: cluster },
    floats: [
      [0, CAMERA],
      [16, CAMERA],
      // Sky radiance at the horizon and the zenith, which lights the ceiling.
      [56, [1, 1, 1, 0]],
      [60, [1, 1, 1, 0]],
    ],
    integers: [
      [32, [CAPACITY, CAPACITY, 0, 0]],
      [40, [1]],
      [42, [FLAG_GI_ENABLED]],
      [45, [1, 1]],
      [50, [CAPACITY, CAPACITY]],
    ],
  });
  test.skip(result === null, "requires a WebGPU adapter");
  expect(result.errors).toEqual([]);
  // Lambertian target over the cosine pdf leaves the sample's radiance: any
  // other ratio means the two cosines were taken from different points.
  const ratios = Array.from({ length: PIXELS }, (_, i) => {
    const [wSum, radiance] = [7, 8].map(
      (lane) => result.data[i * RESERVOIR_FLOATS + lane],
    );
    return radiance > 0 ? wSum / radiance : null;
  }).filter((ratio) => ratio !== null);
  expect(ratios.length).toBeGreaterThan(PIXELS / 2);
  for (const ratio of ratios) expect(ratio).toBeCloseTo(1, 2);
});
