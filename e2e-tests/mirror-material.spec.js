import { expect, test } from "@playwright/test";

import { openBlankPage } from "./blank-page";
import { isPreviewTarget } from "./target";

const techniques = [
  { mode: "restir", restirMethod: "gi" },
  { mode: "restir", restirMethod: "pt-fallback" },
  { mode: "path-traced" },
  { mode: "reference" },
  { mode: "restir", restirMethod: "bdpt" },
];

const measure = (technique, layout) =>
  async function run(page) {
    return page.evaluate(
      async ({ technique, layout }) => {
        const adapter = await navigator.gpu?.requestAdapter();
        if (!adapter) return null;
        const { GiRenderer } = await import("/src/gi/renderer.ts");
        const { DEFAULT_SETTINGS } = await import("/src/gi/settings.ts");
        const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
        const { makeSceneMesh } = await import("/src/gi/mesh.ts");
        const { buildMeshScene, NO_SUN, sunDirection } =
          await import("/src/gi/scene.ts");
        const { vec3 } = await import("/src/gi/math.ts");

        const black = { albedo: vec3(0, 0, 0), emission: vec3(0, 0, 0) };
        const white = { albedo: vec3(0.8, 0.8, 0.8), emission: vec3(0, 0, 0) };
        const mirror = { ...black, surface: "mirror" };
        const quad = (a, b, c, d) => [a, b, c, a, c, d].flat();
        const dark = { horizon: vec3(0, 0, 0), zenith: vec3(0, 0, 0) };
        const sceneOf = (
          parts,
          sky = { horizon: vec3(1, 0.5, 0.2), zenith: vec3(0.1, 0.3, 1) },
          sun = NO_SUN,
        ) => {
          const positions = parts.flatMap(({ corners }) => corners);
          const mesh = makeSceneMesh({
            positions: new Float32Array(positions),
            materialIds: new Uint32Array(parts.flatMap((_, i) => [i, i])),
            materials: parts.map(({ material }) => material),
          });
          return {
            ...buildMeshScene(mesh),
            sky,
            sun,
          };
        };

        const floor = (material, x0, x1) => ({
          material,
          corners: quad(
            [x0, 0.5, -5],
            [x1, 0.5, -5],
            [x1, 0.5, 6],
            [x0, 0.5, 6],
          ),
        });
        const wall = (material, x) => ({
          material,
          corners: quad([x, 0.5, -5], [x, 0.5, 6], [x, 6, 6], [x, 6, -5]),
        });
        const lamp = { albedo: vec3(0, 0, 0), emission: vec3(10, 10, 10) };
        const plate = (y, x0, x1) => ({
          material: black,
          corners: quad([x0, y, -5], [x1, y, -5], [x1, y, 6], [x0, y, 6]),
        });
        const downwardEmitter = (y, x0, x1) => ({
          material: lamp,
          corners: [
            [x0, y, -0.3],
            [x1, y, -0.3],
            [x1, y, 0.3],
            [x0, y, -0.3],
            [x1, y, 0.3],
            [x0, y, 0.3],
          ].flat(),
        });
        const distant = {
          material: black,
          corners: quad(
            [100, 100, 100],
            [101, 100, 100],
            [101, 101, 100],
            [100, 101, 100],
          ),
        };

        const pitch = 0.5;
        const view = (target, yaw, p, radius) => ({
          ...DEFAULT_CAMERA,
          target: vec3(...target),
          yaw,
          pitch: p,
          radius,
        });
        const sun = {
          irradiance: vec3(1, 1, 1),
          azimuthDeg: 30,
          elevationDeg: 40,
        };
        const toSun = sunDirection(sun.azimuthDeg, sun.elevationDeg);
        const lookAlong = (d, radius = 1.5) => ({
          ...DEFAULT_CAMERA,
          target: vec3(0.5, 0.5, 0.5),
          radius,
          pitch: Math.asin(-d.y),
          yaw: Math.atan2(-d.x, -d.z),
        });
        const litScene = (wallMaterial) =>
          sceneOf(
            [
              floor(white, -0.2, 0.2),
              wall(wallMaterial, 1),
              plate(1.5, -0.1, 0.5),
              downwardEmitter(2.5, 0.4, 0.6),
            ],
            dark,
          );
        const litCamera = view([0, 0.5, 0], -Math.PI / 2, 0.35, 1.2);
        const fadingSky = { horizon: vec3(2, 2, 2), zenith: vec3(0, 0, 0) };
        const dim = { albedo: vec3(0.2, 0.2, 0.2), emission: vec3(0, 0, 0) };
        const seam = {
          scene: sceneOf(
            [floor(mirror, -5, 0.5), floor(dim, 0.5, 6)],
            fadingSky,
          ),
          camera: view([0.5, 0.5, 0.5], 0, 1.3, 1.5),
        };
        const control = {
          ...seam,
          scene: sceneOf(
            [floor(black, -5, 0.5), floor(dim, 0.5, 6)],
            fadingSky,
          ),
        };
        const cases = {
          seamNear: { ...seam, columns: [2, 5] },
          seamFar: { ...seam, columns: [22, 26] },
          controlNear: { ...control, columns: [2, 5] },
          controlFar: { ...control, columns: [22, 26] },
          sunMirror: {
            scene: sceneOf([floor(mirror, -5, 6)], undefined, sun),
            camera: lookAlong({ x: toSun.x, y: -toSun.y, z: toSun.z }),
          },
          sunDirect: {
            scene: sceneOf([distant], undefined, sun),
            camera: lookAlong(toSun),
          },
          trail: {
            scene: sceneOf([floor(mirror, -5, 6), wall(black, 2.2)]),
            camera: view([0.5, 0.5, 0.5], Math.PI / 2, pitch, 1.5),
            before: view([0.5, 0.5, 0.5], -Math.PI / 2, pitch, 1.5),
          },
          litViaMirror: { scene: litScene(mirror), camera: litCamera },
          litViaBlack: { scene: litScene(black), camera: litCamera },
          litDirect: {
            scene: sceneOf(
              [floor(white, -0.2, 0.2), downwardEmitter(2.5, 1.4, 1.6)],
              dark,
            ),
            camera: litCamera,
          },
          floorAndWall: {
            scene: sceneOf([floor(mirror, -5, 6), wall(mirror, 1.5)]),
            camera: view([0.5, 0.5, 0.5], -Math.PI / 2, pitch, 1.5),
          },
          floorAndBlackWall: {
            scene: sceneOf([floor(mirror, -5, 6), wall(black, 1.5)]),
            camera: view([0.5, 0.5, 0.5], -Math.PI / 2, pitch, 1.5),
          },
          direct: {
            scene: sceneOf([distant]),
            camera: view([0.5, 0.5, 0.5], -Math.PI / 2, -pitch, 1.5),
          },
          patchBesideMirror: {
            scene: sceneOf([floor(white, -0.5, 0.5), wall(mirror, 0.6)]),
            camera: view([0, 0.5, 0], 0, 1.2, 1.5),
          },
          patchBesideBlack: {
            scene: sceneOf([floor(white, -0.5, 0.5), wall(black, 0.6)]),
            camera: view([0, 0.5, 0], 0, 1.2, 1.5),
          },
        };

        const canvas = document.createElement("canvas");
        canvas.style.cssText = "width:65px;height:65px";
        document.body.append(canvas);
        const settings = {
          ...DEFAULT_SETTINGS,
          ...technique,
          resolutionScale: 1,
          smoothMotion: false,
          denoise: layout.includes("trail") || layout.includes("seamNear"),
          autoExposure: false,
          exposure: 1,
          sunAzimuthDeg: sun.azimuthDeg,
          sunElevationDeg: sun.elevationDeg,
          maxBounces: 4,
          diTemporal: technique.restirMethod === "bdpt",
          diSpatial: technique.restirMethod === "bdpt",
          giTemporal: layout.includes("trail"),
          giSpatial: false,
        };
        const messages = [];
        const renderer = await GiRenderer.create(canvas, settings, (line) =>
          messages.push(line),
        );
        try {
          const luminance = async ({ scene, camera, before, columns }) => {
            globalThis.__gi.useScene(scene);
            // An animation frame draws nothing while pipelines compile or the GPU
            // is busy, so count the renderer's frames instead.
            const frames = async (view, count) => {
              const deadline = performance.now() + 60_000;
              let last = renderer.stats.accumFrames;
              for (let drawn = 0; drawn < count;) {
                renderer.renderFrame(view);
                await new Promise((resolve) => requestAnimationFrame(resolve));
                const now = renderer.stats.accumFrames;
                // A camera move may restart the count, so any new non-zero
                // value is one drawn frame.
                if (now > 0 && now !== last) drawn++;
                last = now;
                if (renderer.allocationError || performance.now() > deadline)
                  throw Error(
                    [`drew ${drawn} of ${count} frames`, ...messages].join(
                      "\n",
                    ),
                  );
              }
            };
            let result;
            if (before) {
              await frames(before, 40);
              await frames(camera, 3);
              result = { image: await globalThis.__gi.capture() };
            } else {
              renderer.renderFrame(camera);
              result = await renderer.captureAfterCompletionFrames(
                columns ? 64 : 8192,
              );
            }
            if (!result?.image) throw Error(messages.join("\n"));
            const { width, height, data } = result.image;
            let sum = 0;
            let count = 0;
            const cy = Math.floor(height / 2);
            const cx = Math.floor(width / 2);
            for (let y = cy - 4; y < cy + 4; y++) {
              const [from, to] = columns ?? [-4, 4];
              for (let x = cx + from; x < cx + to; x++) {
                const at = (y * width + x) * 4;
                sum +=
                  0.2126 * data[at] +
                  0.7152 * data[at + 1] +
                  0.0722 * data[at + 2];
                count++;
              }
            }
            return sum / count;
          };
          const values = {};
          for (const name of layout)
            values[name] = await luminance(cases[name]);
          return {
            values,
            errors: messages.filter((line) =>
              /\b(error|failed|device lost)\b/i.test(line),
            ),
          };
        } finally {
          renderer.destroy();
          canvas.remove();
        }
      },
      { technique, layout },
    );
  };

