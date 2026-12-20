import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

// The medium of the Reference PT (docs/adr/0021): each test checks the render
// against a calculation that shares nothing with its estimator.

const SETTINGS = {
  mode: "reference",
  maxBounces: 4,
  resolutionScale: 0.4,
  denoise: false,
};

const startRenderer = async (page) => {
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });
};

const meanOf = (image) => {
  const { width, height, data } = image;
  const mean = [0, 0, 0];
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) mean[c] += data[i * 4 + c] / (width * height);
  }
  return mean;
};

test("a non-absorbing fog keeps the radiance of an emissive room uniform", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const result = await page.evaluate(async (settings) => {
    const fixtures = await import("/src/gi/medium-fixtures.ts");
    const { cameraBasis } = await import("/src/gi/camera.ts");
    const hooks = globalThis.__gi;
    hooks.setCamera(fixtures.ROOM_CAMERA);
    hooks.configure({ ...settings, maxBounces: 1 });
    hooks.useScene(fixtures.emissiveRoomScene(fixtures.ROOM_FOG));
    const image = await fixtures.captureAfterFrames(400, 200_000);
    if (image === null) return null;
    const { width, height, data } = image;
    const sums = [0, 0, 0];
    for (let i = 0; i < width * height; i++) {
      for (let c = 0; c < 3; c++) sums[c] += data[i * 4 + c];
    }
    const block = 32;
    let worstBlock = 0;
    for (let by = 0; by + block <= height; by += block) {
      for (let bx = 0; bx + block <= width; bx += block) {
        let sum = 0;
        for (let y = by; y < by + block; y++) {
          for (let x = bx; x < bx + block; x++) {
            sum += data[(y * width + x) * 4 + 1];
          }
        }
        const mean = sum / (block * block);
        worstBlock = Math.max(
          worstBlock,
          Math.abs(mean / fixtures.ROOM_RADIANCE - 1),
        );
      }
    }
    const centre = [0, 0, 0];
    let count = 0;
    for (let y = (height >> 1) - 6; y < (height >> 1) + 6; y++) {
      for (let x = (width >> 1) - 6; x < (width >> 1) + 6; x++) {
        for (let c = 0; c < 3; c++) centre[c] += data[(y * width + x) * 4 + c];
        count++;
      }
    }
    const basis = cameraBasis(fixtures.ROOM_CAMERA, width / height);
    return {
      mean: sums.map((sum) => sum / (width * height)),
      worstBlock,
      centre: centre.map((sum) => sum / count),
      single: fixtures.roomSingleScatterRadiance(
        basis.pos,
        basis.forward,
        fixtures.ROOM_FOG,
      ),
      wall: fixtures.ROOM_RADIANCE,
    };
  }, SETTINGS);
  expect(result).not.toBeNull();
  for (const mean of result.mean) {
    expect(Math.abs(mean / result.wall - 1)).toBeLessThan(0.01);
  }
  expect(result.worstBlock).toBeLessThan(0.04);
  // Single scattering alone falls 5 % or more short of the wall: the rest is multiple scattering.
  expect(1 - result.single / result.wall).toBeGreaterThan(0.05);
  for (const value of result.centre) {
    expect(Math.abs(value / result.wall - 1)).toBeLessThan(0.015);
  }
});

test("a glass sphere in the fog leaves the emissive room's radiance uniform", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const result = await page.evaluate(async (settings) => {
    const fixtures = await import("/src/gi/medium-fixtures.ts");
    const hooks = globalThis.__gi;
    hooks.setCamera({ ...fixtures.ROOM_CAMERA, radius: 0.45 });
    hooks.configure({ ...settings, maxBounces: 8 });
    hooks.useScene(fixtures.emissiveRoomScene(fixtures.ROOM_FOG, true));
    return await fixtures.captureAfterFrames(600, 200_000);
  }, SETTINGS);
  expect(result).not.toBeNull();
  for (const mean of meanOf(result)) {
    expect(Math.abs(mean / 0.8 - 1)).toBeLessThan(0.02);
  }
});

