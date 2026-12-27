import { expect, test } from "@playwright/test";

import { DEFAULT_SETTINGS } from "../src/gi/settings";
import { requireRenderer } from "./renderer-startup";
import { installReservoirProbe, reservoirShares } from "./reservoir-history";

const WARM_FRAMES = 40;
const SETTLE_FRAMES = 40;
const EARLY_FRAMES = 2;
// Sound runs reach 0.0102 (lighting 1/4); a wrong reservoir stride gives 0.0176
// or more (measured on a Mac GPU, #703). This sits about 1.3x from both.
const MAX_MEAN_ABSOLUTE = 0.013;
// Without carry-over the share is 0; sound runs give 0.86 or more.
const MIN_REUSED_SHARE = 0.5;

const moveCameraAndSettle = async (page, smooth, divisor) => {
  await page
    .getByLabel("Lighting resolution", { exact: true })
    .selectOption(String(divisor));
  const label = page.getByLabel("Smooth camera motion", { exact: true });
  if (smooth) await label.check();
  else await label.uncheck();
  await page.getByRole("radio", { name: "ReSTIR", exact: true }).click();
  await expect
    .poll(async () => page.evaluate(() => globalThis.__gi.accumFrames()))
    .toBeGreaterThan(WARM_FRAMES);
  return page.evaluate(
    async ([settleFrames, earlyFrames]) => {
      const canvas = document.querySelector("canvas");
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      const full = [canvas.width, canvas.height];
      const before = globalThis.__gi.accumFrames();
      const dragged = [];
      let reducedSize = null;
      for (let i = 0; i < 10; i++) {
        canvas.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 1, cancelable: true }),
        );
        await frame();
        if (!reducedSize && canvas.width < full[0]) {
          globalThis.__snapshotReservoirs("reduce");
          reducedSize = { width: canvas.width, height: canvas.height };
        }
        dragged.push({
          size: [canvas.width, canvas.height],
          frames: globalThis.__gi.accumFrames(),
        });
      }
      while (canvas.width !== full[0]) await frame();
      globalThis.__snapshotReservoirs("restore");
      const afterRelease = [];
      let early = null;
      for (let i = 0; i < settleFrames; i++) {
        await frame();
        afterRelease.push(globalThis.__gi.accumFrames());
        if (i === earlyFrames - 1) {
          const shot = await globalThis.__gi.capture();
          early = { width: shot.width, height: shot.height, data: shot.data };
        }
      }
      const image = await globalThis.__gi.capture();
      return {
        full,
        before,
        dragged,
        reducedSize,
        afterRelease,
        restored: [canvas.width, canvas.height],
        early,
        image: { width: image.width, height: image.height, data: image.data },
      };
    },
    [SETTLE_FRAMES, EARLY_FRAMES],
  );
};

for (const divisor of [1, 2, 3, 4]) {
  test(`camera motion keeps ReSTIR accumulating across the size switch at lighting 1/${String(divisor)}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await installReservoirProbe(page, DEFAULT_SETTINGS.diCandidates);
    await page.goto("/");
    await requireRenderer(page, { minFrames: 31 });

    const moved = await moveCameraAndSettle(page, true, divisor);
    expect(moved.dragged.some(({ size }) => size[0] < moved.full[0])).toBe(
      true,
    );
    expect(moved.restored).toEqual(moved.full);
    const switched = { canvasWidth: moved.full[0], divisor };
    const history = {
      reduce: await reservoirShares(page, "reduce", {
        ...switched,
        size: moved.reducedSize,
      }),
      restore: await reservoirShares(page, "restore", {
        ...switched,
        size: { width: moved.full[0], height: moved.full[1] },
      }),
    };
    test.info().annotations.push({
      type: "share of reservoirs holding history on the switch frames",
      description: JSON.stringify(history),
    });
    for (const share of Object.values(history)) {
      expect(share.di).toBeGreaterThan(MIN_REUSED_SHARE);
      expect(share.gi).toBeGreaterThan(MIN_REUSED_SHARE);
    }
    for (const { frames } of moved.dragged) {
      expect(frames).toBeGreaterThanOrEqual(moved.before);
    }
    for (const frames of moved.afterRelease) {
      expect(frames).toBeGreaterThan(moved.before);
    }
    expect(moved.image.data.every(Number.isFinite)).toBe(true);

    // Not a reload: the address would bring the moved camera back.
    await page.goto("/");
    await requireRenderer(page, { minFrames: 31 });
    const fixed = await moveCameraAndSettle(page, false, divisor);
    const stats = await page.evaluate(
      ({ a, b }) =>
        globalThis.__gi.compare(
          { ...a, data: new Float32Array(Object.values(a.data)) },
          { ...b, data: new Float32Array(Object.values(b.data)) },
        ),
      { a: moved.image, b: fixed.image },
    );
    const earlyStats = await page.evaluate(
      ({ a, b }) =>
        globalThis.__gi.compare(
          { ...a, data: new Float32Array(Object.values(a.data)) },
          { ...b, data: new Float32Array(Object.values(b.data)) },
        ),
      { a: moved.early, b: fixed.image },
    );
    test.info().annotations.push({
      type: "mean absolute difference right after release",
      description: String(earlyStats.meanAbsolute),
    });
    expect(earlyStats.meanAbsolute).toBeLessThan(MAX_MEAN_ABSOLUTE);
    expect(earlyStats.luminanceRatio).toBeGreaterThan(0.8);
    expect(earlyStats.luminanceRatio).toBeLessThan(1.2);
    test.info().annotations.push({
      type: "mean absolute difference vs fixed-size camera motion",
      description: String(stats.meanAbsolute),
    });
    expect(stats.meanAbsolute).toBeLessThan(MAX_MEAN_ABSOLUTE);
    expect(stats.luminanceRatio).toBeGreaterThan(0.9);
    expect(stats.luminanceRatio).toBeLessThan(1.1);
    expect(errors).toEqual([]);
  });
}
