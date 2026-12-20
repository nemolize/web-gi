import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ControlPanel } from "@/components/ControlPanel";
import { registerMeshManifest } from "@/gi/mesh-models";
import type { SelectableScene } from "@/gi/scene";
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

const renderPanel = (
  settings = DEFAULT_SETTINGS,
  presentedScene: SelectableScene = settings.scene,
  daylight = false,
) => {
  const updateSettings = vi.fn();
  render(
    <ControlPanel
      settings={settings}
      presentedScene={presentedScene}
      daylight={daylight}
      updateSettings={updateSettings}
      resetView={vi.fn()}
      meteredExposure={1}
      joysticksVisible={false}
      onJoysticksVisibleChange={vi.fn()}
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

describe("fog controls", () => {
  const modes = [
    { mode: "restir", restirMethod: "gi" },
    { mode: "restir", restirMethod: "pt-fallback" },
    { mode: "restir", restirMethod: "bdpt" },
    { mode: "path-traced", restirMethod: "pt-fallback" },
    { mode: "reference", restirMethod: "pt-fallback" },
  ] as const;

  it.each(modes)(
    "turn fog on and off, and set its density and height, in a daylight scene under $mode $restirMethod",
    ({ mode, restirMethod }) => {
      const updateSettings = renderPanel(
        { ...DEFAULT_SETTINGS, mode, restirMethod, fogEnabled: true },
        "outdoor",
        true,
      );
      const fog = within(screen.getByRole("region", { name: "Fog" }));
      fireEvent.click(fog.getByRole("checkbox", { name: "Enabled" }));
      expect(updateSettings).toHaveBeenLastCalledWith({ fogEnabled: false });
      fireEvent.change(screen.getByLabelText(/Visibility/), {
        target: { value: "250" },
      });
      expect(updateSettings).toHaveBeenLastCalledWith({
        fogVisibilityMetres: 250,
      });
      fireEvent.change(screen.getByLabelText(/Layer height/), {
        target: { value: "40" },
      });
      expect(updateSettings).toHaveBeenLastCalledWith({
        fogScaleHeightMetres: 40,
      });
    },
  );

  it("are absent from a scene that is not a daylight scene", () => {
    renderPanel(DEFAULT_SETTINGS, "classic", false);
    expect(screen.queryByRole("region", { name: "Fog" })).toBeNull();
    expect(screen.queryByLabelText(/Layer height/)).toBeNull();
  });

  it("start off, with sliders showing nonzero values", () => {
    const updateSettings = renderPanel(DEFAULT_SETTINGS, "outdoor", true);
    const fog = within(screen.getByRole("region", { name: "Fog" }));
    expect(fog.getByRole("checkbox", { name: "Enabled" })).not.toBeChecked();
    expect(screen.queryByLabelText(/Layer height/)).toBeNull();
    fireEvent.click(fog.getByRole("checkbox", { name: "Enabled" }));
    expect(updateSettings).toHaveBeenLastCalledWith({ fogEnabled: true });
  });

  it("say why BDPT gives way while fog is on", () => {
    renderPanel({ ...DEFAULT_SETTINGS, fogEnabled: true }, "outdoor", true);
    expect(
      screen.getByText(/cannot draw it, so choosing BDPT selects/),
    ).toBeInTheDocument();
    cleanup();
    renderPanel({ ...DEFAULT_SETTINGS, restirMethod: "bdpt" }, "outdoor", true);
    expect(screen.getByText(/draws no haze or fog/)).toBeInTheDocument();
  });
});

describe("the scene picker", () => {
  const optionValues = () =>
    within(screen.getByLabelText("Scene"))
      .getAllByRole("option")
      .map((option) => option.getAttribute("value"));

  it.each([
    "manyLights",
    "instancingTrees",
    "instancingVending",
    "streetLowOccluders",
  ] as const)(
    "lists the benchmark-only %s scene only while it is active",
    (scene) => {
      renderPanel();
      expect(optionValues()).not.toContain(scene);
      cleanup();
      renderPanel({ ...DEFAULT_SETTINGS, scene });
      expect(optionValues()).toContain(scene);
      expect(screen.getByLabelText("Scene")).toHaveValue(scene);
    },
  );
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

describe("lighting resolution", () => {
  const select = () => screen.getByLabelText("Lighting resolution");

  it("shows half by default and offers full, 1/2, 1/3 and 1/4", () => {
    renderPanel();
    expect(select()).toHaveValue("2");
    expect(
      [...select().querySelectorAll("option")].map((o) => o.textContent),
    ).toEqual(["Full", "1/2", "1/3", "1/4"]);
  });

  it("sets the divisor as a number", () => {
    const updateSettings = renderPanel();
    fireEvent.change(select(), { target: { value: "3" } });
    expect(updateSettings).toHaveBeenLastCalledWith({ lightingDivisor: 3 });
  });

  it.each([
    { mode: "reference" },
    { mode: "restir", restirMethod: "bdpt" },
  ] as const)("is disabled with %o", (patch) => {
    renderPanel({ ...DEFAULT_SETTINGS, ...patch });
    expect(select()).toBeDisabled();
  });
});

describe("anti-aliasing selector", () => {
  const select = () => screen.getByLabelText("Anti-aliasing");

  it("offers Off, FXAA, SMAA and TAA, and sets the chosen mode", () => {
    const updateSettings = renderPanel();
    expect(
      within(select())
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Off", "FXAA", "SMAA", "TAA"]);
    expect(select()).toHaveValue("fxaa");
    fireEvent.change(select(), { target: { value: "smaa" } });
    expect(updateSettings).toHaveBeenLastCalledWith({ antiAliasing: "smaa" });
    fireEvent.change(select(), { target: { value: "taa" } });
    expect(updateSettings).toHaveBeenLastCalledWith({ antiAliasing: "taa" });
  });

  it("is disabled for ReSTIR BDPT too, which already averages jittered samples", () => {
    renderPanel({ ...DEFAULT_SETTINGS, mode: "restir", restirMethod: "bdpt" });
    expect(select()).toBeDisabled();
    expect(select()).toHaveDisplayValue("Progressive sampling");
  });

  it("is disabled and reads Progressive sampling in Reference mode, and keeps the choice for the way back", () => {
    renderPanel({
      ...DEFAULT_SETTINGS,
      mode: "reference",
      antiAliasing: "smaa",
    });
    expect(select()).toBeDisabled();
    expect(select()).toHaveDisplayValue("Progressive sampling");
    cleanup();
    renderPanel({ ...DEFAULT_SETTINGS, mode: "restir", antiAliasing: "smaa" });
    expect(select()).toBeEnabled();
    expect(select()).toHaveValue("smaa");
  });
});

describe("the Bistro scene", () => {
  it("shows its CC BY credit while Bistro is presented", () => {
    renderPanel();
    expect(screen.getByRole("option", { name: "Bistro" })).toBeInTheDocument();
    registerMeshManifest("bistro", {
      name: "Bistro",
      url: "https://models.example.test/bistro.wgmb",
      bytes: 1,
      sha256: "0",
    });
    cleanup();
    renderPanel();
    expect(screen.getByRole("option", { name: "Bistro" })).toBeInTheDocument();
    expect(screen.queryByTestId("scene-credit")).toBeNull();
    cleanup();
    renderPanel(DEFAULT_SETTINGS, "bistro");
    expect(screen.getByTestId("scene-credit")).toHaveTextContent(/CC BY 4\.0/);
  });
});

describe("exposure control", () => {
  it("disables the slider and shows the metered value while automatic brightness is on", () => {
    render(
      <ControlPanel
        settings={{ ...DEFAULT_SETTINGS, autoExposure: true, exposure: 1 }}
        presentedScene="classic"
        daylight={false}
        updateSettings={vi.fn()}
        resetView={vi.fn()}
        meteredExposure={2.5}
        joysticksVisible={false}
        onJoysticksVisibleChange={vi.fn()}
      />,
    );
    const slider = screen.getByLabelText(/Exposure/);
    expect(slider).toBeDisabled();
    expect(slider).toHaveValue("2.5");
  });

  it("prints the metered value even when it is beyond the slider range", () => {
    render(
      <ControlPanel
        settings={{ ...DEFAULT_SETTINGS, autoExposure: true }}
        presentedScene="classic"
        daylight={false}
        updateSettings={vi.fn()}
        resetView={vi.fn()}
        meteredExposure={12.5}
        joysticksVisible={false}
        onJoysticksVisibleChange={vi.fn()}
      />,
    );
    expect(screen.getByText("12.50")).toBeInTheDocument();
    expect(screen.getByLabelText(/Exposure/)).toHaveValue("4");
  });

  it("hands the metered value to the manual slider when automatic brightness is switched off", () => {
    const updateSettings = vi.fn();
    render(
      <ControlPanel
        settings={{ ...DEFAULT_SETTINGS, autoExposure: true, exposure: 1 }}
        presentedScene="classic"
        daylight={false}
        updateSettings={updateSettings}
        resetView={vi.fn()}
        meteredExposure={2.5}
        joysticksVisible={false}
        onJoysticksVisibleChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText(/Automatic brightness/));
    expect(updateSettings).toHaveBeenLastCalledWith({
      autoExposure: false,
      exposure: 2.5,
    });
  });

  it.each([
    [12.5, 4],
    [0.02, 0.1],
  ])(
    "keeps the hand-off inside the slider range (%s -> %s)",
    (metered, handed) => {
      const updateSettings = vi.fn();
      render(
        <ControlPanel
          settings={{ ...DEFAULT_SETTINGS, autoExposure: true }}
          presentedScene="classic"
          daylight={false}
          updateSettings={updateSettings}
          resetView={vi.fn()}
          meteredExposure={metered}
          joysticksVisible={false}
          onJoysticksVisibleChange={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByLabelText(/Automatic brightness/));
      expect(updateSettings).toHaveBeenLastCalledWith({
        autoExposure: false,
        exposure: handed,
      });
    },
  );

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

describe("joysticks toggle", () => {
  it.each([true, false])("reports a change from %s", (visible) => {
    const onJoysticksVisibleChange = vi.fn();
    render(
      <ControlPanel
        settings={DEFAULT_SETTINGS}
        presentedScene="classic"
        daylight={false}
        updateSettings={vi.fn()}
        resetView={vi.fn()}
        meteredExposure={1}
        joysticksVisible={visible}
        onJoysticksVisibleChange={onJoysticksVisibleChange}
      />,
    );
    const toggle = screen.getByLabelText("Joysticks");

    expect(toggle).toHaveProperty("checked", visible);
    fireEvent.click(toggle);
    expect(onJoysticksVisibleChange).toHaveBeenCalledWith(!visible);
  });
});

describe("terrain generation controls", () => {
  const terrainSettings = {
    ...DEFAULT_SETTINGS,
    scene: "generatedTerrain",
  } as const;

  it("shows the terrain section only for the Generated terrain scene", () => {
    renderPanel();
    expect(
      screen.queryByRole("region", { name: "Terrain generation" }),
    ).toBeNull();
    cleanup();
    renderPanel(terrainSettings);
    expect(
      screen.getByRole("region", { name: "Terrain generation" }),
    ).toBeInTheDocument();
  });

  const settle = (): void => {
    act(() => {
      vi.advanceTimersByTime(300);
    });
  };
  const sectionOf = () =>
    within(screen.getByRole("region", { name: "Terrain generation" }));

  it("applies a typed seed once typing settles, and ignores an invalid one", () => {
    vi.useFakeTimers();
    try {
      const updateSettings = renderPanel(terrainSettings);
      const seed = sectionOf().getByRole("spinbutton", { name: "Seed" });
      fireEvent.change(seed, { target: { value: "1" } });
      fireEvent.change(seed, { target: { value: "12" } });
      expect(updateSettings).not.toHaveBeenCalled();
      settle();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(updateSettings).toHaveBeenLastCalledWith({
        terrainSeed: 12,
      });
      fireEvent.change(seed, { target: { value: "-1" } });
      settle();
      expect(updateSettings).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("applies a random seed once it settles", () => {
    vi.useFakeTimers();
    try {
      const updateSettings = renderPanel(terrainSettings);
      fireEvent.click(sectionOf().getByRole("button", { name: "Random" }));
      settle();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(updateSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ terrainSeed: expect.any(Number) }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("applies the grid and river sliders once they settle", () => {
    vi.useFakeTimers();
    try {
      const updateSettings = renderPanel(terrainSettings);
      fireEvent.change(sectionOf().getByLabelText(/Grid cells/), {
        target: { value: "64" },
      });
      fireEvent.change(sectionOf().getByLabelText(/River width/), {
        target: { value: "2" },
      });
      expect(updateSettings).not.toHaveBeenCalled();
      settle();
      expect(updateSettings).toHaveBeenCalledTimes(1);
      expect(updateSettings).toHaveBeenCalledWith({
        terrainCells: 64,
        terrainRiverWidth: 2,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips a pending change when the control returns to its original value", () => {
    vi.useFakeTimers();
    try {
      const updateSettings = renderPanel(terrainSettings);
      const cells = sectionOf().getByRole("slider", { name: /Grid cells/ });
      fireEvent.change(cells, { target: { value: "64" } });
      fireEvent.change(cells, {
        target: { value: String(terrainSettings.terrainCells) },
      });
      settle();
      expect(updateSettings).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a pending change when the scene is switched away within the delay", () => {
    vi.useFakeTimers();
    try {
      const updateSettings = vi.fn();
      const props = {
        updateSettings,
        resetView: vi.fn(),
        meteredExposure: 1,
        joysticksVisible: false,
        onJoysticksVisibleChange: vi.fn(),
      };
      const { rerender } = render(
        <ControlPanel
          settings={terrainSettings}
          presentedScene="classic"
          daylight={false}
          {...props}
        />,
      );
      fireEvent.change(sectionOf().getByLabelText(/Grid cells/), {
        target: { value: "64" },
      });
      rerender(
        <ControlPanel
          settings={DEFAULT_SETTINGS}
          presentedScene="classic"
          daylight={false}
          {...props}
        />,
      );
      expect(updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ terrainCells: 64 }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
