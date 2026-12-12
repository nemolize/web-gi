import { useState } from "react";

import { AutomaticRuns } from "@/components/AutomaticRuns";
import { ControlPanel } from "@/components/ControlPanel";
import { FailureReport } from "@/components/FailureReport";
import { JoystickControls } from "@/components/JoystickControls";
import { NavigationModeSelector } from "@/components/NavigationModeSelector";
import { PinContext } from "@/components/Pinnable";
import { RendererProgress } from "@/components/RendererProgress";
import { StatsOverlay } from "@/components/StatsOverlay";
import { autoComparisonMode, shouldAutoMeasure } from "@/gi/settings";
import { useGiRenderer } from "@/hooks/useGiRenderer";
import { usePins } from "@/hooks/usePins";
import { defaultJoysticksVisible } from "@/utils/pointer";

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
    className="absolute inset-0 z-20 flex items-center justify-center bg-neutral-950/90 p-8"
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
    resetView,
    updateCamera,
    navigationMode,
    setNavigationMode,
    retryRenderer,
  } = useGiRenderer();
  const [joysticksVisible, setJoysticksVisible] = useState(
    defaultJoysticksVisible,
  );
  const { pins, togglePin } = usePins();
  const [pinTray, setPinTray] = useState<HTMLDivElement | null>(null);

  return (
    <div className="relative flex h-svh w-screen overflow-hidden bg-neutral-900 text-neutral-100">
      <main className="relative min-w-0 grow">
        <canvas
          ref={canvasRef}
          aria-label="Render output"
          className="block size-full cursor-grab touch-none active:cursor-grabbing"
        />
        {status !== "unsupported" && status !== "error" && (
          <NavigationModeSelector
            mode={navigationMode}
            onChange={setNavigationMode}
          />
        )}
        {joysticksVisible && status !== "unsupported" && status !== "error" && (
          <JoystickControls
            navigationMode={navigationMode}
            updateCamera={updateCamera}
          />
        )}
        {/* Starts below the Controls button and ends above the joysticks. */}
        <div
          ref={setPinTray}
          role="group"
          aria-label="Pinned controls"
          className="absolute top-16 right-2 z-20 flex max-h-[calc(100%-15rem)] w-72 max-w-[calc(100%-9rem)] flex-col gap-1 overflow-y-auto empty:hidden lg:top-3 lg:max-h-[calc(100%-11.75rem)] lg:w-80"
        />
        {status === "running" && (
          <>
            <StatsOverlay stats={stats} compact={pins.length > 0} />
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
      </main>
      <PinContext value={{ pins, togglePin, tray: pinTray }}>
        <ControlPanel
          settings={settings}
          presentedScene={stats.presentedScene}
          updateSettings={updateSettings}
          resetView={resetView}
          joysticksVisible={joysticksVisible}
          onJoysticksVisibleChange={setJoysticksVisible}
          meteredExposure={stats.meteredExposure}
        />
      </PinContext>
    </div>
  );
};
