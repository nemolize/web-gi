import { expect, test, vi } from "vitest";

import { GiRenderer } from "@/gi/renderer";

vi.mock("@/gi/mesh-models", async (importOriginal) => ({
  ...(await importOriginal()),
  meshSceneSource: (variant) =>
    variant === "sponza"
      ? {
          build: () => Promise.reject(new Error("download failed")),
        }
      : undefined,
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