for (const technique of techniques) {
  const name = technique.restirMethod ?? technique.mode;

  test(`a diffuse patch is lit by an emitter seen only in a mirror in ${name}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await openBlankPage(page);
    const result = await measure(technique, [
      "litViaMirror",
      "litViaBlack",
      "litDirect",
    ])(page);
    test.skip(result === null, "requires WebGPU");
    console.info(name, result);
    expect(result.errors).toEqual([]);
    const { litViaMirror, litViaBlack, litDirect } = result.values;
    expect(litViaMirror).toBeGreaterThan(0.02);
    expect(litViaBlack).toBeLessThan(0.1 * litViaMirror);
    expect(Math.abs(litViaMirror / litDirect - 1)).toBeLessThan(0.15);
  });

  test(`a mirror shows the sun's disc in ${name}`, async ({ page }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await openBlankPage(page);
    const result = await measure(technique, ["sunMirror", "sunDirect"])(page);
    test.skip(result === null, "requires WebGPU");
    console.info(name, result);
    expect(result.errors).toEqual([]);
    const { sunMirror, sunDirect } = result.values;
    expect(sunMirror).toBeGreaterThan(3);
    if (technique.mode === "reference") {
      expect(Math.abs(sunMirror / sunDirect - 1)).toBeLessThan(0.03);
    }
  });

  test(`a mirror does not bleed into the diffuse surface beside it in ${name}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await openBlankPage(page);
    const result = await measure(technique, [
      "seamNear",
      "seamFar",
      "controlNear",
      "controlFar",
    ])(page);
    test.skip(result === null, "requires WebGPU");
    console.info(name, result);
    expect(result.errors).toEqual([]);
    const { seamNear, seamFar, controlNear, controlFar } = result.values;
    expect(seamFar).toBeGreaterThan(0.05);
    const bleed = Math.abs(seamNear / seamFar - 1);
    const controlBleed = Math.abs(controlNear / controlFar - 1);
    expect(bleed).toBeLessThanOrEqual(controlBleed + 0.03);
  });

  test(`a mirror keeps no trail of its earlier image after the camera moves in ${name}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await openBlankPage(page);
    const result = await measure(technique, ["trail", "direct"])(page);
    test.skip(result === null, "requires WebGPU");
    console.info(name, result);
    expect(result.errors).toEqual([]);
    const { trail, direct } = result.values;
    expect(Math.abs(trail / direct - 1)).toBeLessThan(0.05);
  });

  test(`a mirror floor and wall show the sky they reflect in ${name}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await openBlankPage(page);
    const result = await measure(technique, [
      "floorAndWall",
      "floorAndBlackWall",
      "direct",
    ])(page);
    test.skip(result === null, "requires WebGPU");
    console.info(name, result);
    expect(result.errors).toEqual([]);
    const { floorAndWall, floorAndBlackWall, direct } = result.values;
    expect(direct).toBeGreaterThan(0.1);
    expect(Math.abs(floorAndWall / direct - 1)).toBeLessThan(0.03);
    expect(floorAndBlackWall).toBeLessThan(0.05 * direct);
  });

  test(`a diffuse patch is lit by the sky a mirror reflects in ${name}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await openBlankPage(page);
    const result = await measure(technique, [
      "patchBesideMirror",
      "patchBesideBlack",
    ])(page);
    test.skip(result === null, "requires WebGPU");
    console.info(name, result);
    expect(result.errors).toEqual([]);
    const { patchBesideMirror, patchBesideBlack } = result.values;
    expect(patchBesideBlack).toBeGreaterThan(0.05);
    expect(patchBesideMirror / patchBesideBlack).toBeGreaterThan(1.1);
  });
}
