import { afterEach, describe, expect, it, vi } from "vitest";

import { cameraForScene } from "@/gi/camera";
import { sanitizePerformanceReportUrl } from "@/gi/performance";
import { reproFromSearch, reproUrl } from "@/gi/repro";
import {
  DEFAULT_SETTINGS,
  type RenderSettings,
  sceneRevertPatch,
} from "@/gi/settings";
import { initialSettings } from "@/utils/lastScene";

const location = {
  origin: "https://example.com",
  pathname: "/",
  search: "?scene=generatedTerrain&atrous=tiled&compare=restir",
};

const settings: RenderSettings = {
  ...DEFAULT_SETTINGS,
  scene: "london",
  mode: "path-traced",
  diSpatial: false,
  exposure: 0.1234567890123,
  atrousTangentSigma: 1000,
  terrainSeed: 42,
};

const camera = { ...cameraForScene("london"), yaw: -7.5 };

const searchOf = (payload: unknown): string =>
  `?${new URLSearchParams({ repro: JSON.stringify(payload) }).toString()}`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reproduction link", () => {
  it("restores every setting and the camera it was made from", () => {
    const url = new URL(reproUrl(location, settings, camera, null));

    expect(reproFromSearch(url.search)).toStrictEqual({ settings, camera });
    expect(initialSettings(url.search)).toStrictEqual(settings);
  });

  it("keeps renderer query parameters and drops the ones it supersedes", () => {
    const url = new URL(reproUrl(location, settings, camera, null));

    expect([...url.searchParams.keys()]).toStrictEqual(["atrous", "repro"]);
  });

  it("falls back to the default for each value outside its range", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const restored = reproFromSearch(
      searchOf({
        settings: { ...settings, maxBounces: 1_000_000, mode: "bogus" },
        camera: { ...camera, radius: -1 },
      }),
    );

    expect(restored).toStrictEqual({
      settings: {
        ...settings,
        maxBounces: DEFAULT_SETTINGS.maxBounces,
        mode: DEFAULT_SETTINGS.mode,
      },
      camera: null,
    });
    expect(warn).toHaveBeenCalledWith(
      "Reproduction link: defaults used for mode, maxBounces.",
    );
    expect(warn).toHaveBeenCalledWith(
      "Reproduction link: its camera is outside the limits.",
    );
  });

  it("drops the camera when its scene cannot be restored", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const restored = reproFromSearch(
      searchOf({ settings: { ...settings, scene: "gone" }, camera }),
    );

    expect(restored?.camera).toBeNull();
    expect(restored?.settings.scene).toBe(DEFAULT_SETTINGS.scene);
  });

  it.each(["{", "[]", "null"])("ignores the malformed payload %s", (raw) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(reproFromSearch(`?repro=${encodeURIComponent(raw)}`)).toBeNull();
  });
  it("survives in a performance report's URL", () => {
    const url = reproUrl(location, settings, camera, null);

    const recorded = new URL(sanitizePerformanceReportUrl(url));

    expect(reproFromSearch(recorded.search)).toStrictEqual({
      settings,
      camera,
    });
  });
  it("gives way to benchmark parameters appended to it", () => {
    const url = reproUrl(location, settings, camera, null);

    expect(initialSettings(`${new URL(url).search}&compare=restir`).mode).toBe(
      "reference",
    );
  });
  it("gives a fallback the default sun when a linked scene fails", () => {
    const linked: RenderSettings = {
      ...DEFAULT_SETTINGS,
      scene: "berlin",
      sunHour: 18.25,
      latitudeDeg: 52.5,
    };

    expect(sceneRevertPatch("outdoor", linked)).toMatchObject({
      sunHour: DEFAULT_SETTINGS.sunHour,
      latitudeDeg: DEFAULT_SETTINGS.latitudeDeg,
    });
  });
});
