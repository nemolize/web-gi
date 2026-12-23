import { cleanup, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AutomaticRuns } from "@/components/AutomaticRuns";
import { DEFAULT_CAMERA } from "@/gi/camera";
import {
  COMPARISON_MATRIX_BUDGET,
  COMPARISON_MATRIX_PROBE_BUDGET,
  DEFAULT_COMPARISON_MATRIX_REPEATS,
} from "@/gi/comparison-matrix";
import type { LinearComparisonReport } from "@/gi/comparison-session";
import { createComparisonSession } from "@/gi/comparison-session";
import { installDevHooks } from "@/gi/dev-hooks";
import { setAutoRun } from "@/gi/measurement-hooks";
import type { PerformanceMeasurement } from "@/gi/performance";
import { DEFAULT_SETTINGS } from "@/gi/settings";

const summary = (value: number) => ({
  mean: value,
  median: value,
  p95: value,
  min: value,
  max: value,
});

const measurement: PerformanceMeasurement = {
  measurement: {
    kind: "gpuTimestamp",
    frameMs: summary(33.1),
    passMs: { gi: summary(20), atrous: summary(13.1) },
    sampling: {
      windowMs: 5_010,
      callbacks: 151,
      sampled: 151,
      rejected: 0,
      coverage: 1,
      warmupFrames: 30,
      warmupBudgetMs: 6_000,
    },
  },
  presentation: {
    callbackIntervalMs: summary(33.18),
    vsyncBound: false,
    displayPeriodMs: null,
  },
  atrousVariant: "fallback",
  renderResolution: { width: 1080, height: 2208 },
};

