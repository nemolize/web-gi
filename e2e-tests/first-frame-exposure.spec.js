import { expect, test } from "@playwright/test";

import { decode } from "./png";
import { requireRenderer } from "./renderer-startup";

const gateMeter = () => {
  const gate = { mode: "hold", waiting: [], drawn: 0, computed: 0 };
  globalThis.__meter = gate;
  if (!globalThis.GPUBuffer) return;
  const map = GPUBuffer.prototype.mapAsync;
  GPUBuffer.prototype.mapAsync = function (...args) {
    if (this.label !== "exposure-readback" || gate.mode === "pass")
      return map.apply(this, args);
    if (gate.mode === "fail")
      return Promise.reject(new Error("forced by the test"));
    return new Promise((resolve) => gate.waiting.push(resolve)).then(() =>
      map.apply(this, args),
    );
  };
  const compute = GPUCommandEncoder.prototype.beginComputePass;
  GPUCommandEncoder.prototype.beginComputePass = function (...args) {
    gate.computed += 1;
    return compute.apply(this, args);
  };
  const acquire = GPUCanvasContext.prototype.getCurrentTexture;
  GPUCanvasContext.prototype.getCurrentTexture = function (...args) {
    gate.computedAtFirstDraw ??= gate.computed;
    gate.drawn += 1;
    return acquire.apply(this, args);
  };
};

const release = (page) =>
  page.evaluate(() => {
    const gate = globalThis.__meter;
    gate.mode = "pass";
    for (const resume of gate.waiting.splice(0)) resume();
  });

const drawn = (page) => page.evaluate(() => globalThis.__meter.drawn);

const held = (page) =>
  expect
    .poll(() => page.evaluate(() => globalThis.__meter.waiting.length))
    .toBe(1);

const brightest = async (page) => {
  const { data } = await decode(
    page,
    await page.getByLabel("Render output").screenshot({
      // Panels lie over the canvas and would be read as its pixels.
      style: "main > :not([aria-label='Render output']) { visibility: hidden }",
    }),
  );
  let peak = 0;
  for (let i = 0; i < data.length; i += 4)
    peak = Math.max(peak, data[i], data[i + 1], data[i + 2]);
  return peak;
};

test.describe("the first frames under automatic brightness", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000);
    await page.addInitScript(gateMeter);
    await page.goto("/");
    await requireRenderer(page, { timeout: 30_000 });
  });

  test("none is drawn until the meter has read the scene", async ({ page }) => {
    await held(page);
    await page.waitForTimeout(500);
    expect(await drawn(page)).toBe(0);
    await release(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(0);
  });

  test("the held frame keeps the glare it was rendered with", async ({
    page,
  }) => {
    await held(page);
    const before = await page.evaluate(() => {
      globalThis.__gi.configure({ glare: false, lensFlare: false });
      return globalThis.__meter.computed;
    });
    await release(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(0);
    expect(
      await page.evaluate(() => globalThis.__meter.computedAtFirstDraw),
    ).toBe(before + 1);
  });

  test("a scene changed during the hold drops the held frame", async ({
    page,
  }) => {
    const source = await page.request.get("/src/gi/scene.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
    await held(page);
    await page.evaluate(async () => {
      const { buildScene } = await import("/src/gi/scene.ts");
      globalThis.__gi.useScene(buildScene("outdoor"));
      for (const resume of globalThis.__meter.waiting.splice(0)) resume();
    });
    await held(page);
    expect(await drawn(page)).toBe(0);
  });

  test("automatic brightness switched off during the hold drops the held frame", async ({
    page,
  }) => {
    await held(page);
    const before = await page.evaluate(() => {
      globalThis.__gi.configure({ autoExposure: false });
      return globalThis.__meter.computed;
    });
    await release(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(0);
    // The held frame needs only its glare pass; a manual frame is rendered anew.
    expect(
      await page.evaluate(() => globalThis.__meter.computedAtFirstDraw),
    ).toBeGreaterThan(before + 1);
  });

  test("switching automatic brightness on holds the previous picture", async ({
    page,
  }) => {
    await release(page);
    await page.evaluate(() =>
      globalThis.__gi.configure({ autoExposure: false }),
    );
    await expect.poll(() => drawn(page)).toBeGreaterThan(5);
    // Read in the same task as the change, so no frame can fall between them.
    const before = await page.evaluate(() => {
      globalThis.__meter.mode = "hold";
      globalThis.__gi.configure({ autoExposure: true });
      return globalThis.__meter.drawn;
    });
    await held(page);
    await page.waitForTimeout(500);
    expect(await drawn(page)).toBe(before);
    await release(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(before);
  });

  test("a scene change holds the previous scene's picture", async ({
    page,
  }) => {
    const source = await page.request.get("/src/gi/scene.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
    await release(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(5);
    const before = await page.evaluate(async () => {
      const { buildScene } = await import("/src/gi/scene.ts");
      const scene = buildScene("outdoor");
      globalThis.__meter.mode = "hold";
      globalThis.__gi.useScene(scene);
      return globalThis.__meter.drawn;
    });
    await held(page);
    await page.waitForTimeout(500);
    expect(await drawn(page)).toBe(before);
    await release(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(before);
  });

  test("tiled ReSTIR BDPT draws nothing until the meter has read the scene", async ({
    page,
  }) => {
    await page.goto("/?bdptDispatchPixels=4096&restir=bdpt");
    await requireRenderer(page, { timeout: 30_000 });
    await expect
      .poll(() => page.evaluate(() => globalThis.__meter.waiting.length), {
        timeout: 180_000,
      })
      .toBe(1);
    await page.waitForTimeout(500);
    expect(await drawn(page)).toBe(0);
    await release(page);
    await expect.poll(() => drawn(page)).toBeGreaterThan(0);
  });

  test("a failed readback shows black and the next frame meters again", async ({
    page,
  }) => {
    await held(page);
    await release(page);
    await expect.poll(() => brightest(page)).toBeGreaterThan(0);
    const manualFrom = await drawn(page);
    await page.evaluate(() => {
      globalThis.__meter.mode = "fail";
      globalThis.__gi.configure({ autoExposure: false });
    });
    await expect.poll(() => drawn(page)).toBeGreaterThan(manualFrom + 5);
    await page.evaluate(() =>
      globalThis.__gi.configure({ autoExposure: true }),
    );
    await expect.poll(() => brightest(page)).toBe(0);
    await release(page);
    await expect.poll(() => brightest(page)).toBeGreaterThan(0);
  });
});
