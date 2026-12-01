import { expect, test } from "@playwright/test";

const prepare = async (page) => {
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  const accumulated = page.getByTestId("stat-accumulated");
  const notice = page.getByRole("alert");
  await expect
    .poll(
      async () => {
        const message = await notice.allTextContents();
        if (message.some((text) => text.includes("WebGPU is not available")))
          return "unsupported";
        return Number((await accumulated.textContent()) ?? "0") > 0
          ? "ready"
          : "pending";
      },
      { timeout: 30_000 },
    )
    .not.toBe("pending");
  test.skip(
    (await notice.allTextContents()).some((text) =>
      text.includes("WebGPU is not available"),
    ),
    "requires a WebGPU adapter",
  );
};

const stage = (page, { hour, sun, camera, autoExposure }) =>
  page.evaluate(
    async ({ hour, sun, camera, autoExposure }) => {
      const { buildScene } = await import("/src/gi/scene.ts");
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const { sunTimePatch } = await import("/src/gi/settings.ts");
      const hooks = globalThis.__gi;
      hooks.setCamera({ ...DEFAULT_CAMERA, ...camera });
      const timed =
        hour === undefined
          ? {}
          : sunTimePatch(
              {
                sunDayOfYear: 172,
                sunHour: hour,
                latitudeDeg: 35.6852,
                longitudeDeg: 139.7528,
              },
              {},
            );
      hooks.configure({ autoExposure, ...timed, ...sun });
      hooks.useScene(buildScene("outdoor"));
    },
    { hour, sun, camera, autoExposure },
  );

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

const decodeSrgb = (code) => {
  const c = code / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const codeLuma = (data, index) =>
  0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];

const groundLuminance = ({ width, height, data }) => {
  let sum = 0;
  let count = 0;
  for (let y = Math.floor((height * 2) / 3); y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      sum +=
        0.2126 * decodeSrgb(data[i]) +
        0.7152 * decodeSrgb(data[i + 1]) +
        0.0722 * decodeSrgb(data[i + 2]);
      count++;
    }
  }
  return sum / count;
};

const shoot = async (page) =>
  decode(page, await page.getByLabel("Render output").screenshot());

const settled = async (page, measure) => {
  let previous = null;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    await page.waitForTimeout(500);
    const image = await shoot(page);
    const value = measure(image);
    if (previous !== null && Math.abs(value - previous) <= 0.01 * previous) {
      return { image, value };
    }
    previous = value;
  }
  throw new Error("the displayed brightness never settled");
};

const measureAt = async (page, hour, autoExposure) => {
  await stage(page, { hour, camera: {}, sun: {}, autoExposure });
  return (await settled(page, groundLuminance)).value;
};

const duskHour = (page) =>
  page.evaluate(async () => {
    const { solarAngles } = await import("/src/gi/sky-model.ts");
    let low = 12;
    let high = 22;
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (solarAngles(172, mid).elevationDeg > 5) low = mid;
      else high = mid;
    }
    return low;
  });

test.describe("automatic exposure", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000);
    await prepare(page);
  });

  test("keeps the ground readable at noon and at dusk", async ({ page }) => {
    const dusk = await duskHour(page);
    const noon = await measureAt(page, 12, true);
    const evening = await measureAt(page, dusk, true);
    const ratio = Math.max(noon / evening, evening / noon);
    expect(ratio).toBeLessThan(2);

    const fixedNoon = await measureAt(page, 12, false);
    const fixedEvening = await measureAt(page, dusk, false);
    expect(
      Math.max(fixedNoon / fixedEvening, fixedEvening / fixedNoon),
    ).toBeGreaterThan(2);
  });

  test("the sun disc falls off towards its edge instead of clipping", async ({
    page,
  }) => {
    await stage(page, {
      hour: undefined,
      sun: {
        sunAzimuthDeg: 180,
        sunElevationDeg: 25,
        glare: false,
        lensFlare: false,
      },
      camera: {
        target: { x: 0.5, y: 2, z: 0.5 },
        pitch: (-25 * Math.PI) / 180,
      },
      autoExposure: true,
    });
    const { image } = await settled(page, ({ width, height, data }) =>
      codeLuma(
        data,
        (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4,
      ),
    );
    const { width, height, data } = image;
    const cx = Math.floor(width / 2);
    const cy = Math.floor(height / 2);
    const radius =
      (Math.tan((0.265 * Math.PI) / 180) / Math.tan((29 * Math.PI) / 360)) *
      (height / 2);
    const at = (r) => codeLuma(data, (cy * width + Math.round(cx + r)) * 4);
    const centre = (cy * width + cx) * 4;
    expect(
      Math.max(data[centre], data[centre + 1], data[centre + 2]),
    ).toBeLessThan(255);
    expect(at(0.9 * radius)).toBeLessThanOrEqual(at(0) * 0.95);
    let previous = Infinity;
    for (let r = 0; r <= radius; r += 1) {
      const value = at(r);
      expect(value).toBeLessThanOrEqual(previous + 1);
      previous = value;
    }
  });
  test("a Cornell box tilted up at its ceiling light keeps its wall colour", async ({
    page,
  }) => {
    await page.evaluate(async () => {
      const { buildScene } = await import("/src/gi/scene.ts");
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const hooks = globalThis.__gi;
      hooks.setCamera({ ...DEFAULT_CAMERA, pitch: (-40 * Math.PI) / 180 });
      hooks.configure({ autoExposure: true });
      hooks.useScene(buildScene("classic"));
    });
    const { image } = await settled(page, groundLuminance);
    let chroma = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      const [r, g, b] = [image.data[i], image.data[i + 1], image.data[i + 2]];
      chroma += Math.max(r, g, b) - Math.min(r, g, b);
    }
    expect(chroma / (image.width * image.height)).toBeGreaterThan(65);
  });
});
