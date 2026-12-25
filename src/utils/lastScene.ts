import { availableScene } from "@/gi/mesh-models";
import { reproFromSearch } from "@/gi/repro";
import type { SelectableScene } from "@/gi/scene";
import {
  isBenchmarkLink,
  type RenderSettings,
  sanitizedRenderQueryParams,
  sceneChangePatch,
  settingsFromSearch,
} from "@/gi/settings";
import { readStored } from "@/utils/storage";

export const LAST_SCENE_STORAGE_KEY = "web-gi.last-scene";

const storedScene = (): SelectableScene | undefined =>
  availableScene(readStored(LAST_SCENE_STORAGE_KEY));

export const initialSettings = (search: string): RenderSettings => {
  const repro = reproFromSearch(search);
  if (repro !== null) return repro.settings;
  const settings = settingsFromSearch(search);
  const params = sanitizedRenderQueryParams(search);
  if (params.has("scene") || isBenchmarkLink(params)) return settings;
  const scene = storedScene();
  return scene === undefined
    ? settings
    : { ...settings, ...sceneChangePatch(scene, settings) };
};
