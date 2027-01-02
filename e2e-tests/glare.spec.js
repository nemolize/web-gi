import { expect, test } from "@playwright/test";

import { decode } from "./png";
import { requireRenderer } from "./renderer-startup";

const FOV_Y_DEG = 29;
const SUN_RADIUS_DEG = 0.265;
const MOON_RADIUS_DEG = 0.259;
const SUN_VIEW = {
  target: { x: 0.5, y: 2, z: 0.5 },
  pitch: (-25 * Math.PI) / 180,
};

const prepare = async (page) => {
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });
};

const stage = (page, { scene, camera, settings }) =>
  page.evaluate(
    async ({ scene, camera, settings }) => {
      const { buildScene } = await import("/src/gi/scene.ts");
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const hooks = globalThis.__gi;
      hooks.setCamera({ ...DEFAULT_CAMERA, ...camera });
      hooks.configure({ autoExposure: true, ...settings });
      hooks.useScene(buildScene(scene));
    },
    { scene, camera, settings },
  );

const configure = (page, settings) =>
  page.evaluate((patch) => globalThis.__gi.configure(patch), settings);

const decodeSrgb = (code) => {
  const c = code / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminanceAt = ({ width, data }, x, y) => {
  const i = (y * width + x) * 4;
  return (
    0.2126 * decodeSrgb(data[i]) +
    0.7152 * decodeSrgb(data[i + 1]) +
    0.0722 * decodeSrgb(data[i + 2])
  );
};

const shoot = async (page) =>
  decode(
    page,
    await page.getByLabel("Render output").screenshot({
      style:
        '[aria-label="Navigation mode"], [aria-label="Pinch and scroll action"] { visibility: hidden }',
    }),
  );

const ringMean = (image, cx, cy, inner, outer) => {
  let sum = 0;
  let count = 0;
  const reach = Math.ceil(outer);
  for (
    let y = Math.max(0, cy - reach);
    y <= Math.min(image.height - 1, cy + reach);
    y++
  ) {
    for (
      let x = Math.max(0, cx - reach);
      x <= Math.min(image.width - 1, cx + reach);
      x++
    ) {
      const distance = Math.hypot(x - cx, y - cy);
      if (distance < inner || distance > outer) continue;
      sum += luminanceAt(image, x, y);
      count++;
    }
  }
  return sum / count;
};

const settle = (page) => page.waitForTimeout(6_000);

test.describe("glare and lens flare", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000);
    await prepare(page);
  });

  test("a true-size sun stands out through its halo, not its size", async ({
    page,
  }) => {
    await stage(page, {
      scene: "outdoor",
      camera: SUN_VIEW,
      settings: {
        sunAzimuthDeg: 180,
        sunElevationDeg: 25,
        glare: false,
        lensFlare: false,
      },
    });
    await settle(page);
    const plain = await shoot(page);
    await configure(page, { glare: true });
    await settle(page);
    const lit = await shoot(page);

    const cx = Math.floor(plain.width / 2);
    const cy = Math.floor(plain.height / 2);
    const r =
      (Math.tan((SUN_RADIUS_DEG * Math.PI) / 180) /
        Math.tan((FOV_Y_DEG * Math.PI) / 360)) *
      (plain.height / 2);
    const controlX = Math.floor(plain.width * 0.85);
    // The sky itself brightens towards the sun, so the ring is compared with and
    // without glare.
    const lift = (x) =>
      ringMean(lit, x, cy, 2 * r, 4 * r) / ringMean(plain, x, cy, 2 * r, 4 * r);
    expect(lift(cx)).toBeGreaterThanOrEqual(1.2);
    expect(lift(controlX)).toBeLessThan(1.05);
  });

  test("the halo stays on the sun while the camera moves and the render is reduced", async ({
    page,
  }) => {
    const sway = (glare) =>
      page.evaluate(
        async ({ view, glare }) => {
          const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
          const hooks = globalThis.__gi;
          hooks.configure({ glare, lensFlare: false });
          let flip = 0;
          globalThis.__swayTimer = setInterval(() => {
            flip = 1 - flip;
            hooks.setCamera({
              ...DEFAULT_CAMERA,
              ...view,
              yaw: 0.02 * flip,
            });
          }, 30);
        },
        { view: SUN_VIEW, glare },
      );
    const stopSway = () =>
      page.evaluate(() => clearInterval(globalThis.__swayTimer));
    await stage(page, {
      scene: "outdoor",
      camera: SUN_VIEW,
      settings: { sunAzimuthDeg: 180, sunElevationDeg: 25, lensFlare: false },
    });
    const liftWhileMoving = async (glare) => {
      await sway(glare);
      await page.waitForTimeout(1_500);
      const image = await shoot(page);
      await stopSway();
      let best = 0;
      let bx = 0;
      let by = 0;
      for (let y = 0; y < image.height; y += 2) {
        for (let x = 0; x < image.width; x += 2) {
          const value = luminanceAt(image, x, y);
          if (value > best) {
            best = value;
            bx = x;
            by = y;
          }
        }
      }
      const r =
        (Math.tan((SUN_RADIUS_DEG * Math.PI) / 180) /
          Math.tan((FOV_Y_DEG * Math.PI) / 360)) *
        (image.height / 2);
      return (
        ringMean(image, bx, by, 2 * r, 4 * r) /
        ringMean(image, bx, by, 14 * r, 18 * r)
      );
    };
    const off = await liftWhileMoving(false);
    const on = await liftWhileMoving(true);
    expect(on / off).toBeGreaterThanOrEqual(1.1);
  });

  test("the flare draws a ghost chain along the line through the centre and fades out with the sun", async ({
    page,
  }) => {
    const sun = {
      sunAzimuthDeg: 180,
      sunElevationDeg: 25,
      glare: false,
    };
    const view = { ...SUN_VIEW, yaw: 0.12 };
    await stage(page, {
      scene: "outdoor",
      camera: view,
      settings: { ...sun, lensFlare: false },
    });
    await settle(page);
    const without = await shoot(page);
    await configure(page, { lensFlare: true });
    await settle(page);
    const withFlare = await shoot(page);

    // Block means, so a firefly in an unconverged frame cannot pass for flare.
    const largestGain = (a, b) => {
      const block = 16;
      let largest = 0;
      for (let by = 0; by + block <= a.height; by += block) {
        for (let bx = 0; bx + block <= a.width; bx += block) {
          let gain = 0;
          for (let y = by; y < by + block; y++) {
            for (let x = bx; x < bx + block; x++) {
              gain += luminanceAt(b, x, y) - luminanceAt(a, x, y);
            }
          }
          largest = Math.max(largest, gain / (block * block));
        }
      }
      return largest;
    };
    expect(largestGain(without, withFlare)).toBeGreaterThan(0.15);

    await stage(page, {
      scene: "outdoor",
      camera: { ...view, yaw: Math.PI },
      settings: { ...sun, lensFlare: true },
    });
    await settle(page);
    const away = await shoot(page);
    await configure(page, { lensFlare: false });
    await settle(page);
    const awayWithout = await shoot(page);
    expect(largestGain(awayWithout, away)).toBeLessThan(0.08);
  });

  test("the scratches add streaks across themselves, and nothing between them", async ({
    page,
  }) => {
    await stage(page, {
      scene: "outdoor",
      camera: SUN_VIEW,
      settings: {
        sunAzimuthDeg: 180,
        sunElevationDeg: 25,
        glare: false,
        autoExposure: false,
        exposure: 0.5,
        lensFlare: true,
      },
    });
    await settle(page);
    const clean = await shoot(page);
    await configure(page, { lensFlareImperfections: true });
    await settle(page);
    const scratched = await shoot(page);

    // The strongest gain across a short arc, so a one-pixel streak is not missed.
    const gainAt = (degrees) => {
      const radius = clean.height * 0.15;
      let largest = 0;
      for (let step = -8; step <= 8; step++) {
        const angle = ((degrees + step * 0.1) * Math.PI) / 180;
        const x = Math.round(clean.width / 2 + radius * Math.cos(angle));
        const y = Math.round(clean.height / 2 + radius * Math.sin(angle));
        largest = Math.max(
          largest,
          luminanceAt(scratched, x, y) - luminanceAt(clean, x, y),
        );
      }
      return largest;
    };
    // Screen degrees, clockwise from right: the streak of each scratch, then gaps.
    for (const streak of [17, 28, 103]) {
      expect(gainAt(streak)).toBeGreaterThan(0.008);
    }
    for (const gap of [45, 75, 135]) {
      expect(gainAt(gap)).toBeLessThan(0.002);
    }
  });

  test("the effects reach only the display: the captured linear image keeps its noise floor", async ({
    page,
  }) => {
    await stage(page, {
      scene: "outdoor",
      camera: SUN_VIEW,
      settings: {
        sunAzimuthDeg: 180,
        sunElevationDeg: 25,
        glare: false,
        lensFlare: false,
      },
    });
    await expect
      .poll(() => page.evaluate(() => globalThis.__gi.accumFrames()))
      .toBeGreaterThan(60);
    const capture = () =>
      page.evaluate(async () => {
        const image = await globalThis.__gi.capture();
        return {
          frames: globalThis.__gi.accumFrames(),
          data: image === null ? null : Array.from(image.data),
        };
      });
    const distance = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) {
        sum += Math.abs(a[i] - b[i]) / (1 + Math.abs(a[i]));
      }
      return sum / a.length;
    };
    const first = await capture();
    const second = await capture();
    await configure(page, { glare: true, lensFlare: true });
    const lit = await capture();
    expect(lit.frames).toBeGreaterThanOrEqual(first.frames);
    const floor = distance(first.data, second.data);
    expect(distance(first.data, lit.data)).toBeLessThanOrEqual(
      Math.max(floor * 2, 1e-4),
    );
  });

  test("glare moves a closed room's light around without adding or losing any", async ({
    page,
  }) => {
    await stage(page, {
      scene: "classic",
      camera: {},
      settings: { glare: false, lensFlare: false },
    });
    await settle(page);
    const plain = await shoot(page);
    await configure(page, { glare: true });
    await settle(page);
    const lit = await shoot(page);
    const mean = (image) => {
      let sum = 0;
      for (let y = 0; y < image.height; y++)
        for (let x = 0; x < image.width; x++) sum += luminanceAt(image, x, y);
      return sum / (image.width * image.height);
    };
    expect(mean(lit) / mean(plain)).toBeGreaterThan(0.97);
    expect(mean(lit) / mean(plain)).toBeLessThan(1.03);
  });

  test("the night moon reads at its true size", async ({ page }) => {
    await stage(page, {
      scene: "outdoor",
      camera: {},
      settings: { glare: true, lensFlare: false },
    });
    await page.evaluate(async () => {
      const { DEFAULT_SETTINGS, sunTimePatch } =
        await import("/src/gi/settings.ts");
      const { moonDisc } = await import("/src/gi/moon-disc.ts");
      const { buildScene } = await import("/src/gi/scene.ts");
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const settings = {
        ...DEFAULT_SETTINGS,
        ...sunTimePatch(DEFAULT_SETTINGS, {
          sunDayOfYear: 260,
          sunHour: 22,
        }),
        moonAgeDays: 15,
        autoExposure: true,
        lensFlare: false,
      };
      globalThis.__gi.configure(settings);
      const moon = moonDisc(
        buildScene("outdoor").sun.irradiance,
        settings,
      ).direction;
      globalThis.__gi.setCamera({
        ...DEFAULT_CAMERA,
        target: { x: 0, y: 5, z: 0 },
        radius: 1,
        yaw: Math.atan2(-moon.x, -moon.z),
        pitch: -Math.asin(moon.y),
        fovY: (10 * Math.PI) / 180,
      });
    });
    await settle(page);
    const image = await shoot(page);
    const cx = Math.floor(image.width / 2);
    const cy = Math.floor(image.height / 2);
    const radius =
      (Math.tan((MOON_RADIUS_DEG * Math.PI) / 180) /
        Math.tan((10 * Math.PI) / 360)) *
      (image.height / 2);
    const disc = ringMean(image, cx, cy, 0, radius / 2);
    const outside = ringMean(image, cx, cy, 1.4 * radius, 1.6 * radius);
    expect(outside).toBeLessThan(disc / 3);
  });

  test("toggling either effect keeps the accumulation going", async ({
    page,
  }) => {
    await stage(page, {
      scene: "outdoor",
      camera: SUN_VIEW,
      settings: { sunAzimuthDeg: 180, sunElevationDeg: 25 },
    });
    await expect
      .poll(() => page.evaluate(() => globalThis.__gi.accumFrames()))
      .toBeGreaterThan(10);
    const before = await page.evaluate(() => globalThis.__gi.accumFrames());
    await configure(page, { glare: false });
    await configure(page, { lensFlare: false });
    await configure(page, { glare: true, lensFlare: true });
    const after = await page.evaluate(() => globalThis.__gi.accumFrames());
    expect(after).toBeGreaterThanOrEqual(before);
  });
});
