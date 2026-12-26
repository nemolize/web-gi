import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cameraBasis, cameraForScene, DEFAULT_CAMERA } from "@/gi/camera";
import {
  comparisonMatrixRuns,
  type LinearComparisonMatrixReport,
} from "@/gi/comparison-matrix";
import type { LinearComparisonReport } from "@/gi/comparison-session";
import type { DeviceLossInfo, RendererStats } from "@/gi/renderer";
import { reproFromSearch } from "@/gi/repro";
import { DEFAULT_SETTINGS, sceneChangePatch } from "@/gi/settings";
import type { WakeLockRequester } from "@/gi/wake-lock";
import type { RendererFactory, RendererHandle } from "@/hooks/useGiRenderer";
import {
  PERFORMANCE_CAPTURE_TIMEOUT_MS,
  useGiRenderer,
} from "@/hooks/useGiRenderer";

/** Even, so the run-order balance the schedule promises is observable here. */
const MATRIX_TEST_REPEATS = 2;
const MATRIX_TEST_RUNS = comparisonMatrixRuns(MATRIX_TEST_REPEATS);

type FakeRenderer = {
  readonly renderer: RendererHandle;
  readonly destroy: ReturnType<typeof vi.fn>;
  readonly compareReferenceAfter: ReturnType<
    typeof vi.fn<RendererHandle["compareReferenceAfter"]>
  >;
  readonly lose: (reason: GPUDeviceLostReason, message?: string) => void;
  readonly setStats: (patch: Partial<RendererStats>) => void;
  readonly statsReadCount: () => number;
};

const createFakeRenderer = (): FakeRenderer => {
  let resolveLoss: ((info: DeviceLossInfo) => void) | undefined;
  let lossResolved = false;
  const deviceLost = new Promise<DeviceLossInfo>((resolve) => {
    resolveLoss = resolve;
  });
  const lose = (reason: GPUDeviceLostReason, message = ""): void => {
    if (lossResolved) return;
    lossResolved = true;
    resolveLoss?.({ reason, message });
  };
  const destroy = vi.fn(() => {
    lose("destroyed", "Device was destroyed");
  });
  let stats: RendererStats = {
    width: 640,
    height: 480,
    lightingWidth: 320,
    lightingHeight: 240,
    buffers: [],
    accumFrames: 1,
    frameMs: 16,
    atrousVariant: "fallback",
    shownScene: "classic",
    presentedScene: "classic",
    meshTriangles: 0,
    meshBuildMs: null,
    sceneLoadFailure: null,
    meteredExposure: 1,
  };
  let statsReads = 0;
  const compareReferenceAfter = vi
    .fn<RendererHandle["compareReferenceAfter"]>()
    .mockResolvedValue(null);
  const renderer = {
    deviceLost,
    destroy,
    allocationError: null,
    get installedScene() {
      return stats.shownScene;
    },
    get presentedScene() {
      return stats.presentedScene;
    },
    activity: null,
    renderFrame: vi.fn(() => true),
    setSettings: vi.fn(),
    notifyCameraChanged: vi.fn(),
    supportsGpuTiming: false,
    setGpuTimingEnabled: vi.fn(),
    saveComparisonReferenceAfterFrames: vi.fn().mockResolvedValue(true),
    compareReferenceAfter,
    releaseComparisonResources: vi.fn(),
    cancelComparison: vi.fn(),
    takeGpuSamples: vi.fn(() => []),
    get stats() {
      statsReads += 1;
      return stats;
    },
  } satisfies RendererHandle;

  return {
    renderer,
    destroy,
    compareReferenceAfter,
    lose,
    setStats: (patch) => {
      stats = { ...stats, ...patch };
    },
    statsReadCount: () => statsReads,
  };
};

interface RendererHarnessProps {
  readonly rendererFactory: RendererFactory;
}

