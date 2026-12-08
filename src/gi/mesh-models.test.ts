import { describe, expect, it } from "vitest";

import { MESH_SCENE_CREDITS, meshSceneSource } from "@/gi/mesh-models";

const MAX_CITY_SCENE_BYTES = 35 * 1024 * 1024;

describe.each([
  { variant: "tokyoStation", name: "Tokyo Station", file: "tokyo-station" },
  { variant: "shibuya", name: "Shibuya", file: "shibuya" },
] as const)("$name scene source", ({ variant, name, file }) => {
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

  it("carries the PLATEAU credit shown beside the scene picker", () => {
    expect(MESH_SCENE_CREDITS[variant]).toContain("PLATEAU");
  });
});
