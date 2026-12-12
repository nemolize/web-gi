import { useEffect } from "react";

import { meshSceneSource } from "@/gi/mesh-models";
import {
  isMeshScene,
  MESH_SCENE_VARIANTS,
  SCENE_VARIANTS,
  type SelectableScene,
} from "@/gi/scene";
import {
  type RenderSettings,
  sanitizedRenderQueryParams,
  sceneChangePatch,
  settingsFromSearch,
} from "@/gi/settings";
import { readStored, writeStored } from "@/utils/storage";

export const LAST_SCENE_STORAGE_KEY = "web-gi.last-scene";

// A benchmark link picks its own scene, and must not become the user's.
const isBenchmark = (params: URLSearchParams): boolean =>
  ["preset", "compare", "measure"].some((key) => params.has(key));

const storedScene = (): SelectableScene | undefined => {
  const stored = readStored(LAST_SCENE_STORAGE_KEY);
  const scene = [...SCENE_VARIANTS, ...MESH_SCENE_VARIANTS].find(
    (variant) => variant === stored,
  );
  if (scene === undefined) return undefined;
  return isMeshScene(scene) && meshSceneSource(scene) === undefined
    ? undefined
    : scene;
};

export const initialSettings = (search: string): RenderSettings => {
  const settings = settingsFromSearch(search);
  const params = sanitizedRenderQueryParams(search);
  if (params.has("scene") || isBenchmark(params)) return settings;
  const scene = storedScene();
  return scene === undefined
    ? settings
    : { ...settings, ...sceneChangePatch(scene, settings) };
};

export const useRememberScene = (
  selected: SelectableScene,
  presented: SelectableScene | null,
  loadFailed: boolean,
): void => {
  useEffect(() => {
    // A mesh scene still loading presents a backdrop, and a failed one falls
    // back to it, so neither is what the user last looked at.
    if (loadFailed || presented !== selected) return;
    if (isBenchmark(sanitizedRenderQueryParams(window.location.search))) return;
    writeStored(LAST_SCENE_STORAGE_KEY, presented);
  }, [selected, presented, loadFailed]);
};
