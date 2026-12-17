import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

const MAX_SHADOW_TO_LIT = 0.5;
const FRAMES = 96;
const PATCH_RADIUS_PX = 5;

test("a 20 cm and a 50 cm box shade the ground at city scale", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.addInitScript(() => {
    localStorage.setItem("web-gi.last-scene", "streetLowOccluders");
  });
  const gpuErrors = [];
  page.on("console", (message) => {
    if (/GPU ERROR|uncaptured WebGPU error/.test(message.text()))
      gpuErrors.push(message.text());
  });
  await page.goto("/");
  const source = await page.request.get("/src/gi/camera.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });
  await expect(page.getByTestId("stat-triangles")).toHaveText("22", {
    timeout: 30_000,
  });

  const ratios = await page.evaluate(
    async ({ frames, radius }) => {
      const { cameraBasis, projectToUv } = await import("/src/gi/camera.ts");
      const { shadowAndLitPoints, streetOccluders } =
        await import("/src/gi/street-low-occluders.ts");
      const hooks = globalThis.__gi;
      hooks.configure({ mode: "reference", resolutionScale: 1 });
      const result = [];
      for (const occluder of streetOccluders()) {
        const { shadow, lit } = shadowAndLitPoints(occluder);
        const target = {
          x: (shadow.x + lit.x) / 2,
          y: 0,
          z: (shadow.z + lit.z) / 2,
        };
        const camera = {
          target,
          radius: 0.012,
          yaw: Math.PI / 2,
          pitch: (65 * Math.PI) / 180,
          fovY: (40 * Math.PI) / 180,
        };
        const before = hooks.accumFrames();
        hooks.setCamera(camera);
        // The reset arrives with the next frame: wait for the count to drop
        // before waiting for it to climb again, or a stale image passes.
        const waitFor = (done) =>
          new Promise((resolve) => {
            const poll = () => (done() ? resolve() : setTimeout(poll, 50));
            poll();
          });
        if (before > 0) await waitFor(() => hooks.accumFrames() < before);
        await waitFor(() => hooks.accumFrames() >= frames);
        const image = await hooks.capture();
        if (image === null || !image.data.every(Number.isFinite)) return null;
        const basis = cameraBasis(camera, image.width / image.height);
        const brightness = (point) => {
          const { u, v, inFrustum } = projectToUv(basis, point);
          if (!inFrustum) return Number.NaN;
          const cx = Math.floor(u * image.width);
          const cy = Math.floor(v * image.height);
          let sum = 0;
          for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
              const i = ((cy + dy) * image.width + cx + dx) * 4;
              sum += image.data[i] + image.data[i + 1] + image.data[i + 2];
            }
          }
          return sum;
        };
        result.push({
          heightM: occluder.heightM,
          shadow: brightness(shadow),
          lit: brightness(lit),
        });
      }
      return result;
    },
    { frames: FRAMES, radius: PATCH_RADIUS_PX },
  );

  expect(ratios).not.toBeNull();
  for (const { heightM, shadow, lit } of ratios) {
    expect(lit, `lit patch of the ${String(heightM)} m box`).toBeGreaterThan(0);
    expect(
      shadow / lit,
      `shadow of the ${String(heightM)} m box against the lit ground`,
    ).toBeLessThanOrEqual(MAX_SHADOW_TO_LIT);
  }
  expect(gpuErrors).toEqual([]);
});
