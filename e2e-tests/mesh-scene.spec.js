import { Buffer } from "node:buffer";

import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";
import { isPreviewTarget } from "./target";

const MODEL_URL = "https://models.example.test/mesh.wgmb";

const TECHNIQUES = [
  { name: "ReSTIR GI", patch: { mode: "restir", restirMethod: "gi" } },
  {
    name: "ReSTIR with the path-tracing fallback",
    patch: { mode: "restir", restirMethod: "pt-fallback" },
  },
  {
    name: "denoised path tracer",
    patch: { mode: "path-traced", restirMethod: "gi" },
  },
  { name: "reference", patch: { mode: "reference", restirMethod: "gi" } },
  { name: "ReSTIR BDPT", patch: { mode: "restir", restirMethod: "bdpt" } },
];

const open = async (page, { needsDevModules = true } = {}) => {
  const gpuErrors = [];
  page.on("console", (message) => {
    if (/GPU ERROR|uncaptured WebGPU error/.test(message.text()))
      gpuErrors.push(message.text());
  });
  await page.goto("/");
  if (needsDevModules) {
    const source = await page.request.get("/src/gi/mesh.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
  }
  await requireRenderer(page, { timeout: 30_000 });
  return gpuErrors;
};

const framesAdvance = async (page) => {
  const read = async () =>
    Number((await page.getByTestId("stat-accumulated").textContent()) ?? "0");
  const before = await read();
  await expect.poll(read, { timeout: 90_000 }).toBeGreaterThan(before);
};

test("renders the Cornell torus knot without fetching a model", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1100, height: 760 });
  const gpuErrors = await open(page, { needsDevModules: false });
  const downloads = [];
  page.on("request", (request) => {
    if (["fetch", "xhr"].includes(request.resourceType()))
      downloads.push(request.url());
  });

  const picker = page.locator("#render-controls").getByLabel("Scene");
  await page
    .getByLabel("Lighting resolution", { exact: true })
    .selectOption("1");
  await page.getByLabel("Resolution scale", { exact: true }).fill("0.5");
  await picker.selectOption("cornellKnot");
  await expect(page.getByTestId("stat-triangles")).toHaveText("3,072", {
    timeout: 30_000,
  });
  await expect
    .poll(() => page.evaluate(() => globalThis.__gi.accumFrames()), {
      timeout: 20_000,
    })
    .toBeGreaterThanOrEqual(16);
  const lighting = await page.evaluate(async () => {
    const image = await globalThis.__gi.capture();
    if (image === null || !image.data.every(Number.isFinite)) return null;
    // Both patches lie on the plinth top, in the contact shadow and near the front edge.
    const patchEnergy = (x, y) => {
      const cx = Math.floor(x * image.width);
      const cy = Math.floor(y * image.height);
      let sum = 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const i = ((cy + dy) * image.width + cx + dx) * 4;
          sum += image.data[i] + image.data[i + 1] + image.data[i + 2];
        }
      }
      return sum;
    };
    return { shadow: patchEnergy(0.55, 0.88), lit: patchEnergy(0.325, 0.91) };
  });
  expect(lighting).not.toBeNull();
  expect(lighting.lit).toBeGreaterThan(lighting.shadow * 1.6);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(downloads).toEqual([]);
  expect(gpuErrors).toEqual([]);
});

