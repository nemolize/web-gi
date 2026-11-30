import { expect, test } from "@playwright/test";

const WARM_FRAMES = 40;
const SETTLE_FRAMES = 40;
const EARLY_FRAMES = 2;
const MAX_MEAN_ABSOLUTE = 0.01;

const moveCameraAndSettle = async (page, smooth) => {
  const label = page.getByLabel("Smooth camera motion");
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
      for (let i = 0; i < 10; i++) {
        canvas.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 1, cancelable: true }),
        );
        await frame();
        dragged.push({
          size: [canvas.width, canvas.height],
          frames: globalThis.__gi.accumFrames(),
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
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
        afterRelease,
        restored: [canvas.width, canvas.height],
        early,
        image: { width: image.width, height: image.height, data: image.data },
      };
    },
    [SETTLE_FRAMES, EARLY_FRAMES],
  );
};

test("camera motion keeps ReSTIR accumulating across the size switch", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect
    .poll(
      async () => {
        const alerts = await page.getByRole("alert").allTextContents();
        if (alerts.some((text) => text.includes("WebGPU is not available")))
          return "unavailable";
        return Number(
          await page.getByTestId("stat-accumulated").textContent(),
        ) > 30
          ? "ready"
          : "pending";
      },
      { timeout: 20_000 },
    )
    .not.toBe("pending");
  const notice = page
    .getByRole("alert")
    .filter({ hasText: "WebGPU is not available" });
  if (await notice.count()) test.skip(true, "requires a WebGPU adapter");

  const moved = await moveCameraAndSettle(page, true);
  expect(moved.dragged.some(({ size }) => size[0] < moved.full[0])).toBe(true);
  expect(moved.restored).toEqual(moved.full);
  for (const { frames } of moved.dragged) {
    expect(frames).toBeGreaterThanOrEqual(moved.before);
  }
  for (const frames of moved.afterRelease) {
    expect(frames).toBeGreaterThan(moved.before);
  }
  expect(moved.image.data.every(Number.isFinite)).toBe(true);

  await page.reload();
  const fixed = await moveCameraAndSettle(page, false);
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
