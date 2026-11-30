import { expect, test } from "@playwright/test";

// The daylight sky the shader evaluates must match the CPU model, and the sun
// disc must be visible to the camera without lighting anything twice.

const CASES = [
  { name: "noon", azimuthDeg: -40, elevationDeg: 60 },
  { name: "sunset", azimuthDeg: -90, elevationDeg: 4 },
];

for (const { name, azimuthDeg, elevationDeg } of CASES) {
  test(`reference sky matches the model at ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const source = await page.request.get("/src/gi/scene.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
    const notice = page.getByRole("alert");
    await expect
      .poll(
        async () =>
          (await page.getByTestId("stat-accumulated").textContent()) ?? "0",
        {
          timeout: 30_000,
        },
      )
      .not.toBe("0");
    test.skip(
      (await notice.allTextContents()).some((text) =>
        text.includes("WebGPU is not available"),
      ),
      "requires a WebGPU adapter",
    );
    const result = await page.evaluate(
      async ({ azimuthDeg, elevationDeg }) => {
        const { cameraBasis, DEFAULT_CAMERA } =
          await import("/src/gi/camera.ts");
        const { buildScene, sunDirection } = await import("/src/gi/scene.ts");
        const { atmosphere, atmosphereRadiance } =
          await import("/src/gi/sky-model.ts");
        const hooks = globalThis.__gi;
        const camera = {
          ...DEFAULT_CAMERA,
          target: { x: 0.5, y: 1.5, z: 0.5 },
          pitch: -0.2,
        };
        hooks.setCamera(camera);
        hooks.configure({
          scene: "outdoor",
          mode: "reference",
          maxBounces: 1,
          sunAzimuthDeg: azimuthDeg,
          sunElevationDeg: elevationDeg,
        });
        hooks.useScene(buildScene("outdoor"));
        let image = null;
        const deadline = performance.now() + 60_000;
        while (performance.now() < deadline) {
          if (hooks.accumFrames() >= 8) image = await hooks.capture();
          if (image !== null) break;
          await new Promise((r) => setTimeout(r, 50));
        }
        if (image === null) return null;
        const { width, height, data } = image;
        const basis = cameraBasis(camera, width / height);
        const toSun = sunDirection(azimuthDeg, elevationDeg);
        const model = atmosphere(2.5, elevationDeg, toSun);
        let compared = 0;
        let worst = 0;
        let discPixels = 0;
        for (let py = 0; py < height; py++) {
          for (let px = 0; px < width; px++) {
            const ndcX = ((px + 0.5) / width) * 2 - 1;
            const ndcY = 1 - ((py + 0.5) / height) * 2;
            const k = [
              basis.forward.x +
                basis.right.x * ndcX * basis.tanHalfFov * basis.aspect +
                basis.up.x * ndcY * basis.tanHalfFov,
              basis.forward.y +
                basis.right.y * ndcX * basis.tanHalfFov * basis.aspect +
                basis.up.y * ndcY * basis.tanHalfFov,
              basis.forward.z +
                basis.right.z * ndcX * basis.tanHalfFov * basis.aspect +
                basis.up.z * ndcY * basis.tanHalfFov,
            ];
            const length = Math.hypot(...k);
            const dir = {
              x: k[0] / length,
              y: k[1] / length,
              z: k[2] / length,
            };
            const cosSun = dir.x * toSun.x + dir.y * toSun.y + dir.z * toSun.z;
            const i = (py * width + px) * 4;
            if (cosSun > 0.9998) {
              if (data[i] > 100) discPixels++;
              continue;
            }
            if (dir.y < 0.2 || cosSun > Math.cos((6 * Math.PI) / 180)) continue;
            const want = atmosphereRadiance(model, dir);
            for (const [c, w] of [
              [0, want.x],
              [1, want.y],
              [2, want.z],
            ]) {
              const got = data[i + c];
              const error = Math.abs(got - w) / Math.max(w, 0.02);
              worst = Math.max(worst, error);
            }
            compared++;
          }
        }
        return { compared, worst, discPixels };
      },
      { azimuthDeg, elevationDeg },
    );
    expect(result).not.toBeNull();
    expect(result.compared).toBeGreaterThan(500);
    expect(result.worst).toBeLessThan(0.03);
  });
}

test("the sun disc shows when the camera looks at the sun, and only there", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await expect
    .poll(
      async () =>
        (await page.getByTestId("stat-accumulated").textContent()) ?? "0",
      { timeout: 30_000 },
    )
    .not.toBe("0");
  test.skip(
    (await page.getByRole("alert").allTextContents()).some((text) =>
      text.includes("WebGPU is not available"),
    ),
    "requires a WebGPU adapter",
  );
  const result = await page.evaluate(async () => {
    const { cameraBasis } = await import("/src/gi/camera.ts");
    const { buildScene, sunDirection } = await import("/src/gi/scene.ts");
    const hooks = globalThis.__gi;
    const azimuthDeg = -90;
    const elevationDeg = 20;
    const toSun = sunDirection(azimuthDeg, elevationDeg);
    const camera = {
      target: { x: 0.5, y: 1.5, z: 0.5 },
      radius: 2.4,
      yaw: Math.atan2(-toSun.x, -toSun.z),
      pitch: Math.asin(-toSun.y),
      fovY: (60 * Math.PI) / 180,
    };
    hooks.setCamera(camera);
    hooks.configure({
      scene: "outdoor",
      mode: "reference",
      maxBounces: 1,
      sunAzimuthDeg: azimuthDeg,
      sunElevationDeg: elevationDeg,
    });
    hooks.useScene(buildScene("outdoor"));
    let image = null;
    const deadline = performance.now() + 60_000;
    while (performance.now() < deadline) {
      if (hooks.accumFrames() >= 4) image = await hooks.capture();
      if (image !== null) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    if (image === null) return null;
    const { width, height, data } = image;
    const basis = cameraBasis(camera, width / height);
    let inside = 0;
    let outside = 0;
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const ndcX = ((px + 0.5) / width) * 2 - 1;
        const ndcY = 1 - ((py + 0.5) / height) * 2;
        const k = [0, 1, 2].map((c) =>
          [basis.forward, basis.right, basis.up].reduce(
            (sum, axis, i) =>
              sum +
              [
                1,
                ndcX * basis.tanHalfFov * basis.aspect,
                ndcY * basis.tanHalfFov,
              ][i] *
                [axis.x, axis.y, axis.z][c],
            0,
          ),
        );
        const length = Math.hypot(...k);
        const cosSun =
          (k[0] * toSun.x + k[1] * toSun.y + k[2] * toSun.z) / length;
        const bright = data[(py * width + px) * 4] > 100;
        if (cosSun > Math.cos((0.9 * Math.PI) / 180) && bright) inside++;
        if (cosSun < Math.cos((1.5 * Math.PI) / 180) && bright) outside++;
      }
    }
    return { inside, outside };
  });
  expect(result).not.toBeNull();
  expect(result.inside).toBeGreaterThan(0);
  expect(result.outside).toBe(0);
});
