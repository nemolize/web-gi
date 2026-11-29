import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/ControlPanel";
import { buildScene } from "@/gi/scene";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import { SUN_AZIMUTH_RANGE, SUN_ELEVATION_RANGE } from "@/gi/uniforms";

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderPanel = () => {
  const updateSettings = vi.fn();
  render(
    <ControlPanel
      settings={DEFAULT_SETTINGS}
      updateSettings={updateSettings}
      resetView={vi.fn()}
    />,
  );
  return updateSettings;
};

describe("sun controls", () => {
  it("offers azimuth and elevation sliders over their ranges", () => {
    renderPanel();
    const azimuth = screen.getByLabelText(/Sun azimuth/);
    const elevation = screen.getByLabelText(/Sun elevation/);
    expect(azimuth).toHaveAttribute("min", String(SUN_AZIMUTH_RANGE.min));
    expect(azimuth).toHaveAttribute("max", String(SUN_AZIMUTH_RANGE.max));
    expect(elevation).toHaveAttribute("min", String(SUN_ELEVATION_RANGE.min));
    expect(elevation).toHaveAttribute("max", String(SUN_ELEVATION_RANGE.max));
  });

  it("reports a moved slider as a settings patch", () => {
    const updateSettings = renderPanel();
    fireEvent.change(screen.getByLabelText(/Sun azimuth/), {
      target: { value: "30" },
    });
    expect(updateSettings).toHaveBeenLastCalledWith({ sunAzimuthDeg: 30 });
    fireEvent.change(screen.getByLabelText(/Sun elevation/), {
      target: { value: "61" },
    });
    expect(updateSettings).toHaveBeenLastCalledWith({ sunElevationDeg: 61 });
  });

  it("starts a newly chosen scene from that scene's own sun", () => {
    const updateSettings = renderPanel();
    fireEvent.change(screen.getByLabelText("Scene"), {
      target: { value: "windowRoom" },
    });
    const { azimuthDeg, elevationDeg } = buildScene("windowRoom").sun;
    expect(updateSettings).toHaveBeenLastCalledWith({
      scene: "windowRoom",
      sunAzimuthDeg: azimuthDeg,
      sunElevationDeg: elevationDeg,
    });
  });
});
