import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "@/App";
import type { RendererActivity, RendererStats } from "@/gi/renderer";
import { DEFAULT_SETTINGS, sunTimePatch } from "@/gi/settings";
import type { RendererStatus, UseGiRenderer } from "@/hooks/useGiRenderer";
import { PINS_STORAGE_KEY } from "@/hooks/usePins";
import { LAST_SCENE_STORAGE_KEY } from "@/utils/lastScene";

const { useGiRendererMock } = vi.hoisted(() => ({
  useGiRendererMock: vi.fn<() => UseGiRenderer>(),
}));

vi.mock("@/hooks/useGiRenderer", () => ({
  useGiRenderer: useGiRendererMock,
}));

const tray = () =>
  within(screen.getByRole("group", { name: "Pinned controls" }));

const renderApp = (
  status: RendererStatus,
  activity: RendererActivity | null = null,
  scenes: Pick<RendererStats, "shownScene" | "presentedScene"> = {
    shownScene: "classic",
    presentedScene: "classic",
  },
  overrides: Partial<typeof DEFAULT_SETTINGS> = {},
) => {
  useGiRendererMock.mockReturnValue({
    canvasRef: createRef<HTMLCanvasElement>(),
    settings: { ...DEFAULT_SETTINGS, ...overrides },
    updateSettings: vi.fn(),
    stats: {
      width: 640,
      height: 480,
      lightingWidth: 320,
      lightingHeight: 240,
      buffers: [],
      accumFrames: 7,
      frameMs: 16,
      atrousVariant: "tiled-16",
      ...scenes,
      meshTriangles: 0,
      meshBuildMs: null,
      sceneLoadFailure: null,
      meteredExposure: 1,
    },
    status,
    activity,
    errorMessage: status === "error" ? "boom" : null,
    errorReport:
      status === "error" ? "Renderer failure report v1\nERROR boom" : null,
    measurePerformance: vi.fn(),
    runAutomaticComparison: vi.fn(),
    runAutomaticComparisonMatrix: vi.fn(),
    resetView: vi.fn(),
    reproductionUrl: vi.fn(),
    updateCamera: vi.fn(),
    navigationMode: "orbit",
    setNavigationMode: vi.fn(),
    pinchMode: "move",
    setPinchMode: vi.fn(),
    getSceneFovY: () => Math.PI / 4,
    retryRenderer: vi.fn(),
  });

  return render(<App />);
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

it("credits London while the installed scene waits for its first frame", () => {
  renderApp("running", null, {
    shownScene: "shibuya",
    presentedScene: "london",
  });

  const credit = screen.getByTestId("scene-credit");
  expect(credit).toHaveTextContent("3D London | AccuCities");
  expect(screen.getByRole("link", { name: "CC BY-SA 4.0" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by-sa/4.0/",
  );
  expect(screen.getByRole("link", { name: "Source model" })).toHaveAttribute(
    "href",
    "https://accucities.com/product/tq3280-free-3d-london-samples/",
  );
});

describe("navigation mode selector", () => {
  it("is on the canvas, outside the controls panel", () => {
    renderApp("running");

    const selector = screen.getByRole("group", { name: "Navigation mode" });
    expect(selector).toBeVisible();
    expect(
      selector.closest("[aria-label='Rendering controls']"),
    ).not.toBeInTheDocument();
  });

  it.each<RendererStatus>(["unsupported", "error"])(
    "is hidden while %s so it cannot sit over the failure overlay",
    (status) => {
      renderApp(status);

      expect(
        screen.queryByRole("group", { name: "Navigation mode" }),
      ).not.toBeInTheDocument();
    },
  );
});

describe("last scene", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("is remembered once it is on screen", () => {
    renderApp("running", null, {
      shownScene: "classic",
      presentedScene: "classic",
    });

    expect(window.localStorage.getItem(LAST_SCENE_STORAGE_KEY)).toBe("classic");
  });

  it("is not replaced by the backdrop of a scene still loading", () => {
    renderApp("running", null, {
      shownScene: "outdoor",
      presentedScene: "outdoor",
    });

    expect(window.localStorage.getItem(LAST_SCENE_STORAGE_KEY)).toBeNull();
  });
});

describe("pinned controls", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("start with the time of day, which moves the sun with the clock", () => {
    renderApp("running");

    fireEvent.change(tray().getByRole("slider", { name: /Time of day/ }), {
      target: { value: "6" },
    });

    expect(
      useGiRendererMock.mock.results.at(-1)?.value.updateSettings,
    ).toHaveBeenLastCalledWith(sunTimePatch(DEFAULT_SETTINGS, { sunHour: 6 }));
    expect(screen.getAllByRole("slider", { name: /Time of day/ })).toHaveLength(
      2,
    );
  });

  it("start with the scene picker", () => {
    renderApp("running");

    expect(tray().getByRole("combobox", { name: "Scene" })).toBeInTheDocument();
  });

  it("group pinned controls under their section", () => {
    renderApp("running");
    fireEvent.click(screen.getByRole("button", { name: "Pin Latitude" }));

    const section = tray().getByRole("heading", { name: "Sun" }).parentElement
      ?.parentElement;
    const latitude = tray().getByRole("slider", { name: /Latitude/ });
    const time = tray().getByRole("slider", { name: /Time of day/ });
    expect(section).toContainElement(latitude);
    expect(section).toContainElement(time);
    expect(latitude.compareDocumentPosition(time)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("move a control onto the view, and remember it", () => {
    renderApp("running");
    fireEvent.click(screen.getByRole("button", { name: "Pin Bounces" }));
    expect(tray().getByRole("slider", { name: /Bounces/ })).toBeInTheDocument();

    cleanup();
    renderApp("running");

    expect(tray().getByRole("slider", { name: /Bounces/ })).toBeInTheDocument();
  });

  it("move every control of a section onto the view with the section pin", () => {
    renderApp("running");
    fireEvent.click(screen.getByRole("button", { name: "Pin Sun section" }));

    for (const name of [/Latitude/, /Longitude/, /Time of day/]) {
      expect(tray().getByRole("slider", { name })).toBeInTheDocument();
    }

    cleanup();
    renderApp("running");
    expect(
      tray().getByRole("slider", { name: /Latitude/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pin Sun section" }));
    expect(tray().queryByRole("slider")).not.toBeInTheDocument();
  });

  it("section pin reads pressed once every shown control is pinned, and unpins them all", () => {
    renderApp("running");
    const sectionPin = () =>
      screen.getByRole("button", { name: "Pin Sun section" });
    expect(sectionPin()).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(sectionPin());
    expect(sectionPin()).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(sectionPin());
    expect(sectionPin()).toHaveAttribute("aria-pressed", "false");
    expect(tray().queryByRole("slider")).not.toBeInTheDocument();
  });

  it("section pin counts only the controls the settings show", () => {
    window.localStorage.setItem(PINS_STORAGE_KEY, '["diEnabled"]');
    renderApp("running", null, undefined, {
      mode: "restir",
      restirMethod: "bdpt",
    });

    expect(
      screen.getByRole("button", { name: "Pin Direct light section" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("section pin follows controls that leave while the app runs", () => {
    window.localStorage.setItem(PINS_STORAGE_KEY, '["diEnabled"]');
    const view = renderApp("running");
    const sectionPin = () =>
      screen.getByRole("button", {
        name: "Pin Direct light (ReSTIR DI) section",
      });
    expect(sectionPin()).toHaveAttribute("aria-pressed", "false");

    const current = useGiRendererMock.mock.results.at(-1)?.value;
    useGiRendererMock.mockReturnValue({
      ...current,
      settings: { ...current.settings, restirMethod: "bdpt" },
    });
    view.rerender(<App />);

    expect(
      screen.getByRole("button", { name: "Pin Direct light section" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("stay removed after the last one is unpinned", () => {
    renderApp("running");
    fireEvent.click(screen.getByRole("button", { name: "Pin Scene" }));
    fireEvent.click(screen.getByRole("button", { name: "Pin Time of day" }));

    cleanup();
    renderApp("running");

    expect(tray().queryByRole("combobox")).not.toBeInTheDocument();
    expect(tray().queryByRole("slider")).not.toBeInTheDocument();
  });

  it("leave the stats at full width while no pinned control is shown", () => {
    window.localStorage.setItem(PINS_STORAGE_KEY, '["diTemporal"]');
    const statsClass = () =>
      screen.getByRole("region", { name: "Stats" }).className;

    renderApp("running");
    expect(statsClass()).toContain("left-1");

    cleanup();
    renderApp("running", null, undefined, { restirMethod: "bdpt" });
    expect(statsClass()).toContain("left-3");
  });

  it("fall back to the default on an unreadable stored value", () => {
    window.localStorage.setItem(PINS_STORAGE_KEY, "{");
    renderApp("running");

    expect(
      tray().getByRole("slider", { name: /Time of day/ }),
    ).toBeInTheDocument();
  });
});

describe("joysticks", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubPointer = (coarse: boolean): void => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockReturnValue({
        matches: coarse,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    );
  };

  it("start hidden on a fine pointer", () => {
    stubPointer(false);
    renderApp("running");

    expect(screen.queryByLabelText("Move joystick")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Look joystick")).not.toBeInTheDocument();
  });

  it("start shown on a coarse pointer, and follow the settings checkbox", () => {
    stubPointer(true);
    renderApp("running");

    expect(screen.getByLabelText("Move joystick")).toBeVisible();
    expect(screen.getByLabelText("Look joystick")).toBeVisible();
    expect(screen.getByRole("button", { name: "Rise" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Descend" })).toBeVisible();

    fireEvent.click(screen.getByLabelText("Joysticks"));
    expect(screen.queryByLabelText("Move joystick")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Look joystick")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rise" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Descend" })).toBeNull();

    fireEvent.click(screen.getByLabelText("Joysticks"));
    expect(screen.getByLabelText("Move joystick")).toBeVisible();
  });

  it("can be turned on from the settings checkbox on a fine pointer", () => {
    stubPointer(false);
    renderApp("running");

    fireEvent.click(screen.getByLabelText("Joysticks"));
    expect(screen.getByLabelText("Look joystick")).toBeVisible();
  });

  it.each<RendererActivity["kind"]>(["rendering", "preparing", "loading"])(
    "stay shown while the renderer reports %s",
    (kind) => {
      stubPointer(true);
      renderApp("running", { kind, detail: "", startedAt: 0 });

      expect(screen.getByLabelText("Move joystick")).toBeVisible();
      expect(screen.getByLabelText("Look joystick")).toBeVisible();
    },
  );

  it.each<RendererStatus>(["unsupported", "error"])(
    "stay hidden while %s",
    (status) => {
      stubPointer(true);
      renderApp(status);

      expect(screen.queryByLabelText("Move joystick")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Look joystick")).not.toBeInTheDocument();
    },
  );
});

describe("section disclosure", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("folds a section away, keeps its pinned control, and remembers the fold", () => {
    renderApp("running");
    const sun = () => screen.getByRole("region", { name: "Sun" });
    fireEvent.click(within(sun()).getByRole("button", { name: "Sun" }));

    expect(within(sun()).getByRole("button", { name: "Sun" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(within(sun()).queryByRole("slider")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Pinned controls" })).getByRole(
        "slider",
        { name: /Time of day/ },
      ),
    ).toBeInTheDocument();

    cleanup();
    renderApp("running");
    expect(within(sun()).getByRole("button", { name: "Sun" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});

describe("pinned section disclosure", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("folds a tray section without unpinning its controls, and remembers the fold", () => {
    renderApp("running");
    fireEvent.click(tray().getByRole("button", { name: "Sun" }));

    expect(tray().getByRole("button", { name: "Sun" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(tray().queryByRole("slider")).not.toBeInTheDocument();

    cleanup();
    renderApp("running");
    expect(tray().getByRole("button", { name: "Sun" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    fireEvent.click(tray().getByRole("button", { name: "Sun" }));
    expect(tray().getByRole("slider", { name: /Time of day/ })).toBeVisible();
  });
});
