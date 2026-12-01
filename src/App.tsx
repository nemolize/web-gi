import { AutomaticRuns } from "@/components/AutomaticRuns";
import { CameraNavigation } from "@/components/CameraNavigation";
import { ControlPanel } from "@/components/ControlPanel";
import { FailureReport } from "@/components/FailureReport";
import { RendererProgress } from "@/components/RendererProgress";
import { StatsOverlay } from "@/components/StatsOverlay";
import { autoComparisonMode, shouldAutoMeasure } from "@/gi/settings";
import { useGiRenderer } from "@/hooks/useGiRenderer";

interface OverlayProps {
  readonly title: string;
  readonly detail: string;
  readonly report?: string | null;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

const Overlay = ({
  title,
  detail,
  report,
  actionLabel,
  onAction,
}: OverlayProps) => (
  <div
    role="alert"
    className="absolute inset-0 flex items-center justify-center bg-neutral-950/90 p-8"
  >
    <div className="max-h-full w-full max-w-md overflow-y-auto text-center break-words">
      <h2 className="text-lg font-semibold text-neutral-100">{title}</h2>
      <p className="mt-2 text-sm text-neutral-400">{detail}</p>
      {report != null && <FailureReport key={report} report={report} />}
      {actionLabel !== undefined && onAction !== undefined && (
        <button
          type="button"
          className="mt-5 rounded-lg border border-neutral-600 bg-neutral-800 px-4 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
    </div>
  </div>
);

export const App = () => {
  const {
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
    moveView,
    resetView,
    retryRenderer,
  } = useGiRenderer();

  return (
    <div className="relative flex h-svh w-screen overflow-hidden bg-neutral-900 text-neutral-100">
      <main className="relative min-w-0 grow">
        <canvas
          ref={canvasRef}
          aria-label="Render output"
          tabIndex={status === "running" ? 0 : undefined}
          aria-describedby={
            status === "running" ? "camera-controls-help" : undefined
          }
          className="block size-full cursor-grab touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-400 active:cursor-grabbing"
        />
        {status === "running" && (
          <>
            <StatsOverlay stats={stats} />
            <AutomaticRuns
              accumFrames={stats.accumFrames}
              settings={settings}
              measurePerformance={measurePerformance}
              runAutomaticComparison={runAutomaticComparison}
              runAutomaticComparisonMatrix={runAutomaticComparisonMatrix}
              autoMeasure={shouldAutoMeasure(window.location.search)}
              autoCompareMode={autoComparisonMode(window.location.search)}
            />
          </>
        )}
        {status === "initializing" && <RendererProgress />}
        {status === "running" && activity !== null && (
          <RendererProgress activity={activity} />
        )}
        {status === "unsupported" && (
          <Overlay
            title="WebGPU is not available"
            detail={`${errorMessage ?? ""} Try a recent Chrome, Edge, or Safari build with WebGPU enabled.`}
          />
        )}
        {status === "error" && (
          <Overlay
            title="Renderer unavailable"
            detail={errorMessage ?? "Unknown error."}
            report={errorReport}
            actionLabel="Retry renderer"
            onAction={retryRenderer}
          />
        )}
        {status === "running" && (
          <>
            <p
              id="camera-controls-help"
              className="pointer-events-none absolute right-24 bottom-3 left-3 text-xs text-neutral-400"
            >
              Drag to orbit
              <span className="hidden pointer-fine:inline">
                {" · scroll to dolly · focus view for WASD and Q/E"}
              </span>
            </p>
            <CameraNavigation canvasRef={canvasRef} moveView={moveView} />
          </>
        )}
      </main>
      <ControlPanel
        settings={settings}
        updateSettings={updateSettings}
        resetView={resetView}
        meteredExposure={stats.meteredExposure}
      />
    </div>
  );
};