test("a reflecting emissive room under fog sums the radiance of the first reflection", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const albedo = 0.5;
  const result = await page.evaluate(
    async ({ settings, albedo }) => {
      const fixtures = await import("/src/gi/medium-fixtures.ts");
      const hooks = globalThis.__gi;
      hooks.setCamera(fixtures.ROOM_CAMERA);
      hooks.configure({ ...settings, maxBounces: 0 });
      hooks.useScene(
        fixtures.emissiveRoomScene(fixtures.ROOM_FOG, false, albedo),
      );
      return await fixtures.captureAfterFrames(600, 200_000);
    },
    { settings: SETTINGS, albedo },
  );
  expect(result).not.toBeNull();
  // One reflection allowed: every point sees the walls' radiance, so the pixel is
  // the emission plus its reflection, 0.8 * (1 + 0.5), within 2 %.
  for (const mean of meanOf(result)) {
    expect(Math.abs(mean / (0.8 * (1 + albedo)) - 1)).toBeLessThan(0.02);
  }
});

const readHaze = (page, { targets, slab, ground }) =>
  page.evaluate(
    async ({ settings, targets, slab, ground }) => {
      const fixtures = await import("/src/gi/medium-fixtures.ts");
      const { cameraBasis } = await import("/src/gi/camera.ts");
      const hooks = globalThis.__gi;
      hooks.setCamera(fixtures.hazeCamera);
      hooks.configure({ ...settings, ...fixtures.HAZE_SUN });
      hooks.useScene(
        fixtures.hazeScene(
          targets === "glass" ? fixtures.GLASS_HAZE_TARGETS : undefined,
          slab,
          ground,
        ),
      );
      const image = await fixtures.captureAfterFrames(4000, 200_000);
      if (image === null) return null;
      const basis = cameraBasis(
        fixtures.hazeCamera,
        image.width / image.height,
      );
      return fixtures.readHazeTargets(
        image,
        basis,
        targets === "glass"
          ? fixtures.GLASS_HAZE_TARGETS
          : fixtures.HAZE_TARGETS,
      );
    },
    { settings: SETTINGS, targets, slab, ground },
  );

test("distance haze fades the contrast of neutral targets toward the airlight", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const targets = await readHaze(page, { targets: "haze", slab: false });
  expect(targets).not.toBeNull();
  const [near, ...far] = targets;
  // Contrast follows `medium.ts`'s transmittance within 4 %; below a ratio of 0.1 it is
  // within the noise of two radiances near 0.8 and only has to stay under 0.2.
  for (const target of far) {
    for (let c = 0; c < 3; c++) {
      const measured = target.contrast[c] / near.contrast[c];
      const expected = target.transmittance[c] / near.transmittance[c];
      if (expected < 0.1) expect(measured).toBeLessThan(0.2);
      else expect(Math.abs(measured / expected - 1)).toBeLessThan(0.04);
    }
  }
  for (let c = 0; c < 3; c++) {
    for (let i = 1; i < targets.length; i++) {
      expect(targets[i].contrast[c]).toBeLessThan(targets[i - 1].contrast[c]);
    }
  }
  // Airlight has the horizon sky's colour (within 8 %) and 0.7 to 1.4 times its brightness;
  // it measured 20 to 26 % brighter (ADR 0021, Known limits).
  const farthest = far[far.length - 1];
  const airlight = [0, 1, 2].map((c) => {
    const t = farthest.transmittance[c];
    return (farthest.dark[c] - t * near.dark[c]) / (1 - t);
  });
  for (const c of [0, 2]) {
    const colour = airlight[c] / airlight[1];
    const sky = farthest.horizon[c] / farthest.horizon[1];
    expect(Math.abs(colour / sky - 1)).toBeLessThan(0.08);
  }
  for (let c = 0; c < 3; c++) {
    expect(airlight[c] / farthest.horizon[c]).toBeGreaterThan(0.7);
    expect(airlight[c] / farthest.horizon[c]).toBeLessThan(1.4);
  }
});

