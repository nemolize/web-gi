import { expect, test, vi } from "vitest";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import { IDENTITY_TRANSFORM } from "@/gi/mesh-world";
import { GiRenderer } from "@/gi/renderer";
import { buildMeshScene } from "@/gi/scene";

const movedWorldScene = () => {
  const scene = buildMeshScene(
    makeSceneMesh({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      materialIds: new Uint32Array(1),
      materials: [{ albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) }],
    }),
  );
  const [instance] = scene.world.instances;
  return {
    ...scene,
    world: {
      ...scene.world,
      instances: [
        {
          ...instance,
          transform: { ...IDENTITY_TRANSFORM, translation: vec3(0, 3, 0) },
        },
      ],
    },
  };
};

vi.mock("@/gi/mesh-models", async (importOriginal) => ({
  ...(await importOriginal()),
  meshSceneSource: (variant) => {
    if (variant === "sponza") {
      return { build: () => Promise.reject(new Error("download failed")) };
    }
    if (variant === "shibuya") {
      return { build: () => Promise.resolve(movedWorldScene()) };
    }
    return undefined;
  },
}));

const startupRenderer = () => {
  const renderer = Object.create(GiRenderer.prototype);
  Object.assign(renderer, {
    backdropOnly: true,
    shownScene: "outdoor",
    sceneLoad: null,
    sceneLoadFailure: null,
    comparisonInProgress: false,
    bdptPresentation: null,
    bdptFrameActive: false,
    bdptCompletedFrame: false,
    lastCamera: null,
    frame: 0,
    renderFrameNow: vi.fn(),
  });
  return renderer;
};

test("no frame is drawn while the startup mesh scene is loading", () => {
  const renderer = startupRenderer();
  expect(renderer.renderFrame({})).toBe(false);
  expect(renderer.renderFrameNow).not.toHaveBeenCalled();
});

test("frames are drawn again once the hold is released", () => {
  const renderer = startupRenderer();
  renderer.backdropOnly = false;
  renderer.renderFrame({});
  expect(renderer.renderFrameNow).toHaveBeenCalledOnce();
});

test("choosing the backdrop scene itself releases the hold", () => {
  const renderer = startupRenderer();
  renderer.selectScene("outdoor");
  expect(renderer.backdropOnly).toBe(false);
});

test("choosing another mesh scene keeps the hold while it loads", () => {
  const renderer = startupRenderer();
  renderer.loadMeshScene = vi.fn();
  renderer.selectScene("bistro");
  expect(renderer.backdropOnly).toBe(true);
});

test("a startup scene that cannot be loaded releases the hold", async () => {
  const renderer = startupRenderer();
  await renderer.loadMeshScene("bistro");
  expect(renderer.sceneLoadFailure).not.toBeNull();
  expect(renderer.backdropOnly).toBe(false);
});

test("a startup scene whose load fails releases the hold", async () => {
  const renderer = startupRenderer();
  renderer.settings = {};
  renderer.report = undefined;
  renderer.device = { limits: {} };
  await renderer.loadMeshScene("sponza");
  expect(renderer.sceneLoadFailure?.message).toBe("download failed");
  expect(renderer.backdropOnly).toBe(false);
});

test("a scene whose world is not one identity instance is refused and the old scene stays", async () => {
  const renderer = startupRenderer();
  const shown = { quads: [] };
  Object.assign(renderer, {
    settings: {},
    report: undefined,
    device: { limits: {} },
    scene: shown,
    installScene: vi.fn(),
  });
  await renderer.loadMeshScene("shibuya");
  expect(renderer.sceneLoadFailure?.message).toMatch(/identity instance/);
  expect(renderer.installScene).not.toHaveBeenCalled();
  expect(renderer.scene).toBe(shown);
});
