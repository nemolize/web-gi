import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

const CASES = [
  // The sun holds the light: a crescent, about 17% of the disc.
  { name: "a day crescent", moonAgeDays: 4, sunHour: 14, lit: [0.08, 0.3] },
  // The moon holds the light.
  {
    name: "a full moon at night",
    moonAgeDays: 14.77,
    sunHour: 0,
    lit: [0.95, 1],
  },
];

for (const { name, moonAgeDays, sunHour, lit } of CASES) {
  test(`${name} shows its lit part on the sun's side`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const source = await page.request.get("/src/gi/scene.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
    await requireRenderer(page, { timeout: 30_000 });

    const result = await page.evaluate(
      async ({ moonAgeDays, sunHour }) => {
        const { cameraBasis } = await import("/src/gi/camera.ts");
        const { dot, normalize, scale, sub } = await import("/src/gi/math.ts");
        const { moonDisc } = await import("/src/gi/moon-disc.ts");
        const { buildScene } = await import("/src/gi/scene.ts");
        const { DEFAULT_SETTINGS, sunTimePatch } =
          await import("/src/gi/settings.ts");
        const { SUN_COS_RADIUS } = await import("/src/gi/tone.ts");
        const settings = {
          ...DEFAULT_SETTINGS,
          ...sunTimePatch(DEFAULT_SETTINGS, { sunHour }),
          moonAgeDays,
        };
        const scene = buildScene("outdoor");
        const { direction: moon, toSun } = moonDisc(
          scene.sun.irradiance,
          settings,
        );
        const camera = {
          target: { x: 0, y: 5, z: 0 },
          radius: 1,
          yaw: Math.atan2(-moon.x, -moon.z),
          pitch: Math.asin(-moon.y),
          fovY: (1.5 * Math.PI) / 180,
        };
        const hooks = globalThis.__gi;
        hooks.setCamera(camera);
        hooks.configure({
          ...settings,
          scene: "outdoor",
          mode: "reference",
          glare: false,
          lensFlare: false,
        });
        hooks.useScene(scene);
        let image = null;
        const deadline = performance.now() + 60_000;
        while (performance.now() < deadline) {
          if (hooks.accumFrames() >= 16) image = await hooks.capture();
          if (image !== null) break;
          await new Promise((r) => setTimeout(r, 50));
        }
        if (image === null) return null;

        const { width, height, data } = image;
        const basis = cameraBasis(camera, width / height);
        const radius = Math.acos(SUN_COS_RADIUS);
        const sunSide = normalize(sub(toSun, scale(moon, dot(toSun, moon))));
        const disc = [];
        const around = [];
        for (let py = 0; py < height; py++) {
          for (let px = 0; px < width; px++) {
            const x = (((px + 0.5) / width) * 2 - 1) * basis.tanHalfFov;
            const y = (1 - ((py + 0.5) / height) * 2) * basis.tanHalfFov;
            const ray = normalize({
              x:
                basis.forward.x +
                basis.right.x * x * basis.aspect +
                basis.up.x * y,
              y:
                basis.forward.y +
                basis.right.y * x * basis.aspect +
                basis.up.y * y,
              z:
                basis.forward.z +
                basis.right.z * x * basis.aspect +
                basis.up.z * y,
            });
            const angle = Math.acos(Math.min(1, dot(ray, moon))) / radius;
            const at = (py * width + px) * 4;
            const value = data[at] + data[at + 1] + data[at + 2];
            if (angle < 0.95) {
              const across = sub(ray, scale(moon, dot(ray, moon)));
              disc.push({ value, towardSun: dot(across, sunSide) });
            } else if (angle > 1.1 && angle < 1.6) {
              around.push(value);
            }
          }
        }
        const sky = around.reduce((a, b) => a + b, 0) / around.length;
        const isLit = ({ value }) => value > sky * 1.01;
        const share = (pixels) => pixels.filter(isLit).length / pixels.length;
        return {
          pixels: disc.length,
          lit: share(disc),
          sunSide: share(disc.filter((p) => p.towardSun > 0)),
          farSide: share(disc.filter((p) => p.towardSun < 0)),
        };
      },
      { moonAgeDays, sunHour },
    );

    expect(result).not.toBeNull();
    console.info(name, result);
    expect(result.pixels).toBeGreaterThan(500);
    expect(result.lit).toBeGreaterThan(lit[0]);
    expect(result.lit).toBeLessThanOrEqual(lit[1]);
    expect(result.sunSide).toBeGreaterThanOrEqual(result.farSide);
  });
}