test("a ground below the haze takes the airlight excess over the sky's horizon down", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const [near, , , far] = await readHaze(page, {
    targets: "haze",
    slab: false,
    ground: 3,
  });
  // Every channel is 20 to 26 % over without a ground; one 3 km below leaves it under 19 % (ADR 0021, Known limits).
  for (let c = 0; c < 3; c++) {
    const t = far.transmittance[c];
    const ratio = (far.dark[c] - t * near.dark[c]) / (1 - t) / far.horizon[c];
    expect(ratio).toBeGreaterThan(0.9);
    expect(ratio).toBeLessThan(1.19);
  }
});

test("the air inside a glass slab does not dim the target behind it", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const [near, far] = await readHaze(page, { targets: "glass", slab: true });
  // A slab passes (1 - R) / (1 + R) = 0.923 at normal incidence; a medium inside it would
  // leave red near 0.923 times the full-path transmittance, not the outside one.
  for (const c of [0, 1]) {
    const expected = near.contrast[c] * far.outside[c] * 0.923;
    expect(Math.abs(far.contrast[c] / expected - 1)).toBeLessThan(0.08);
  }
});

test("the sun's glint on water is dimmed by the fog once", async ({ page }) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const result = await page.evaluate(async (settings) => {
    const fixtures = await import("/src/gi/medium-fixtures.ts");
    const hooks = globalThis.__gi;
    hooks.setCamera(fixtures.waterCamera());
    hooks.configure({ ...settings, ...fixtures.WATER_SUN });
    const glint = async (fog) => {
      hooks.useScene(fixtures.waterScene(fog));
      const image = await fixtures.captureAfterFrames(600, 100_000);
      if (image === null) return null;
      const values = [];
      for (let i = 0; i < image.width * image.height; i++) {
        values.push(image.data[i * 4 + 1]);
      }
      values.sort((a, b) => b - a);
      return values.slice(0, 100).reduce((a, b) => a + b, 0) / 100;
    };
    const clear = await glint(undefined);
    const foggy = await glint(fixtures.WATER_FOG);
    return { clear, foggy };
  }, SETTINGS);
  // The brightest 100 pixels are the glint's core, where the fog's forward-scattered glow is small
  // beside it: fog takes exp(-sigma H / sin(elevation)) of it once, within 10 % (twice leaves 0.45).
  const sunRise = Math.sin((30 * Math.PI) / 180);
  const expected = Math.exp(-(2e-3 * 100) / sunRise);
  expect(
    Math.abs(result.foggy / result.clear / expected - 1),
    JSON.stringify(result),
  ).toBeLessThan(0.1);
});