const RendererHarness = ({ rendererFactory }: RendererHarnessProps) => {
  const {
    canvasRef,
    status,
    errorMessage,
    errorReport,
    retryRenderer,
    updateSettings,
    measurePerformance,
    runAutomaticComparison,
    runAutomaticComparisonMatrix,
    resetView,
    updateCamera,
    reproductionUrl,
  } = useGiRenderer(rendererFactory);
  const [copied, setCopied] = useState<string | null>(null);
  const [capturedCallbacks, setCapturedCallbacks] = useState<number | null>(
    null,
  );
  const [performanceProgress, setPerformanceProgress] = useState("");
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [matrixCases, setMatrixCases] = useState<number | null>(null);
  const [matrixReport, setMatrixReport] =
    useState<LinearComparisonMatrixReport | null>(null);
  const [matrixProgress, setMatrixProgress] = useState<string | null>(null);

  return (
    <>
      <canvas ref={canvasRef} />
      <output data-testid="status">{status}</output>
      <output data-testid="error">{errorMessage}</output>
      <output data-testid="report">{errorReport}</output>
      <button
        type="button"
        onClick={() => updateSettings({ resolutionScale: 0.5 })}
      >
        Lower resolution
      </button>
      <button type="button" onClick={() => updateSettings({ scene: "bistro" })}>
        Pick Bistro
      </button>
      <button type="button" onClick={retryRenderer}>
        Retry
      </button>
      <button type="button" onClick={() => setCopied(reproductionUrl())}>
        Copy link
      </button>
      <output data-testid="link">{copied}</output>
      <button type="button" onClick={resetView}>
        Reset view
      </button>
      <button
        type="button"
        onClick={() => updateCamera((camera) => ({ ...camera, yaw: -1 }))}
      >
        Turn camera
      </button>
      <button
        type="button"
        onClick={() => {
          void runAutomaticComparison("path-traced", 2_048, 5_000).catch(
            (error: unknown) => {
              setCaptureError(
                error instanceof Error ? error.message : String(error),
              );
            },
          );
        }}
      >
        Auto compare
      </button>
      <button
        type="button"
        onClick={() => {
          const progress: string[] = [];
          void runAutomaticComparisonMatrix(
            2_048,
            5_000,
            MATRIX_TEST_REPEATS,
            ({ runIndex, totalRuns, entry, phase }) => {
              progress.push(
                `${String(runIndex)}/${String(totalRuns)} ${entry.label}#${String(entry.repeat)} ${phase}`,
              );
            },
          ).then((report) => {
            setMatrixCases(report.runs.length);
            setMatrixReport(report);
            setMatrixProgress(progress.join("\n"));
          });
        }}
      >
        Auto compare matrix
      </button>
      <button
        type="button"
        onClick={() => {
          void measurePerformance((progress) =>
            setPerformanceProgress(JSON.stringify(progress)),
          )
            .then((measurement) => {
              setCapturedCallbacks(measurement.measurement.sampling.callbacks);
            })
            .catch((error: unknown) => {
              setCaptureError(
                error instanceof Error ? error.message : String(error),
              );
            });
        }}
      >
        Measure
      </button>
      <output data-testid="captured-callbacks">{capturedCallbacks}</output>
      <output data-testid="performance-progress">{performanceProgress}</output>
      <output data-testid="capture-error">{captureError}</output>
      <output data-testid="matrix-cases">{matrixCases}</output>
      <output data-testid="matrix-progress">{matrixProgress}</output>
      <output data-testid="matrix-report">
        {matrixReport === null ? null : JSON.stringify(matrixReport)}
      </output>
    </>
  );
};

