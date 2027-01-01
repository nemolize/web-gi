import { expect, type Locator, test } from "@playwright/test";

import { requireRenderer, waitForRendererStartup } from "./renderer-startup";
import { isPreviewTarget } from "./target";

const waitForAccumulatedFrames = async (
  accumulated: Locator,
  frames: number,
): Promise<void> => {
  await expect
    .poll(async () => Number((await accumulated.textContent()) ?? "0"), {
      timeout: 20_000,
    })
    .toBeGreaterThanOrEqual(frames);
};

test("renders the control panel and starts (or reports) the WebGPU renderer", async ({
  page,
}) => {
  await page.goto("/");

  await expect(page).toHaveTitle("web-gi — Real-time GI on WebGPU");
  await expect(page.getByRole("heading", { name: "web-gi" })).toBeVisible();
  await expect(page.getByLabel("Render output")).toBeVisible();

  await waitForRendererStartup(page);
});

test("gives the panel buttons a hover colour and a 44px target", async ({
  page,
}) => {
  await page.goto("/?scene=generatedTerrain");

  for (const name of ["Random", "Reset view", "Copy reproduction URL"]) {
    const button = page.getByRole("button", { name, exact: true });
    const background = () =>
      button.evaluate((element) => getComputedStyle(element).backgroundColor);
    await button.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    const resting = await background();

    await button.hover();

    await expect.poll(background).not.toBe(resting);
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
});

test("exposes the ReSTIR stages as independent toggles", async ({ page }) => {
  await page.goto("/");

  const spatialReuse = page
    .getByRole("region", { name: "Indirect light (ReSTIR GI)" })
    .getByLabel("Spatial reuse", { exact: true });

  await expect(page.getByRole("radio", { name: "ReSTIR" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(spatialReuse).toBeEnabled();

  // Denoised path tracing bypasses resampling but keeps the shared filter.
  await page.getByRole("radio", { name: "Denoised PT" }).click();
  await expect(spatialReuse).toBeDisabled();
  await expect(
    page.getByLabel("À-trous filter", { exact: true }),
  ).toBeEnabled();

  // Reference path tracing bypasses both resampling and filtering.
  await page.getByRole("radio", { name: "Reference PT" }).click();
  await expect(
    page.getByRole("radio", { name: "Reference PT" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(spatialReuse).toBeDisabled();
  await expect(
    page.getByLabel("À-trous filter", { exact: true }),
  ).toBeDisabled();

  await page.getByRole("radio", { name: "ReSTIR" }).click();
  await expect(spatialReuse).toBeEnabled();
});

test("loads the heavy benchmark preset from a short query", async ({
  page,
}) => {
  await page.goto("/?preset=heavy&mode=path-traced&measure=auto");

  await expect(
    page.getByRole("radio", { name: "Denoised PT" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.locator("#render-controls").getByLabel("Scene"),
  ).toHaveValue("manyLights");
  await expect(page.getByLabel("RIS candidates", { exact: true })).toHaveValue(
    "32",
  );
  await expect(
    page.getByLabel("Spatial neighbours", { exact: true }),
  ).toHaveValue("8");
  await expect(page.getByLabel("Bounces", { exact: true })).toHaveValue("6");
  await expect(
    page.getByLabel("Resolution scale", { exact: true }),
  ).toHaveValue("0.75");
});

test("starts an automatic comparison from the reference renderer", async ({
  page,
}) => {
  await page.goto("/?preset=heavy&compare=path-traced");

  await expect(
    page.getByRole("radio", { name: "Reference PT" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.locator("#render-controls").getByLabel("Scene"),
  ).toHaveValue("manyLights");
  await expect(page.getByLabel("Bounces", { exact: true })).toHaveValue("6");
});

test("restores the Generated terrain controls from a direct link", async ({
  page,
}) => {
  await page.goto(
    "/?scene=generatedTerrain&terrainSeed=42&terrainCells=96&terrainRiverWidth=1.250000000001",
  );

  const terrain = page.getByRole("region", { name: "Terrain generation" });
  await expect(
    page.locator("#render-controls").getByLabel("Scene"),
  ).toHaveValue("generatedTerrain");
  await expect(terrain.getByRole("spinbutton", { name: "Seed" })).toHaveValue(
    "42",
  );
  await expect(terrain.getByRole("slider", { name: /Grid cells/ })).toHaveValue(
    "96",
  );
  await expect(
    terrain.getByRole("slider", { name: /River width/ }),
  ).toHaveValue("1.250000000001");
  await expect(
    page
      .locator("#render-controls")
      .getByRole("slider", { name: /Time of day/ }),
  ).toHaveValue("16.5");

  await requireRenderer(page);
  await expect(page.getByTestId("stat-triangles")).toHaveText("14,120", {
    timeout: 20_000,
  });
});

test("preserves a typed exponent while editing the terrain seed", async ({
  page,
}) => {
  await page.goto("/?scene=generatedTerrain");
  const scene = page
    .locator("#render-controls")
    .getByLabel("Scene", { exact: true });
  const seed = page.getByRole("spinbutton", { name: "Seed" });
  await seed.fill("");
  await seed.pressSequentially("1e03");
  await expect(seed).toHaveValue("1e03");

  await scene.selectOption("classic");
  await scene.selectOption("generatedTerrain");
  await expect(seed).toHaveValue("1000");
});

test("loads the paired comparison matrix from one preset", async ({ page }) => {
  await page.goto(
    "/?preset=matrix&compare=restir&mode=path-traced&measure=auto",
  );

  await expect(page).toHaveURL(/\?preset=matrix/);
  await expect(
    page.getByRole("radio", { name: "Reference PT" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("RIS candidates", { exact: true })).toHaveValue(
    "32",
  );
  await expect(
    page.getByLabel("Spatial neighbours", { exact: true }),
  ).toHaveValue("8");
  await expect(page.getByLabel("Bounces", { exact: true })).toHaveValue("6");
});

test("preserves the extended DI candidate budget in comparison controls", async ({
  page,
}) => {
  await page.goto("/?preset=probe&candidates=128");
  await expect(page.getByLabel("RIS candidates", { exact: true })).toHaveValue(
    "128",
  );
  await expect(
    page.getByLabel("RIS candidates", { exact: true }),
  ).toHaveAttribute("max", "128");
  await expect(page.getByLabel("Bounces", { exact: true })).toHaveValue("6");
});

test("preserves the extended spatial budget in comparison controls", async ({
  page,
}) => {
  await page.goto("/?preset=probe&samples=32");
  await expect(
    page.getByLabel("Spatial neighbours", { exact: true }),
  ).toHaveValue("32");
  await expect(
    page.getByLabel("Spatial neighbours", { exact: true }),
  ).toHaveAttribute("max", "32");
  await expect(page.getByLabel("RIS candidates", { exact: true })).toHaveValue(
    "32",
  );
});

test("renders finite output at the extended spatial budget when WebGPU is available", async ({
  page,
}) => {
  const gpuErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") gpuErrors.push(message.text());
  });
  await page.goto("/?preset=heavy");
  const accumulated = page.getByTestId("stat-accumulated");
  await requireRenderer(page);
  await page.getByLabel("Spatial neighbours", { exact: true }).fill("32");
  await expect(
    page.getByLabel("Spatial neighbours", { exact: true }),
  ).toHaveValue("32");
  await waitForAccumulatedFrames(accumulated, 30);
  const output = await page.evaluate(async () => {
    const hooks: unknown = Reflect.get(globalThis, "__gi");
    if (hooks === null || typeof hooks !== "object") return null;
    const capture: unknown = Reflect.get(hooks, "capture");
    if (typeof capture !== "function") return null;
    const image: unknown = await Reflect.apply(capture, hooks, []);
    if (image === null || typeof image !== "object") return null;
    const data: unknown = Reflect.get(image, "data");
    if (!(data instanceof Float32Array)) return null;
    let energy = 0;
    for (let i = 0; i < data.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) {
        const value = data[i + channel];
        if (value === undefined || !Number.isFinite(value)) return null;
        energy += value;
      }
    }
    return energy;
  });
  expect(output).not.toBeNull();
  expect(output).toBeGreaterThan(0);
  expect(gpuErrors).toEqual([]);
});

test("preserves the extended bounce budget in comparison controls", async ({
  page,
}) => {
  await page.goto("/?preset=probe&bounces=12");
  await expect(page.getByLabel("Bounces", { exact: true })).toHaveValue("12");
  await expect(page.getByLabel("Bounces", { exact: true })).toHaveAttribute(
    "max",
    "12",
  );
  await expect(page.getByLabel("RIS candidates", { exact: true })).toHaveValue(
    "32",
  );
});

test("renders finite glass-shape output when WebGPU is available", async ({
  page,
}) => {
  const gpuErrors: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (
      message.type() === "error" &&
      (text.includes("[wgsl]") || text.includes("uncaptured WebGPU error"))
    ) {
      gpuErrors.push(text);
    }
  });
  await page.goto("/");

  const accumulated = page.getByTestId("stat-accumulated");
  await requireRenderer(page, { minFrames: 30 });

  const scene = page.locator("#render-controls").getByLabel("Scene");
  const beforeSceneChange = Number((await accumulated.textContent()) ?? "0");
  await scene.selectOption("glassShapes");
  await expect(scene).toHaveValue("glassShapes");
  await expect
    .poll(async () => Number((await accumulated.textContent()) ?? "0"))
    .toBeLessThan(beforeSceneChange);

  const captureOutput = async () =>
    page.evaluate(async () => {
      const hooks: unknown = Reflect.get(globalThis, "__gi");
      if (hooks === null || typeof hooks !== "object") return null;
      const capture: unknown = Reflect.get(hooks, "capture");
      if (typeof capture !== "function") return null;
      const image: unknown = await Reflect.apply(capture, hooks, []);
      if (image === null || typeof image !== "object") return null;
      const data: unknown = Reflect.get(image, "data");
      if (!(data instanceof Float32Array)) return null;
      let energy = 0;
      let glassEnergy = 0;
      let glassPixels = 0;
      let transmittedPixels = 0;
      let transmittedSpherePixels = 0;
      let transmittedPedestalBoxPixels = 0;
      let transmittedBackdropBoxPixels = 0;
      for (let index = 0; index < data.length; index += 4) {
        const red = data[index];
        const green = data[index + 1];
        const blue = data[index + 2];
        if (
          red === undefined ||
          green === undefined ||
          blue === undefined ||
          !Number.isFinite(red) ||
          !Number.isFinite(green) ||
          !Number.isFinite(blue)
        ) {
          return { finite: false, energy };
        }
        energy += red + green + blue;
        const diagnostic = data[index + 3] ?? 0;
        if (diagnostic > 0.5) {
          glassEnergy += red + green + blue;
          glassPixels++;
        }
        if (diagnostic > 1.5) transmittedPixels++;
        if (diagnostic > 1.5 && diagnostic < 2.5) {
          transmittedSpherePixels++;
        }
        if (diagnostic > 2.5 && diagnostic < 3.5) {
          transmittedPedestalBoxPixels++;
        }
        if (diagnostic > 3.5 && diagnostic < 4.5) {
          transmittedBackdropBoxPixels++;
        }
      }
      return {
        finite: true,
        energy,
        glassEnergy,
        glassPixels,
        transmittedPixels,
        transmittedSpherePixels,
        transmittedPedestalBoxPixels,
        transmittedBackdropBoxPixels,
        pixels: data.length / 4,
      };
    });

  const modes = ["ReSTIR", "Denoised PT", "Reference PT"] as const;
  for (const [index, mode] of modes.entries()) {
    if (index > 0) {
      const before = Number((await accumulated.textContent()) ?? "0");
      const control = page.getByRole("radio", { name: mode });
      await control.click();
      await expect(control).toHaveAttribute("aria-checked", "true");
      await expect
        .poll(async () => Number((await accumulated.textContent()) ?? "0"))
        .toBeLessThan(before);
    }
    await waitForAccumulatedFrames(accumulated, 30);
    const output = await captureOutput();
    expect(output, mode).not.toBeNull();
    expect(output?.finite, mode).toBe(true);
    expect(output?.energy, mode).toBeGreaterThan(0);
    expect(output?.glassPixels, mode).toBeGreaterThan(0);
    expect(output?.glassPixels, mode).toBeLessThan(output?.pixels ?? 0);
    expect(output?.glassEnergy, mode).toBeGreaterThan(0);
    expect(output?.transmittedPixels, mode).toBeGreaterThan(0);
    expect(output?.transmittedSpherePixels, mode).toBeGreaterThan(0);
    expect(output?.transmittedPedestalBoxPixels, mode).toBeGreaterThan(0);
    expect(output?.transmittedBackdropBoxPixels, mode).toBeGreaterThan(0);
  }
  expect(gpuErrors).toEqual([]);
});

test("offers every picker scene and switches between them", async ({
  page,
}) => {
  await page.goto("/");

  const scene = page.locator("#render-controls").getByLabel("Scene");
  await expect(scene).toHaveValue("classic");
  await expect(scene.locator("option")).toHaveCount(26);
  await expect(scene.locator('option[value="sponza"]')).toHaveText("Sponza");
  await expect(scene.locator('option[value="whiteRoom"]')).toHaveText(
    "The White Room",
  );
  await expect(scene.locator('option[value="tokyoStation"]')).toHaveText(
    "Tokyo Station",
  );
  await expect(scene.locator('option[value="shibuya"]')).toHaveText("Shibuya");
  await expect(scene.locator('option[value="shinjuku"]')).toHaveText(
    "Shinjuku",
  );
  await expect(scene.locator('option[value="london"]')).toHaveText("London");
  await expect(scene.locator('option[value="newYork"]')).toHaveText("New York");
  await expect(scene.locator('option[value="sanFrancisco"]')).toHaveText(
    "San Francisco",
  );
  await expect(scene.locator('option[value="chicago"]')).toHaveText("Chicago");
  await expect(scene.locator('option[value="berlin"]')).toHaveText("Berlin");

  await scene.selectOption({ label: "Sphere field" });
  await expect(scene).toHaveValue("sphereField");

  await scene.selectOption({ label: "White furnace" });
  await expect(scene).toHaveValue("whiteFurnace");

  await scene.selectOption({ label: "Cornell torus knot" });
  await expect(scene).toHaveValue("cornellKnot");
  await expect(page.getByTestId("scene-credit")).toHaveCount(0);

  await scene.selectOption({ label: "Menger sponge" });
  await expect(scene).toHaveValue("mengerSponge");
  await expect(page.getByTestId("scene-credit")).toHaveCount(0);

  await scene.selectOption({ label: "Sunset dunes" });
  await expect(scene).toHaveValue("sunsetDunes");
  await expect(
    page
      .locator("#render-controls")
      .getByRole("slider", { name: "Time of day" }),
  ).toHaveValue("18.25");

  await scene.selectOption({ label: "Rooftop city" });
  await expect(scene).toHaveValue("rooftopCity");
  await expect(
    page
      .locator("#render-controls")
      .getByRole("slider", { name: "Time of day" }),
  ).toHaveValue("14.5");

  await scene.selectOption({ label: "Festival shrine" });
  await expect(scene).toHaveValue("festivalShrine");
  await expect(
    page
      .locator("#render-controls")
      .getByRole("slider", { name: "Time of day" }),
  ).toHaveValue("18.5");

  await scene.selectOption({ label: "Generated terrain" });
  await expect(scene).toHaveValue("generatedTerrain");
  await expect(
    page
      .locator("#render-controls")
      .getByRole("slider", { name: "Time of day" }),
  ).toHaveValue("16.5");

  await scene.selectOption("glassShapes");
  await expect(scene).toHaveValue("glassShapes");
});

test("keeps desktop sidebar keyboard navigation untrapped", async ({
  page,
}) => {
  await page.goto("/");

  const resetView = page.getByRole("button", { name: "Reset view" });
  await resetView.focus();
  await page.keyboard.press("Escape");
  await expect(resetView).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(resetView).not.toBeFocused();
});

test("serves the SPA shell for a deep route with no file on disk", async ({
  page,
}) => {
  await page.goto("/some/deep/route");

  await expect(page).toHaveTitle("web-gi — Real-time GI on WebGPU");
  await expect(page.getByRole("heading", { name: "web-gi" })).toBeVisible();
});

test("serves the app from hashed production assets", async ({ page }) => {
  test.skip(!isPreviewTarget, "only meaningful against the production build");

  await page.goto("/");

  const scriptSrc =
    (await page.locator('script[type="module"]').getAttribute("src")) ?? "";
  expect(scriptSrc).toMatch(/^\/assets\/index-[\w-]+\.js$/);

  const response = await page.request.get(scriptSrc);
  expect(response.status()).toBe(200);
});

test.describe("mobile controls", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("closes an open hint with Escape before the panel", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Controls" }).click();
    const panel = page.getByRole("dialog", { name: "Rendering controls" });
    await panel.getByRole("button", { name: "About Glare" }).press("Enter");
    await expect(page.locator(":popover-open")).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(page.locator(":popover-open")).toHaveCount(0);
    await expect(panel).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("keeps the render full-screen until the controls are requested", async ({
    page,
  }) => {
    await page.goto("/");

    const canvas = page.getByLabel("Render output");
    const controlsButton = page.getByRole("button", { name: "Controls" });
    const panelElement = page.locator("#render-controls");
    const panel = page.getByRole("dialog", { name: "Rendering controls" });

    await expect(canvas).toBeVisible();
    await expect(controlsButton).toBeVisible();
    await expect(panelElement).not.toBeVisible();

    await expect
      .poll(async () => {
        const box = await canvas.boundingBox();
        return box === null ? null : { width: box.width, height: box.height };
      })
      .toEqual({ width: 390, height: 844 });

    await controlsButton.click();
    await expect(panel).toBeVisible();
    await expect(page.getByRole("heading", { name: "web-gi" })).toBeVisible();
    const closeButton = panel.getByRole("button", { name: "Close controls" });
    await expect(closeButton).toBeFocused();

    const panelBox = await panel.boundingBox();
    expect(panelBox).toEqual({ x: 144, y: 0, width: 246, height: 844 });

    await page.keyboard.press("Shift+Tab");
    await expect(
      panel.getByRole("link", { name: "GPU diagnostics" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(closeButton).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panelElement).not.toBeVisible();
    await expect(controlsButton).toBeFocused();
  });

  test("shows every mode button on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    await page.getByRole("button", { name: "Controls" }).click();

    const modes = page
      .locator("#render-controls")
      .getByRole("radiogroup", { name: "Mode" });
    await expect
      .poll(() =>
        modes.evaluate((group) => group.scrollWidth - group.clientWidth),
      )
      .toBe(0);
  });

  test("keeps on-demand controls on landscape phones", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto("/");

    const canvas = page.getByLabel("Render output");
    const controlsButton = page.getByRole("button", { name: "Controls" });

    await expect(controlsButton).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "Rendering controls" }),
    ).not.toBeVisible();
    await expect
      .poll(async () => {
        const box = await canvas.boundingBox();
        return box === null ? null : { width: box.width, height: box.height };
      })
      .toEqual({ width: 844, height: 390 });
  });

  test("preserves visible focus across the desktop breakpoint", async ({
    page,
  }) => {
    await page.goto("/");

    const controlsButton = page.getByRole("button", { name: "Controls" });
    await controlsButton.click();
    await expect(
      page
        .getByRole("dialog", { name: "Rendering controls" })
        .getByRole("button", { name: "Close controls" }),
    ).toBeFocused();

    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(
      page
        .getByRole("region", { name: "Renderer" })
        .getByRole("button", { name: "Renderer", exact: true }),
    ).toBeFocused();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(controlsButton).toBeFocused();
    await expect(page.locator("#render-controls")).not.toBeVisible();

    await controlsButton.click();
    const resolutionScale = page.getByLabel("Resolution scale", {
      exact: true,
    });
    await resolutionScale.focus();
    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(resolutionScale).toBeFocused();
  });
});
