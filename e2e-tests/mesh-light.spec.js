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

for (const technique of techniques) {
  test(`Cornell's emissive quad and two mesh triangles agree in ${technique.restirMethod ?? technique.mode}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await openBlankPage(page);
    const result = await page.evaluate(async (technique) => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) return null;
      const { GiRenderer } = await import("/src/gi/renderer.ts");
      const { DEFAULT_SETTINGS } = await import("/src/gi/settings.ts");
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const { compareLinear } = await import("/src/gi/compare.ts");
      const { makeSceneMesh } = await import("/src/gi/mesh.ts");
      const { buildScene, buildMeshScene, quadCorners } =
        await import("/src/gi/scene.ts");

      const analytic = buildScene("classic");
      const [{ quadIndex }] = analytic.lights;
      const quad = analytic.quads[quadIndex];
      const corners = quadCorners(quad);
      const positions = new Float32Array(
        [0, 1, 3, 2, 3, 1].flatMap((index) => {
          const { x, y, z } = corners[index];
          return [x, y, z];
        }),
      );
      const triangulated = buildMeshScene(
        makeSceneMesh({
          positions,
          normals: new Float32Array(
            Array.from({ length: 6 }, () => [0.8, -0.6, 0]).flat(),
          ),
          materialIds: new Uint32Array(2),
          materials: [quad.material],
        }),
        analytic.clusters
          .slice(0, analytic.occluderClusterCount)
          .filter(({ start }) => start !== quadIndex)
          .map(({ start, count }) =>
            analytic.quads.slice(start, start + count),
          ),
        analytic.quads.slice(analytic.occluderCount),
      );
      const canvas = document.createElement("canvas");
      canvas.style.cssText = "width:64px;height:64px";
      document.body.append(canvas);
      const settings = {
        ...DEFAULT_SETTINGS,
        ...technique,
        resolutionScale: 1,
        smoothMotion: false,
        denoise: false,
        maxBounces: 1,
        diTemporal: technique.restirMethod === "bdpt",
        diSpatial: technique.restirMethod === "bdpt",
        giTemporal: false,
        giSpatial: false,
      };
      const messages = [];
      const renderer = await GiRenderer.create(canvas, settings, (line) =>
        messages.push(line),
      );
      try {
        const capture = async (scene, camera) => {
          globalThis.__gi.useScene(scene);
          renderer.renderFrame(camera);
          const result = await renderer.captureAfterCompletionFrames(256);
          if (!result?.image) throw Error(messages.join("\n"));
          return result.image;
        };
        const baseline = await capture(analytic, DEFAULT_CAMERA);
        const mesh = await capture(triangulated, DEFAULT_CAMERA);
        const { luminanceRatio, relativeL2 } = compareLinear(mesh, baseline);
        const above = { ...DEFAULT_CAMERA, pitch: 1.1 };
        const backface =
          technique.mode === "reference"
            ? compareLinear(
                await capture(triangulated, above),
                await capture(analytic, above),
              ).relativeL2
            : null;
        return {
          luminanceRatio,
          relativeL2,
          backface,
          finite: [mesh, baseline].every(({ data }) =>
            data.every(Number.isFinite),
          ),
          errors: messages.filter((line) =>
            /\b(error|failed|device lost)\b/i.test(line),
          ),
        };
      } finally {
        renderer.destroy();
        canvas.remove();
      }
    }, technique);
    test.skip(result === null, "requires WebGPU");
    console.info(technique, result);
    expect(result.errors).toEqual([]);
    expect(result.finite).toBe(true);
    expect(Math.abs(result.luminanceRatio - 1)).toBeLessThan(0.03);
    expect(result.relativeL2).toBeLessThan(0.025);
    if (technique.mode === "reference")
      expect(result.backface).toBeLessThan(0.025);
  });
}
