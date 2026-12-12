import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, settingsFromSearch } from "@/gi/settings";
import { initialSettings, LAST_SCENE_STORAGE_KEY } from "@/utils/lastScene";

afterEach(() => {
  window.localStorage.clear();
});

describe("initialSettings", () => {
  it("opens the stored scene, with that scene's sun time", () => {
    window.localStorage.setItem(LAST_SCENE_STORAGE_KEY, "sunsetDunes");

    expect(initialSettings("")).toMatchObject({
      scene: "sunsetDunes",
      sunHour: 18.25,
    });
  });

  it.each(["?scene=generatedTerrain", "?preset=heavy", "?measure=auto"])(
    "leaves %s as the link says",
    (search) => {
      window.localStorage.setItem(LAST_SCENE_STORAGE_KEY, "sunsetDunes");

      expect(initialSettings(search)).toEqual(settingsFromSearch(search));
    },
  );

  it("ignores a stored name that is no scene", () => {
    window.localStorage.setItem(LAST_SCENE_STORAGE_KEY, "atlantis");

    expect(initialSettings("").scene).toBe(DEFAULT_SETTINGS.scene);
  });
});
