import { expect, test } from "@playwright/test";

import { giShader, RESERVOIR_FLOATS, runGiPass } from "./gi-pass";

const CAPACITY = 8;
const PIXELS = CAPACITY * CAPACITY;
const FLAG_GI_ENABLED = 8;
const FLAG_GI_TEMPORAL = 16;
const CENTRE = 4 * CAPACITY + 4;
const SURFACE_EPS = 1e-3;

const CAMERA = [0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, -1, 0];
const fill = (value) => Array.from({ length: PIXELS }, () => value).flat();
const depth = fill([2, 0, 0, 0]);
const normal = fill([0, 0, 1, 0]);
const albedo = fill([1, 1, 1, 0]);
// Where the centre pixel meets the plane z = -2 facing the camera.
const SURFACE = [0.25, -0.25, -2];

test("GI reuse weighs a grazing sample from where its rays leave", async ({
  page,
}) => {
  await page.goto("/");
  const height = 2 * SURFACE_EPS;
  const sample = [SURFACE[0] + 1, SURFACE[1], SURFACE[2] + height];
  // position, M, normal, wSum, radiance, target
  const history = [...sample, 1, -1, 0, 0, 1, 1, 1, 1, 1];
  const result = await runGiPass(page, {
    code: giShader("restir-gi"),
    capacity: CAPACITY,
    textures: [depth, normal, albedo, depth, normal],
    reservoirs: fill(history),
    floats: [
      [0, CAMERA],
      [16, CAMERA],
    ],
    integers: [
      [32, [CAPACITY, CAPACITY, 0, 1]],
      [42, [FLAG_GI_ENABLED | FLAG_GI_TEMPORAL]],
      [50, [CAPACITY, CAPACITY]],
    ],
  });
  test.skip(result === null, "requires a WebGPU adapter");
  expect(result.errors).toEqual([]);
  // A ray leaving SURFACE_EPS above the surface climbs the rest of the height
  // over one unit: its cosine, and so the Lambertian target, follows from that.
  const climb = height - SURFACE_EPS;
  const expected = climb / Math.hypot(1, climb) / Math.PI;
  const target = result.data[CENTRE * RESERVOIR_FLOATS + 11];
  expect(target / expected).toBeCloseTo(1, 2);
});
