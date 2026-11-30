import { Buffer } from "node:buffer";

import { expect, test } from "@playwright/test";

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

const open = async (page) => {
  const gpuErrors = [];
  page.on("console", (message) => {
    if (/GPU ERROR|uncaptured WebGPU error/.test(message.text()))
      gpuErrors.push(message.text());
  });
  await page.goto("/");
  const source = await page.request.get("/src/gi/mesh.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  const notice = page.getByRole("alert");
  await expect
    .poll(
      async () => {
        const message = await notice.allTextContents();
        if (message.some((text) => text.includes("WebGPU is not available")))
          return "unsupported";
        return Number(
          (await page.getByTestId("stat-accumulated").textContent()) ?? "0",
        ) > 0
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
  return gpuErrors;
};

const framesAdvance = async (page) => {
  const read = async () =>
    Number((await page.getByTestId("stat-accumulated").textContent()) ?? "0");
  const before = await read();
  await expect.poll(read, { timeout: 90_000 }).toBeGreaterThan(before);
};

const serveModel = async (page, status = 200, body = "bytes") => {
  const bytes = await page.evaluate(async () => {
    const { icosphere, makeSceneMesh } = await import("/src/gi/mesh.ts");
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
        credit: "test",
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
      await expect(page.getByTestId("stat-bvh-build")).toContainText("ms");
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
