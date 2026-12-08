import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

// A strip narrower than a pixel, centred between two pixel columns, is missed by every
// pixel-centre ray; each neighbouring pixel really covers STRIP_PIXELS / 2 of it.
const STRIP_PIXELS = 0.8;
const COVERAGE = STRIP_PIXELS / 2;
const EMISSION = 1;

const prepare = async (page) => {
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });
  await page.waitForFunction(() => globalThis.__gi.accumFrames() >= 10, null, {
    timeout: 60_000,
  });
};

const installStrip = (page, tilt = 0) =>
  page.evaluate(
    async ({ stripPixels, emission, tilt }) => {
      const hooks = globalThis.__gi;
      const { cameraBasis, DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const { buildEmitterQuadScene } = await import("/src/gi/scene.ts");
      const canvas = document.querySelector("canvas");
      const { width, height } = canvas;
      const basis = cameraBasis(DEFAULT_CAMERA, width / height);
      const depth = 1.5;
      const column = Math.floor(width / 2);
      const ndcX = ((column + 1) / width) * 2 - 1;
      const pixelWorld = (2 * basis.tanHalfFov * basis.aspect * depth) / width;
      const centre = {
        x:
          basis.pos.x +
          (basis.forward.x +
            basis.right.x * ndcX * basis.tanHalfFov * basis.aspect) *
            depth,
        y:
          basis.pos.y +
          (basis.forward.y +
            basis.right.y * ndcX * basis.tanHalfFov * basis.aspect) *
            depth,
        z:
          basis.pos.z +
          (basis.forward.z +
            basis.right.z * ndcX * basis.tanHalfFov * basis.aspect) *
            depth,
      };
      const half = (stripPixels * pixelWorld) / 2;
      const tall = 4 * basis.tanHalfFov * depth;
      const mix = (a, ka, b, kb) => ({
        x: a.x * ka + b.x * kb,
        y: a.y * ka + b.y * kb,
        z: a.z * ka + b.z * kb,
      });
      const across = mix(basis.right, Math.cos(tilt), basis.up, Math.sin(tilt));
      const along = mix(basis.right, -Math.sin(tilt), basis.up, Math.cos(tilt));
      const origin = mix(mix(centre, 1, across, -half), 1, along, -tall / 2);
      hooks.setCamera(DEFAULT_CAMERA);
      hooks.configure({
        mode: "restir",
        restirMethod: "gi",
        antiAliasing: "taa",
        glare: false,
        lensFlare: false,
        autoExposure: false,
        exposure: 1,
        smoothMotion: false,
      });
      hooks.useScene(
        buildEmitterQuadScene(
          origin,
          mix(across, 2 * half, across, 0),
          mix(along, tall, along, 0),
          { x: emission, y: emission, z: emission },
        ),
      );
      return { width, height, column };
    },
    { stripPixels: STRIP_PIXELS, emission: EMISSION, tilt },
  );

const untilFrames = (page, frames) =>
  page.waitForFunction(
    (target) => globalThis.__gi.accumFrames() >= target,
    frames,
    { timeout: 90_000 },
  );

const readComposited = (page) =>
  page.evaluate(async () => {
    const deadline = performance.now() + 30_000;
    let image = null;
    while (image === null && performance.now() < deadline) {
      image = await globalThis.__gi.captureComposited();
      if (image === null) await new Promise((r) => setTimeout(r, 50));
    }
    return image === null
      ? null
      : { width: image.width, data: Array.from(image.data) };
  });

const readPlain = (page) =>
  page.evaluate(async () => {
    const image = await globalThis.__gi.capture();
    return { width: image.width, data: Array.from(image.data) };
  });

const red = ({ width, data }, x, y) => data[(y * width + x) * 4];

test.describe("temporal anti-aliasing", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000);
    await prepare(page);
  });

  test("a still camera recovers the coverage of a strip no pixel centre hits", async ({
    page,
  }) => {
    const { height, column } = await installStrip(page);
    await untilFrames(page, 48);
    const plain = await readPlain(page);
    const row = Math.floor(height / 2);
    expect(red(plain, column, row)).toBeLessThan(0.01);
    expect(red(plain, column + 1, row)).toBeLessThan(0.01);

    const taa = await readComposited(page);
    expect(taa).not.toBeNull();
    // Chosen empirically: 32 stratified samples put 12 or 13 of them on the strip.
    for (const x of [column, column + 1]) {
      const value = red(taa, x, row);
      expect(Math.abs(value - COVERAGE * EMISSION)).toBeLessThan(
        0.15 * COVERAGE * EMISSION,
      );
    }
    expect(red(taa, column - 3, row)).toBeLessThan(0.01);
    expect(red(taa, column + 4, row)).toBeLessThan(0.01);
  });

  test("while the camera moves the image is the centre-sample composite, along a slanted edge too", async ({
    page,
  }) => {
    await installStrip(page, 0.3);
    await untilFrames(page, 48);
    const during = await page.evaluate(async () => {
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      globalThis.__gi.setCamera({
        ...DEFAULT_CAMERA,
        yaw: DEFAULT_CAMERA.yaw + 5e-6,
      });
      await frame();
      const image = await globalThis.__gi.captureComposited();
      return image === null
        ? null
        : { width: image.width, data: Array.from(image.data) };
    });
    expect(during).not.toBeNull();
    const plain = await readPlain(page);
    let worst = 0;
    for (let i = 0; i < plain.data.length; i += 4) {
      worst = Math.max(worst, Math.abs(plain.data[i] - during.data[i]));
    }
    expect(worst).toBeLessThan(0.01);
  });

  test("coverage returns within 32 frames once the camera stops", async ({
    page,
  }) => {
    const { height, column } = await installStrip(page);
    await untilFrames(page, 48);
    await page.evaluate(async () => {
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      globalThis.__gi.setCamera({
        ...DEFAULT_CAMERA,
        yaw: DEFAULT_CAMERA.yaw + 5e-6,
      });
      await frame();
      await frame();
      globalThis.__gi.setCamera(DEFAULT_CAMERA);
    });
    await untilFrames(
      page,
      (await page.evaluate(() => globalThis.__gi.accumFrames())) + 32,
    );
    const settled = await readComposited(page);
    const row = Math.floor(height / 2);
    for (const x of [column, column + 1]) {
      expect(Math.abs(red(settled, x, row) - COVERAGE * EMISSION)).toBeLessThan(
        0.15 * COVERAGE * EMISSION,
      );
    }
  });

  test("a mesh scene, the glass scene and a reduced render run TAA without GPU errors", async ({
    page,
  }) => {
    const errors = [];
    page.on("console", (message) => {
      if (/GPU ERROR|uncaptured WebGPU error/.test(message.text()))
        errors.push(message.text());
    });
    for (const scene of ["cornellKnot", "glassShapes"]) {
      await page.evaluate((variant) => {
        globalThis.__gi.configure({
          mode: "restir",
          restirMethod: "gi",
          antiAliasing: "taa",
          scene: variant,
        });
      }, scene);
      await page.waitForTimeout(3_000);
      const image = await readComposited(page);
      expect(image).not.toBeNull();
      const lit = image.data.filter((_, i) => i % 4 === 0 && _ > 0.001).length;
      expect(lit).toBeGreaterThan(100);
    }
    await page.evaluate(() => {
      globalThis.__gi.configure({ lightingDivisor: 2 });
    });
    await page.waitForTimeout(3_000);
    expect(await readComposited(page)).not.toBeNull();
    expect(errors).toEqual([]);
  });

  test("the linear capture does not depend on TAA", async ({ page }) => {
    await page.evaluate(() => {
      globalThis.__gi.configure({ antiAliasing: "taa" });
    });
    await page.waitForTimeout(4_000);
    const capture = () =>
      page.evaluate(async () => {
        const image = await globalThis.__gi.capture();
        return { width: image.width, data: Array.from(image.data) };
      });
    const mean = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.data.length; i++)
        sum += Math.abs(a.data[i] - b.data[i]);
      return sum / a.data.length;
    };
    const first = await capture();
    const repeat = await capture();
    await page.evaluate(() => {
      globalThis.__gi.configure({ antiAliasing: "off" });
    });
    const off = await capture();
    expect(mean(first, off)).toBeLessThanOrEqual(
      mean(first, repeat) * 2 + 1e-3,
    );
  });

  test("Reference PT bypasses TAA", async ({ page }) => {
    await page.evaluate(() => {
      globalThis.__gi.configure({ antiAliasing: "taa", mode: "reference" });
    });
    await page.waitForTimeout(2_000);
    expect(
      await page.evaluate(() => globalThis.__gi.captureComposited()),
    ).toBeNull();
  });

  test("an exposure change keeps the accumulated coverage", async ({
    page,
  }) => {
    const { height, column } = await installStrip(page);
    await untilFrames(page, 48);
    await page.evaluate(async () => {
      globalThis.__gi.configure({ exposure: 2 });
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      await frame();
      await frame();
    });
    const image = await readComposited(page);
    const row = Math.floor(height / 2);
    for (const x of [column, column + 1]) {
      expect(Math.abs(red(image, x, row) - COVERAGE * EMISSION)).toBeLessThan(
        0.15 * COVERAGE * EMISSION,
      );
    }
  });
});