test("renders the procedural Menger sponge without fetching a model", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1200, height: 680 });
  const gpuErrors = await open(page, { needsDevModules: false });
  const requests = [];
  page.on("request", (request) => {
    if (
      /^https?:/.test(request.url()) &&
      (isPreviewTarget || ["fetch", "xhr"].includes(request.resourceType()))
    )
      requests.push(request.url());
  });
  const picker = page.locator("#render-controls").getByLabel("Scene");
  await picker.selectOption({ label: "Menger sponge" });
  await expect(picker).toHaveValue("mengerSponge");
  await expect(page.getByTestId("stat-triangles")).toHaveText("36,096");
  await expect(page.getByTestId("stat-bvh-build")).toHaveText(/^\d+ ms$/);
  await expect
    .poll(
      async () =>
        Number(await page.getByTestId("stat-accumulated").textContent()),
      { timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(15);
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const image = await globalThis.__gi.capture();
          if (image === null || !image.data.every(Number.isFinite)) return 0;
          const patchEnergy = (x) => {
            const cx = Math.floor(x * image.width);
            const cy = Math.floor(0.55 * image.height);
            let energy = 0;
            for (let dy = -3; dy <= 3; dy++) {
              for (let dx = -3; dx <= 3; dx++) {
                const i = ((cy + dy) * image.width + cx + dx) * 4;
                energy += image.data[i] + image.data[i + 1] + image.data[i + 2];
              }
            }
            return energy;
          };
          // The clay wall and large recess share this row in the default view.
          return patchEnergy(0.49) / Math.max(patchEnergy(0.59), 0.001);
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(gpuErrors).toEqual([]);
  expect(requests).toEqual([]);
  await picker.selectOption("outdoor");
  await expect(page.getByTestId("stat-triangles")).toHaveCount(0);
});

test("restores the scene picker after a fetched mesh fails to load", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1200, height: 680 });
  const gpuErrors = await open(page, { needsDevModules: false });
  await page.route("**/bistro-*.wgmb", (route) =>
    route.fulfill({
      status: 404,
      body: "",
      headers: {
        "access-control-allow-origin": "*",
      },
    }),
  );

  const picker = page.locator("#render-controls").getByLabel("Scene");
  const triangles = page.getByTestId("stat-triangles");
  await picker.selectOption("mengerSponge");
  await expect(triangles).toHaveText("36,096", { timeout: 30_000 });

  await picker.selectOption("bistro");
  const failure = page.getByRole("alert");
  await expect(failure).toContainText(/bistro-.*\.wgmb answered 404/);
  await expect(failure).toContainText("The previous scene is still shown.");
  await expect(triangles).toHaveText("36,096");
  await framesAdvance(page);
  await expect(picker).toHaveValue("mengerSponge");

  await picker.selectOption("outdoor");
  await expect(triangles).toHaveCount(0);
  await expect(failure).toHaveCount(0);
  await framesAdvance(page);
  await expect(picker).toHaveValue("outdoor");
  expect(gpuErrors).toEqual([]);
});

test("renders Sunset dunes and lets the user move the sun", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1080, height: 560 });
  const gpuErrors = await open(page, { needsDevModules: false });
  const downloads = [];
  page.on("request", (request) => {
    if (["fetch", "xhr"].includes(request.resourceType()))
      downloads.push(request.url());
  });
  const picker = page.locator("#render-controls").getByLabel("Scene");
  await picker.selectOption({ label: "Sunset dunes" });
  await expect(page.getByTestId("stat-triangles")).toHaveText("131,072", {
    timeout: 30_000,
  });
  await expect(page.getByTestId("stat-bvh-build")).toHaveText(/^\d+ ms$/);
  const hour = page
    .locator("#render-controls")
    .getByRole("slider", { name: "Time of day" });
  await expect(hour).toHaveValue("18.25");

  const groundEnergy = () =>
    page.evaluate(async () => {
      const image = await globalThis.__gi.capture();
      if (image === null || !image.data.every(Number.isFinite)) return 0;
      let energy = 0;
      for (let y = Math.floor(image.height * 0.75); y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const i = (y * image.width + x) * 4;
          energy += image.data[i] + image.data[i + 1] + image.data[i + 2];
        }
      }
      return energy / (image.width * image.height);
    });

  await framesAdvance(page);
  const sunset = await groundEnergy();
  expect(sunset).toBeGreaterThan(0);
  await hour.fill("12");
  await expect
    .poll(groundEnergy, { timeout: 30_000 })
    .toBeGreaterThan(sunset * 1.3);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(gpuErrors).toEqual([]);
  expect(downloads).toEqual([]);
});

