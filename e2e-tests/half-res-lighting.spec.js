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

for (const mode of ["ReSTIR", "Denoised PT"]) {
  test(`${mode} with half-resolution lighting matches the full-resolution image`, async ({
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
    const full = await settledCapture(page);

    await page.getByLabel("Half-resolution lighting").check();
    const half = await settledCapture(page);

    expect([half.width, half.height]).toEqual([full.width, full.height]);
    const stats = await compare(page, half, full);
    expect(stats.meanAbsolute).toBeLessThan(MAX_MEAN_ABSOLUTE);
    expect(stats.luminanceRatio).toBeGreaterThan(0.97);
    expect(stats.luminanceRatio).toBeLessThan(1.03);
    expect(errors).toEqual([]);
  });
}

test("half-resolution lighting survives the motion size switch and restore", async ({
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
  await page.getByLabel("Half-resolution lighting").check();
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
