import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/ControlPanel";
import {
  DEFAULT_SETTINGS,
  LATITUDE_RANGE,
  sceneChangePatch,
} from "@/gi/settings";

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
  it("offers place, date and time sliders, and no angle sliders", () => {
    renderPanel();
    const latitude = screen.getByLabelText(/Latitude/);
    expect(latitude).toHaveAttribute("min", String(LATITUDE_RANGE.min));
    expect(latitude).toHaveAttribute("max", String(LATITUDE_RANGE.max));
    expect(screen.getByLabelText(/Longitude/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Date/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Time of day/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Sun azimuth/)).toBeNull();
    expect(screen.queryByLabelText(/Sun elevation/)).toBeNull();
  });

  it("moves the sun along with a moved place slider", () => {
    const updateSettings = renderPanel();
    fireEvent.change(screen.getByLabelText(/Latitude/), {
      target: { value: "-30" },
    });
    expect(updateSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        latitudeDeg: -30,
        sunAzimuthDeg: expect.any(Number),
        sunElevationDeg: expect.any(Number),
      }),
    );
  });

  it("keeps the sun that the sliders show when a scene is chosen", () => {
    const updateSettings = renderPanel();
    fireEvent.change(screen.getByLabelText("Scene"), {
      target: { value: "windowRoom" },
    });
    expect(updateSettings).toHaveBeenLastCalledWith(
      sceneChangePatch("windowRoom", DEFAULT_SETTINGS),
    );
  });
});