test.describe("Festival shrine", () => {
  for (const technique of TECHNIQUES) {
    test(`renders the dusk shrine in ${technique.name}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1200, height: 680 });
      const gpuErrors = await open(page, { needsDevModules: false });
      const downloads = [];
      page.on("request", (request) => {
        if (["fetch", "xhr"].includes(request.resourceType()))
          downloads.push(request.url());
      });
      await page.evaluate(
        (patch) => globalThis.__gi.configure(patch),
        technique.patch,
      );
      await page
        .locator("#render-controls")
        .getByLabel("Scene")
        .selectOption("festivalShrine");
      await expect(page.getByTestId("stat-triangles")).toHaveText("136,622", {
        timeout: 30_000,
      });
      await framesAdvance(page);
      const image = await page.evaluate(async () => {
        let image = null;
        const deadline = performance.now() + 60_000;
        while (image === null && performance.now() < deadline) {
          image = await globalThis.__gi.capture();
          if (image === null) await new Promise((r) => setTimeout(r, 100));
        }
        if (image === null || !image.data.every(Number.isFinite)) return null;
        let lit = 0;
        let warm = 0;
        for (let i = 0; i < image.data.length; i += 4) {
          const [r, g, b] = [
            image.data[i],
            image.data[i + 1],
            image.data[i + 2],
          ];
          if (Math.max(r, g, b) > 0) lit++;
          if (r > 0.25 && r > g && g > b) warm++;
        }
        return { lit, warm, pixels: image.data.length / 4 };
      });
      expect(image?.lit).toBeGreaterThan(image.pixels / 2);
      expect(image.warm).toBeGreaterThan(300);
      await expect(page.getByRole("alert")).toHaveCount(0);
      expect(gpuErrors).toEqual([]);
      expect(downloads).toEqual([]);
    });
  }
});

test.describe("Rooftop city", () => {
  for (const technique of TECHNIQUES) {
    test(`renders white towers with colour accents in ${technique.name}`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1200, height: 680 });
      const gpuErrors = await open(page, { needsDevModules: false });
      const downloads = [];
      page.on("request", (request) => {
        if (["fetch", "xhr"].includes(request.resourceType()))
          downloads.push(request.url());
      });
      await page.evaluate(
        (patch) => globalThis.__gi.configure(patch),
        technique.patch,
      );
      await page
        .locator("#render-controls")
        .getByLabel("Scene")
        .selectOption("rooftopCity");
      await expect(page.getByTestId("stat-triangles")).toHaveText("24,810", {
        timeout: 30_000,
      });
      await framesAdvance(page);
      const image = await page.evaluate(async () => {
        let image = null;
        const deadline = performance.now() + 60_000;
        while (image === null && performance.now() < deadline) {
          image = await globalThis.__gi.capture();
          if (image === null) await new Promise((r) => setTimeout(r, 100));
        }
        if (image === null || !image.data.every(Number.isFinite)) return null;
        let lit = 0;
        let colourful = 0;
        for (let i = 0; i < image.data.length; i += 4) {
          const [r, g, b] = [
            image.data[i],
            image.data[i + 1],
            image.data[i + 2],
          ];
          const max = Math.max(r, g, b);
          if (max > 0) lit++;
          const belowHorizon = i / 4 >= image.width * image.height * 0.55;
          if (
            belowHorizon &&
            max > 0.1 &&
            (max - Math.min(r, g, b)) / max > 0.5
          )
            colourful++;
        }
        return { lit, colourful, pixels: image.data.length / 4 };
      });
      expect(image?.lit).toBeGreaterThan(image.pixels / 2);
      expect(image.colourful).toBeGreaterThan(image.pixels / 200);
      await expect(page.getByRole("alert")).toHaveCount(0);
      expect(gpuErrors).toEqual([]);
      expect(downloads).toEqual([]);
    });
  }
});

const serveModel = async (page, status = 200, body = "bytes") => {
  const bytes = await page.evaluate(async () => {
    const { makeSceneMesh } = await import("/src/gi/mesh.ts");
    const { icosphere } = await import("/src/gi/mesh-shapes.ts");
    const { encodeMesh } = await import("/src/gi/mesh-file.ts");
    const material = {
      albedo: { x: 0.6, y: 0.5, z: 0.4 },
      emission: { x: 0, y: 0, z: 0 },
    };
    const ball = icosphere({ x: 0.5, y: 0.3, z: 0.5 }, 0.25, 3, material, true);
    const ground = [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1];
    const positions = new Float32Array([...ball.positions, ...ground]);
    const normals = new Float32Array([
      ...ball.normals,
      ...[0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    ]);
    const file = encodeMesh(
      makeSceneMesh({
        positions,
        normals,
        materialIds: new Uint32Array(positions.length / 9),
        materials: [material],
      }),
    );
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", file));
    return {
      data: Array.from(new Uint8Array(file)),
      sha256: Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(
        "",
      ),
    };
  });
  await page.route(MODEL_URL, (route) =>
    status === 200
      ? route.fulfill({ status, body: Buffer.from(bytes.data) })
      : route.fulfill({ status, body, contentType: "text/html" }),
  );
  await page.evaluate(
    async ({ bytes }) => {
      const { registerMeshManifest } = await import("/src/gi/mesh-models.ts");
      registerMeshManifest("bistro", {
        name: "Test model",
        url: "https://models.example.test/mesh.wgmb",
        bytes: bytes.data.length,
        sha256: bytes.sha256,
      });
    },
    { bytes },
  );
};

test.describe("a loaded mesh scene", () => {
  for (const technique of TECHNIQUES) {
    test(`renders in ${technique.name}`, async ({ page }) => {
      test.setTimeout(180_000);
      const gpuErrors = await open(page);
      await serveModel(page);
      await page.evaluate(
        (patch) => globalThis.__gi.configure({ ...patch, scene: "bistro" }),
        technique.patch,
      );
      await expect(page.getByTestId("stat-triangles")).toHaveText("1,282", {
        timeout: 30_000,
      });
      await expect(page.getByTestId("stat-bvh-build")).toHaveText("—");
      await framesAdvance(page);
      const image = await page.evaluate(async () => {
        let image = null;
        const deadline = performance.now() + 60_000;
        while (image === null && performance.now() < deadline) {
          image = await globalThis.__gi.capture();
          if (image === null) await new Promise((r) => setTimeout(r, 100));
        }
        if (image === null) return null;
        let lit = 0;
        for (let i = 0; i < image.data.length; i += 4)
          if (image.data[i] + image.data[i + 1] + image.data[i + 2] > 0) lit++;
        return { lit, pixels: image.data.length / 4 };
      });
      expect(image?.lit).toBeGreaterThan(image.pixels / 2);
      expect(gpuErrors).toEqual([]);
    });
  }

  for (const [name, status] of [
    ["a 404", 404],
    ["a page served with 200", 200],
  ]) {
    test(`reports ${name} and keeps rendering the previous scene`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await open(page);
      await serveModel(page, status === 200 ? 200 : status);
      if (status === 200) {
        await page.unroute(MODEL_URL);
        await page.route(MODEL_URL, (route) =>
          route.fulfill({
            status: 200,
            body: "<!doctype html>",
            contentType: "text/html",
          }),
        );
      }
      await page.evaluate(() => globalThis.__gi.configure({ scene: "bistro" }));
      await expect(
        page.getByRole("alert").filter({ hasText: "previous scene" }),
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("stat-triangles")).toHaveCount(0);
      await framesAdvance(page);
    });
  }
});

test.describe("the extreme mesh sizes", () => {
  for (const side of [1, 1000]) {
    const triangles = side === 1 ? 1 : 1_000_000;
    test(`${triangles.toLocaleString("en-US")} triangle(s) build and trace`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      const gpuErrors = await open(page);
      await page.evaluate(async (side) => {
        const { buildSceneMeshInWorker } =
          await import("/src/gi/mesh-build.ts");
        const { buildMeshScene } = await import("/src/gi/scene.ts");
        const positions = new Float32Array(side * side * 9);
        let o = 0;
        for (let x = 0; x < side; x++)
          for (let z = 0; z < side; z++) {
            const s = 1 / side;
            positions.set(
              [
                x * s,
                0,
                z * s,
                (x + 0.9) * s,
                0,
                z * s,
                x * s,
                0,
                (z + 0.9) * s,
              ],
              o,
            );
            o += 9;
          }
        const mesh = await buildSceneMeshInWorker({
          positions,
          materialIds: new Uint32Array(side * side),
          materials: [
            {
              albedo: { x: 0.6, y: 0.6, z: 0.6 },
              emission: { x: 0, y: 0, z: 0 },
            },
          ],
        });
        globalThis.__gi.useScene(buildMeshScene(mesh));
      }, side);
      await expect(page.getByTestId("stat-triangles")).toHaveText(
        triangles.toLocaleString("en-US"),
        { timeout: 60_000 },
      );
      const build = await page.getByTestId("stat-bvh-build").textContent();
      const frame = await page.getByText(/ms$/).first().textContent();
      console.info(
        `[mesh] ${String(triangles)} triangles: BVH ${build}, frame ${frame}`,
      );
      await framesAdvance(page);
      expect(gpuErrors).toEqual([]);
    });
  }
});

test("a mesh casts a sun shadow that the camera can see", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  const result = await page.evaluate(async () => {
    const { makeSceneMesh } = await import("/src/gi/mesh.ts");
    const { buildMeshScene } = await import("/src/gi/scene.ts");
    const { cameraBasis } = await import("/src/gi/camera.ts");
    const quad = (x0, z0, x1, z1, y) => [
      x0,
      y,
      z0,
      x1,
      y,
      z0,
      x0,
      y,
      z1,
      x1,
      y,
      z0,
      x1,
      y,
      z1,
      x0,
      y,
      z1,
    ];
    const positions = new Float32Array([
      ...quad(-4, -4, 5, 5, 0),
      ...quad(0.4, 0.4, 0.6, 0.6, 0.4),
    ]);
    const grey = {
      albedo: { x: 0.7, y: 0.7, z: 0.7 },
      emission: { x: 0, y: 0, z: 0 },
    };
    const camera = {
      target: { x: 0.5, y: 0, z: 0.5 },
      radius: 1.5,
      yaw: 0,
      pitch: 0.6,
      fovY: (29 * Math.PI) / 180,
    };
    const gi = globalThis.__gi;
    gi.configure({
      mode: "reference",
      restirMethod: "gi",
      sunAzimuthDeg: 0,
      sunElevationDeg: 60,
    });
    gi.useScene(
      buildMeshScene(
        makeSceneMesh({
          positions,
          materialIds: new Uint32Array(4),
          materials: [grey],
        }),
      ),
    );
    gi.setCamera(camera);
    let image = null;
    const deadline = performance.now() + 90_000;
    while (image === null && performance.now() < deadline) {
      await new Promise((r) => setTimeout(r, 300));
      image = await gi.capture();
    }
    if (image === null) return null;
    const basis = cameraBasis(camera, image.width / image.height);
    const pixelOf = (p) => {
      const d = {
        x: p.x - basis.pos.x,
        y: p.y - basis.pos.y,
        z: p.z - basis.pos.z,
      };
      const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
      const depth = dot(d, basis.forward);
      const ndcX =
        dot(d, basis.right) / (depth * basis.tanHalfFov * basis.aspect);
      const ndcY = dot(d, basis.up) / (depth * basis.tanHalfFov);
      return {
        x: Math.round(((ndcX + 1) / 2) * image.width),
        y: Math.round(((1 - ndcY) / 2) * image.height),
      };
    };
    const luminance = (p) => {
      const c = pixelOf(p);
      let sum = 0;
      let n = 0;
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const i = ((c.y + dy) * image.width + c.x + dx) * 4;
          sum += image.data[i] + image.data[i + 1] + image.data[i + 2];
          n++;
        }
      return sum / n;
    };
    const shadowZ = 0.5 - (0.5 * 0.4) / Math.sin((60 * Math.PI) / 180);
    return {
      shadow: luminance({ x: 0.5, y: 0, z: shadowZ }),
      lit: luminance({ x: 0.5, y: 0, z: 0.5 + (0.5 - shadowZ) }),
    };
  });
  expect(result).not.toBeNull();
  expect(result.lit).toBeGreaterThan(result.shadow * 1.3);
});
