import { useCallback, useEffect, useRef } from "react";

import type { ComparisonMatrixProgress } from "@/gi/comparison-matrix";
import {
  COMPARISON_MATRIX_BUDGET,
  COMPARISON_MATRIX_PROBE_BUDGET,
  type LinearComparisonMatrixReport,
} from "@/gi/comparison-matrix";
import type { LinearComparisonReport } from "@/gi/comparison-session";
import { summarizeComparisonMatrix } from "@/gi/comparison-summary";
import { installMeasurementHooks } from "@/gi/dev-hooks";
import {
  type AutoRunState,
  createEnvironmentReportContext,
  runPerformanceCapture,
} from "@/gi/measurement-hooks";
import type {
  PerformanceMeasurement,
  PerformanceProgress,
} from "@/gi/performance";
import type {
  AutoComparisonMode,
  ComparisonMode,
  RenderSettings,
} from "@/gi/settings";
import { sanitizedRenderQueryParams } from "@/gi/settings";

export type AutomaticRunsProps = {
  readonly accumFrames: number;
  readonly settings: RenderSettings;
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
  readonly autoMeasure?: boolean;
  readonly autoCompareMode?: AutoComparisonMode | null;
};

const COMPARISON_DURATION_MS = 5_000;
const AUTO_COMPARISON_REFERENCE_FRAMES = 1_024;

const formatLinearComparisonReport = (
  comparison: LinearComparisonReport | LinearComparisonMatrixReport,
): string =>
  JSON.stringify(
    {
      schemaVersion: 3,
      ...createEnvironmentReportContext(),
      ...comparison,
      ...("kind" in comparison
        ? { summary: summarizeComparisonMatrix(comparison) }
        : {}),
    },
    null,
    2,
  );

export const AutomaticRuns = ({
  accumFrames,
  settings,
  measurePerformance,
  runAutomaticComparison,
  runAutomaticComparisonMatrix,
  autoMeasure = false,
  autoCompareMode = null,
}: AutomaticRunsProps) => {
  const autoRunRef = useRef<AutoRunState>({ status: "idle" });
  const autoMeasureStateRef = useRef<"idle" | "scheduled" | "started">("idle");
  const autoComparisonStateRef = useRef<"idle" | "scheduled" | "started">(
    "idle",
  );

  useEffect(
    () =>
      installMeasurementHooks({
        measurePerformance: (onProgress) =>
          runPerformanceCapture(measurePerformance, settings, onProgress),
        autoRun: () => autoRunRef.current,
      }),
    [measurePerformance, settings],
  );

  const startCapture = useCallback(async (): Promise<void> => {
    autoRunRef.current = { status: "running", progress: null };
    try {
      const { report } = await runPerformanceCapture(
        measurePerformance,
        settings,
      );
      autoRunRef.current = { status: "done", report };
    } catch (error) {
      autoRunRef.current = {
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }, [measurePerformance, settings]);

  useEffect(() => {
    if (!autoMeasure || autoMeasureStateRef.current !== "idle") return;
    autoMeasureStateRef.current = "scheduled";
    const timeoutId = window.setTimeout(() => {
      autoMeasureStateRef.current = "started";
      void startCapture();
    }, 0);
    return () => {
      window.clearTimeout(timeoutId);
      if (autoMeasureStateRef.current === "scheduled") {
        autoMeasureStateRef.current = "idle";
      }
    };
  }, [autoMeasure, startCapture]);

  useEffect(() => {
    if (
      autoCompareMode === null ||
      settings.mode !== "reference" ||
      accumFrames <= 0 ||
      autoComparisonStateRef.current !== "idle"
    ) {
      return;
    }
    autoComparisonStateRef.current = "scheduled";
    const timeoutId = window.setTimeout(() => {
      autoComparisonStateRef.current = "started";
      autoRunRef.current = { status: "running", progress: null };
      const presetBudget =
        autoCompareMode === "probe"
          ? COMPARISON_MATRIX_PROBE_BUDGET
          : COMPARISON_MATRIX_BUDGET;
      const params = sanitizedRenderQueryParams(window.location.search);
      const repeats = params.get("repeats");
      const reference = params.get("reference");
      const duration = params.get("duration");
      const budget = {
        ...presetBudget,
        durationMs:
          autoCompareMode === "matrix" && duration !== null
            ? Number(duration) * 1_000
            : presetBudget.durationMs,
        referenceFrames:
          autoCompareMode === "matrix" && reference !== null
            ? Number(reference)
            : presetBudget.referenceFrames,
        repeats:
          autoCompareMode === "matrix" && repeats !== null
            ? Number(repeats)
            : presetBudget.repeats,
      };
      const comparisonPromise =
        autoCompareMode === "matrix" || autoCompareMode === "probe"
          ? runAutomaticComparisonMatrix(
              budget.referenceFrames,
              budget.durationMs,
              budget.repeats,
              (progress) => {
                autoRunRef.current = { status: "running", progress };
              },
            )
          : runAutomaticComparison(
              autoCompareMode,
              AUTO_COMPARISON_REFERENCE_FRAMES,
              COMPARISON_DURATION_MS,
            );
      void comparisonPromise
        .then((comparison) => {
          if (comparison === null) {
            throw new Error("The comparison did not produce a capture.");
          }
          autoRunRef.current = {
            status: "done",
            report: formatLinearComparisonReport(comparison),
          };
        })
        .catch((error: unknown) => {
          autoRunRef.current = {
            status: "error",
            message: error instanceof Error ? error.message : String(error),
          };
        });
    }, 0);
    return () => {
      window.clearTimeout(timeoutId);
      if (autoComparisonStateRef.current === "scheduled") {
        autoComparisonStateRef.current = "idle";
      }
    };
  }, [
    autoCompareMode,
    runAutomaticComparison,
    runAutomaticComparisonMatrix,
    settings.mode,
    accumFrames,
  ]);

  return null;
};
