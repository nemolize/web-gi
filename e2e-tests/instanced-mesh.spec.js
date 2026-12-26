import { expect, test } from "@playwright/test";

import { openBlankPage } from "./blank-page";
import { isPreviewTarget } from "./target";

const SIZE = 64;

const open = async (page) => {
  await openBlankPage(page);
  return page;
};

const withRenderer = (page, work, argument) =>
  page.evaluate(
    async ({ work, argument }) => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) return null;
      const { GiRenderer } = await import("/src/gi/renderer.ts");
      const { DEFAULT_SETTINGS } = await import("/src/gi/settings.ts");
      const canvas = document.createElement("canvas");
      canvas.style.cssText = `width:${argument.size}px;height:${argument.size}px`;
      document.body.append(canvas);
      const messages = [];
      const renderer = await GiRenderer.create(
        canvas,
        {
          ...DEFAULT_SETTINGS,
          mode: "restir",
          restirMethod: "gi",
          resolutionScale: 1,
          smoothMotion: false,
          denoise: false,
          ...argument.settings,
        },
        (line) => messages.push(line),
      );
      try {
        const run = new Function(`return (${work})`)();
        const result = await run({ renderer, messages, ...argument });
        return {
          result,
          errors: messages.filter((line) =>
            /\b(error|failed|device lost)\b/i.test(line),
          ),
        };
      } finally {
        renderer.destroy();
        canvas.remove();
      }
    },
    { work: work.toString(), argument },
  );

test("the GPU traversal of instanced meshes matches brute force over the expanded copy", async ({
  page,
}) => {
  test.skip(isPreviewTarget, "Uses development scene and capture modules.");
  test.setTimeout(180_000);
  await open(page);
  const outcome = await withRenderer(
    page,
    async ({ renderer }) => {
      const { DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const { buildMeshWorldScene } = await import("/src/gi/scene.ts");
      const { fixtureWorld, fixtureRays, bruteForce } =
        await import("/src/gi/mesh-world-fixture.test-helper.ts");
      const { world, expanded } = fixtureWorld();
      globalThis.__gi.useScene(buildMeshWorldScene(world));
      renderer.renderFrame(DEFAULT_CAMERA);
      const rays = fixtureRays(1500);
      const closest = rays.map(({ ro, rd }) =>
        bruteForce(expanded, ro, rd, 1e20),
      );
      const probeRays = rays.flatMap(({ ro, rd }, index) => {
        const t = closest[index]?.t ?? 5;
        return [t * (1 - 1e-3), t * (1 + 1e-3)].map((anyHitLength) => ({
          origin: ro,
          direction: rd,
          anyHitLength,
        }));
      });
      const probe = await globalThis.__gi.meshProbe(probeRays, []);
      const mismatches = [];
      let hits = 0;
      rays.forEach(({ ro, rd }, index) => {
        const expected = closest[index];
        const got = probe.rays[index * 2];
        if (expected === undefined) {
          if (got.instance !== null) mismatches.push({ index, kind: "ghost" });
          return;
        }
        hits += 1;
        if (
          got.instance !== expected.instance ||
          got.triangle !== expected.triangle ||
          Math.abs(got.t - expected.t) > 1e-4 * expected.t
        ) {
          mismatches.push({ index, kind: "closest", expected, got });
        }
        const [p0, p1, p2] = expanded.find(
          ({ instance, triangle }) =>
            instance === expected.instance && triangle === expected.triangle,
        ).vertices;
        const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        const a = sub(p1, p0);
        const b = sub(p2, p0);
        let n = [
          a[1] * b[2] - a[2] * b[1],
          a[2] * b[0] - a[0] * b[2],
          a[0] * b[1] - a[1] * b[0],
        ];
        const length = Math.hypot(...n);
        const facing = n[0] * rd[0] + n[1] * rd[1] + n[2] * rd[2] > 0 ? -1 : 1;
        n = n.map((value) => (facing * value) / length);
        const alignment =
          n[0] * got.normal[0] + n[1] * got.normal[1] + n[2] * got.normal[2];
        if (alignment < 1 - 1e-4)
          mismatches.push({ index, kind: "normal", alignment });
        const before = probe.rays[index * 2];
        const after = probe.rays[index * 2 + 1];
        for (const [answer, tMax] of [
          [before, expected.t * (1 - 1e-3)],
          [after, expected.t * (1 + 1e-3)],
        ]) {
          const want = bruteForce(expanded, ro, rd, tMax) !== undefined;
          if (answer.occluded !== want)
            mismatches.push({ index, kind: "any-hit", want, tMax });
        }
      });
      return {
        hits,
        mismatches: mismatches.slice(0, 5),
        count: mismatches.length,
      };
    },
    { size: SIZE },
  );
  test.skip(outcome === null, "requires WebGPU");
  expect(outcome.errors).toEqual([]);
  expect(outcome.result.hits).toBeGreaterThan(100);
  expect(outcome.result.mismatches).toEqual([]);
});

test("raster and traced primary hits agree on instance, triangle, depth and normal", async ({
  page,
}) => {
  test.skip(isPreviewTarget, "Uses development scene and capture modules.");
  test.setTimeout(180_000);
  await open(page);
  const outcome = await withRenderer(
    page,
    async ({ renderer, size }) => {
      const { buildMeshWorldScene } = await import("/src/gi/scene.ts");
      const { worldSurfaceId } = await import("/src/gi/mesh-world.ts");
      const { maskedCardWorld, MASKED_CARD_CAMERA, WALL_NORMAL } =
        await import("/src/gi/mesh-world-raster-fixture.test-helper.ts");
      const world = maskedCardWorld();
      globalThis.__gi.useScene(buildMeshWorldScene(world));
      renderer.renderFrame(MASKED_CARD_CAMERA);
      const pixels = [];
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) pixels.push([x, y]);
      const probe = await globalThis.__gi.meshProbe([], pixels);
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const bad = [];
      const instances = new Set();
      let hit = 0;
      for (const { pixel, traced, raster } of probe.pixels) {
        if (traced.instance === null && raster.instance === null) continue;
        hit += 1;
        instances.add(traced.instance);
        const same =
          traced.instance === raster.instance &&
          traced.triangle === raster.triangle &&
          traced.surfaceId === raster.surfaceId &&
          traced.surfaceId ===
            worldSurfaceId(world, traced.instance, traced.triangle) &&
          Math.abs(traced.t - raster.t) <= 1e-4 * traced.t &&
          dot(traced.normal, raster.normal) >= 1 - 1e-4;
        const rotate = ([x, y, z], [qx, qy, qz, qw]) => {
          const t = [
            2 * (qy * z - qz * y),
            2 * (qz * x - qx * z),
            2 * (qx * y - qy * x),
          ];
          return [
            x + qw * t[0] + (qy * t[2] - qz * t[1]),
            y + qw * t[1] + (qz * t[0] - qx * t[2]),
            z + qw * t[2] + (qx * t[1] - qy * t[0]),
          ];
        };
        // The walls shade with one fixed normal, read after the card's shading rows.
        const placed = world.instances[traced.instance];
        const wallNormalOff =
          placed?.prototypeId === 1 &&
          Math.abs(
            dot(traced.normal, rotate(WALL_NORMAL, placed.transform.rotation)),
          ) <
            1 - 1e-4;
        if (!same || wallNormalOff) bad.push({ pixel, traced, raster });
      }
      return {
        hit,
        instances: [...instances],
        bad: bad.slice(0, 5),
        count: bad.length,
      };
    },
    { size: SIZE },
  );
  test.skip(outcome === null, "requires WebGPU");
  expect(outcome.errors).toEqual([]);
  expect(outcome.result.hit).toBeGreaterThan(500);
  expect(outcome.result.instances.length).toBeGreaterThanOrEqual(4);
  expect(outcome.result.bad).toEqual([]);
});

