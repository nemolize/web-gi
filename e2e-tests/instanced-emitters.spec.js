import { expect, test } from "@playwright/test";

import { isPreviewTarget } from "./target";

const TECHNIQUES = [
  { mode: "restir", restirMethod: "gi" },
  { mode: "path-traced", restirMethod: "gi" },
  { mode: "reference", restirMethod: "gi" },
  { mode: "restir", restirMethod: "bdpt" },
];

const label = ({ mode, restirMethod }) =>
  restirMethod === "bdpt" ? "bdpt" : mode === "restir" ? restirMethod : mode;

const inPage = async ({ settings, replace }) => {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return null;
  const { GiRenderer } = await import("/src/gi/renderer.ts");
  const { DEFAULT_SETTINGS } = await import("/src/gi/settings.ts");
  const { compareLinear } = await import("/src/gi/compare.ts");
  const { makeSceneMesh } = await import("/src/gi/mesh.ts");
  const { makeMeshWorld, IDENTITY_TRANSFORM } =
    await import("/src/gi/mesh-world.ts");
  const { buildMeshWorldScene, buildMeshScene } =
    await import("/src/gi/scene.ts");
  const { vec3 } = await import("/src/gi/math.ts");

  const triangles = (list) => Float32Array.of(...list.flat(2));
  const ground = {
    positions: triangles([
      [
        [-4, 0, -4],
        [4, 0, 4],
        [4, 0, -4],
      ],
      [
        [-4, 0, -4],
        [-4, 0, 4],
        [4, 0, 4],
      ],
    ]),
    materialIds: new Uint32Array(2),
    materials: [{ albedo: vec3(0.6, 0.6, 0.6), emission: vec3(0, 0, 0) }],
  };
  const lamp = (emission) => ({
    positions: triangles([
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      [
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
    ]),
    materialIds: new Uint32Array(2),
    materials: [{ albedo: vec3(0, 0, 0), emission }],
  });
  const place = (prototypeId, x, scale) => ({
    prototypeId,
    transform: {
      ...IDENTITY_TRANSFORM,
      translation: vec3(x, 1.2, -0.5 * scale),
      scale,
    },
  });
  const placements = [place(1, -2.5, 1), place(2, 0.5, 2)];
  const instanced = (bright, dim) =>
    buildMeshWorldScene(
      makeMeshWorld(
        [
          makeSceneMesh(ground),
          makeSceneMesh(lamp(bright)),
          makeSceneMesh(lamp(dim)),
        ],
        [{ prototypeId: 0, transform: IDENTITY_TRANSFORM }, ...placements],
      ),
    );
  const expanded = (bright, dim) => {
    const lamps = [lamp(bright), lamp(dim)];
    const baked = placements.map(({ prototypeId, transform }) => {
      const { translation: t, scale: s } = transform;
      return Array.from(
        lamps[prototypeId - 1].positions,
        (value, i) => value * s + [t.x, t.y, t.z][i % 3],
      );
    });
    return buildMeshScene(
      makeSceneMesh({
        positions: Float32Array.of(...ground.positions, ...baked.flat()),
        materialIds: Uint32Array.of(0, 0, 1, 1, 2, 2),
        materials: [
          ground.materials[0],
          lamps[0].materials[0],
          lamps[1].materials[0],
        ],
      }),
      [],
    );
  };

  const camera = {
    target: vec3(-0.5, 1.2, -0.5),
    radius: 5,
    yaw: 0,
    pitch: -0.12,
    fovY: (60 * Math.PI) / 180,
  };
  const messages = [];
  const withRenderer = async (work) => {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "width:64px;height:64px";
    document.body.append(canvas);
    const renderer = await GiRenderer.create(
      canvas,
      {
        ...DEFAULT_SETTINGS,
        ...settings,
        resolutionScale: 1,
        smoothMotion: false,
        denoise: false,
        maxBounces: 1,
      },
      (line) => messages.push(line),
    );
    try {
      const capture = async (scene) => {
        globalThis.__gi.useScene(scene);
        renderer.renderFrame(camera);
        const result = await renderer.captureAfterCompletionFrames(256);
        if (!result?.image) throw Error(messages.join("\n"));
        return result.image;
      };
      return await work(capture);
    } finally {
      renderer.destroy();
      canvas.remove();
    }
  };
  const errors = () =>
    messages.filter((line) => /\b(error|failed|device lost)\b/i.test(line));
  const bright = vec3(40, 40, 40);
  const dim = vec3(10, 10, 10);
  if (replace) {
    const red = vec3(60, 0, 0);
    const blue = vec3(0, 0, 60);
    const replaced = await withRenderer(async (capture) => {
      await capture(instanced(red, red));
      return capture(instanced(blue, blue));
    });
    const fresh = await withRenderer((capture) =>
      capture(instanced(blue, blue)),
    );
    const { luminanceRatio, relativeL2 } = compareLinear(replaced, fresh);
    return { luminanceRatio, relativeL2, errors: errors() };
  }
  const flat = await withRenderer((capture) => capture(expanded(bright, dim)));
  const world = await withRenderer((capture) =>
    capture(instanced(bright, dim)),
  );
  const { luminanceRatio, relativeL2 } = compareLinear(world, flat);
  return {
    luminanceRatio,
    relativeL2,
    finite: [world, flat].every(({ data }) => data.every(Number.isFinite)),
    errors: errors(),
  };
};

for (const settings of TECHNIQUES) {
  test(`instanced emitters at scales 1 and 2 match the expanded mesh in ${label(settings)}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(240_000);
    await page.goto("/@vite/client");
    const result = await page.evaluate(inPage, { settings, replace: false });
    test.skip(result === null, "requires WebGPU");
    expect(result.errors).toEqual([]);
    expect(result.finite).toBe(true);
    expect(Math.abs(result.luminanceRatio - 1)).toBeLessThan(0.02);
    expect(result.relativeL2).toBeLessThan(0.02);
  });

  test(`replacing a red instanced emitter with a blue one leaves no red in ${label(settings)}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(240_000);
    await page.goto("/@vite/client");
    const result = await page.evaluate(inPage, { settings, replace: true });
    test.skip(result === null, "requires WebGPU");
    expect(result.errors).toEqual([]);
    expect(Math.abs(result.luminanceRatio - 1)).toBeLessThan(0.02);
    expect(result.relativeL2).toBeLessThan(0.02);
  });
}
