import type { ComparisonMatrixProgress } from "@/gi/comparison-matrix";
import {
  aggregatePerformanceMeasurements,
  formatPerformanceReport,
  PERFORMANCE_CAPTURE_RUN_COUNT,
  type PerformanceCapture,
  type PerformanceMeasurement,
  type PerformanceProgress,
  type PerformanceReportContext,
  sanitizePerformanceReportUrl,
} from "@/gi/performance";
import type { RenderSettings } from "@/gi/settings";

export type PerformanceCaptureResult = {
  readonly capture: PerformanceCapture;
  readonly report: string;
};

export type AutoRunState =
  | { readonly status: "idle" }
  | {
      readonly status: "running";
      readonly progress: ComparisonMatrixProgress | null;
    }
  | { readonly status: "done"; readonly report: string }
  | { readonly status: "error"; readonly message: string };

export type MeasurementHooks = {
  readonly measurePerformance: (
    onProgress?: (progress: PerformanceProgress) => void,
  ) => Promise<PerformanceCaptureResult>;
};

let autoRunState: AutoRunState = { status: "idle" };

export const getAutoRun = (): AutoRunState => autoRunState;

export const setAutoRun = (state: AutoRunState): void => {
  autoRunState = state;
};

export type EnvironmentReportContext = Omit<
  PerformanceReportContext,
  "settings"
>;

export const createEnvironmentReportContext = (): EnvironmentReportContext => ({
  capturedAt: new Date().toISOString(),
  url: sanitizePerformanceReportUrl(window.location.href),
  viewport: { width: window.innerWidth, height: window.innerHeight },
  devicePixelRatio: window.devicePixelRatio,
  userAgent: navigator.userAgent,
});

export const runPerformanceCapture = async (
  measurePerformance: (
    onProgress?: (progress: PerformanceProgress) => void,
  ) => Promise<PerformanceMeasurement>,
  settings: RenderSettings,
  onProgress?: (progress: PerformanceProgress) => void,
): Promise<PerformanceCaptureResult> => {
  const context: PerformanceReportContext = {
    ...createEnvironmentReportContext(),
    settings,
  };
  const runs: PerformanceMeasurement[] = [];
  for (let index = 0; index < PERFORMANCE_CAPTURE_RUN_COUNT; index++) {
    runs.push(await measurePerformance(onProgress));
  }
  const capture = aggregatePerformanceMeasurements(runs);
  return { capture, report: formatPerformanceReport(capture, context) };
};
