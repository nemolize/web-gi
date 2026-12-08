/** Global access to diagnostics in development and explicitly enabled E2E builds. */
import type { OrbitCamera } from "@/gi/camera";
import type { LinearImage } from "@/gi/compare";
import { compareLinear } from "@/gi/compare";
import type { ComparisonSession } from "@/gi/comparison-session";
import {
  formatComparisonMatrixSummary,
  summarizeComparisonMatrix,
} from "@/gi/comparison-summary";
import {
  type AutoRunState,
  getAutoRun,
  type MeasurementHooks,
} from "@/gi/measurement-hooks";
import type { Scene } from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";

export type RendererTestControls = {
  readonly useScene: (scene: Scene) => void;
  readonly configure: (patch: Partial<RenderSettings>) => void;
  readonly accumFrames: () => number;
  readonly captureComposited: () => Promise<LinearImage | null>;
  readonly setCamera: (camera: OrbitCamera) => void;
};

export type DevHooks = RendererTestControls &
  Partial<MeasurementHooks> & {
    readonly capture: () => Promise<LinearImage | null>;
    readonly compare: typeof compareLinear;
    readonly saveReference: ComparisonSession["saveReference"];
    readonly compareReference: ComparisonSession["compareReference"];
    readonly compareReferenceAfter: ComparisonSession["compareReferenceAfter"];
    readonly summarizeMatrix: typeof summarizeComparisonMatrix;
    readonly formatMatrixSummary: typeof formatComparisonMatrixSummary;
    readonly autoRun: () => AutoRunState;
  };

declare global {
  var __gi: DevHooks | undefined;
}

const hooksEnabled = (): boolean =>
  import.meta.env.DEV || import.meta.env["VITE_E2E_CAPTURE"] === "1";

let measurementHooks: MeasurementHooks | null = null;

export const installDevHooks = (
  capture: () => Promise<LinearImage | null>,
  comparison: ComparisonSession,
  controls: RendererTestControls,
): void => {
  if (!hooksEnabled()) return;
  globalThis.__gi = {
    ...measurementHooks,
    ...controls,
    capture,
    compare: compareLinear,
    saveReference: comparison.saveReference,
    compareReference: comparison.compareReference,
    compareReferenceAfter: comparison.compareReferenceAfter,
    summarizeMatrix: summarizeComparisonMatrix,
    formatMatrixSummary: formatComparisonMatrixSummary,
    autoRun: getAutoRun,
  };
};

export const installMeasurementHooks = (
  hooks: MeasurementHooks,
): (() => void) => {
  if (!hooksEnabled()) return () => undefined;
  measurementHooks = hooks;
  if (globalThis.__gi !== undefined) {
    globalThis.__gi = { ...globalThis.__gi, ...hooks };
  }
  return () => {
    if (measurementHooks !== hooks) return;
    measurementHooks = null;
    if (globalThis.__gi === undefined) return;
    const remaining = { ...globalThis.__gi };
    delete remaining.measurePerformance;
    globalThis.__gi = remaining;
  };
};