test("a small occluder in the sun's way casts a shadow into the fog", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const result = await page.evaluate(async (settings) => {
    const fixtures = await import("/src/gi/medium-fixtures.ts");
    const { cameraBasis, primaryRayDirection } =
      await import("/src/gi/camera.ts");
    const { atmosphereModel, sunIrradianceAtGround, SOLAR_IRRADIANCE } =
      await import("/src/gi/atmosphere.ts");
    const hooks = globalThis.__gi;
    hooks.setCamera(fixtures.shadowCamera());
    hooks.configure({ ...settings, ...fixtures.SHADOW_SUN });
    const render = async (occluder) => {
      hooks.useScene(fixtures.fogShadowScene(occluder));
      return await fixtures.captureAfterFrames(1500, 100_000);
    };
    const without = await render(false);
    const covered = await render(true);
    if (without === null || covered === null) return null;
    const { width, height } = without;
    const basis = cameraBasis(fixtures.shadowCamera(), width / height);
    const half = 20;
    const lost = [0, 0, 0];
    const total = [0, 0, 0];
    let count = 0;
    for (let y = (height >> 1) - half; y < (height >> 1) + half; y++) {
      for (let x = (width >> 1) - half; x < (width >> 1) + half; x++) {
        for (let c = 0; c < 3; c++) {
          const i = (y * width + x) * 4 + c;
          lost[c] += without.data[i] - covered.data[i];
          total[c] += without.data[i];
        }
        count++;
      }
    }
    const irradiance = sunIrradianceAtGround(
      atmosphereModel(),
      fixtures.SHADOW_SUN.sunElevationDeg,
      SOLAR_IRRADIANCE,
    );
    const samples = 5;
    const expected = [0, 0, 0];
    for (let i = 0; i < samples; i++) {
      for (let j = 0; j < samples; j++) {
        const ray = primaryRayDirection(
          basis,
          (((i + 0.5) / samples) * 2 - 1) * (half / (width / 2)),
          (((j + 0.5) / samples) * 2 - 1) * (half / (height / 2)),
        );
        const sunLost =
          fixtures.fogSunInScatter(ray, false) -
          fixtures.fogSunInScatter(ray, true);
        expected[0] += (irradiance.x * sunLost) / (samples * samples);
        expected[1] += (irradiance.y * sunLost) / (samples * samples);
        expected[2] += (irradiance.z * sunLost) / (samples * samples);
      }
    }
    return {
      lost: lost.map((sum) => sum / count),
      total: total.map((sum) => sum / count),
      expected,
    };
  }, SETTINGS);
  expect(result).not.toBeNull();
  // It removes 0.8 to 2.0 times the sun's single scattering it shadows, by quadrature.
  for (let c = 0; c < 3; c++) {
    expect(result.lost[c] / result.expected[c]).toBeGreaterThan(0.8);
    expect(result.lost[c] / result.expected[c]).toBeLessThan(2.0);
    expect(result.lost[c]).toBeLessThan(result.total[c]);
  }
});

test("changing the fog restarts accumulation", async ({ page }) => {
  test.setTimeout(120_000);
  await startRenderer(page);
  const result = await page.evaluate(async (settings) => {
    const fixtures = await import("/src/gi/medium-fixtures.ts");
    const hooks = globalThis.__gi;
    hooks.setCamera(fixtures.ROOM_CAMERA);
    hooks.configure(settings);
    hooks.useScene(fixtures.emissiveRoomScene(fixtures.ROOM_FOG));
    const deadline = performance.now() + 60_000;
    while (hooks.accumFrames() < 30 && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const before = hooks.accumFrames();
    hooks.useScene(
      fixtures.emissiveRoomScene({
        ...fixtures.ROOM_FOG,
        extinctionPerMetre: 1,
      }),
    );
    return { before, after: hooks.accumFrames() };
  }, SETTINGS);
  expect(result.before).toBeGreaterThanOrEqual(30);
  expect(result.after).toBe(0);
});

test("the fog panel of a daylight scene switches fog on in every method and restarts accumulation", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startRenderer(page);
  const fogSection = page.getByRole("region", { name: "Fog" });
  // The Cornell box the page opens on is not a daylight scene.
  await expect(fogSection).toHaveCount(0);
  await page
    .getByRole("region", { name: "Renderer" })
    .getByLabel("Scene")
    .selectOption("outdoor");
  await expect(fogSection).toBeVisible();
  for (const mode of ["Reference PT", "Denoised PT", "ReSTIR"]) {
    await page.getByRole("radio", { name: mode, exact: true }).click();
    const fog = fogSection.getByRole("checkbox", { name: "Enabled" });
    await expect(fog).toBeVisible();
    await expect(page.getByRole("slider", { name: "Visibility" })).toHaveCount(
      0,
    );
    await page.waitForFunction(() => globalThis.__gi.accumFrames() >= 20);
    await fog.check();
    await expect(
      page.getByRole("slider", { name: "Visibility" }),
    ).toBeVisible();
    await expect(
      page.getByRole("slider", { name: "Layer height" }),
    ).toBeVisible();
    const after = await page.evaluate(() => globalThis.__gi.accumFrames());
    expect(after).toBeLessThan(20);
    await fog.uncheck();
  }
});

