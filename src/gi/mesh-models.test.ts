import { describe, expect, it } from "vitest";

import {
  MESH_SCENE_CREDITS,
  meshSceneSource,
  sceneBuildKey,
  sceneRebuildAction,
} from "@/gi/mesh-models";
import { DEFAULT_SETTINGS, settingsFromSearch } from "@/gi/settings";

const MAX_CITY_SCENE_BYTES = 35 * 1024 * 1024;

describe.each([
  {
    variant: "tokyoStation",
    name: "Tokyo Station",
    file: "tokyo-station",
    credit: "PLATEAU",
  },
  { variant: "shibuya", name: "Shibuya", file: "shibuya", credit: "PLATEAU" },
  {
    variant: "shinjuku",
    name: "Shinjuku",
    file: "shinjuku",
    credit: "PLATEAU",
  },
  {
    variant: "london",
    name: "London",
    file: "london",
    credit: "TQ3280 Level 3 by 3D London | AccuCities",
  },
  {
    variant: "newYork",
    name: "New York",
    file: "new-york",
    credit: "NYC Open Data Building Footprints",
  },
  {
    variant: "sanFrancisco",
    name: "San Francisco",
    file: "san-francisco",
    credit: "DataSF Building Footprints",
  },
  {
    variant: "chicago",
    name: "Chicago",
    file: "chicago",
    credit: "USGS 3D Elevation Program lidar",
  },
  {
    variant: "berlin",
    name: "Berlin",
    file: "berlin",
    credit: "Geoportal Berlin",
  },
] as const)("$name scene source", ({ variant, name, file, credit }) => {
  const source = meshSceneSource(variant);

  it("is a downloadable model with a pinned size and hash", () => {
    expect(source).toBeDefined();
    if (source === undefined || !("manifest" in source)) {
      throw new Error(`${name} has no manifest`);
    }
    const { url, bytes, sha256 } = source.manifest;
    expect(url).toMatch(new RegExp(`^https://.+/${file}-[0-9a-f]{8}\\.wgmb$`));
    expect(url).toContain(sha256.slice(0, 8));
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(MAX_CITY_SCENE_BYTES);
  });

  it("carries the source credit shown beside the scene picker", () => {
    expect(MESH_SCENE_CREDITS[variant]?.text).toContain(credit);
  });
});

describe("scene build keys", () => {
  it("uses the same terrain build key for linked and panel settings", () => {
    const linkedSettings = settingsFromSearch(
      "?scene=generatedTerrain&terrainSeed=42&terrainCells=96&terrainRiverWidth=1.27",
    );
    const panelSettings = {
      ...DEFAULT_SETTINGS,
      terrainSeed: 42,
      terrainCells: 96,
      terrainRiverWidth: 1.27,
    };
    expect(sceneBuildKey("generatedTerrain", linkedSettings)).toBe(
      sceneBuildKey("generatedTerrain", panelSettings),
    );
  });

  it("changes with every terrain setting and with nothing else", () => {
    const key = (change: object) =>
      sceneBuildKey("generatedTerrain", { ...DEFAULT_SETTINGS, ...change });
    expect(key({})).toBeDefined();
    expect(key({ exposure: 2, sunHour: 9 })).toBe(key({}));
    for (const change of [
      { terrainSeed: 1 },
      { terrainCells: 64 },
      { terrainRiverWidth: 2 },
    ]) {
      expect(key(change)).not.toBe(key({}));
    }
  });

  it("is absent for scenes whose build reads no settings", () => {
    expect(sceneBuildKey("rooftopCity", DEFAULT_SETTINGS)).toBeUndefined();
    expect(sceneBuildKey("tokyoStation", DEFAULT_SETTINGS)).toBeUndefined();
  });
});

describe("scene rebuild decisions", () => {
  const idle = {
    shown: true,
    shownKey: "k0",
    loading: false,
    loadingKey: undefined,
  };

  it("reloads when the shown scene's key moved on", () => {
    expect(sceneRebuildAction(idle, "k1")).toBe("reload");
    expect(sceneRebuildAction(idle, "k0")).toBe("none");
  });

  it("reloads a change made while the scene's first load is still running", () => {
    const first = {
      shown: false,
      shownKey: undefined,
      loading: true,
      loadingKey: "k0",
    };
    expect(sceneRebuildAction(first, "k1")).toBe("reload");
    expect(sceneRebuildAction(first, "k0")).toBe("none");
  });

  it("keeps a running rebuild when an unrelated setting changes", () => {
    const rebuilding = { ...idle, loading: true, loadingKey: "k1" };
    expect(sceneRebuildAction(rebuilding, "k1")).toBe("none");
  });

  it("cancels a running rebuild that the settings moved back from", () => {
    const rebuilding = { ...idle, loading: true, loadingKey: "k1" };
    expect(sceneRebuildAction(rebuilding, "k0")).toBe("cancel");
  });

  it("does nothing for a scene that is neither shown nor loading, or has no key", () => {
    const away = {
      shown: false,
      shownKey: "k0",
      loading: false,
      loadingKey: undefined,
    };
    expect(sceneRebuildAction(away, "k1")).toBe("none");
    expect(sceneRebuildAction(idle, undefined)).toBe("none");
  });
});
