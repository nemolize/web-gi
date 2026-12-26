import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { OrbitCamera } from "@/gi/camera";
import { cameraForScene, DEFAULT_CAMERA } from "@/gi/camera";
import type { NavigationMode, PinchMode } from "@/gi/camera-input";
import {
  COMPARISON_MATRIX_CASES,
  type ComparisonMatrixProgress,
  comparisonMatrixRuns,
  type LinearComparisonMatrixReport,
} from "@/gi/comparison-matrix";
import type { LinearComparisonReport } from "@/gi/comparison-session";
import { createFailureReporter } from "@/gi/diagnostics/failure-report";
import {
  createPerformanceRecorder,
  PERFORMANCE_CAPTURE_DURATION_MS,
  PERFORMANCE_WARMUP_FRAMES,
  performanceCaptureLimits,
  type PerformanceMeasurement,
  type PerformanceProgress,
  warmupBudgetMs,
} from "@/gi/performance";
import type { RendererActivity, RendererStats } from "@/gi/renderer";
import { GiRenderer, WebGpuUnsupportedError } from "@/gi/renderer";
import type { ComparisonMode, RenderSettings } from "@/gi/settings";
import { sceneRevertPatch } from "@/gi/settings";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import type { WakeLockSession } from "@/gi/wake-lock";
import { createWakeLockSession } from "@/gi/wake-lock";
import { useCameraNavigation } from "@/hooks/useCameraNavigation";
import { useReproductionLink } from "@/hooks/useReproductionLink";
import { initialSettings } from "@/utils/lastScene";

export type RendererStatus =
  "initializing" | "running" | "unsupported" | "error";

export type UseGiRenderer = {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly settings: RenderSettings;
  readonly updateSettings: (patch: Partial<RenderSettings>) => void;
  readonly stats: RendererStats;
  readonly activity: RendererActivity | null;
  readonly status: RendererStatus;
  readonly errorMessage: string | null;
  readonly errorReport: string | null;
  readonly measurePerformance: (
    onProgress?: (progress: PerformanceProgress) => void,
  ) => Promise<PerformanceMeasurement>;
  readonly runAutomaticComparison: (
    mode: ComparisonMode,
    referenceFrames: number,
    durationMs: number,
  ) => Promise<LinearComparisonReport | null>;
  readonly runAutomaticComparisonMatrix: (
    referenceFrames: number,
    durationMs: number,
    repeats: number,
    onProgress: (progress: ComparisonMatrixProgress) => void,
  ) => Promise<LinearComparisonMatrixReport>;
  readonly resetView: () => void;
  /** Null while the selected scene has no camera of its own yet. */
  readonly reproductionUrl: () => string | null;
  readonly updateCamera: (
    transform: (camera: OrbitCamera) => OrbitCamera,
  ) => void;
  readonly navigationMode: NavigationMode;
  readonly setNavigationMode: (mode: NavigationMode) => void;
  readonly pinchMode: PinchMode;
  readonly setPinchMode: (mode: PinchMode) => void;
  readonly getSceneFovY: () => number;
  readonly retryRenderer: () => void;
};

export type RendererHandle = Pick<
  GiRenderer,
  | "destroy"
  | "deviceLost"
  | "installedScene"
  | "presentedScene"
  | "allocationError"
  | "activity"
  | "notifyCameraChanged"
  | "renderFrame"
  | "setSettings"
  | "stats"
  | "supportsGpuTiming"
  | "setGpuTimingEnabled"
  | "saveComparisonReferenceAfterFrames"
  | "compareReferenceAfter"
  | "releaseComparisonResources"
  | "cancelComparison"
  | "takeGpuSamples"
>;

export type RendererFactory = (
  canvas: HTMLCanvasElement,
  settings: RenderSettings,
  report?: (line: string) => void,
) => Promise<RendererHandle>;

const createRenderer: RendererFactory = (canvas, settings, report) =>
  GiRenderer.create(canvas, settings, report);

