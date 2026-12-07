import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

const prepare = async (page) => {
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });
};

const configure = (page, settings) =>
  page.evaluate((patch) => globalThis.__gi.configure(patch), settings);

const decode = (page, png) =>
  page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const surface = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = surface.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, data: [...data] };
  }, png.toString("base64"));

const shoot = async (page) =>
  decode(
    page,
    await page.getByLabel("Render output").screenshot({
      style: '[aria-label="Navigation mode"] { visibility: hidden }',
    }),
  );

const luma = ({ width, data }, x, y) => {
  const i = (y * width + x) * 4;
  return (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
};

const changedPixels = (a, b, floor = 0.03) => {
  let count = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (Math.abs(luma(a, x, y) - luma(b, x, y)) > floor) count++;
    }
  }
  return count;
};

const settle = (page) => page.waitForTimeout(5_000);

const meanAbsoluteDifference = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.data.length; i++)
    sum += Math.abs(a.data[i] - b.data[i]);
  return sum / a.data.length;
};

test.describe("display anti-aliasing", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000);
    await prepare(page);
  });

  test("FXAA and SMAA 1x change the silhouette pixels and leave the rest", async ({
    page,
  }) => {
    await configure(page, {
      antiAliasing: "off",
      glare: false,
      lensFlare: false,
    });
    await settle(page);
    const off = await shoot(page);
    const area = off.width * off.height;
    for (const antiAliasing of ["fxaa", "smaa"]) {
      await configure(page, { antiAliasing });
      await settle(page);
      const changed = changedPixels(off, await shoot(page));
      expect(changed).toBeGreaterThan(100);
      expect(changed).toBeLessThan(area * 0.1);
    }
  });

  test("switching the filter keeps accumulating", async ({ page }) => {
    await settle(page);
    const before = await page.evaluate(() => globalThis.__gi.accumFrames());
    await configure(page, { antiAliasing: "smaa" });
    await page.waitForTimeout(1_000);
    await configure(page, { antiAliasing: "off" });
    await page.waitForTimeout(1_000);
    const after = await page.evaluate(() => globalThis.__gi.accumFrames());
    expect(after).toBeGreaterThan(before);
  });

  test("the linear capture does not depend on the filter", async ({ page }) => {
    await settle(page);
    const capture = () =>
      page.evaluate(async () => {
        const image = await globalThis.__gi.capture();
        return { width: image.width, data: [...image.data] };
      });
    await configure(page, { antiAliasing: "off" });
    const first = await capture();
    const repeat = await capture();
    await configure(page, { antiAliasing: "smaa" });
    const smaa = await capture();
    const noise = meanAbsoluteDifference(first, repeat);
    expect(meanAbsoluteDifference(first, smaa)).toBeLessThanOrEqual(
      noise * 2 + 1e-3,
    );
  });

  test("the selector is disabled in Reference mode and keeps its choice", async ({
    page,
  }) => {
    const select = page.getByLabel("Anti-aliasing");
    await select.selectOption("smaa");
    await page
      .getByRole("radio", { name: "Reference PT", exact: true })
      .click();
    await expect(select).toBeDisabled();
    await expect(select).toContainText("Progressive sampling");
    await page.getByRole("radio", { name: "ReSTIR", exact: true }).click();
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue("smaa");
  });

  test("the filters run while the render is reduced and restored", async ({
    page,
  }) => {
    const errors = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    for (const antiAliasing of ["fxaa", "smaa"]) {
      await configure(page, { antiAliasing });
      await settle(page);
      const sizes = await page.evaluate(async () => {
        const canvas = document.querySelector("canvas");
        const full = [canvas.width, canvas.height];
        const frame = () =>
          new Promise((resolve) => requestAnimationFrame(resolve));
        const moving = [];
        for (let i = 0; i < 10; i++) {
          canvas.dispatchEvent(
            new WheelEvent("wheel", { deltaY: 1, cancelable: true }),
          );
          await frame();
          moving.push([canvas.width, canvas.height]);
        }
        await new Promise((resolve) => setTimeout(resolve, 600));
        await frame();
        return { full, moving, restored: [canvas.width, canvas.height] };
      });
      expect(sizes.moving).toContainEqual(
        sizes.full.map((extent) => Math.floor(extent / 2)),
      );
      expect(sizes.restored).toEqual(sizes.full);
    }
    expect(errors).toEqual([]);
  });
});
