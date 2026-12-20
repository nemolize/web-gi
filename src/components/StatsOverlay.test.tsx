import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StatsOverlay } from "@/components/StatsOverlay";
import type { RendererStats } from "@/gi/renderer";

const stats = (patch: Partial<RendererStats> = {}): RendererStats => ({
  width: 640,
  height: 480,
  lightingWidth: 320,
  lightingHeight: 240,
  buffers: [],
  accumFrames: 1,
  frameMs: 16,
  atrousVariant: "tiled-16",
  shownScene: "classic",
  presentedScene: "classic",
  daylight: false,
  meshTriangles: 0,
  meshBuildMs: null,
  sceneLoadFailure: null,
  meteredExposure: 1,
  ...patch,
});

describe("StatsOverlay buffers", () => {
  it("shows the lighting size only when it differs from the render size", () => {
    const { rerender } = render(<StatsOverlay stats={stats()} />);
    expect(screen.getByTestId("stat-lighting")).toHaveTextContent("320×240");
    rerender(
      <StatsOverlay
        stats={stats({ lightingWidth: 640, lightingHeight: 480 })}
      />,
    );
    expect(screen.queryByTestId("stat-lighting")).toBeNull();
  });

  it("lists each buffer with its count, size and total", () => {
    render(
      <StatsOverlay
        stats={stats({
          buffers: [
            {
              label: "depth",
              count: 2,
              dimensions: "640×480",
              bytes: 2_457_600,
            },
            {
              label: "di-scratch",
              count: 1,
              dimensions: null,
              bytes: 1_048_576,
            },
          ],
        })}
      />,
    );
    const list = screen.getByTestId("stat-buffers");
    expect(list).toHaveTextContent("depth ×2");
    expect(list).toHaveTextContent("640×480");
    expect(list).toHaveTextContent("2.3 MB");
    expect(list).toHaveTextContent("di-scratch");
    expect(screen.getByText("render targets").parentElement).toHaveTextContent(
      "3.3 MB",
    );
  });

  it("hides the buffer list before any target exists", () => {
    render(<StatsOverlay stats={stats()} />);
    expect(screen.queryByTestId("stat-buffers")).toBeNull();
  });
});

describe("StatsOverlay load failure", () => {
  const failure = () => ({
    scene: "sponza" as const,
    message: "Could not load.",
  });

  it("scrolls back to each new failure, and only then", () => {
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const first = failure();
    const { rerender } = render(
      <StatsOverlay stats={stats({ sceneLoadFailure: first })} />,
    );
    scrollTo.mockClear();

    // The stats publish again with the same failure still standing.
    rerender(<StatsOverlay stats={stats({ sceneLoadFailure: first })} />);
    expect(scrollTo).not.toHaveBeenCalled();

    rerender(<StatsOverlay stats={stats({ sceneLoadFailure: failure() })} />);
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0 });
    scrollTo.mockRestore();
  });
});