const EMPTY_STATS: RendererStats = {
  width: 0,
  height: 0,
  lightingWidth: 0,
  lightingHeight: 0,
  buffers: [],
  accumFrames: 0,
  frameMs: 0,
  atrousVariant: null,
  shownScene: DEFAULT_SETTINGS.scene,
  presentedScene: null,
  meshTriangles: 0,
  meshBuildMs: null,
  sceneLoadFailure: null,
  meteredExposure: 1,
};

type ActiveMeasurement = {
  readonly recorder: ReturnType<typeof createPerformanceRecorder>;
  readonly resolve: (measurement: PerformanceMeasurement) => void;
  readonly reject: (error: Error) => void;
  timeoutId: number;
  readonly startedAt: number;
  deadline: number;
  readonly onTimeout: () => void;
  renderContext: Pick<
    PerformanceMeasurement,
    "atrousVariant" | "renderResolution"
  > | null;
  lastFrameAt: number | null;
  maxFrameGapMs: number;
  hasFrameTiming: boolean;
  readonly onProgress?: (progress: PerformanceProgress) => void;
  lastProgressAt: number;
  lastProgressPhase: PerformanceProgress["phase"];
};

const STATS_INTERVAL_MS = 250;
export const PERFORMANCE_CAPTURE_TIMEOUT_MS =
  performanceCaptureLimits(0).timeoutMs;

