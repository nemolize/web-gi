import { expect, test } from "@playwright/test";

import { openBlankPage } from "./blank-page";
import { isPreviewTarget } from "./target";

const TECHNIQUES = [
  { mode: "restir", restirMethod: "gi" },
  { mode: "path-traced", restirMethod: "gi" },
  { mode: "reference", restirMethod: "gi" },
  { mode: "restir", restirMethod: "bdpt" },
];

const label = ({ mode, restirMethod }) =>
  restirMethod === "bdpt" ? "bdpt" : mode === "restir" ? restirMethod : mode;

const inPage = async ({ settings, experiment }) => {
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
  const TILT = -0.4;
  const place = (prototypeId, x, scale, tilt = 0) => ({
    prototypeId,
    transform: {
      ...IDENTITY_TRANSFORM,
      translation: vec3(x, 1.2, -0.5 * scale),
      rotation: [Math.sin(tilt / 2), 0, 0, Math.cos(tilt / 2)],
      scale,
    },
  });
  const placements = [
    place(1, -2.8, 1),
    place(1, -1.4, 1.5),
    place(2, 0.4, 2, TILT),
  ];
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
      const [sin, cos] = [Math.sin(TILT), Math.cos(TILT)];
      const tilted = prototypeId === 2;
      return Array.from(lamps[prototypeId - 1].positions).map((_, i, all) => {
        const [x, y, z] = all.slice(i - (i % 3), i - (i % 3) + 3);
        const turned = tilted
          ? [x, y * cos - z * sin, y * sin + z * cos]
          : [x, y, z];
        return turned[i % 3] * s + [t.x, t.y, t.z][i % 3];
      });
    });
    return buildMeshScene(
      makeSceneMesh({
        positions: Float32Array.of(...ground.positions, ...baked.flat()),
        materialIds: Uint32Array.of(0, 0, 1, 1, 1, 1, 2, 2),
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
    radius: 6.5,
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

  const matchExpanded = async () => {
    const bright = vec3(40, 40, 40);
    const dim = vec3(10, 10, 10);
    const flat = await withRenderer((capture) =>
      capture(expanded(bright, dim)),
    );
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

  // Same frame counters and seeds as the replaced run, so only an afterimage differs.
  const replaceEmitter = async () => {
    const red = vec3(60, 0, 0);
    const blue = vec3(0, 0, 60);
    const replaced = await withRenderer(async (capture) => {
      await capture(instanced(red, red));
      return capture(instanced(blue, blue));
    });
    const fresh = await withRenderer(async (capture) => {
      await capture(instanced(blue, blue));
      return capture(instanced(blue, blue));
    });
    const { luminanceRatio, relativeL2 } = compareLinear(replaced, fresh);
    return { luminanceRatio, relativeL2, errors: errors() };
  };

  return experiment === "replace" ? replaceEmitter() : matchExpanded();
};

for (const settings of TECHNIQUES) {
  test(`instanced emitters share a prototype and tilt like the expanded mesh in ${label(settings)}`, async ({
    page,
  }) => {
    test.skip(isPreviewTarget, "Uses development scene and capture modules.");
    test.setTimeout(240_000);
    await openBlankPage(page);
    const result = await page.evaluate(inPage, {
      settings,
      experiment: "match",
    });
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
    await openBlankPage(page);
    const result = await page.evaluate(inPage, {
      settings,
      experiment: "replace",
    });
    test.skip(result === null, "requires WebGPU");
    expect(result.errors).toEqual([]);
    expect(Math.abs(result.luminanceRatio - 1)).toBeLessThan(0.02);
    expect(result.relativeL2).toBeLessThan(0.02);
  });
}
