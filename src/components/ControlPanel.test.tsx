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
import { defaultJoysticksVisible } from "@/utils/pointer";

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
) => {
  const updateSettings = vi.fn();
  render(
    <ControlPanel
      settings={settings}
      presentedScene={presentedScene}
      updateSettings={updateSettings}
      resetView={vi.fn()}
      reproductionUrl={vi.fn()}
      meteredExposure={1}
      joysticksVisible={defaultJoysticksVisible()}
      onJoysticksVisibleChange={vi.fn()}
    />,
  );
  return updateSettings;
};

describe("sun controls", () => {
  it("offers place, date and time sliders, and no angle sliders", () => {
    renderPanel();
    const latitude = screen.getByRole("slider", { name: /Latitude/ });
    expect(latitude).toHaveAttribute("min", String(LATITUDE_RANGE.min));
    expect(latitude).toHaveAttribute("max", String(LATITUDE_RANGE.max));
    expect(
      screen.getByRole("slider", { name: /Longitude/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: /Date/ })).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: /Time of day/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: /Sun azimuth/ })).toBeNull();
    expect(screen.queryByRole("slider", { name: /Sun elevation/ })).toBeNull();
  });

  it("moves the sun along with a moved place slider", () => {
    const updateSettings = renderPanel();
    fireEvent.change(screen.getByRole("slider", { name: /Latitude/ }), {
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
    fireEvent.change(
      screen.getByRole("slider", { name: /Resolution while moving/ }),
      {
        target: { value: "0.3" },
      },
    );
    expect(updateSettings).toHaveBeenLastCalledWith({
      motionResolutionScale: 0.3,
    });
    fireEvent.change(
      screen.getByRole("slider", { name: /Wait before restoring/ }),
      {
        target: { value: "500" },
      },
    );
    expect(updateSettings).toHaveBeenLastCalledWith({
      motionRestoreDelayMs: 500,
    });
  });

  it("keeps both ranges clear of the values that switch the reduction off", () => {
    renderPanel({ ...DEFAULT_SETTINGS, smoothMotion: true });
    expect(
      screen.getByRole("slider", { name: /Resolution while moving/ }),
    ).toHaveAttribute("max", "0.95");
    expect(
      screen.getByRole("slider", { name: /Wait before restoring/ }),
    ).toHaveAttribute("min", "50");
  });

  it("disables both sliders while smooth motion is off", () => {
    renderPanel({ ...DEFAULT_SETTINGS, smoothMotion: false });
    expect(
      screen.getByRole("slider", { name: /Resolution while moving/ }),
    ).toBeDisabled();
    expect(
      screen.getByRole("slider", { name: /Wait before restoring/ }),
    ).toBeDisabled();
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

describe("lens flare aperture selector", () => {
  const select = () => screen.getByLabelText("Lens flare aperture");

  it("offers a circle and 3 to 12 blades under the Lens flare toggle, defaulting to a circle", () => {
    const updateSettings = renderPanel();
    expect(
      within(select())
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([
      "Circular",
      "3 blades",
      "4 blades",
      "5 blades",
      "6 blades",
      "7 blades",
      "8 blades",
      "9 blades",
      "10 blades",
      "11 blades",
      "12 blades",
    ]);
    expect(select()).toHaveValue("0");
    expect(
      screen.getByLabelText("Lens flare").compareDocumentPosition(select()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    fireEvent.change(select(), { target: { value: "0" } });
    expect(updateSettings).toHaveBeenLastCalledWith({ lensFlareBlades: 0 });
    fireEvent.change(select(), { target: { value: "9" } });
    expect(updateSettings).toHaveBeenLastCalledWith({ lensFlareBlades: 9 });
  });

  it("is disabled while the lens flare is off", () => {
    renderPanel({ ...DEFAULT_SETTINGS, lensFlare: false });
    expect(select()).toBeDisabled();
  });
});

describe("lens flare imperfections toggle", () => {
  const toggle = () => screen.getByLabelText("Lens flare imperfections");

  it("is off by default and turns the imperfections on", () => {
    const updateSettings = renderPanel();
    expect(toggle()).not.toBeChecked();
    fireEvent.click(toggle());
    expect(updateSettings).toHaveBeenLastCalledWith({
      lensFlareImperfections: true,
    });
  });

  it("is disabled while the lens flare is off", () => {
    renderPanel({ ...DEFAULT_SETTINGS, lensFlare: false });
    expect(toggle()).toBeDisabled();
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
        updateSettings={vi.fn()}
        resetView={vi.fn()}
        reproductionUrl={vi.fn()}
        meteredExposure={2.5}
        joysticksVisible={false}
        onJoysticksVisibleChange={vi.fn()}
      />,
    );
    const slider = screen.getByRole<HTMLInputElement>("slider", {
      name: /Exposure/,
    });
    expect(slider).toBeDisabled();
    expect(Number(slider.value)).toBeCloseTo(Math.log10(2.5), 2);
  });

  it("prints the metered value even when it is beyond the slider range", () => {
    render(
      <ControlPanel
        settings={{ ...DEFAULT_SETTINGS, autoExposure: true }}
        presentedScene="classic"
        updateSettings={vi.fn()}
        resetView={vi.fn()}
        reproductionUrl={vi.fn()}
        meteredExposure={5e8}
        joysticksVisible={false}
        onJoysticksVisibleChange={vi.fn()}
      />,
    );
    expect(screen.getByText("5.0e+8")).toBeInTheDocument();
    expect(
      Number(
        screen.getByRole<HTMLInputElement>("slider", { name: /Exposure/ })
          .value,
      ),
    ).toBeCloseTo(Math.log10(1.8e7), 2);
  });

  it("hands the metered value to the manual slider when automatic brightness is switched off", () => {
    const updateSettings = vi.fn();
    render(
      <ControlPanel
        settings={{ ...DEFAULT_SETTINGS, autoExposure: true, exposure: 1 }}
        presentedScene="classic"
        updateSettings={updateSettings}
        resetView={vi.fn()}
        reproductionUrl={vi.fn()}
        meteredExposure={2.5}
        joysticksVisible={false}
        onJoysticksVisibleChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText("Automatic brightness"));
    expect(updateSettings).toHaveBeenLastCalledWith({
      autoExposure: false,
      exposure: 2.5,
    });
  });

  it.each([
    [5e8, 1.8e7],
    [1e-5, 1.8e-4],
  ])(
    "keeps the hand-off inside the slider range (%s -> %s)",
    (metered, handed) => {
      const updateSettings = vi.fn();
      render(
        <ControlPanel
          settings={{ ...DEFAULT_SETTINGS, autoExposure: true }}
          presentedScene="classic"
          updateSettings={updateSettings}
          resetView={vi.fn()}
          reproductionUrl={vi.fn()}
          meteredExposure={metered}
          joysticksVisible={false}
          onJoysticksVisibleChange={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByLabelText("Automatic brightness"));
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
    const slider = screen.getByRole("slider", { name: /Exposure/ });
    expect(slider).toBeEnabled();
    expect(slider).toHaveAttribute("step", "0.02");
    fireEvent.change(slider, { target: { value: "2" } });
    expect(updateSettings).toHaveBeenLastCalledWith({ exposure: 100 });
  });
});

describe("joysticks toggle", () => {
  it.each([true, false])("reports a change from %s", (visible) => {
    const onJoysticksVisibleChange = vi.fn();
    render(
      <ControlPanel
        settings={DEFAULT_SETTINGS}
        presentedScene="classic"
        updateSettings={vi.fn()}
        resetView={vi.fn()}
        reproductionUrl={vi.fn()}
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
      fireEvent.change(
        sectionOf().getByRole("slider", { name: /Grid cells/ }),
        {
          target: { value: "64" },
        },
      );
      fireEvent.change(
        sectionOf().getByRole("slider", { name: /River width/ }),
        {
          target: { value: "2" },
        },
      );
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
        reproductionUrl: vi.fn(),
        meteredExposure: 1,
        joysticksVisible: false,
        onJoysticksVisibleChange: vi.fn(),
      };
      const { rerender } = render(
        <ControlPanel
          settings={terrainSettings}
          presentedScene="classic"
          {...props}
        />,
      );
      fireEvent.change(
        sectionOf().getByRole("slider", { name: /Grid cells/ }),
        {
          target: { value: "64" },
        },
      );
      rerender(
        <ControlPanel
          settings={DEFAULT_SETTINGS}
          presentedScene="classic"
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

describe("panel sections", () => {
  const region = (name: string) => within(screen.getByRole("region", { name }));

  it("are ordered from the scene to the camera to performance and navigation", () => {
    renderPanel();
    expect(
      screen
        .getAllByRole("region")
        .map((section) => within(section).getByRole("heading").textContent),
    ).toEqual([
      "Renderer",
      "Sun",
      "Camera",
      "Direct light (ReSTIR DI)",
      "Indirect light (ReSTIR GI)",
      "Reuse & filtering",
      "Quality & performance",
      "Navigation",
    ]);
  });

  it.each([
    [
      "Camera",
      [
        "Automatic brightness",
        "Exposure",
        "Glare",
        "Lens flare",
        "Lens flare aperture",
        "Lens flare imperfections",
      ],
    ],
    [
      "Quality & performance",
      [
        "Resolution scale",
        "Lighting resolution",
        "Anti-aliasing",
        "Smooth camera motion",
        "Resolution while moving",
        "Wait before restoring",
      ],
    ],
    ["Navigation", ["Joysticks"]],
  ])("hold their controls in order: %s", (name, labels) => {
    renderPanel();
    const controls = labels.map((label) =>
      region(name).getByLabelText(
        new RegExp(`^${label}(?! aperture| imperfections)`),
      ),
    );
    controls.slice(1).forEach((control, index) => {
      expect(controls[index]?.compareDocumentPosition(control)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
  });

  it("keep the view reset under navigation", () => {
    renderPanel();
    expect(
      region("Navigation").getByRole("button", { name: "Reset view" }),
    ).toBeInTheDocument();
  });
});

describe("reset to the scene's default", () => {
  const berlin = {
    ...DEFAULT_SETTINGS,
    ...sceneChangePatch("berlin", DEFAULT_SETTINGS),
  };
  const reset = (name: string) =>
    screen.queryByRole("button", { name: `Reset ${name}` });

  it("offers no reset for the values a scene brings with it", () => {
    renderPanel(berlin);
    for (const name of ["Latitude", "Time of day", "Exposure"]) {
      expect(reset(name)).toHaveClass("invisible");
    }
    expect(reset("Automatic brightness")).toHaveClass("invisible");
  });

  it("restores the scene's sun and exposure, not the app's", () => {
    const updateSettings = renderPanel({
      ...berlin,
      sunHour: 9,
      exposure: 3,
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset Time of day" }));
    expect(updateSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ sunHour: berlin.sunHour }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset Exposure" }));
    expect(updateSettings).toHaveBeenLastCalledWith({
      exposure: expect.closeTo(berlin.exposure),
    });
  });
});

describe("exposure reset", () => {
  it("is not offered where a scene starts on automatic brightness", () => {
    renderPanel({ ...DEFAULT_SETTINGS, autoExposure: false, exposure: 3 });
    expect(screen.queryByRole("button", { name: "Reset Exposure" })).toBeNull();
  });
});

describe("automatic brightness on a scene with its own exposure", () => {
  it("keeps the exposure when it is switched off again", () => {
    const updateSettings = renderPanel({
      ...DEFAULT_SETTINGS,
      ...sceneChangePatch("berlin", DEFAULT_SETTINGS),
      autoExposure: true,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Reset Automatic brightness" }),
    );
    expect(updateSettings).toHaveBeenLastCalledWith({ autoExposure: false });
  });
});

describe("a default off the slider's step", () => {
  it("is restored by dragging back to it", () => {
    const updateSettings = renderPanel();
    fireEvent.change(screen.getByRole("slider", { name: /Moon age/ }), {
      target: { value: "14.8" },
    });
    expect(updateSettings).toHaveBeenLastCalledWith({
      moonAgeDays: DEFAULT_SETTINGS.moonAgeDays,
    });
  });
});

describe("untouched settings", () => {
  it.each([
    DEFAULT_SETTINGS,
    {
      ...DEFAULT_SETTINGS,
      ...sceneChangePatch("generatedTerrain", DEFAULT_SETTINGS),
    },
  ])("offer no reset on $scene", (settings) => {
    renderPanel(settings);
    const resets = screen.getAllByRole("button", { name: /^Reset (?!view)/ });
    expect(resets.length).toBeGreaterThan(20);
    expect(
      resets
        .filter((button) => !button.classList.contains("invisible"))
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual([]);
  });
});

describe("slider values", () => {
  it("keep their unit on the same line", () => {
    renderPanel();
    const values = screen
      .getAllByRole("slider")
      .map(
        (slider) =>
          slider.previousElementSibling?.lastElementChild?.textContent,
      );
    expect(values).toContain("512\u00a0frames");
    expect(values.filter((value) => value?.includes(" ") === true)).toEqual([]);
  });
});