test("choosing ReSTIR BDPT with fog on selects ReSTIR + PT fallback and says why", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await startRenderer(page);
  await page
    .getByRole("region", { name: "Renderer" })
    .getByLabel("Scene")
    .selectOption("outdoor");
  const fogSection = page.getByRole("region", { name: "Fog" });
  const method = page
    .getByRole("region", { name: "Renderer" })
    .getByLabel("ReSTIR method");
  await method.selectOption("bdpt");
  await expect(method).toHaveValue("bdpt");
  await fogSection.getByRole("checkbox", { name: "Enabled" }).check();
  await expect(method).toHaveValue("pt-fallback");
  await method.selectOption("bdpt");
  await expect(method).toHaveValue("pt-fallback");
  await expect(
    page.getByText(/cannot draw it, so choosing BDPT/),
  ).toBeVisible();
});

test("changing the scene turns the fog off again", async ({ page }) => {
  test.setTimeout(120_000);
  await startRenderer(page);
  await page
    .getByRole("region", { name: "Renderer" })
    .getByLabel("Scene")
    .selectOption("outdoor");
  const fogSection = page.getByRole("region", { name: "Fog" });
  const fog = fogSection.getByRole("checkbox", { name: "Enabled" });
  await fog.check();
  await page
    .getByRole("region", { name: "Renderer" })
    .getByLabel("Scene")
    .selectOption("windowRoom");
  await expect(fog).not.toBeChecked();
});

test("the panel's scattering limit changes the render of a dense fog", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const means = await page.evaluate(async (settings) => {
    const fixtures = await import("/src/gi/medium-fixtures.ts");
    const hooks = globalThis.__gi;
    hooks.configure({
      ...settings,
      scene: "outdoor",
      resolutionScale: 0.5,
      fogEnabled: true,
      fogVisibilityMetres: 100,
      fogScaleHeightMetres: 30,
    });
    const mean = async (fogScatterLimit) => {
      hooks.configure({ fogScatterLimit });
      const image = await fixtures.captureAfterFrames(300, 100_000);
      let sum = 0;
      for (let i = 0; i < image.width * image.height; i++) {
        sum += image.data[i * 4 + 1];
      }
      return sum / (image.width * image.height);
    };
    return { low: await mean(1), high: await mean(2048) };
  }, SETTINGS);
  // A limit of 1 ends every path after one scatter: the closure keeps it from going dark.
  expect(means.low).toBeLessThan(0.92 * means.high);
  // The sun term of the closure keeps it near the converged value: without it the ratio is under 0.75.
  expect(means.low).toBeGreaterThan(0.75 * means.high);
});

test("the scattering limit's closure adds no sky light inside a sealed room", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await startRenderer(page);
  const image = await page.evaluate(async (settings) => {
    const fixtures = await import("/src/gi/medium-fixtures.ts");
    const hooks = globalThis.__gi;
    hooks.setCamera(fixtures.ROOM_CAMERA);
    hooks.configure({
      ...settings,
      maxBounces: 1,
      fogEnabled: true,
      fogVisibilityMetres: 5,
      fogScaleHeightMetres: 1000,
      fogScatterLimit: 1,
    });
    hooks.useScene(fixtures.emissiveRoomScene(undefined, false, 0, true));
    return await fixtures.captureAfterFrames(100, 100_000);
  }, SETTINGS);
  expect(image).not.toBeNull();
  // The walls shut the sky out and the fog is opaque across the room, so a path
  // that reaches the limit finds no light; with the sky leaking in the mean is about 0.5.
  expect(meanOf(image)[1]).toBeLessThan(0.1);
});
