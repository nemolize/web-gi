import { expect, test, vi } from "vitest";

import { createBdptRuntime } from "@/gi/bdpt/runtime";
import { makeSceneMesh } from "@/gi/mesh";
import { makeCornellKnotMesh } from "@/gi/mesh-shapes";
import { GiRenderer } from "@/gi/renderer";
import {
  buildCornellKnotScene,
  buildScene,
  CORNELL_KNOT_PEDESTAL_TOP,
} from "@/gi/scene";
import { DEFAULT_SETTINGS } from "@/gi/settings";

vi.mock("@/gi/bdpt/runtime", async (importOriginal) => ({
  ...(await importOriginal()),
  createBdptRuntime: vi.fn(async () => ({ destroy: () => undefined })),
}));

const knot = () =>
  buildCornellKnotScene(
    makeSceneMesh(makeCornellKnotMesh(CORNELL_KNOT_PEDESTAL_TOP)),
  );

test.each([
  ["quad-only", () => buildScene("classic"), 10, 6],
  ["mesh without emitters", knot, 10, 6],
  ["diffuse spheres without glass", () => buildScene("whiteFurnace"), 10, 6],
  ["glass", () => buildScene("glassShapes"), 18, 18],
])(
  "%s scenes size the replay passes for the paths they can hold",
  async (_, scene, maxVertices, reuseMaxVertices) => {
    const renderer = Object.create(GiRenderer.prototype);
    Object.assign(renderer, {
      settings: { ...DEFAULT_SETTINGS, restirMethod: "bdpt", maxBounces: 3 },
      scene: scene(),
      bdpt: null,
      bdptPending: false,
      bdptInitialization: null,
      bdptGeneration: 0,
      sceneLayoutFor: () => ({}),
    });
    renderer.prepareBdpt({ width: 4, height: 4 });
    await renderer.bdptInitialization;
    expect(vi.mocked(createBdptRuntime).mock.lastCall.slice(7)).toEqual([
      maxVertices,
      reuseMaxVertices,
    ]);
  },
);