describe("useGiRenderer", () => {
  const linkedCamera = { ...DEFAULT_CAMERA, yaw: 1.25, radius: 2.5 };
  const linkedSearch = `?${new URLSearchParams({
    repro: JSON.stringify({
      settings: { ...DEFAULT_SETTINGS, scene: "bistro", mode: "reference" },
      camera: linkedCamera,
    }),
  }).toString()}`;

  beforeEach(() => {
    let frame = 0;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => ++frame),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ["bistro", "outdoor"],
    ["sponza", "sponza"],
  ] as const)(
    "reconciles a Bistro failure when the picker is on %s",
    async (selectedScene, expectedScene) => {
      const fake = createFakeRenderer();
      const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
      let nextFrame: FrameRequestCallback | null = null;
      vi.stubGlobal(
        "requestAnimationFrame",
        vi.fn((callback: FrameRequestCallback) => {
          nextFrame = callback;
          return 1;
        }),
      );
      const advance = (at: number) => act(() => nextFrame?.(at));
      const SceneHarness = () => {
        const { canvasRef, settings, status, updateSettings } =
          useGiRenderer(create);
        return (
          <>
            <canvas ref={canvasRef} />
            <output aria-label="Renderer status">{status}</output>
            <output aria-label="Selected scene">{settings.scene}</output>
            <output aria-label="Light">
              {[
                settings.autoExposure,
                settings.exposure,
                settings.sunHour,
                settings.latitudeDeg,
              ].join()}
            </output>
            <button
              type="button"
              onClick={() =>
                updateSettings(sceneChangePatch("sanFrancisco", settings))
              }
            >
              San Francisco
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ scene: "bistro" })}
            >
              Bistro
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ scene: "sponza" })}
            >
              Sponza
            </button>
          </>
        );
      };
      render(<SceneHarness />);
      await waitFor(() =>
        expect(screen.getByLabelText("Renderer status")).toHaveTextContent(
          "running",
        ),
      );
      const selection = screen.getByLabelText("Selected scene");
      const pickBistro = () =>
        fireEvent.click(screen.getByRole("button", { name: "Bistro" }));
      pickBistro();
      // During a BDPT frame, the newer pick may still be queued in the renderer.
      if (selectedScene === "sponza")
        fireEvent.click(screen.getByRole("button", { name: "Sponza" }));
      expect(selection).toHaveTextContent(selectedScene);
      fake.setStats({
        shownScene: "outdoor",
        sceneLoadFailure: { scene: "bistro", message: "Model load failed" },
      });

      advance(500);
      expect(selection).toHaveTextContent(expectedScene);

      pickBistro();
      advance(1000);
      expect(selection).toHaveTextContent("bistro");

      const light = screen.getByLabelText("Light");
      const before = light.textContent;
      fireEvent.click(screen.getByRole("button", { name: "San Francisco" }));
      expect(light.textContent).not.toBe(before);
      fake.setStats({
        shownScene: "outdoor",
        sceneLoadFailure: {
          scene: "sanFrancisco",
          message: "Model load failed",
        },
      });
      advance(1500);
      expect(light.textContent).toBe(before);
    },
  );

  it("creates the renderer with settings from the benchmark preset", async () => {
    window.history.replaceState(
      null,
      "",
      "/?preset=heavy&mode=path-traced&measure=auto",
    );
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    expect(create.mock.calls[0]?.[1]).toMatchObject({
      scene: "manyLights",
      mode: "path-traced",
      diCandidates: 32,
      spatialSamples: 8,
      maxBounces: 6,
      resolutionScale: 0.75,
    });
  });

  it("applies settings changed while renderer creation is pending", async () => {
    const fake = createFakeRenderer();
    let resolveCreation: ((renderer: RendererHandle) => void) | undefined;
    const create = vi.fn<RendererFactory>(
      () =>
        new Promise((resolve) => {
          resolveCreation = resolve;
        }),
    );

    render(<RendererHarness rendererFactory={create} />);
    fireEvent.click(screen.getByRole("button", { name: "Lower resolution" }));

    await act(async () => {
      resolveCreation?.(fake.renderer);
    });

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    expect(fake.renderer.setSettings).toHaveBeenCalledWith(
      expect.objectContaining({ resolutionScale: 0.5 }),
    );
  });

  it("stops after device loss and retries with the current settings", async () => {
    const first = createFakeRenderer();
    const second = createFakeRenderer();
    const create = vi.fn<RendererFactory>();
    create
      .mockResolvedValueOnce(first.renderer)
      .mockResolvedValueOnce(second.renderer);

    render(<RendererHarness rendererFactory={create} />);

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Lower resolution" }));

    await act(async () => {
      first.setStats({ accumFrames: 42 });
      first.lose("unknown", "GPU reset");
      await first.renderer.deviceLost;
    });

    expect(screen.getByTestId("status")).toHaveTextContent("error");
    expect(screen.getByTestId("error")).toHaveTextContent(
      "The WebGPU device was lost: GPU reset",
    );
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(screen.getByTestId("report")).toHaveTextContent("GPU reset");
    expect(screen.getByTestId("report")).toHaveTextContent('"accumFrames":42');
    expect(first.destroy).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]?.[1].resolutionScale).toBe(0.5);
  });

  it("keeps a compile-time loss event in the failure report once", async () => {
    const first = createFakeRenderer();
    const second = createFakeRenderer();
    const event =
      'BDPT_DEVICE_LOST {"phase":"createComputePipelineAsync","pipeline":"bdpt-spatial","workgroupSize":1,"attempt":2,"maxVertices":10,"reason":"unknown","message":"gone"}';
    const create = vi.fn<RendererFactory>();
    create
      .mockImplementationOnce((_canvas, _settings, report) => {
        void first.renderer.deviceLost.then(() => report?.(event));
        return Promise.resolve(first.renderer);
      })
      .mockResolvedValueOnce(second.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    await act(async () => {
      first.lose("unknown", "gone");
      await first.renderer.deviceLost;
    });

    expect(screen.getByTestId("status")).toHaveTextContent("error");
    const occurrences = screen
      .getByTestId("report")
      .textContent?.split("BDPT_DEVICE_LOST ").length;
    expect(occurrences).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("uses the latest renderer factory on retry", async () => {
    const first = createFakeRenderer();
    const second = createFakeRenderer();
    const initialFactory = vi.fn<RendererFactory>();
    const updatedFactory = vi.fn<RendererFactory>();
    initialFactory.mockResolvedValueOnce(first.renderer);
    updatedFactory.mockResolvedValueOnce(second.renderer);

    const { rerender } = render(
      <RendererHarness rendererFactory={initialFactory} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );

    rerender(<RendererHarness rendererFactory={updatedFactory} />);
    expect(initialFactory).toHaveBeenCalledTimes(1);
    expect(updatedFactory).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(updatedFactory).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
  });

  it.each([0, 2000])(
    "allows slow rendering with initial frame time %s to complete capture",
    async (initialFrameMs) => {
      const fake = createFakeRenderer();
      fake.setStats({ frameMs: initialFrameMs });
      const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
      let nextFrame: FrameRequestCallback | null = null;
      vi.stubGlobal(
        "requestAnimationFrame",
        vi.fn((callback: FrameRequestCallback) => {
          nextFrame = callback;
          return 1;
        }),
      );
      render(<RendererHarness rendererFactory={create} />);
      await waitFor(() =>
        expect(screen.getByTestId("status")).toHaveTextContent("running"),
      );
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      fireEvent.click(screen.getByRole("button", { name: "Measure" }));
      fake.setStats({ frameMs: 2000 });
      for (let index = 0; index < 34; index++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2000);
          const frame = nextFrame;
          nextFrame = null;
          frame?.((index + 1) * 2000);
        });
        // 2000ms frames cross the 6s warm-up cap on the 4th, so sampling is
        // already open well before the 30-frame count would have been reached.
        if (index === 5)
          expect(
            JSON.parse(
              screen.getByTestId("performance-progress").textContent ?? "{}",
            ),
          ).toMatchObject({ phase: "sampling" });
      }
      expect(screen.getByTestId("capture-error")).toBeEmptyDOMElement();
      expect(screen.getByTestId("captured-callbacks")).toHaveTextContent("3");
    },
  );

  it("forwards recorder warmup and sampling progress", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        return 1;
      }),
    );
    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    const progress = () =>
      JSON.parse(
        screen.getByTestId("performance-progress").textContent ?? "{}",
      );
    expect(progress()).toEqual({
      phase: "warmup",
      completedFrames: 0,
      totalFrames: 30,
      elapsedMs: 0,
      budgetMs: 480,
    });
    const advance = (at: number) =>
      act(() => {
        const frame = nextFrame;
        nextFrame = null;
        frame?.(at);
      });
    // Whole milliseconds: `performance.now()` returns a fractional origin, and
    // differencing two offsets from it leaves the elapsed values a rounding
    // step away from the round numbers these assertions name.
    const start = Math.ceil(performance.now());
    // The fake renderer reports 16ms frames, so the budget is 30 x 16 = 480ms
    // and these 500ms frames cross it rather than reaching the frame count.
    advance(start + 500);
    expect(progress()).toEqual({
      phase: "warmup",
      completedFrames: 1,
      totalFrames: 30,
      elapsedMs: 0,
      budgetMs: 480,
    });
    advance(start + 1000);
    expect(progress()).toMatchObject({ phase: "warmup", completedFrames: 2 });
    expect(progress().elapsedMs).toBeCloseTo(500);
    // The minimum frame count is met and the budget is spent: the next frame
    // sets the window origin instead of warming up again.
    advance(start + 1500);
    expect(progress()).toEqual({
      phase: "sampling",
      elapsedMs: 0,
      durationMs: 5000,
    });
    advance(start + 2000);
    expect(progress().elapsedMs).toBeCloseTo(500);
  });

  it("captures every rendered frame over the measurement window", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    let frameId = 0;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        frameId += 1;
        return frameId;
      }),
    );

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));

    // The window only opens after the warm-up frames and the one that sets its
    // origin, so the loop has to outlast both before it covers 5s of capture.
    act(() => {
      for (let now = 0; now <= 11_000; now += 40) {
        const frame = nextFrame;
        nextFrame = null;
        frame?.(now);
      }
    });

    await waitFor(() =>
      expect(screen.getByTestId("captured-callbacks")).toHaveTextContent("125"),
    );
  });

  it("does not count animation callbacks while GPU submission is blocked", async () => {
    const fake = createFakeRenderer();
    vi.mocked(fake.renderer.renderFrame).mockReturnValue(false);
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        return 1;
      }),
    );
    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    act(() => {
      for (let now = 0; now <= 11_000; now += 40) {
        const frame = nextFrame;
        nextFrame = null;
        frame?.(now);
      }
    });
    expect(screen.getByTestId("captured-callbacks")).toBeEmptyDOMElement();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERFORMANCE_CAPTURE_TIMEOUT_MS + 1);
    });
    expect(screen.getByTestId("capture-error")).toHaveTextContent("timed out");
  });

  it("keeps stats snapshots on the throttled cadence while idle", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        return 1;
      }),
    );

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );

    act(() => {
      for (let now = 0; now <= 256; now += 16) {
        const frame = nextFrame;
        nextFrame = null;
        frame?.(now);
      }
    });

    expect(fake.renderer.renderFrame).toHaveBeenCalledTimes(17);
    expect(fake.statsReadCount()).toBe(1);
  });

  it("cancels a capture when render settings change", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    fireEvent.click(screen.getByRole("button", { name: "Lower resolution" }));

    await waitFor(() =>
      expect(screen.getByTestId("capture-error")).toHaveTextContent(
        "Performance capture stopped because the render settings changed.",
      ),
    );
  });

  it("cancels a capture when the render resolution changes", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        return 1;
      }),
    );

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));

    act(() => {
      const frame = nextFrame;
      nextFrame = null;
      frame?.(0);
    });
    fake.setStats({ width: 320 });
    act(() => {
      const frame = nextFrame;
      nextFrame = null;
      frame?.(40);
    });

    await waitFor(() =>
      expect(screen.getByTestId("capture-error")).toHaveTextContent(
        "Performance capture stopped because the render configuration changed.",
      ),
    );
  });

  it("captures slow BDPT frames through warmup without timing out", async () => {
    window.history.replaceState(null, "", "/?restir=bdpt");
    const fake = createFakeRenderer();
    fake.setStats({ frameMs: 2200 });
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        return 1;
      }),
    );
    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    for (let index = 0; index < 34; index++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2200);
        const frame = nextFrame;
        nextFrame = null;
        frame?.((index + 1) * 2200);
      });
    }
    expect(screen.getByTestId("capture-error")).toBeEmptyDOMElement();
    expect(screen.getByTestId("captured-callbacks")).toHaveTextContent("3");
  });

  it.each([16, 2000])(
    "cancels interrupted capture with latest frame time %s",
    async (frameMs) => {
      const fake = createFakeRenderer();
      const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
      let nextFrame: FrameRequestCallback | null = null;
      vi.stubGlobal(
        "requestAnimationFrame",
        vi.fn((callback: FrameRequestCallback) => {
          nextFrame = callback;
          return 1;
        }),
      );

      render(<RendererHarness rendererFactory={create} />);
      await waitFor(() =>
        expect(screen.getByTestId("status")).toHaveTextContent("running"),
      );
      fireEvent.click(screen.getByRole("button", { name: "Measure" }));

      act(() => {
        const frame = nextFrame;
        nextFrame = null;
        frame?.(0);
      });
      fake.setStats({ frameMs });
      act(() => {
        const frame = nextFrame;
        nextFrame = null;
        frame?.(2_000);
      });

      await waitFor(() =>
        expect(screen.getByTestId("capture-error")).toHaveTextContent(
          "Performance capture stopped because rendering was interrupted.",
        ),
      );
    },
  );

  it("cancels a capture when the page becomes hidden", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));

    await waitFor(() =>
      expect(screen.getByTestId("capture-error")).toHaveTextContent(
        "Performance capture stopped because the page was hidden.",
      ),
    );
    expect(fake.renderer.cancelComparison).toHaveBeenCalledWith(
      "Comparison stopped because the page was hidden.",
    );
  });

  it("times out when frames stop arriving", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERFORMANCE_CAPTURE_TIMEOUT_MS + 1_000);
    });

    expect(screen.getByTestId("capture-error")).toHaveTextContent(
      "Performance capture timed out before enough frames were rendered.",
    );
  });

  it("cancels a capture when the camera moves", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Measure" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset view" }));

    await waitFor(() =>
      expect(screen.getByTestId("capture-error")).toHaveTextContent(
        "Performance capture stopped because the camera moved.",
      ),
    );
  });

  it("frames London when its mesh is shown and restores the default when leaving", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        return 1;
      }),
    );
    const advance = (at: number) => act(() => nextFrame?.(at));
    render(<RendererHarness rendererFactory={create} />);
    const renderFrame = vi.mocked(fake.renderer.renderFrame);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    advance(500);
    expect(renderFrame).toHaveBeenLastCalledWith(DEFAULT_CAMERA);

    fake.setStats({ shownScene: "london" });
    advance(516);
    expect(renderFrame).toHaveBeenLastCalledWith(cameraForScene("london"));
    expect(cameraForScene("london").pitch).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Turn camera" }));
    advance(524);
    expect(renderFrame).toHaveBeenLastCalledWith(
      expect.objectContaining({ yaw: -1 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
    advance(532);
    expect(renderFrame).toHaveBeenLastCalledWith(cameraForScene("london"));

    fake.setStats({ shownScene: "classic" });
    advance(548);
    expect(renderFrame).toHaveBeenLastCalledWith(DEFAULT_CAMERA);
  });

  it("zooms from the switch and slows a drag against the scene's lens", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);
    let nextFrame: FrameRequestCallback | null = null;
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        nextFrame = callback;
        return 1;
      }),
    );
    const advance = (at: number) => act(() => nextFrame?.(at));
    const ZoomHarness = () => {
      const { canvasRef, status, setPinchMode } = useGiRenderer(create);
      return (
        <>
          <canvas ref={canvasRef} aria-label="View" />
          <output aria-label="Renderer status">{status}</output>
          <button type="button" onClick={() => setPinchMode("zoom")}>
            Zoom
          </button>
        </>
      );
    };
    render(<ZoomHarness />);
    await waitFor(() =>
      expect(screen.getByLabelText("Renderer status")).toHaveTextContent(
        "running",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Zoom" }));
    const canvas = screen.getByLabelText<HTMLCanvasElement>("View");
    canvas.setPointerCapture = () => undefined;
    canvas.hasPointerCapture = () => false;
    fireEvent.wheel(canvas, { deltaY: -400 });
    const pointer = { pointerId: 1, pointerType: "mouse" };
    fireEvent.pointerDown(canvas, { ...pointer, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(canvas, { ...pointer, clientX: 140, clientY: 100 });
    advance(500);

    const extentScale = Math.exp(-400 * 0.0015);
    const [camera] = vi.mocked(fake.renderer.renderFrame).mock.lastCall ?? [];
    expect(camera?.target).toEqual(DEFAULT_CAMERA.target);
    expect(camera?.fovY).toBeLessThan(DEFAULT_CAMERA.fovY);
    expect(camera?.yaw).toBeCloseTo(-40 * 0.005 * extentScale);
  });

  it("builds an exact reference before switching and releases readback resources", async () => {
    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Auto compare" }));

    await waitFor(() =>
      expect(
        fake.renderer.saveComparisonReferenceAfterFrames,
      ).toHaveBeenCalledWith(2_048),
    );
    expect(fake.renderer.setSettings).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "path-traced" }),
    );
    expect(fake.renderer.renderFrame).toHaveBeenCalledWith(DEFAULT_CAMERA);
    expect(fake.renderer.compareReferenceAfter).toHaveBeenCalledWith(
      "path-traced",
      5_000,
    );
    expect(vi.mocked(fake.renderer.renderFrame)).toHaveBeenCalledBefore(
      fake.compareReferenceAfter,
    );
    expect(fake.renderer.releaseComparisonResources).toHaveBeenCalledOnce();
  });

  it("shares one reference between both renderers in every matrix case", async () => {
    window.history.replaceState(null, "", "/?preset=matrix");
    const fake = createFakeRenderer();
    let currentSettings = DEFAULT_SETTINGS;
    let currentCamera = DEFAULT_CAMERA;
    vi.mocked(fake.renderer.setSettings).mockImplementation((settings) => {
      currentSettings = settings;
    });
    vi.mocked(fake.renderer.renderFrame).mockImplementation((camera) => {
      currentCamera = camera;
      return true;
    });
    fake.compareReferenceAfter.mockImplementation((label) => {
      if (label !== "restir" && label !== "path-traced") {
        throw new Error(`Unexpected comparison mode: ${label}`);
      }
      const mode = label;
      return Promise.resolve({
        luminanceRatio: 1,
        relativeL2: 0.01,
        meanAbsolute: 0.02,
        maxAbsolute: 0.5,
        outliers: 1,
        relativeByReference: [],
        referenceDigest: "00000000",
        pixels: 640 * 480,
        label,
        mode,
        requestedDurationMs: 5_000,
        actualDurationMs: 5_010,
        targetFrames: mode === "restir" ? 50 : 80,
        referenceFrames: 2_048,
        referenceActualDurationMs: 60_000,
        context: {
          atrousVariant: "tiled-16",
          scene: currentSettings.scene,
          maxBounces: currentSettings.maxBounces,
          width: 640,
          height: 480,
          camera: cameraBasis(currentCamera, 4 / 3),
          settings: currentSettings,
        },
      } satisfies LinearComparisonReport);
    });
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Auto compare matrix" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("matrix-cases")).toHaveTextContent(
        String(MATRIX_TEST_RUNS.length),
      ),
    );
    expect(
      fake.renderer.saveComparisonReferenceAfterFrames,
    ).toHaveBeenCalledTimes(MATRIX_TEST_RUNS.length);
    expect(fake.renderer.compareReferenceAfter).toHaveBeenCalledTimes(
      MATRIX_TEST_RUNS.length * 2,
    );
    // Pinned literally: deriving every expectation from the schedule would let a
    // regression in it mirror itself on both sides of the assertion.
    expect(fake.compareReferenceAfter.mock.calls.slice(0, 2)).toEqual([
      ["restir", 5_000],
      ["path-traced", 5_000],
    ]);
    expect(fake.compareReferenceAfter.mock.calls).toEqual(
      MATRIX_TEST_RUNS.flatMap((run) =>
        run.runOrder.map((mode) => [mode, 5_000]),
      ),
    );
    // Counts the runs from 1 and reports each run's three phases in order.
    expect(screen.getByTestId("matrix-progress")).toHaveTextContent(
      MATRIX_TEST_RUNS.flatMap((run, index) =>
        ["reference", ...run.runOrder].map(
          (phase) =>
            `${String(index + 1)}/${String(MATRIX_TEST_RUNS.length)} ${run.label}#${String(run.repeat)} ${phase}`,
        ),
      ).join(" "),
    );

    const saves = vi.mocked(fake.renderer.saveComparisonReferenceAfterFrames)
      .mock.invocationCallOrder;
    const comparisons = fake.compareReferenceAfter.mock.invocationCallOrder;
    for (let index = 0; index < saves.length; index++) {
      expect(saves[index]).toBeLessThan(comparisons[index * 2] ?? 0);
      expect(comparisons[index * 2]).toBeLessThan(
        comparisons[index * 2 + 1] ?? 0,
      );
      if (index + 1 < saves.length) {
        expect(comparisons[index * 2 + 1]).toBeLessThan(saves[index + 1] ?? 0);
      }
    }
    expect(fake.renderer.releaseComparisonResources).toHaveBeenCalledTimes(
      MATRIX_TEST_RUNS.length,
    );

    const matrix: unknown = JSON.parse(
      screen.getByTestId("matrix-report").textContent ?? "null",
    );
    expect(matrix).toMatchObject({
      repeats: MATRIX_TEST_REPEATS,
      runs: MATRIX_TEST_RUNS.map((entry) => ({
        label: entry.label,
        scene: entry.scene,
        camera: entry.camera,
        repeat: entry.repeat,
        runOrder: entry.runOrder,
        comparisons: {
          restir: {
            context: {
              scene: entry.scene,
              camera: JSON.parse(
                JSON.stringify(cameraBasis(entry.camera, 4 / 3)),
              ),
            },
          },
          "path-traced": {
            context: {
              scene: entry.scene,
              camera: JSON.parse(
                JSON.stringify(cameraBasis(entry.camera, 4 / 3)),
              ),
            },
          },
        },
      })),
    });
  });

  it("ignores the destroyed notification from renderer cleanup", async () => {
    const first = createFakeRenderer();
    const second = createFakeRenderer();
    const create = vi.fn<RendererFactory>();
    create
      .mockResolvedValueOnce(first.renderer)
      .mockResolvedValueOnce(second.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    await first.renderer.deviceLost;
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    expect(screen.getByTestId("error")).toBeEmptyDOMElement();
    expect(first.destroy).toHaveBeenCalled();
  });

  it("takes and releases a screen wake lock around an automatic comparison", async () => {
    const order: string[] = [];
    const release = vi.fn(() => {
      order.push("release");
      return Promise.resolve();
    });
    const request = vi.fn<WakeLockRequester["request"]>(() => {
      order.push("request");
      return Promise.resolve({ release });
    });
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });

    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Auto compare" }));

    await waitFor(() =>
      expect(fake.renderer.releaseComparisonResources).toHaveBeenCalled(),
    );

    expect(request).toHaveBeenCalledWith("screen");
    await waitFor(() => expect(order).toEqual(["request", "release"]));
  });

  it("leaves the screen alone while the renderer is merely running", async () => {
    const request = vi.fn<WakeLockRequester["request"]>(() =>
      Promise.resolve({ release: () => Promise.resolve() }),
    );
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });

    const fake = createFakeRenderer();
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
    fireEvent.click(screen.getByRole("button", { name: "Lower resolution" }));

    expect(request).not.toHaveBeenCalled();
  });

  it("releases the screen wake lock when a comparison fails", async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn<WakeLockRequester["request"]>(() =>
      Promise.resolve({ release }),
    );
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });

    const fake = createFakeRenderer();
    vi.mocked(
      fake.renderer.saveComparisonReferenceAfterFrames,
    ).mockResolvedValue(false);
    const create = vi.fn<RendererFactory>().mockResolvedValue(fake.renderer);

    render(<RendererHarness rendererFactory={create} />);
    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("running"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Auto compare" }));

    await waitFor(() => expect(release).toHaveBeenCalledOnce());
  });
  const startLinked = async () => {
    window.history.replaceState(null, "", linkedSearch);
    const fake = createFakeRenderer();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => frames.push(callback)),
    );
    render(
      <RendererHarness
        rendererFactory={vi.fn().mockResolvedValue(fake.renderer)}
      />,
    );
    await waitFor(() => expect(frames).not.toHaveLength(0));
    const step = () => act(() => frames.at(-1)?.(performance.now()));
    const copy = () => {
      fireEvent.click(screen.getByText("Copy link"));
      return screen.getByTestId("link").textContent;
    };
    return { fake, step, copy };
  };

  it("applies a linked camera once its scene is installed, not before", async () => {
    const { fake, step, copy } = await startLinked();

    fake.setStats({ shownScene: "outdoor" });
    step();
    expect(fake.renderer.renderFrame).toHaveBeenLastCalledWith(
      cameraForScene("outdoor"),
    );

    fake.setStats({ shownScene: "bistro" });
    step();
    expect(fake.renderer.renderFrame).toHaveBeenLastCalledWith(linkedCamera);
    expect(reproFromSearch(new URL(copy() ?? "").search)?.camera).toStrictEqual(
      linkedCamera,
    );
  });

  it("drops a linked camera once the viewer moves it", async () => {
    const { fake, step } = await startLinked();

    fireEvent.click(screen.getByText("Turn camera"));
    fake.setStats({ shownScene: "bistro" });
    step();

    expect(fake.renderer.renderFrame).not.toHaveBeenLastCalledWith(
      linkedCamera,
    );
  });
  const startRunning = async (search: string) => {
    window.history.replaceState(null, "", search);
    vi.useFakeTimers();
    const fake = createFakeRenderer();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => frames.push(callback)),
    );
    render(
      <RendererHarness
        rendererFactory={vi.fn().mockResolvedValue(fake.renderer)}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    const step = () => act(() => frames.at(-1)?.(performance.now() + 1_000));
    step();
    const turnAndSync = async () => {
      fireEvent.click(screen.getByText("Turn camera"));
      await act(() => vi.advanceTimersByTimeAsync(500));
    };
    return { fake, step, turnAndSync };
  };

  it("keeps the address in step with the camera", async () => {
    const { turnAndSync } = await startRunning("/");
    await turnAndSync();

    expect(reproFromSearch(window.location.search)?.camera?.yaw).toBe(-1);
  });

  it("leaves a benchmark's address alone", async () => {
    const { turnAndSync } = await startRunning("?compare=restir");
    await turnAndSync();

    expect(window.location.search).toBe("?compare=restir");
  });
  it.each(["Turn camera", "Lower resolution"])(
    "keeps a link whose scene failed to load until the viewer acts: %s",
    async (action) => {
      const { fake, step } = await startRunning(linkedSearch);

      fake.setStats({
        shownScene: "outdoor",
        presentedScene: "outdoor",
        sceneLoadFailure: { scene: "bistro", message: "offline" },
      });
      step();
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(window.location.search).toBe(linkedSearch);

      fireEvent.click(screen.getByText(action));
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(reproFromSearch(window.location.search)?.settings.scene).toBe(
        "outdoor",
      );
    },
  );
  it("follows the viewer past a picked scene that fails to load", async () => {
    const { fake, step, turnAndSync } = await startRunning("/");
    await turnAndSync();

    fireEvent.click(screen.getByText("Pick Bistro"));
    fireEvent.click(screen.getByText("Lower resolution"));
    fake.setStats({
      sceneLoadFailure: { scene: "bistro", message: "offline" },
    });
    step();
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(reproFromSearch(window.location.search)?.settings).toMatchObject({
      scene: "classic",
      resolutionScale: 0.5,
    });
  });
});
