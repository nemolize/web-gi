import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

// The sky is lit by the sun: isolate direct sunlight by putting the sun behind
// the lit surface, never by zeroing it.

const CASES = [
  { name: "noon", azimuthDeg: -40, elevationDeg: 60 },
  { name: "sunset", azimuthDeg: -90, elevationDeg: 4 },
];

test("ReSTIR + PT fallback integrates an atmospheric sky over a diffuse wall", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });

  const result = await page.evaluate(async () => {
    const { makeSceneMesh } = await import("/src/gi/mesh.ts");
    const { buildMeshScene, sunDirection } = await import("/src/gi/scene.ts");
    const { atmosphereModel } = await import("/src/gi/atmosphere.ts");
    const { skyRadianceFromTable, skyTable } =
      await import("/src/gi/sky-table.ts");
    const hooks = globalThis.__gi;
    const albedo = 0.6;
    const wall = buildMeshScene(
      makeSceneMesh({
        positions: new Float32Array([
          -2, -2, 0, 3, -2, 0, 3, 3, 0, -2, -2, 0, 3, 3, 0, -2, 3, 0,
        ]),
        materialIds: new Uint32Array(2),
        materials: [
          {
            albedo: { x: albedo, y: albedo, z: albedo },
            emission: { x: 0, y: 0, z: 0 },
          },
        ],
      }),
    );
    // The wall faces +Z: the sun at azimuth 180 degrees is behind it.
    const { azimuthDeg, elevationDeg } = { azimuthDeg: 180, elevationDeg: 60 };
    hooks.configure({
      mode: "restir",
      restirMethod: "pt-fallback",
      giEnabled: true,
      diEnabled: false,
      denoise: false,
      resolutionScale: 0.4,
      sunAzimuthDeg: azimuthDeg,
      sunElevationDeg: elevationDeg,
    });
    hooks.useScene(wall);

    const toSun = sunDirection(azimuthDeg, elevationDeg);
    const table = skyTable(
      atmosphereModel(),
      elevationDeg,
      wall.sun.irradiance,
    );
    const expected = [0, 0, 0];
    const steps = 128;
    for (let row = 0; row < steps; row++) {
      const y = (2 * (row + 0.5)) / steps - 1;
      const radius = Math.sqrt(1 - y * y);
      for (let column = 0; column < steps; column++) {
        const phi = (2 * Math.PI * (column + 0.5)) / steps;
        const x = radius * Math.cos(phi);
        const z = radius * Math.sin(phi);
        const radiance = skyRadianceFromTable(table, { x, y, z }, toSun);
        const weight = (4 * albedo * Math.max(z, 0)) / (steps * steps);
        expected[0] += weight * radiance.x;
        expected[1] += weight * radiance.y;
        expected[2] += weight * radiance.z;
      }
    }

    const deadline = performance.now() + 20_000;
    while (performance.now() < deadline) {
      const image = hooks.accumFrames() >= 24 ? await hooks.capture() : null;
      if (image) {
        const { width, height, data } = image;
        const sums = [0, 0, 0];
        let pixels = 0;
        for (let y = height >> 2; y < (height * 3) >> 2; y++) {
          for (let x = width >> 2; x < (width * 3) >> 2; x++) {
            const offset = (y * width + x) * 4;
            for (let channel = 0; channel < 3; channel++) {
              sums[channel] += data[offset + channel];
            }
            pixels++;
          }
        }
        return {
          actual: sums.map((sum) => sum / pixels),
          expected,
          pixels,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  });
  expect(result).not.toBeNull();
  expect(result.pixels).toBeGreaterThan(2_000);
  for (const [channel, expected] of result.expected.entries()) {
    expect(expected).toBeGreaterThan(0);
    expect(Math.abs(result.actual[channel] / expected - 1)).toBeLessThan(0.035);
  }
});

for (const { name, azimuthDeg, elevationDeg } of CASES) {
  test(`reference sky matches the model at ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const source = await page.request.get("/src/gi/scene.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
    await requireRenderer(page, { timeout: 30_000 });
    const result = await page.evaluate(
      async ({ azimuthDeg, elevationDeg }) => {
        const { cameraBasis, DEFAULT_CAMERA } =
          await import("/src/gi/camera.ts");
        const { buildScene, sunDirection } = await import("/src/gi/scene.ts");
        const { atmosphereModel } = await import("/src/gi/atmosphere.ts");
        const { skyRadianceFromTable, skyTable } =
          await import("/src/gi/sky-table.ts");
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
        const scene = buildScene("outdoor");
        hooks.useScene(scene);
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
        const table = skyTable(
          atmosphereModel(),
          elevationDeg,
          scene.sun.irradiance,
        );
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
            const want = skyRadianceFromTable(table, dir, toSun);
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
  await requireRenderer(page, { timeout: 30_000 });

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

const METHODS = [
  { name: "ReSTIR GI", mode: "restir", restirMethod: "gi" },
  { name: "ReSTIR PT fallback", mode: "restir", restirMethod: "pt-fallback" },
  { name: "ReSTIR BDPT", mode: "restir", restirMethod: "bdpt" },
  { name: "Denoised PT", mode: "path-traced" },
  { name: "Reference PT", mode: "reference" },
];

const ELEVATIONS = [60, 3, -6, -20];

for (const method of METHODS) {
  test(`${method.name} shows the physical sky across the sun's elevation range, and the sun only above the horizon`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.goto("/");
    const source = await page.request.get("/src/gi/scene.ts");
    test.skip(
      !source.headers()["content-type"]?.includes("javascript"),
      "Development modules unavailable",
    );
    await requireRenderer(page, { timeout: 30_000 });
    const results = await page.evaluate(
      async ({ method, elevations }) => {
        const { cameraBasis, primaryRayDirection } =
          await import("/src/gi/camera.ts");
        const { buildScene, sunDirection } = await import("/src/gi/scene.ts");
        const { atmosphereModel } = await import("/src/gi/atmosphere.ts");
        const { skyRadianceFromTable, skyTable } =
          await import("/src/gi/sky-table.ts");
        const hooks = globalThis.__gi;
        const azimuthDeg = -90;
        const scene = buildScene("outdoor");
        const out = [];
        for (const elevationDeg of elevations) {
          const toSun = sunDirection(azimuthDeg, elevationDeg);
          const looking = Math.max(elevationDeg, 12);
          const lookAt = sunDirection(azimuthDeg, looking);
          // The eye stays at 1.5, above every prop, however high it looks.
          const radius = 2.4;
          const camera = {
            target: {
              x: 0.5 + lookAt.x * radius,
              y: 1.5 + lookAt.y * radius,
              z: 0.5 + lookAt.z * radius,
            },
            radius,
            yaw: Math.atan2(-lookAt.x, -lookAt.z),
            pitch: Math.asin(-lookAt.y),
            fovY: (60 * Math.PI) / 180,
          };
          hooks.setCamera(camera);
          const { restirMethod, mode } = method;
          hooks.configure({
            scene: "outdoor",
            mode,
            ...(restirMethod === undefined ? {} : { restirMethod }),
            maxBounces: 1,
            denoise: false,
            sunAzimuthDeg: azimuthDeg,
            sunElevationDeg: elevationDeg,
          });
          hooks.useScene(scene);
          let image = null;
          const deadline = performance.now() + 90_000;
          while (performance.now() < deadline) {
            if (hooks.accumFrames() >= 8) image = await hooks.capture();
            if (image !== null) break;
            await new Promise((r) => setTimeout(r, 50));
          }
          if (image === null) {
            out.push({ elevationDeg, image: false });
            continue;
          }
          const { width, height, data } = image;
          const basis = cameraBasis(camera, width / height);
          const table = skyTable(
            atmosphereModel(),
            elevationDeg,
            scene.sun.irradiance,
          );
          const pairs = [];
          let disc = 0;
          for (let py = 0; py < height; py++) {
            for (let px = 0; px < width; px++) {
              const ndcX = ((px + 0.5) / width) * 2 - 1;
              const ndcY = 1 - ((py + 0.5) / height) * 2;
              const dir = primaryRayDirection(basis, ndcX, ndcY);
              const cosSun =
                dir.x * toSun.x + dir.y * toSun.y + dir.z * toSun.z;
              const i = (py * width + px) * 4;
              if (cosSun > 0.9998) {
                if (data[i] > 100) disc++;
                continue;
              }
              if (dir.y < 0.25 || cosSun > Math.cos((8 * Math.PI) / 180))
                continue;
              const want = skyRadianceFromTable(table, dir, toSun);
              pairs.push([data[i], want.x], [data[i + 1], want.y]);
              pairs.push([data[i + 2], want.z]);
            }
          }
          // The floor follows the frame's level (not below half-float's reach), so a black twilight sky fails.
          const mean = (index) =>
            pairs.reduce((sum, pair) => sum + pair[index], 0) / pairs.length;
          const floor = Math.max(Math.min(0.02, 0.2 * mean(1)), 1e-4);
          const worst = pairs.reduce(
            (most, [got, w]) =>
              Math.max(most, Math.abs(got - w) / Math.max(w, floor)),
            0,
          );
          const compared = pairs.length / 3;
          const expected = mean(1);
          const level = mean(0) / expected;
          out.push({
            elevationDeg,
            image: true,
            compared,
            worst,
            disc,
            level,
            expected,
          });
        }
        return out;
      },
      { method, elevations: ELEVATIONS },
    );
    for (const result of results) {
      expect(result.image, `elevation ${result.elevationDeg}`).toBe(true);
      expect(result.compared).toBeGreaterThan(300);
      // Half-float output cannot hold the -20 degree sky (about 1e-9).
      if (result.expected > 1e-5) {
        expect(
          result.level,
          `elevation ${result.elevationDeg}`,
        ).toBeGreaterThan(0.9);
      }
      expect(result.worst, `elevation ${result.elevationDeg}`).toBeLessThan(
        0.06,
      );
      if (result.elevationDeg > 0) expect(result.disc).toBeGreaterThan(0);
      else expect(result.disc).toBe(0);
    }
  });
}
