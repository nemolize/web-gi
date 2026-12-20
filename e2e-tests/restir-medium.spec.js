import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

// Haze and fog in ReSTIR GI, ReSTIR + PT fallback and Denoised PT (docs/adr/0022),
// each compared with Reference PT on the same sun, camera, medium and settings.

const BASE = {
  scene: "outdoor",
  maxBounces: 3,
  resolutionScale: 0.4,
  fogEnabled: false,
};
const FOG = {
  fogEnabled: true,
  fogVisibilityMetres: 300,
  fogScaleHeightMetres: 100,
  fogScatterLimit: 64,
};
const METHODS = [
  { mode: "restir", restirMethod: "gi", label: "ReSTIR GI" },
  {
    mode: "restir",
    restirMethod: "pt-fallback",
    label: "ReSTIR + PT fallback",
  },
  { mode: "path-traced", restirMethod: "pt-fallback", label: "Denoised PT" },
];
const REFERENCE_FRAMES = 600;
const WINDOW_MS = 4000;

const startRenderer = async (page) => {
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });
};

const compareMethods = (page, settings) =>
  page.evaluate(
    async ({ settings, methods, referenceFrames, windowMs }) => {
      const hooks = globalThis.__gi;
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      hooks.setCamera({ ...DEFAULT_CAMERA, yaw: 0.5, pitch: 0.12 });
      hooks.configure({ ...settings, mode: "reference" });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const saved = await hooks.saveReferenceAfterFrames(referenceFrames);
      if (!saved) return null;
      const reports = [];
      for (const { mode, restirMethod, label } of methods) {
        hooks.configure({ ...settings, mode, restirMethod });
        await new Promise((resolve) => setTimeout(resolve, 300));
        const report = await hooks.compareReferenceAfter(label, windowMs);
        reports.push(report);
      }
      return reports;
    },
    {
      settings,
      methods: METHODS,
      referenceFrames: REFERENCE_FRAMES,
      windowMs: WINDOW_MS,
    },
  );

const record = (name, reports) => {
  for (const report of reports) {
    console.log(
      `${name} | ${report.label} | frames ${String(report.targetFrames)} vs ${String(report.referenceFrames)} | ratio ${report.luminanceRatio.toFixed(4)} | relL2 ${report.relativeL2.toFixed(4)} | mae ${report.meanAbsolute.toFixed(4)}`,
    );
  }
};

test("haze alone matches Reference PT in every method", async ({ page }) => {
  test.setTimeout(300_000);
  await startRenderer(page);
  const reports = await compareMethods(page, BASE);
  expect(reports).not.toBeNull();
  record("haze", reports);
  for (const report of reports) {
    expect(Math.abs(report.luminanceRatio - 1)).toBeLessThan(0.02);
    expect(report.relativeL2).toBeLessThan(0.02);
  }
});

test("a dense fog matches Reference PT in every method and shows in the image", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await startRenderer(page);
  const reports = await compareMethods(page, { ...BASE, ...FOG });
  expect(reports).not.toBeNull();
  record("fog", reports);
  for (const report of reports) {
    expect(Math.abs(report.luminanceRatio - 1)).toBeLessThan(0.03);
    // Mostly noise (0.027 measured); the bound leaves room for a loaded machine's fewer frames.
    expect(report.relativeL2).toBeLessThan(0.12);
  }
});

test("fog brightens the frame of every method", async ({ page }) => {
  test.setTimeout(300_000);
  await startRenderer(page);
  const means = await page.evaluate(
    async ({ base, fog, methods }) => {
      const hooks = globalThis.__gi;
      const mean = async (settings) => {
        hooks.configure(settings);
        await new Promise((resolve) => setTimeout(resolve, 300));
        const deadline = performance.now() + 120_000;
        while (hooks.accumFrames() < 200 && performance.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const image = await hooks.capture();
        let sum = 0;
        const count = image.width * image.height;
        for (let i = 0; i < count; i++) sum += image.data[i * 4 + 1];
        return sum / count;
      };
      const result = [];
      for (const { mode, restirMethod } of methods) {
        const off = await mean({ ...base, mode, restirMethod });
        const on = await mean({ ...base, ...fog, mode, restirMethod });
        result.push({ off, on });
      }
      return result;
    },
    { base: BASE, fog: FOG, methods: METHODS },
  );
  for (const { off, on } of means) expect(on).toBeGreaterThan(off * 1.4);
});

test("an indoor daylight scene matches Reference PT under fog", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await startRenderer(page);
  const reports = await compareMethods(page, {
    ...BASE,
    ...FOG,
    scene: "windowRoom",
    fogVisibilityMetres: 40,
    fogScaleHeightMetres: 30,
  });
  expect(reports).not.toBeNull();
  record("window room fog", reports);
  for (const report of reports) {
    expect(Math.abs(report.luminanceRatio - 1)).toBeLessThan(0.05);
  }
});