const TECHNIQUES = [
  { mode: "restir", restirMethod: "gi" },
  { mode: "restir", restirMethod: "pt-fallback" },
  { mode: "path-traced", restirMethod: "gi" },
  { mode: "reference", restirMethod: "gi" },
  { mode: "restir", restirMethod: "bdpt" },
];

for (const settings of TECHNIQUES) {
  test(`an instanced world lights and shades in ${settings.restirMethod === "bdpt" ? "bdpt" : settings.mode === "restir" ? settings.restirMethod : settings.mode}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(180_000);
    await open(page);
    const outcome = await withRenderer(
      page,
      async ({ renderer, messages }) => {
        const { buildMeshWorldScene } = await import("/src/gi/scene.ts");
        const { maskedCardWorld, MASKED_CARD_CAMERA } =
          await import("/src/gi/mesh-world-raster-fixture.test-helper.ts");
        globalThis.__gi.useScene(buildMeshWorldScene(maskedCardWorld()));
        renderer.renderFrame(MASKED_CARD_CAMERA);
        const captured = await renderer.captureAfterCompletionFrames(32);
        if (!captured?.image) throw Error(messages.join("\n"));
        const { data } = captured.image;
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] + data[i + 1] + data[i + 2] > 0.02) lit += 1;
        }
        return {
          finite: data.every(Number.isFinite),
          lit,
          pixels: data.length / 4,
        };
      },
      { size: SIZE, settings },
    );
    test.skip(outcome === null, "requires WebGPU");
    expect(outcome.errors).toEqual([]);
    expect(outcome.result.finite).toBe(true);
    expect(outcome.result.lit).toBeGreaterThan(outcome.result.pixels / 4);
  });
}
