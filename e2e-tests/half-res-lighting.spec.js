import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

const SETTLE_FRAMES = 120;
const MAX_MEAN_ABSOLUTE = 0.02;

const settledCapture = async (page) => {
  await expect
    .poll(async () => page.evaluate(() => globalThis.__gi.accumFrames()))
    .toBeGreaterThan(SETTLE_FRAMES);
  const image = await page.evaluate(async () => {
    const shot = await globalThis.__gi.capture();
    return { width: shot.width, height: shot.height, data: [...shot.data] };
  });
  return image;
};

const compare = (page, a, b) =>
  page.evaluate(
    ([left, right]) =>
      globalThis.__gi.compare(
        { ...left, data: new Float32Array(left.data) },
        { ...right, data: new Float32Array(right.data) },
      ),
    [a, b],
  );

const lightingResolution = (page, divisor) =>
  page.getByLabel("Lighting resolution").selectOption(String(divisor));

for (const [mode, divisor] of [
  ["ReSTIR", 2],
  ["Denoised PT", 2],
  ["ReSTIR", 3],
  ["ReSTIR", 4],
]) {
  test(`${mode} lit at 1/${String(divisor)} matches the full-resolution image`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/");
    await requireRenderer(page, { minFrames: 1 });
    await page.getByRole("radio", { name: mode, exact: true }).click();
    await page.getByLabel("Smooth camera motion").uncheck();
    await lightingResolution(page, 1);
    const full = await settledCapture(page);

    await lightingResolution(page, divisor);
    const reduced = await settledCapture(page);

    expect([reduced.width, reduced.height]).toEqual([full.width, full.height]);
    const stats = await compare(page, reduced, full);
    expect(stats.meanAbsolute).toBeLessThan(MAX_MEAN_ABSOLUTE);
    expect(stats.luminanceRatio).toBeGreaterThan(0.97);
    expect(stats.luminanceRatio).toBeLessThan(1.03);
    expect(errors).toEqual([]);
  });
}

test("reduced lighting survives the motion size switch and restore", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  await requireRenderer(page, { minFrames: 1 });
  await expect(page.getByLabel("Smooth camera motion")).toBeChecked();
  const before = await settledCapture(page);

  const moved = await page.evaluate(async () => {
    const canvas = document.querySelector("canvas");
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(resolve));
    const full = canvas.width;
    canvas.dispatchEvent(
      new WheelEvent("wheel", { deltaY: 1, cancelable: true }),
    );
    await frame();
    await frame();
    const moving = canvas.width;
    while (canvas.width !== full) await frame();
    return { full, moving };
  });
  expect(moved.moving).toBeLessThan(moved.full);

  const restored = await settledCapture(page);
  const stats = await compare(page, restored, before);
  expect(stats.luminanceRatio).toBeGreaterThan(0.9);
  expect(stats.luminanceRatio).toBeLessThan(1.1);
  expect(errors).toEqual([]);
});

test("the stats list each buffer and the lighting size", async ({ page }) => {
  await page.goto("/");
  await requireRenderer(page, { minFrames: 1 });
  const stats = page.getByRole("region", { name: "Stats" });
  await expect(stats.getByTestId("stat-lighting")).toBeVisible();
  await stats.getByText("render targets").click();
  const list = stats.getByTestId("stat-buffers");
  await expect(list).toContainText("depth ×2");
  await expect(list).toContainText("upsampled");
  await expect(list).toContainText("lighting-depth ×2");
  await lightingResolution(page, 1);
  await expect(stats.getByTestId("stat-lighting")).toHaveCount(0);
  await expect(list).not.toContainText("upsampled");
  await expect(list).not.toContainText("lighting-depth");
});