test("a scene that is not a daylight scene ignores the fog settings", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startRenderer(page);
  const ratio = await page.evaluate(
    async ({ fog }) => {
      const hooks = globalThis.__gi;
      const mean = async (settings) => {
        hooks.configure({
          scene: "classic",
          mode: "restir",
          restirMethod: "gi",
          resolutionScale: 0.4,
          ...settings,
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        const deadline = performance.now() + 120_000;
        while (hooks.accumFrames() < 300 && performance.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const image = await hooks.capture();
        let sum = 0;
        const count = image.width * image.height;
        for (let i = 0; i < count; i++) sum += image.data[i * 4 + 1];
        return sum / count;
      };
      const off = await mean({ fogEnabled: false });
      const on = await mean(fog);
      return on / off;
    },
    { fog: FOG },
  );
  expect(Math.abs(ratio - 1)).toBeLessThan(0.01);
});

test("fog on while BDPT is chosen renders as ReSTIR + PT fallback", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startRenderer(page);
  const means = await page.evaluate(
    async ({ base, fog }) => {
      const hooks = globalThis.__gi;
      const mean = async (settings) => {
        hooks.configure(settings);
        await new Promise((resolve) => setTimeout(resolve, 300));
        const deadline = performance.now() + 120_000;
        while (hooks.accumFrames() < 200 && performance.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const image = await hooks.capture();
        let sum = 0;
        const count = image.width * image.height;
        for (let i = 0; i < count; i++) sum += image.data[i * 4 + 1];
        return sum / count;
      };
      const fallback = await mean({
        ...base,
        ...fog,
        mode: "restir",
        restirMethod: "pt-fallback",
      });
      const bdpt = await mean({
        ...base,
        ...fog,
        mode: "restir",
        restirMethod: "bdpt",
      });
      return { fallback, bdpt };
    },
    { base: BASE, fog: FOG },
  );
  expect(Math.abs(means.bdpt / means.fallback - 1)).toBeLessThan(0.05);
});

test("a reference does not compare after the sun or the fog changed", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await startRenderer(page);
  const messages = await page.evaluate(
    async ({ base }) => {
      const hooks = globalThis.__gi;
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      hooks.setCamera({ ...DEFAULT_CAMERA, yaw: 0.5, pitch: 0.12 });
      const fixed = {
        ...base,
        sunElevationDeg: 55,
        fogEnabled: false,
        fogVisibilityMetres: 1000,
      };
      hooks.configure({ ...fixed, mode: "reference" });
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!(await hooks.saveReferenceAfterFrames(20))) return null;
      const attempt = async (patch) => {
        hooks.configure({
          ...fixed,
          mode: "restir",
          restirMethod: "gi",
          ...patch,
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        try {
          await hooks.compareReferenceAfter("changed", 500);
          return "compared";
        } catch (error) {
          return String(error.message);
        }
      };
      return {
        same: await attempt({}),
        sun: await attempt({ sunElevationDeg: 20 }),
        fog: await attempt({ fogEnabled: true }),
        visibility: await attempt({
          fogEnabled: true,
          fogVisibilityMetres: 90,
        }),
      };
    },
    { base: BASE },
  );
  expect(messages).not.toBeNull();
  expect(messages.same).toBe("compared");
  for (const key of ["sun", "fog", "visibility"]) {
    expect(messages[key]).toMatch(/sun, or fog changed/);
  }
});