const comparisonReport = {
  luminanceRatio: 1,
  relativeL2: 0.01234,
  meanAbsolute: 0.05678,
  maxAbsolute: 0.5,
  outliers: 2,
  pixels: 100,
  relativeByReference: [
    { from: 0, to: 0.001, channels: 10, relativeL2: 0.01, meanAbsolute: 0.04 },
    { from: 1, channels: 20, relativeL2: 0.00234, meanAbsolute: 0.06 },
  ],
  referenceDigest: "1a2b3c4d",
  label: "path-traced",
  mode: "path-traced" as const,
  requestedDurationMs: 5_000,
  actualDurationMs: 5_012,
  targetFrames: 240,
  referenceFrames: 2_048,
  referenceActualDurationMs: 25_600,
  context: {
    atrousVariant: "tiled-16" as const,
    scene: "classic" as const,
    maxBounces: 3,
    width: 640,
    height: 480,
    camera: {
      pos: { x: 0, y: 0, z: 2 },
      forward: { x: 0, y: 0, z: -1 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
      tanHalfFov: 0.25,
      aspect: 4 / 3,
    },
    settings: { ...DEFAULT_SETTINGS, mode: "path-traced" as const },
  },
} satisfies LinearComparisonReport;

const inertProps = () => ({
  accumFrames: 1,
  settings: DEFAULT_SETTINGS,
  measurePerformance: vi.fn(),
  runAutomaticComparison: vi.fn().mockResolvedValue(null),
  runAutomaticComparisonMatrix: vi.fn().mockResolvedValue({
    kind: "comparison-matrix",
    requestedReferenceFrames: 2_048,
    requestedDurationMs: 5_000,
    repeats: 0,
    runs: [],
  }),
});

const autoRun = () => globalThis.__gi?.autoRun();

const publishedReport = async () => {
  await waitFor(() => expect(autoRun()?.status).toBe("done"));
  const state = autoRun();
  if (state?.status !== "done") throw new Error("The run did not finish.");
  return JSON.parse(state.report);
};

beforeEach(() => {
  installDevHooks(
    vi.fn().mockResolvedValue(null),
    createComparisonSession(vi.fn(), vi.fn(), vi.fn(), () => null),
    {
      useScene: vi.fn(),
      configure: vi.fn(),
      setCamera: vi.fn(),
      accumFrames: vi.fn(),
      captureComposited: vi.fn(),
      sceneStats: vi.fn(),
      bvhVisitCensus: vi.fn(),
      meshProbe: vi.fn(),
      flareStrength: vi.fn(),
    },
  );
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
  setAutoRun({ status: "idle" });
  globalThis.__gi = undefined;
  vi.restoreAllMocks();
});

describe("AutomaticRuns", () => {
  it("exposes the three-run capture through window.__gi", async () => {
    const measurePerformance = vi.fn().mockResolvedValue(measurement);
    render(
      <AutomaticRuns
        {...inertProps()}
        measurePerformance={measurePerformance}
      />,
    );

    const result = await globalThis.__gi?.measurePerformance?.();

    expect(measurePerformance).toHaveBeenCalledTimes(3);
    expect(result?.capture.aggregate.gpuFrameMs?.medianRun).toBeCloseTo(33.1);
    expect(JSON.parse(result?.report ?? "")).toMatchObject({
      schemaVersion: 3,
      runCount: 3,
      renderResolution: { width: 1080, height: 2208 },
    });
  });

  it("forwards the progress callback of a scripted capture", async () => {
    const progress = { phase: "sampling", elapsedMs: 1, durationMs: 5_000 };
    const measurePerformance = vi
      .fn()
      .mockImplementation(async (onProgress) => {
        onProgress?.(progress);
        return measurement;
      });
    render(
      <AutomaticRuns
        {...inertProps()}
        measurePerformance={measurePerformance}
      />,
    );
    const onProgress = vi.fn();

    await globalThis.__gi?.measurePerformance?.(onProgress);

    expect(onProgress).toHaveBeenCalledTimes(3);
    expect(onProgress).toHaveBeenCalledWith(progress);
  });

  it("refuses a scripted capture while an automatic run is in progress", async () => {
    const measurePerformance = vi.fn();
    setAutoRun({ status: "running", progress: null });
    render(
      <AutomaticRuns
        {...inertProps()}
        measurePerformance={measurePerformance}
      />,
    );

    await expect(globalThis.__gi?.measurePerformance?.()).rejects.toThrow(
      "An automatic run is in progress.",
    );
    expect(measurePerformance).not.toHaveBeenCalled();
  });

  it("removes its hooks when it unmounts", () => {
    const { unmount } = render(<AutomaticRuns {...inertProps()} />);
    expect(globalThis.__gi?.measurePerformance).toBeTypeOf("function");

    unmount();

    expect(globalThis.__gi?.measurePerformance).toBeUndefined();
    expect(globalThis.__gi?.autoRun).toBeTypeOf("function");
  });

  it("starts one three-run capture when automatic measurement is requested", async () => {
    const measurePerformance = vi.fn().mockResolvedValue(measurement);
    const props = { ...inertProps(), measurePerformance, autoMeasure: true };
    const { rerender } = render(
      <StrictMode>
        <AutomaticRuns {...props} />
      </StrictMode>,
    );

    const report = await publishedReport();
    expect(report).toMatchObject({ runCount: 3, atrousVariant: "fallback" });
    expect(measurePerformance).toHaveBeenCalledTimes(3);
    rerender(
      <StrictMode>
        <AutomaticRuns {...props} />
      </StrictMode>,
    );
    await waitFor(() => expect(measurePerformance).toHaveBeenCalledTimes(3));
  });

  it("reports a failed automatic capture", async () => {
    render(
      <AutomaticRuns
        {...inertProps()}
        measurePerformance={vi.fn().mockRejectedValue(new Error("stopped"))}
        autoMeasure
      />,
    );

    await waitFor(() =>
      expect(autoRun()).toEqual({ status: "error", message: "stopped" }),
    );
  });

  it("keeps a failed run readable after the component unmounts", async () => {
    const { unmount } = render(
      <AutomaticRuns
        {...inertProps()}
        measurePerformance={vi.fn().mockRejectedValue(new Error("lost"))}
        autoMeasure
      />,
    );
    await waitFor(() => expect(autoRun()?.status).toBe("error"));

    unmount();

    expect(autoRun()).toEqual({ status: "error", message: "lost" });
  });

  it("runs nothing when no automatic run is requested", async () => {
    const props = inertProps();
    render(<AutomaticRuns {...props} />);

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(autoRun()).toEqual({ status: "idle" });
    expect(props.measurePerformance).not.toHaveBeenCalled();
    expect(props.runAutomaticComparison).not.toHaveBeenCalled();
  });

  it("automates a fixed-size reference and equal-time comparison once", async () => {
    const automaticComparisonReport = {
      ...comparisonReport,
      referenceFrames: 1_024,
      referenceActualDurationMs: 12_800,
    };
    const runAutomaticComparison = vi
      .fn()
      .mockResolvedValue(automaticComparisonReport);
    render(
      <StrictMode>
        <AutomaticRuns
          {...inertProps()}
          runAutomaticComparison={runAutomaticComparison}
          autoCompareMode="path-traced"
          settings={{ ...DEFAULT_SETTINGS, mode: "reference" }}
        />
      </StrictMode>,
    );

    const copied = await publishedReport();
    expect(runAutomaticComparison).toHaveBeenCalledOnce();
    expect(runAutomaticComparison).toHaveBeenCalledWith(
      "path-traced",
      1_024,
      5_000,
    );
    expect(copied).toMatchObject({
      schemaVersion: 3,
      mode: "path-traced",
      referenceFrames: 1_024,
      targetFrames: 240,
      relativeL2: 0.01234,
      referenceDigest: "1a2b3c4d",
    });
    const bands = copied.relativeByReference;
    expect(bands).toHaveLength(2);
    expect(bands.at(-1)).not.toHaveProperty("to");
  });

  it("reports an automatic comparison failure", async () => {
    render(
      <AutomaticRuns
        {...inertProps()}
        runAutomaticComparison={vi
          .fn()
          .mockRejectedValue(new Error("Render settings changed"))}
        autoCompareMode="restir"
        settings={{ ...DEFAULT_SETTINGS, mode: "reference" }}
      />,
    );

    await waitFor(() =>
      expect(autoRun()).toEqual({
        status: "error",
        message: "Render settings changed",
      }),
    );
  });

  it("publishes the matrix progress while it runs", async () => {
    let finish: (() => void) | undefined;
    const entry = { label: "classic/front" };
    const runAutomaticComparisonMatrix = vi
      .fn()
      .mockImplementation(async (_frames, _duration, _repeats, onProgress) => {
        onProgress({ runIndex: 1, totalRuns: 6, entry, phase: "reference" });
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return { kind: "comparison-matrix", runs: [] };
      });
    render(
      <AutomaticRuns
        {...inertProps()}
        runAutomaticComparisonMatrix={runAutomaticComparisonMatrix}
        autoCompareMode="matrix"
        settings={{ ...DEFAULT_SETTINGS, mode: "reference" }}
      />,
    );

    await waitFor(() =>
      expect(autoRun()).toEqual({
        status: "running",
        progress: { runIndex: 1, totalRuns: 6, entry, phase: "reference" },
      }),
    );
    finish?.();
    await publishedReport();
  });

  it("automates and publishes the paired comparison matrix once", async () => {
    const pathTracedReport = {
      ...comparisonReport,
      referenceFrames: 1_024,
      referenceActualDurationMs: 12_800,
    };
    const restirReport = {
      ...pathTracedReport,
      label: "restir",
      mode: "restir" as const,
      relativeL2: pathTracedReport.relativeL2 / 2,
      context: {
        ...comparisonReport.context,
        settings: { ...DEFAULT_SETTINGS, mode: "restir" as const },
      },
    };
    const matrixReport = {
      kind: "comparison-matrix" as const,
      requestedReferenceFrames: 1_024,
      requestedDurationMs: 5_000,
      repeats: 1,
      runs: [
        {
          label: "classic/front",
          scene: "classic" as const,
          cameraLabel: "front",
          cameraIndex: 0,
          camera: DEFAULT_CAMERA,
          repeat: 0,
          runOrder: ["restir", "path-traced"] as const,
          comparisons: {
            restir: restirReport,
            "path-traced": pathTracedReport,
          },
        },
      ],
    };
    const runAutomaticComparisonMatrix = vi
      .fn()
      .mockImplementation(async (_frames, _duration, _repeats, onProgress) => {
        onProgress({
          runIndex: 1,
          totalRuns: 1,
          entry: matrixReport.runs[0],
          phase: "reference",
        });
        return matrixReport;
      });

    render(
      <AutomaticRuns
        {...inertProps()}
        runAutomaticComparisonMatrix={runAutomaticComparisonMatrix}
        autoCompareMode="matrix"
        settings={{ ...DEFAULT_SETTINGS, mode: "reference" }}
      />,
    );

    const copied = await publishedReport();
    expect(runAutomaticComparisonMatrix).toHaveBeenCalledOnce();
    expect(runAutomaticComparisonMatrix).toHaveBeenCalledWith(
      1_024,
      5_000,
      DEFAULT_COMPARISON_MATRIX_REPEATS,
      expect.any(Function),
    );
    expect(copied).toMatchObject({
      schemaVersion: 3,
      kind: "comparison-matrix",
      requestedReferenceFrames: 1_024,
      runs: [{ label: "classic/front" }],
    });
    expect(copied.summary.byScene).toHaveLength(1);
    expect(copied.summary.byScene[0]?.scope).toBe("classic");
    expect(copied.summary.byScene[0]?.tallies.relativeL2.wins).toEqual({
      restir: 1,
      "path-traced": 0,
    });
  });

  it.each([
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, ""],
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, "duration=5"],
    [
      "matrix" as const,
      { ...COMPARISON_MATRIX_BUDGET, durationMs: 10_000 },
      "duration=10",
    ],
    [
      "matrix" as const,
      {
        ...COMPARISON_MATRIX_BUDGET,
        durationMs: 20_000,
        referenceFrames: 2048,
        repeats: 8,
      },
      "duration=20&reference=2048&repeats=8",
    ],
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, "duration=1"],
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, "duration=10.0"],
    ["probe" as const, COMPARISON_MATRIX_PROBE_BUDGET, "duration=20"],
    [
      "matrix" as const,
      { ...COMPARISON_MATRIX_BUDGET, repeats: 8 },
      "repeats=8",
    ],
    [
      "matrix" as const,
      { ...COMPARISON_MATRIX_BUDGET, repeats: 12 },
      "repeats=12",
    ],
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, "repeats=3"],
    ["probe" as const, COMPARISON_MATRIX_PROBE_BUDGET, "repeats=8"],
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, "reference=1024"],
    [
      "matrix" as const,
      { ...COMPARISON_MATRIX_BUDGET, referenceFrames: 2048 },
      "reference=2048",
    ],
    [
      "matrix" as const,
      { ...COMPARISON_MATRIX_BUDGET, referenceFrames: 4096, repeats: 8 },
      "reference=4096&repeats=8",
    ],
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, "reference=512"],
    ["matrix" as const, COMPARISON_MATRIX_BUDGET, "reference=2048.0"],
    [
      "probe" as const,
      COMPARISON_MATRIX_PROBE_BUDGET,
      "reference=4096&repeats=8",
    ],
  ])(
    "runs %s on its own budget with %s and %s",
    async (preset, budget, query) => {
      window.history.replaceState({}, "", `?preset=${preset}&${query}`);
      const runAutomaticComparisonMatrix = vi.fn().mockResolvedValue({
        kind: "comparison-matrix" as const,
        requestedReferenceFrames: budget.referenceFrames,
        requestedDurationMs: budget.durationMs,
        repeats: budget.repeats,
        runs: [],
      });

      render(
        <AutomaticRuns
          {...inertProps()}
          runAutomaticComparisonMatrix={runAutomaticComparisonMatrix}
          autoCompareMode={preset}
          settings={{ ...DEFAULT_SETTINGS, mode: "reference" }}
        />,
      );

      await waitFor(() => {
        expect(runAutomaticComparisonMatrix).toHaveBeenCalledWith(
          budget.referenceFrames,
          budget.durationMs,
          budget.repeats,
          expect.any(Function),
        );
      });

      const copied = await publishedReport();
      expect(copied.requestedReferenceFrames).toBe(budget.referenceFrames);
      expect(copied.requestedDurationMs).toBe(budget.durationMs);
      expect(copied.repeats).toBe(budget.repeats);
      const params = new URLSearchParams(query);
      const repeats = params.get("repeats") ?? "";
      const reference = params.get("reference") ?? "";
      const duration = params.get("duration") ?? "";
      expect(new URL(copied.url).searchParams.get("duration")).toBe(
        preset === "matrix" && ["5", "10", "20"].includes(duration)
          ? duration
          : null,
      );
      expect(new URL(copied.url).searchParams.get("reference")).toBe(
        preset === "matrix" && ["1024", "2048", "4096"].includes(reference)
          ? reference
          : null,
      );
      expect(new URL(copied.url).searchParams.get("repeats")).toBe(
        preset === "matrix" && ["8", "12"].includes(repeats) ? repeats : null,
      );
    },
  );
});
