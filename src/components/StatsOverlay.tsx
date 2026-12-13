import { Fragment, useLayoutEffect, useRef } from "react";

import { formatBytes } from "@/gi/buffer-sizes";
import type { RendererStats } from "@/gi/renderer";

export type StatsOverlayProps = {
  readonly stats: RendererStats;
  readonly compact?: boolean;
};

export const StatsOverlay = ({ stats, compact = false }: StatsOverlayProps) => {
  const fps = stats.frameMs > 0 ? 1000 / stats.frameMs : 0;
  const panelRef = useRef<HTMLElement>(null);
  // Each failed load is a new object, so a repeat of the same message counts.
  useLayoutEffect(() => {
    if (stats.sceneLoadFailure !== null) panelRef.current?.scrollTo({ top: 0 });
  }, [stats.sceneLoadFailure]);

  return (
    <section
      ref={panelRef}
      aria-label="Stats"
      // 11.25rem clears the move joystick below the panel.
      className={`absolute top-3 z-20 max-h-[calc(100%-11.25rem)] overflow-auto rounded-lg bg-neutral-950/80 py-2 backdrop-blur ${
        compact
          ? "short:max-w-[max(8.25rem,calc(100%-var(--pin-tray-short-right)-var(--pin-tray-short-width)-0.75rem))] left-1 max-w-[max(8.25rem,calc(100%-19.5rem))] px-1.5 max-sm:[&_dl]:gap-x-1 max-sm:[&_dl]:text-[10px] max-sm:[&>details]:text-[10px]"
          : "left-3 max-w-[calc(100vw-7rem)] px-3"
      }`}
    >
      {stats.sceneLoadFailure !== null && (
        <p
          role="alert"
          className="mb-1 max-w-xs text-xs wrap-anywhere text-red-300"
        >
          {stats.sceneLoadFailure.message} The previous scene is still shown.
        </p>
      )}
      <dl className="grid grid-cols-[auto_minmax(9ch,1fr)] gap-x-3 gap-y-0.5 font-mono text-xs whitespace-nowrap text-neutral-400">
        <dt>resolution</dt>
        <dd className="text-right text-neutral-200">
          {stats.width}×{stats.height}
        </dd>
        {(stats.lightingWidth !== stats.width ||
          stats.lightingHeight !== stats.height) && (
          <>
            <dt>lighting</dt>
            <dd
              data-testid="stat-lighting"
              className="text-right text-neutral-200"
            >
              {stats.lightingWidth}×{stats.lightingHeight}
            </dd>
          </>
        )}
        <dt>presented</dt>
        <dd className="text-right text-neutral-200">
          {stats.frameMs.toFixed(1)} ms
        </dd>
        <dt>fps</dt>
        <dd className="text-right text-neutral-200">{fps.toFixed(0)}</dd>
        {stats.meshTriangles > 0 && (
          <>
            <dt>triangles</dt>
            <dd
              data-testid="stat-triangles"
              className="text-right text-neutral-200"
            >
              {stats.meshTriangles.toLocaleString("en-US")}
            </dd>
            <dt>BVH build</dt>
            <dd
              data-testid="stat-bvh-build"
              className="text-right text-neutral-200"
            >
              {stats.meshBuildMs === null
                ? "—"
                : `${stats.meshBuildMs.toFixed(0)} ms`}
            </dd>
          </>
        )}
      </dl>
      {stats.buffers.length > 0 && (
        <details className="mt-1 font-mono text-xs text-neutral-400">
          <summary className="cursor-pointer whitespace-nowrap">
            {compact ? "targets" : "render targets"}{" "}
            <span className="text-neutral-200">
              {formatBytes(
                stats.buffers.reduce((sum, buffer) => sum + buffer.bytes, 0),
              )}
            </span>
          </summary>
          <dl
            data-testid="stat-buffers"
            className="mt-1 grid grid-cols-[auto_auto_auto] gap-x-3 gap-y-0.5"
          >
            {stats.buffers.map((buffer) => (
              <Fragment key={buffer.label}>
                <dt>
                  {buffer.label}
                  {buffer.count > 1 ? ` ×${String(buffer.count)}` : ""}
                </dt>
                <dd className="text-right text-neutral-200">
                  {buffer.dimensions ?? ""}
                </dd>
                <dd className="text-right text-neutral-200">
                  {formatBytes(buffer.bytes)}
                </dd>
              </Fragment>
            ))}
          </dl>
        </details>
      )}
      <span hidden data-testid="stat-accumulated">
        {stats.accumFrames}
      </span>
    </section>
  );
};
