import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

const SKIES = [
  { name: "twilight", sunDayOfYear: 80, sunHour: 19 },
  { name: "a half moon", sunDayOfYear: 172, sunHour: 22, moonAgeDays: 7.4 },
];

for (const { name, ...time } of SKIES) {
  for (const antiAliasing of ["fxaa", "taa"]) {
    test(`${name} keeps the sky's radiance with ${antiAliasing}`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.goto("/");
      const source = await page.request.get("/src/gi/scene.ts");
      test.skip(
        !source.headers()["content-type"]?.includes("javascript"),
        "Development modules unavailable",
      );
      await requireRenderer(page, { timeout: 30_000 });

      const error = await page.evaluate(
        async ({ time, antiAliasing }) => {
          const { cameraBasis, DEFAULT_CAMERA, primaryRayDirection } =
            await import("/src/gi/camera.ts");
          const { dot } = await import("/src/gi/math.ts");
          const { buildScene, sunDirection } = await import("/src/gi/scene.ts");
          const { DEFAULT_SETTINGS, sunTimePatch } =
            await import("/src/gi/settings.ts");
          const { skyLight } = await import("/src/gi/sky-light.ts");
          const { skyRadianceFromTable } = await import("/src/gi/sky-table.ts");
          const { moonAgeDays = DEFAULT_SETTINGS.moonAgeDays, ...date } = time;
          const settings = {
            ...DEFAULT_SETTINGS,
            ...sunTimePatch(DEFAULT_SETTINGS, date),
            moonAgeDays,
            antiAliasing,
            glare: false,
            lensFlare: false,
          };
          const scene = buildScene("outdoor");
          const hooks = globalThis.__gi;
          hooks.setCamera(DEFAULT_CAMERA);
          hooks.configure({ ...settings, scene: "outdoor" });
          hooks.useScene(scene);
          const read = () =>
            antiAliasing === "taa"
              ? hooks.captureComposited()
              : hooks.capture();
          let image = null;
          const deadline = performance.now() + 60_000;
          while (performance.now() < deadline) {
            if (hooks.accumFrames() >= 40) image = await read();
            if (image !== null) break;
            await new Promise((r) => setTimeout(r, 50));
          }
          if (image === null) return null;

          const { width, height, data } = image;
          const basis = cameraBasis(DEFAULT_CAMERA, width / height);
          const { sun, moon } = skyLight(scene.sun.irradiance, settings);
          const bodies = [sun, moon].filter(Boolean).map((body) => ({
            table: body.table,
            toBody: sunDirection(body.azimuthDeg, body.elevationDeg),
          }));
          let squared = 0;
          let energy = 0;
          // The top third of this view is open sky.
          for (let py = 0; py < Math.floor(height / 3); py++) {
            for (let px = 0; px < width; px++) {
              const direction = primaryRayDirection(
                basis,
                (2 * (px + 0.5)) / width - 1,
                1 - (2 * (py + 0.5)) / height,
              );
              // The discs are not part of the sky tables.
              if (bodies.some((b) => dot(direction, b.toBody) > 0.9995)) {
                continue;
              }
              const skies = bodies.map((b) =>
                skyRadianceFromTable(b.table, direction, b.toBody),
              );
              for (const [channel, key] of ["x", "y", "z"].entries()) {
                const expected = skies.reduce((sum, sky) => sum + sky[key], 0);
                const actual = data[4 * (py * width + px) + channel];
                squared += (actual - expected) ** 2;
                energy += expected ** 2;
              }
            }
          }
          return Math.sqrt(squared / energy);
        },
        { time, antiAliasing },
      );

      expect(error).not.toBeNull();
      expect(error).toBeLessThan(0.005);
    });
  }
}
