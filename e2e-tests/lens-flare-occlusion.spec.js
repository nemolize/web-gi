import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

const SUN = { sunAzimuthDeg: 180, sunElevationDeg: 25 };
const SUN_VIEW = {
  target: { x: 0.5, y: 2, z: 0.5 },
  pitch: (-25 * Math.PI) / 180,
};
const BLOCKER_DISTANCE = 0.5;
const BLOCKER_RADIUS = 0.04;

/** The sun sits at the frame centre; `offset` moves the blocker off it in angular radii, 1 putting its limb mid-disc. */
const stage = (page, { blocker, settings }) =>
  page.evaluate(
    async ({ blocker, settings, view, distance, radius }) => {
      const { buildScene, sunDirection } = await import("/src/gi/scene.ts");
      const { DEFAULT_CAMERA, cameraBasis } = await import("/src/gi/camera.ts");
      const { add, normalize, scale, vec3 } = await import("/src/gi/math.ts");
      const camera = { ...DEFAULT_CAMERA, ...view };
      const scene = buildScene("outdoor");
      let { diffuseSpheres, glassShapes } = scene;
      if (blocker !== null) {
        const sun = sunDirection(
          settings.sunAzimuthDeg,
          settings.sunElevationDeg,
        );
        const aside = Math.sin(blocker.offset * Math.asin(radius / distance));
        const toCentre = normalize(add(sun, vec3(aside, 0, 0)));
        const center = add(
          cameraBasis(camera, 1).pos,
          scale(toCentre, distance),
        );
        if (blocker.glass) {
          glassShapes = [
            ...glassShapes,
            { kind: "sphere", center, radius, tint: vec3(1, 1, 1), ior: 1.5 },
          ];
        } else {
          diffuseSpheres = [
            ...diffuseSpheres,
            { center, radius, albedo: vec3(0.8, 0.8, 0.8) },
          ];
        }
      }
      const hooks = globalThis.__gi;
      hooks.setCamera(camera);
      hooks.configure({ lensFlare: true, ...settings });
      hooks.useScene({ ...scene, diffuseSpheres, glassShapes });
    },
    {
      blocker,
      settings: { ...SUN, ...settings },
      view: SUN_VIEW,
      distance: BLOCKER_DISTANCE,
      radius: BLOCKER_RADIUS,
    },
  );

const strength = async (page) => {
  await expect
    .poll(() => page.evaluate(() => globalThis.__gi.accumFrames()))
    .toBeGreaterThan(4);
  return page.evaluate(() => globalThis.__gi.flareStrength());
};

const MODES = {
  restir: { mode: "restir", restirMethod: "pt-fallback" },
  "path-traced": { mode: "path-traced" },
  reference: { mode: "reference" },
  bdpt: { mode: "restir", restirMethod: "bdpt" },
};

test.describe("lens flare occlusion", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/");
    const source = await page.request.get("/src/gi/scene.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
    await requireRenderer(page, { timeout: 30_000 });
  });

  for (const [name, settings] of Object.entries(MODES)) {
    test(`follows the uncovered share of the sun disc in ${name}`, async ({
      page,
    }) => {
      await stage(page, { blocker: null, settings });
      expect(await strength(page)).toBe(1);

      await stage(page, { blocker: { offset: 0 }, settings });
      expect(await strength(page)).toBe(0);

      await stage(page, { blocker: { offset: 1 }, settings });
      const half = await strength(page);
      expect(half).toBeGreaterThan(0.45);
      expect(half).toBeLessThan(0.55);
    });
  }

  test("counts glass as a blocker", async ({ page }) => {
    await stage(page, { blocker: { offset: 0, glass: true }, settings: {} });
    expect(await strength(page)).toBe(0);
  });
});
