import { useEffect, useState } from "react";

import type { RendererActivity } from "@/gi/renderer";

interface RendererProgressProps {
  readonly activity?: RendererActivity;
}

export const RendererProgress = ({ activity }: RendererProgressProps) => {
  const [mountedAt] = useState(() => performance.now());
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = Math.max(0, now - (activity?.startedAt ?? mountedAt));
  if (activity?.kind === "rendering" && elapsed < 750) return null;
  const title = activity
    ? activity.kind === "preparing"
      ? "Preparing ReSTIR BDPT…"
      : activity.kind === "loading"
        ? "Loading scene…"
        : "Waiting for GPU…"
    : "Starting WebGPU…";

  return (
    // On short wide screens the card is a strip below the joysticks and pin tray.
    // Elsewhere the tray can reach it, so it is drawn on top.
    <div className="short-wide:right-[calc(var(--navigation-mode-short-wide-width)+1rem)] short-wide:bottom-1 short-wide:left-2 pointer-events-none absolute inset-x-4 bottom-44 z-30 flex justify-center">
      <div className="short-wide:relative short-wide:max-w-none short-wide:px-2 short-wide:py-0.5 short-wide:text-left short-wide:[&_p]:mt-0 short-wide:[&_p]:text-[13px]/4 w-full max-w-sm rounded-xl border border-neutral-600 bg-neutral-950/95 p-4 text-center shadow-xl">
        <div
          role="status"
          aria-live="polite"
          className="short-wide:flex short-wide:flex-wrap short-wide:gap-x-2"
        >
          <p className="font-medium text-neutral-100">{title}</p>
          {activity?.step !== undefined && (
            <p
              className="mt-1 text-sm text-neutral-300"
              data-testid="renderer-step"
            >
              Step {activity.step.current}/{activity.step.total}
            </p>
          )}
          {/* Wrapping at word boundaries takes a third line, too tall for the strip. */}
          <p className="short-wide:w-full short-wide:break-all mt-1 text-sm text-neutral-300">
            {activity?.detail ?? "Preparing the GPU device and renderer"}
          </p>
        </div>
        <p
          className="short-wide:absolute short-wide:top-0.5 short-wide:right-2 mt-2 text-sm text-neutral-400"
          data-testid="renderer-elapsed"
        >
          {Math.floor(elapsed / 1_000)}s elapsed
        </p>
        <p className="short-wide:hidden mt-1 text-xs text-neutral-400">
          {activity?.kind === "rendering"
            ? "Waiting for the submitted frame to finish."
            : "This can take a while on the first run."}
        </p>
      </div>
    </div>
  );
};