export const useGiRenderer = (
  rendererFactory: RendererFactory = createRenderer,
): UseGiRenderer => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<RendererHandle | null>(null);
  const rendererFactoryRef = useRef<RendererFactory>(rendererFactory);
  const cameraRef = useRef<OrbitCamera>(DEFAULT_CAMERA);
  const cameraPresetRef = useRef<OrbitCamera>(DEFAULT_CAMERA);

  const [settings, setSettings] = useState<RenderSettings>(() =>
    initialSettings(window.location.search),
  );
  const settingsRef = useRef<RenderSettings>(settings);
  const [activity, setActivity] = useState<RendererActivity | null>(null);
  const [stats, setStats] = useState<RendererStats>(EMPTY_STATS);
  const [status, setStatus] = useState<RendererStatus>("initializing");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorReport, setErrorReport] = useState<string | null>(null);
  const [rendererVersion, setRendererVersion] = useState(0);
  const measurementRef = useRef<ActiveMeasurement | null>(null);
  const wakeLockRef = useRef<WakeLockSession | null>(null);
  const {
    takeLinkedCamera,
    dropLinkedCamera,
    holdAddress,
    releaseAddress,
    reproductionUrl,
  } = useReproductionLink(
    canvasRef,
    settingsRef,
    cameraRef,
    rendererRef,
    status === "running",
  );

  const keepingScreenAwake = useCallback(
    async <T>(benchmark: () => Promise<T>): Promise<T> => {
      wakeLockRef.current ??= createWakeLockSession();
      const session = wakeLockRef.current;
      // Because a capture registers its frame callbacks synchronously, awaiting
      // the lock first would drop every frame rendered in that gap.
      const running = benchmark();
      void session.acquire();
      try {
        return await running;
      } finally {
        await session.release();
      }
    },
    [],
  );

  const cancelMeasurement = useCallback((message: string): void => {
    const measurement = measurementRef.current;
    if (measurement === null) return;
    measurementRef.current = null;
    window.clearTimeout(measurement.timeoutId);
    rendererRef.current?.setGpuTimingEnabled(false);
    measurement.reject(new Error(message));
  }, []);

  const setCamera = useCallback(
    (camera: OrbitCamera): void => {
      cancelMeasurement(
        "Performance capture stopped because the camera moved.",
      );
      cameraRef.current = camera;
      rendererRef.current?.notifyCameraChanged();
    },
    [cancelMeasurement],
  );

  useEffect(() => {
    rendererFactoryRef.current = rendererFactory;
  }, [rendererFactory]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;

    setActivity(null);
    const diagnostics = createFailureReporter();
    const captureFailure = (message: string, active: RendererHandle | null) => {
      setErrorReport(
        diagnostics.snapshot(
          message,
          settingsRef.current,
          active?.stats ?? null,
        ),
      );
    };
    let disposed = false;
    let animationFrame = 0;
    let renderer: RendererHandle | null = null;

    const start = async (): Promise<void> => {
      try {
        renderer = await rendererFactoryRef.current(
          canvas,
          settingsRef.current,
          diagnostics.record,
        );
        if (disposed) {
          renderer.destroy();
          return;
        }
        renderer.setSettings(settingsRef.current);
        rendererRef.current = renderer;
        setStats(EMPTY_STATS);
        setErrorMessage(null);
        setErrorReport(null);
        setStatus("running");

        const activeRenderer = renderer;
        void activeRenderer.deviceLost.then((info) => {
          if (
            disposed ||
            rendererRef.current !== activeRenderer ||
            info.reason === "destroyed"
          ) {
            return;
          }

          cancelAnimationFrame(animationFrame);
          cancelMeasurement(
            "Performance capture stopped because the GPU device was lost.",
          );
          rendererRef.current = null;
          captureFailure(
            `GPU device lost (${info.reason}): ${info.message}`,
            activeRenderer,
          );
          activeRenderer.destroy();
          const detail = info.message.trim();
          setErrorMessage(
            detail.length > 0
              ? `The WebGPU device was lost: ${detail}`
              : "The WebGPU device was lost unexpectedly.",
          );
          setStatus("error");
        });

        let lastStatsAt = 0;
        let lastReportedInstalledScene = EMPTY_STATS.shownScene;
        let lastPresentedScene: RendererStats["presentedScene"] =
          EMPTY_STATS.shownScene;
        let handledSceneLoadFailure: RendererStats["sceneLoadFailure"] = null;
        const loop = (now: number): void => {
          animationFrame = requestAnimationFrame(loop);
          const active = rendererRef.current;
          if (active === null) return;
          const installedScene = active.installedScene;
          const preset = cameraForScene(installedScene);
          if (preset !== cameraPresetRef.current) {
            cameraPresetRef.current = preset;
            setCamera(preset);
          }
          const linked = takeLinkedCamera(installedScene);
          if (linked !== null) setCamera(linked);
          const submitted = active.renderFrame(cameraRef.current);
          const presentedScene = active.presentedScene;
          // A renderer that cannot allocate its targets keeps running and keeps
          // drawing black, so the failure has to be pulled out of it explicitly.
          const failure = active.allocationError;
          if (failure !== null) {
            cancelAnimationFrame(animationFrame);
            cancelMeasurement(
              "Performance capture stopped because render targets could not be allocated.",
            );
            rendererRef.current = null;
            captureFailure(failure, active);
            active.destroy();
            setErrorMessage(failure);
            setStatus("error");
            return;
          }
          const measurement = measurementRef.current;
          const shouldUpdateStats =
            now - lastStatsAt > STATS_INTERVAL_MS ||
            installedScene !== lastReportedInstalledScene ||
            (presentedScene !== null && presentedScene !== lastPresentedScene);
          const currentStats =
            measurement !== null || shouldUpdateStats ? active.stats : null;
          if (measurement !== null && currentStats !== null && submitted) {
            const usable =
              currentStats.atrousVariant !== null &&
              currentStats.accumFrames > 0 &&
              currentStats.width > 0 &&
              currentStats.height > 0;
            const currentContext = usable
              ? {
                  atrousVariant: currentStats.atrousVariant,
                  renderResolution: {
                    width: currentStats.width,
                    height: currentStats.height,
                  },
                }
              : null;

            if (currentContext !== null) {
              const initialContext = measurement.renderContext;
              if (initialContext === null) {
                measurement.renderContext = currentContext;
              } else if (
                initialContext.atrousVariant !== currentContext.atrousVariant ||
                initialContext.renderResolution.width !==
                  currentContext.renderResolution.width ||
                initialContext.renderResolution.height !==
                  currentContext.renderResolution.height
              ) {
                cancelMeasurement(
                  "Performance capture stopped because the render configuration changed.",
                );
              } else if (
                measurement.hasFrameTiming &&
                measurement.lastFrameAt !== null &&
                now - measurement.lastFrameAt > measurement.maxFrameGapMs
              ) {
                cancelMeasurement(
                  "Performance capture stopped because rendering was interrupted.",
                );
              }
            }

            if (measurementRef.current === measurement) {
              if (
                currentContext !== null &&
                measurement.recorder.progress.phase === "warmup"
              ) {
                const limits = performanceCaptureLimits(currentStats.frameMs);
                if (
                  Number.isFinite(currentStats.frameMs) &&
                  currentStats.frameMs > 0
                )
                  measurement.hasFrameTiming = true;
                measurement.maxFrameGapMs = Math.max(
                  measurement.maxFrameGapMs,
                  limits.maxFrameGapMs,
                );
                const deadline = measurement.startedAt + limits.timeoutMs;
                if (deadline > measurement.deadline) {
                  measurement.deadline = deadline;
                  window.clearTimeout(measurement.timeoutId);
                  measurement.timeoutId = window.setTimeout(
                    measurement.onTimeout,
                    Math.max(0, deadline - performance.now()),
                  );
                }
              }
              measurement.lastFrameAt = now;
              // Drained every frame: leaving samples queued would attribute
              // them to whichever window happened to close next.
              const gpu = active.takeGpuSamples().at(-1) ?? null;
              const result = measurement.recorder.observe({
                at: now,
                callbackIntervalMs: currentStats.frameMs,
                accepted: currentContext !== null,
                gpu,
                gpuSupported: active.supportsGpuTiming,
              });
              if (measurement.onProgress) {
                const progress = measurement.recorder.progress;
                if (
                  now - measurement.lastProgressAt >= STATS_INTERVAL_MS ||
                  progress.phase !== measurement.lastProgressPhase ||
                  result !== null
                ) {
                  measurement.lastProgressAt = now;
                  measurement.lastProgressPhase = progress.phase;
                  measurement.onProgress(progress);
                }
              }
              if (result !== null) {
                const context = measurement.renderContext;
                measurementRef.current = null;
                window.clearTimeout(measurement.timeoutId);
                active.setGpuTimingEnabled(false);
                if (context === null) {
                  measurement.reject(
                    new Error(
                      "Performance capture ended before the renderer reported a usable frame.",
                    ),
                  );
                } else {
                  measurement.resolve({ ...result, ...context });
                }
              }
            }
          }
          if (shouldUpdateStats && currentStats !== null) {
            lastStatsAt = now;
            lastReportedInstalledScene = currentStats.shownScene;
            lastPresentedScene = currentStats.presentedScene;
            setStats(currentStats);
            const { shownScene, sceneLoadFailure } = currentStats;
            if (
              sceneLoadFailure !== null &&
              sceneLoadFailure !== handledSceneLoadFailure
            ) {
              handledSceneLoadFailure = sceneLoadFailure;
              if (settingsRef.current.scene === sceneLoadFailure.scene)
                holdAddress(sceneLoadFailure.scene);
              setSettings((current) =>
                current.scene === sceneLoadFailure.scene
                  ? { ...current, ...sceneRevertPatch(shownScene, current) }
                  : current,
              );
            }
            setActivity(active.activity);
          }
        };
        animationFrame = requestAnimationFrame(loop);
      } catch (error) {
        if (disposed) return;
        setStatus(
          error instanceof WebGpuUnsupportedError ? "unsupported" : "error",
        );
        const message = error instanceof Error ? error.message : String(error);
        captureFailure(message, renderer);
        setErrorMessage(message);
      }
    };
    void start();

    return () => {
      disposed = true;
      cancelAnimationFrame(animationFrame);
      cancelMeasurement(
        "Performance capture stopped because the renderer restarted.",
      );
      rendererRef.current = null;
      renderer?.destroy();
    };
  }, [
    cancelMeasurement,
    holdAddress,
    rendererVersion,
    setCamera,
    takeLinkedCamera,
  ]);

  useEffect(() => {
    settingsRef.current = settings;
    cancelMeasurement(
      "Performance capture stopped because the render settings changed.",
    );
    rendererRef.current?.setSettings(settings);
  }, [cancelMeasurement, settings]);

  useEffect(() => {
    const cancelWhenHidden = (): void => {
      if (document.visibilityState !== "visible") {
        cancelMeasurement(
          "Performance capture stopped because the page was hidden.",
        );
        rendererRef.current?.cancelComparison(
          "Comparison stopped because the page was hidden.",
        );
      }
    };

    document.addEventListener("visibilitychange", cancelWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", cancelWhenHidden);
    };
  }, [cancelMeasurement]);

  const moveByViewer = useCallback(
    (camera: OrbitCamera): void => {
      dropLinkedCamera();
      releaseAddress();
      setCamera(camera);
    },
    [dropLinkedCamera, releaseAddress, setCamera],
  );
  const transformCamera = useCallback(
    (transform: (camera: OrbitCamera) => OrbitCamera): void => {
      moveByViewer(transform(cameraRef.current));
    },
    [moveByViewer],
  );
  const getSceneFovY = useCallback(() => cameraPresetRef.current.fovY, []);
  const { navigationMode, setNavigationMode, pinchMode, setPinchMode } =
    useCameraNavigation(canvasRef, transformCamera, getSceneFovY);

  const updateSettings = useCallback(
    (patch: Partial<RenderSettings>): void => {
      releaseAddress();
      setSettings((current) => ({ ...current, ...patch }));
      if (
        status === "error" &&
        ((patch.mode !== undefined &&
          patch.mode !== settingsRef.current.mode) ||
          (patch.restirMethod !== undefined &&
            patch.restirMethod !== settingsRef.current.restirMethod))
      ) {
        setStatus("initializing");
        setStats(EMPTY_STATS);
        setErrorMessage(null);
        setRendererVersion((version) => version + 1);
      }
    },
    [releaseAddress, status],
  );

  const resetView = useCallback((): void => {
    moveByViewer(cameraPresetRef.current);
  }, [moveByViewer]);

  const retryRenderer = useCallback((): void => {
    setStatus("initializing");
    setStats(EMPTY_STATS);
    setErrorMessage(null);
    setRendererVersion((version) => version + 1);
  }, []);

  const measurePerformance = useCallback(
    (
      onProgress?: (progress: PerformanceProgress) => void,
    ): Promise<PerformanceMeasurement> => {
      const renderer = rendererRef.current;
      if (renderer === null) {
        return Promise.reject(new Error("The renderer is not running."));
      }
      if (measurementRef.current !== null) {
        return Promise.reject(
          new Error("A performance capture is already running."),
        );
      }

      const { maxFrameGapMs, timeoutMs } = performanceCaptureLimits(
        renderer.stats.frameMs,
      );
      renderer.setGpuTimingEnabled(true);
      renderer.takeGpuSamples();

      return keepingScreenAwake(
        () =>
          new Promise((resolve, reject) => {
            const onTimeout = () =>
              cancelMeasurement(
                "Performance capture timed out before enough frames were rendered.",
              );
            const timeoutId = window.setTimeout(onTimeout, timeoutMs);
            const startedAt = performance.now();
            const recorder = createPerformanceRecorder(
              PERFORMANCE_CAPTURE_DURATION_MS,
              PERFORMANCE_WARMUP_FRAMES,
              warmupBudgetMs(renderer.stats.frameMs),
            );
            measurementRef.current = {
              recorder,
              resolve,
              reject,
              timeoutId,
              startedAt,
              deadline: startedAt + timeoutMs,
              onTimeout,
              renderContext: null,
              lastFrameAt: null,
              maxFrameGapMs,
              hasFrameTiming:
                Number.isFinite(renderer.stats.frameMs) &&
                renderer.stats.frameMs > 0,
              ...(onProgress ? { onProgress } : {}),
              lastProgressAt: performance.now(),
              lastProgressPhase: "warmup",
            };
            onProgress?.(recorder.progress);
          }),
      );
    },
    [cancelMeasurement, keepingScreenAwake],
  );

  const runAutomaticComparison = useCallback(
    async (
      mode: ComparisonMode,
      referenceFrames: number,
      durationMs: number,
    ): Promise<LinearComparisonReport | null> => {
      const renderer = rendererRef.current;
      if (renderer === null) throw new Error("The renderer is not running.");
      if (measurementRef.current !== null) {
        throw new Error("A performance capture is already running.");
      }
      return keepingScreenAwake(async () => {
        try {
          const saved =
            await renderer.saveComparisonReferenceAfterFrames(referenceFrames);
          if (!saved) throw new Error("No stable reference frame to save.");
          if (rendererRef.current !== renderer) {
            throw new Error("The renderer restarted during the comparison.");
          }

          const targetSettings = { ...settingsRef.current, mode };
          settingsRef.current = targetSettings;
          renderer.setSettings(targetSettings);
          setSettings(targetSettings);
          renderer.renderFrame(cameraRef.current);
          return await renderer.compareReferenceAfter(mode, durationMs);
        } finally {
          renderer.releaseComparisonResources();
        }
      });
    },
    [keepingScreenAwake],
  );

  const runAutomaticComparisonMatrix = useCallback(
    async (
      referenceFrames: number,
      durationMs: number,
      repeats: number,
      onProgress: (progress: ComparisonMatrixProgress) => void,
    ): Promise<LinearComparisonMatrixReport> => {
      const renderer = rendererRef.current;
      if (renderer === null) throw new Error("The renderer is not running.");
      if (measurementRef.current !== null) {
        throw new Error("A performance capture is already running.");
      }

      const requireActiveRenderer = (): void => {
        if (rendererRef.current !== renderer) {
          throw new Error("The renderer restarted during the comparison.");
        }
        if (document.visibilityState !== "visible") {
          throw new Error("Comparison stopped because the page was hidden.");
        }
      };
      const applyView = (
        scene: (typeof COMPARISON_MATRIX_CASES)[number]["scene"],
        mode: RenderSettings["mode"],
        camera: OrbitCamera,
      ): void => {
        requireActiveRenderer();
        const nextSettings = { ...settingsRef.current, scene, mode };
        cameraRef.current = camera;
        settingsRef.current = nextSettings;
        renderer.setSettings(nextSettings);
        setSettings(nextSettings);
        renderer.renderFrame(camera);
      };

      return keepingScreenAwake(async () => {
        const schedule = comparisonMatrixRuns(repeats);
        const runs: LinearComparisonMatrixReport["runs"][number][] = [];
        for (const [runOffset, entry] of schedule.entries()) {
          try {
            const runIndex = runOffset + 1;
            const { runOrder } = entry;
            onProgress({
              runIndex,
              totalRuns: schedule.length,
              entry,
              phase: "reference",
            });
            applyView(entry.scene, "reference", entry.camera);
            const saved =
              await renderer.saveComparisonReferenceAfterFrames(
                referenceFrames,
              );
            requireActiveRenderer();
            if (!saved) throw new Error("No stable reference frame to save.");

            let restir: LinearComparisonReport | null = null;
            let pathTraced: LinearComparisonReport | null = null;
            for (const mode of runOrder) {
              onProgress({
                runIndex,
                totalRuns: schedule.length,
                entry,
                phase: mode,
              });
              applyView(entry.scene, mode, entry.camera);
              const report = await renderer.compareReferenceAfter(
                mode,
                durationMs,
              );
              requireActiveRenderer();
              if (report === null) {
                throw new Error("The comparison did not produce a capture.");
              }
              if (mode === "restir") restir = report;
              else pathTraced = report;
            }
            if (restir === null || pathTraced === null) {
              throw new Error("The comparison matrix is incomplete.");
            }
            runs.push({
              ...entry,
              comparisons: { restir, "path-traced": pathTraced },
            });
          } finally {
            renderer.releaseComparisonResources();
          }
        }
        return {
          kind: "comparison-matrix",
          requestedReferenceFrames: referenceFrames,
          requestedDurationMs: durationMs,
          repeats: schedule.length / COMPARISON_MATRIX_CASES.length,
          runs,
        };
      });
    },
    [keepingScreenAwake],
  );

  return {
    canvasRef,
    settings,
    updateSettings,
    stats,
    activity,
    status,
    errorMessage,
    errorReport,
    measurePerformance,
    runAutomaticComparison,
    runAutomaticComparisonMatrix,
    resetView,
    reproductionUrl,
    updateCamera: transformCamera,
    navigationMode,
    setNavigationMode,
    pinchMode,
    setPinchMode,
    getSceneFovY,
    retryRenderer,
  };
};
