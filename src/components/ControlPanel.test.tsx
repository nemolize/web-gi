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

const renderPanel = (settings = DEFAULT_SETTINGS) => {
  const updateSettings = vi.fn();
  render(
    <ControlPanel
      settings={settings}
      updateSettings={updateSettings}
      resetView={vi.fn()}
      appliedExposure={1}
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

describe("smooth motion controls", () => {
  it("edits the moving resolution and the wait before restoring", () => {
    const updateSettings = renderPanel({
      ...DEFAULT_SETTINGS,
      smoothMotion: true,
    });
    fireEvent.change(screen.getByLabelText(/Resolution while moving/), {
      target: { value: "0.3" },
    });
    expect(updateSettings).toHaveBeenLastCalledWith({
      motionResolutionScale: 0.3,
    });
    fireEvent.change(screen.getByLabelText(/Wait before restoring/), {
      target: { value: "500" },
    });
    expect(updateSettings).toHaveBeenLastCalledWith({
      motionRestoreDelayMs: 500,
    });
  });

  it("keeps both ranges clear of the values that switch the reduction off", () => {
    renderPanel({ ...DEFAULT_SETTINGS, smoothMotion: true });
    expect(screen.getByLabelText(/Resolution while moving/)).toHaveAttribute(
      "max",
      "0.95",
    );
    expect(screen.getByLabelText(/Wait before restoring/)).toHaveAttribute(
      "min",
      "50",
    );
  });

  it("disables both sliders while smooth motion is off", () => {
    renderPanel({ ...DEFAULT_SETTINGS, smoothMotion: false });
    expect(screen.getByLabelText(/Resolution while moving/)).toBeDisabled();
    expect(screen.getByLabelText(/Wait before restoring/)).toBeDisabled();
  });
});

describe("exposure control", () => {
  it("disables the slider and shows the metered value while automatic brightness is on", () => {
    render(
      <ControlPanel
        settings={{ ...DEFAULT_SETTINGS, autoExposure: true, exposure: 1 }}
        updateSettings={vi.fn()}
        resetView={vi.fn()}
        appliedExposure={2.5}
      />,
    );
    const slider = screen.getByLabelText(/Exposure/);
    expect(slider).toBeDisabled();
    expect(slider).toHaveValue("2.5");
  });

  it("lets the slider drive the exposure when automatic brightness is off", () => {
    const updateSettings = renderPanel({
      ...DEFAULT_SETTINGS,
      autoExposure: false,
      exposure: 1,
    });
    const slider = screen.getByLabelText(/Exposure/);
    expect(slider).toBeEnabled();
    fireEvent.change(slider, { target: { value: "2" } });
    expect(updateSettings).toHaveBeenLastCalledWith({ exposure: 2 });
  });
});
