import { expect, test } from "@playwright/test";

import { giShader, RESERVOIR_FLOATS, runGiPass } from "./gi-pass";

const shader = giShader("restir-gi");

const CAPACITY = 8;
const FLAG_GI_ENABLED = 8;
const FLAG_GI_TEMPORAL = 16;

// Tilted on both axes so a position wrongly reconstructed in x or in y alone
// leaves the plane; a plane facing the camera would not notice.
const NORMAL = [0.2, 0.2, Math.sqrt(0.92)];
const PLANE_OFFSET = -2.5;
// Offset so no pixel centre projects onto a previous pixel boundary.
const PREVIOUS_EYE = [0.05, 0.05, 0];
const camera = (eye) => [...eye, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, -1, 0];
const CURRENT_EYE = [0, 0, 0];
const BOUNDARY_MARGIN = 0.005;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ray = (pixel, size) => [
  ((pixel[0] + 0.5) / size) * 2 - 1,
  1 - ((pixel[1] + 0.5) / size) * 2,
  -1,
];
const depthAt = (eye, pixel, size) => {
  const direction = ray(pixel, size);
  return (PLANE_OFFSET - dot(NORMAL, eye)) / dot(NORMAL, direction);
};
const tag = (index) => 0.01 * (index + 1);

const previousPixel = (pixel, current, previous) => {
  const direction = ray(pixel, current);
  const depth = depthAt(CURRENT_EYE, pixel, current);
  const point = direction.map((v, i) => CURRENT_EYE[i] + v * depth);
  const offset = point.map((v, i) => v - PREVIOUS_EYE[i]);
  const z = -offset[2];
  const uv = [(offset[0] / z) * 0.5 + 0.5, 0.5 - (offset[1] / z) * 0.5];
  return uv.map((u) => {
    const scaled = u * previous;
    const distance = Math.abs(scaled - Math.round(scaled));
    if (distance < BOUNDARY_MARGIN) {
      throw new Error(`pixel ${pixel} sits on a previous pixel boundary`);
    }
    return Math.min(Math.floor(scaled), previous - 1);
  });
};

const depthTexture = (eye, size) => {
  const data = new Array(CAPACITY * CAPACITY * 4).fill(0);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      data[(y * CAPACITY + x) * 4] = depthAt(eye, [x, y], size);
    }
  }
  return data;
};

const switches = {
  reduce: { current: CAPACITY / 2, previous: CAPACITY },
  restore: { current: CAPACITY, previous: CAPACITY / 2 },
  steady: { current: CAPACITY, previous: CAPACITY },
};

test("GI temporal reuse reads the previous frame at its own size", async ({
  page,
}) => {
  await page.goto("/");
  const surfaceNormal = Array.from({ length: CAPACITY * CAPACITY }, () => [
    ...NORMAL,
    0,
  ]).flat();
  const albedo = Array.from({ length: CAPACITY * CAPACITY }, () => [
    1, 1, 1, 0,
  ]).flat();
  const samplePosition = NORMAL.map((v) => v * 0.5);
  const reservoirs = Array.from({ length: CAPACITY * CAPACITY }, (_, i) => [
    ...samplePosition,
    tag(i),
    ...NORMAL.map((v) => -v),
    1,
    1,
    1,
    1,
    1,
  ]).flat();

  for (const [name, { current, previous }] of Object.entries(switches)) {
    const result = await runGiPass(page, {
      code: shader,
      capacity: CAPACITY,
      textures: [
        depthTexture(CURRENT_EYE, current),
        surfaceNormal,
        albedo,
        depthTexture(PREVIOUS_EYE, previous),
        surfaceNormal,
      ],
      reservoirs,
      floats: [
        [0, camera(CURRENT_EYE)],
        [16, camera(PREVIOUS_EYE)],
      ],
      integers: [
        [32, [current, current, 0, 1]],
        [42, [FLAG_GI_ENABLED | FLAG_GI_TEMPORAL]],
        [50, [previous, previous]],
      ],
    });
    test.skip(result === null, "requires a WebGPU adapter");
    expect(result.errors, name).toEqual([]);
    for (let y = 0; y < current; y++) {
      for (let x = 0; x < current; x++) {
        const [px, py] = previousPixel([x, y], current, previous);
        expect(
          result.data[(y * CAPACITY + x) * RESERVOIR_FLOATS + 3],
          `${name} (${x}, ${y})`,
        ).toBeCloseTo(1 + tag(py * CAPACITY + px), 4);
      }
    }
  }
});
