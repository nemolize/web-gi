import { expect, test } from "@playwright/test";

// Furnace objective check for the sky dome: one diffuse sphere under a uniform
// sky with the sun off. Every ray leaving a convex sphere escapes, so a correct
// renderer returns `albedo * sky` inside the silhouette and `sky` outside.

const SKY = [0.25, 0.5, 1.0];
const SETTINGS = {
  maxBounces: 1,
  diEnabled: true,
  giEnabled: true,
  diTemporal: false,
  diSpatial: false,
  giTemporal: false,
  giSpatial: false,
  denoise: false,
};

const TECHNIQUES = [
  {
    name: "ReSTIR GI",
    patch: { mode: "restir", restirMethod: "gi" },
    quantisedAlbedo: true,
  },
  {
    name: "ReSTIR with the path-tracing fallback",
    patch: { mode: "restir", restirMethod: "pt-fallback" },
    quantisedAlbedo: true,
  },
  {
    name: "denoised path tracer",
    patch: { mode: "path-traced", restirMethod: "gi" },
    quantisedAlbedo: true,
  },
  {
    name: "reference",
    patch: { mode: "reference", restirMethod: "gi" },
    quantisedAlbedo: false,
  },
  {
    name: "ReSTIR BDPT",
    patch: { mode: "restir", restirMethod: "bdpt" },
    quantisedAlbedo: false,
  },
];

const SPHERES = [
  { name: "analytic sphere", build: "buildFurnaceScene" },
  { name: "triangle mesh sphere", build: "buildFurnaceMeshScene" },
];

for (const sphere of SPHERES)
  for (const technique of TECHNIQUES) {
    test(`furnace (${sphere.name}): ${technique.name} returns albedo * sky inside the sphere and sky outside`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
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
            if (
              message.some((text) => text.includes("WebGPU is not available"))
            )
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

      for (const albedo of [1, 0.5]) {
        await page.evaluate(
          async ({ patch, settings, sky, albedo, build }) => {
            const hooks = globalThis.__gi;
            hooks.configure({ ...settings, ...patch });
            const [x, y, z] = sky;
            const scenes = await import("/src/gi/scene.ts");
            hooks.useScene(
              scenes[build]({ x: albedo, y: albedo, z: albedo }, { x, y, z }),
            );
          },
          {
            patch: technique.patch,
            settings: SETTINGS,
            sky: SKY,
            albedo,
            build: sphere.build,
          },
        );
        const result = await page.evaluate(
          async ({ sky, albedo, quantised, reference }) => {
            const { cameraBasis, DEFAULT_CAMERA } =
              await import("/src/gi/camera.ts");
            const { FURNACE_SPHERE } = await import("/src/gi/scene.ts");
            // `useScene` resets accumulation and a capture returns null until one
            // frame of the new configuration has completed, so retry.
            let image = null;
            const deadline = performance.now() + 90_000;
            while (image === null && performance.now() < deadline) {
              image = await globalThis.__gi.capture();
              if (image === null) await new Promise((r) => setTimeout(r, 100));
            }
            if (image === null) return null;
            const { width, height, data } = image;
            const basis = cameraBasis(DEFAULT_CAMERA, width / height);
            const centre = FURNACE_SPHERE.center;
            const offset = {
              x: centre.x - basis.pos.x,
              y: centre.y - basis.pos.y,
              z: centre.z - basis.pos.z,
            };
            const along = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
            // Independent of the renderer: distance from the sphere centre to
            // each pixel-centre ray, with a pixel-wide band left unjudged.
            const ulp16 = (v) =>
              2 ** (Math.floor(Math.log2(Math.max(v, 1e-6))) - 10);
            const expectedAlbedo = quantised
              ? Math.round(albedo * 255) / 255
              : albedo;
            let inside = 0;
            let outside = 0;
            let worst = 0;
            const failures = [];
            for (let py = 0; py < height; py++) {
              for (let px = 0; px < width; px++) {
                const ndcX = ((px + 0.5) / width) * 2 - 1;
                const ndcY = 1 - ((py + 0.5) / height) * 2;
                const dir = {
                  x:
                    basis.forward.x +
                    basis.right.x * ndcX * basis.tanHalfFov * basis.aspect +
                    basis.up.x * ndcY * basis.tanHalfFov,
                  y:
                    basis.forward.y +
                    basis.right.y * ndcX * basis.tanHalfFov * basis.aspect +
                    basis.up.y * ndcY * basis.tanHalfFov,
                  z:
                    basis.forward.z +
                    basis.right.z * ndcX * basis.tanHalfFov * basis.aspect +
                    basis.up.z * ndcY * basis.tanHalfFov,
                };
                const length = Math.sqrt(along(dir, dir));
                dir.x /= length;
                dir.y /= length;
                dir.z /= length;
                const closest = along(offset, dir);
                const distance = Math.sqrt(
                  Math.max(along(offset, offset) - closest * closest, 0),
                );
                const pixelWidth =
                  (2 * basis.tanHalfFov * Math.max(closest, 0)) / height;
                const band = 2 * pixelWidth;
                let scale;
                if (distance < FURNACE_SPHERE.radius - band) {
                  scale = expectedAlbedo;
                  inside++;
                } else if (distance > FURNACE_SPHERE.radius + band) {
                  scale = 1;
                  outside++;
                } else {
                  continue;
                }
                for (let channel = 0; channel < 3; channel++) {
                  const want = sky[channel] * scale;
                  const got = data[(py * width + px) * 4 + channel];
                  const tolerance = reference ? 1e-6 : ulp16(want) + 1e-6;
                  const error = Math.abs(got - want);
                  worst = Math.max(worst, error);
                  if (!(error <= tolerance) && failures.length < 5) {
                    failures.push({ px, py, channel, got, want, tolerance });
                  }
                }
              }
            }
            return { inside, outside, worst, failures };
          },
          {
            sky: SKY,
            albedo,
            quantised: technique.quantisedAlbedo,
            reference: technique.patch.mode === "reference",
          },
        );

        expect(result, `albedo ${String(albedo)}`).not.toBeNull();
        expect(result.inside).toBeGreaterThan(100);
        expect(result.outside).toBeGreaterThan(100);
        expect(result.failures, `albedo ${String(albedo)}`).toEqual([]);
      }
    });
  }
