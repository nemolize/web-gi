import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "@/App";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import type { RendererStatus, UseGiRenderer } from "@/hooks/useGiRenderer";

const { useGiRendererMock } = vi.hoisted(() => ({
  useGiRendererMock: vi.fn<() => UseGiRenderer>(),
}));

vi.mock("@/hooks/useGiRenderer", () => ({
  useGiRenderer: useGiRendererMock,
}));

const renderApp = (status: RendererStatus): void => {
  useGiRendererMock.mockReturnValue({
    canvasRef: createRef<HTMLCanvasElement>(),
    settings: DEFAULT_SETTINGS,
    updateSettings: vi.fn(),
    stats: {
      width: 640,
      height: 480,
      accumFrames: 7,
      frameMs: 16,
      atrousVariant: "tiled-16",
      shownScene: "classic",
      meshTriangles: 0,
      meshBuildMs: null,
      sceneLoadError: null,
      sceneLoadFailures: 0,
      meteredExposure: 1,
    },
    status,
    activity: null,
    errorMessage: status === "error" ? "boom" : null,
    errorReport:
      status === "error" ? "Renderer failure report v1\nERROR boom" : null,
    measurePerformance: vi.fn(),
    runAutomaticComparison: vi.fn(),
    runAutomaticComparisonMatrix: vi.fn(),
    moveView: vi.fn(),
    resetView: vi.fn(),
    retryRenderer: vi.fn(),
  });

  render(<App />);
};

afterEach(() => {
  cleanup();
});

describe("stats HUD", () => {
  it("stays on screen while the renderer runs, with the control panel closed", () => {
    renderApp("running");

    expect(screen.getByRole("region", { name: "Stats" })).toBeVisible();
    expect(screen.getByTestId("stat-accumulated")).toHaveTextContent("7");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each<RendererStatus>(["initializing", "unsupported", "error"])(
    "stays hidden while %s so it cannot cover the status overlay",
    (status) => {
      renderApp(status);

      expect(
        screen.queryByRole("region", { name: "Stats" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole(status === "initializing" ? "status" : "alert"),
      ).toBeInTheDocument();
    },
  );
});

describe("camera navigation", () => {
  it("opens on demand and limits single-character shortcuts to camera controls", () => {
    renderApp("running");
    const moveView = useGiRendererMock.mock.results.at(-1)?.value.moveView;
    const launcher = screen.getByRole("button", { name: "Move" });
    expect(launcher).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: "Move camera" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "w" });
    expect(moveView).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByLabelText("Render output"), { key: "w" });
    expect(moveView).toHaveBeenLastCalledWith("forward", expect.any(Number));
    fireEvent.click(launcher);
    const up = screen.getByRole("button", { name: "Move up" });
    fireEvent.click(up);
    expect(moveView).toHaveBeenLastCalledWith("up", expect.any(Number));
    fireEvent.keyDown(up, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Move camera" })).toBeNull();
    expect(launcher).toHaveFocus();
  });
});
