import { describe, expect, it, vi } from "vitest";

import {
  assembleRendererPipelines,
  requestStartupPipelines,
  runCompletionBatches,
} from "@/gi/renderer";
import { DEFAULT_SETTINGS, type RenderSettings } from "@/gi/settings";

const layouts = {
  capture: { label: "capture" },
  meter: { label: "meter" },
  gbuffer: { label: "gbuffer" },
  gbufferRaster: { label: "gbuffer-raster" },
  resample: { label: "resample" },
  spatial: { label: "spatial" },
  shade: { label: "shade" },
  pathTrace: { label: "path-trace" },
  reference: { label: "reference" },
  temporal: { label: "temporal" },
  atrous: { label: "atrous" },
  lightingGbuffer: { label: "lighting-gbuffer" },
  upsample: { label: "lighting-upsample" },
  upsampleFallback: { label: "lighting-fallback" },
  taa: { label: "taa" },
  presentRestir: { label: "present-restir" },
  presentReference: { label: "present-reference" },
};

describe("optional renderer pipelines", () => {
  it("defers the path-trace pipeline until its getter is requested", () => {
    const compute = vi.fn((label: string) => ({ label }));
    const present = vi.fn((label: string) => ({ label }));
    const pipelines = assembleRendererPipelines(
      layouts,
      true,
      compute,
      present,
    );

    expect(compute).not.toHaveBeenCalledWith(
      "path-trace",
      expect.any(String),
      expect.anything(),
    );
    expect(pipelines.getPathTracePipeline()).toEqual({ label: "path-trace" });
    expect(pipelines.getPathTracePipeline()).toEqual({ label: "path-trace" });
    expect(
      compute.mock.calls.filter(([label]) => label === "path-trace"),
    ).toHaveLength(1);
  });

  it("defers the reference pipeline until its getter is requested", () => {
    const compute = vi.fn((label: string) => ({ label }));
    const pipelines = assembleRendererPipelines(
      layouts,
      true,
      compute,
      (label: string) => ({ label }),
    );

    expect(compute.mock.calls.map(([label]) => label)).not.toContain(
      "reference",
    );
    expect(pipelines.getReferencePipeline()).toEqual({ label: "reference" });
    expect(pipelines.getReferencePipeline()).toBe(
      pipelines.getReferencePipeline(),
    );
    expect(
      compute.mock.calls.filter(([label]) => label === "reference"),
    ).toHaveLength(1);
  });
});

describe("startup pipeline requests", () => {
  const requested = (patch: Partial<RenderSettings>): string[] => {
    const compute = vi.fn((label: string) => ({ label }));
    const pipelines = assembleRendererPipelines(
      layouts,
      true,
      compute,
      (label: string) => ({ label }),
    );
    const eager = compute.mock.calls.length;
    requestStartupPipelines(pipelines, { ...DEFAULT_SETTINGS, ...patch });
    return compute.mock.calls.slice(eager).map(([label]) => label);
  };

  it("asks for the lighting pipelines the default settings dispatch", () => {
    expect(requested({})).toEqual([
      "lighting-gbuffer",
      "lighting-upsample",
      "lighting-fallback",
    ]);
  });

  it("asks only for the reference pipeline in reference mode", () => {
    expect(requested({ mode: "reference" })).toEqual(["reference"]);
  });

  it("adds the path-trace and TAA pipelines when selected", () => {
    const labels = requested({ mode: "path-traced", antiAliasing: "taa" });
    expect(labels).toContain("path-trace");
    expect(labels).toContain("taa");
  });

  it("asks for the extended spatial pipelines only where the frame dispatches them", () => {
    const extended = ["restir-gi-spatial-32", "restir-di-spatial-32"];
    expect(requested({ spatialSamples: 32 })).toEqual(
      expect.arrayContaining(extended),
    );
    for (const patch of [
      { mode: "path-traced" as const },
      { restirMethod: "bdpt" as const },
    ]) {
      expect(requested({ ...patch, spatialSamples: 32 })).not.toEqual(
        expect.arrayContaining(extended),
      );
    }
  });
});

describe("reference completion batching", () => {
  it("renders exact partial batches and drains once per batch", async () => {
    let completedFrames = 0;
    const waits: number[] = [];
    const validations: number[] = [];

    const completed = await runCompletionBatches(5, 4, {
      getFrameCount: () => completedFrames,
      renderFrame: () => {
        completedFrames += 1;
      },
      waitForSubmittedWork: () => {
        waits.push(completedFrames);
        return Promise.resolve();
      },
      validateAfterWait: () => validations.push(completedFrames),
    });

    expect(completed).toBe(true);
    expect(completedFrames).toBe(5);
    expect(waits).toEqual([4, 5]);
    expect(validations).toEqual([4, 5]);
  });

  it("stops without draining when rendering cannot advance", async () => {
    const waitForSubmittedWork = vi.fn(() => Promise.resolve());

    const completed = await runCompletionBatches(1, 4, {
      getFrameCount: () => 0,
      renderFrame: () => undefined,
      waitForSubmittedWork,
      validateAfterWait: () => undefined,
    });

    expect(completed).toBe(false);
    expect(waitForSubmittedWork).not.toHaveBeenCalled();
  });

  it("drains submitted work before returning from a partial stalled batch", async () => {
    let frameCount = 0;
    const waits: number[] = [];

    const completed = await runCompletionBatches(4, 4, {
      getFrameCount: () => frameCount,
      renderFrame: () => {
        if (frameCount < 2) frameCount += 1;
      },
      waitForSubmittedWork: () => {
        waits.push(frameCount);
        return Promise.resolve();
      },
      validateAfterWait: () => undefined,
    });

    expect(completed).toBe(false);
    expect(waits).toEqual([2]);
  });
});
