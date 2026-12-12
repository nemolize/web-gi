import { meshSceneSource } from "@/gi/mesh-models";
import {
  isMeshScene,
  MESH_SCENE_VARIANTS,
  SCENE_VARIANTS,
  type SelectableScene,
} from "@/gi/scene";
import {
  isBenchmarkLink,
  type RenderSettings,
  sanitizedRenderQueryParams,
  sceneChangePatch,
  settingsFromSearch,
} from "@/gi/settings";
import { readStored } from "@/utils/storage";

export const LAST_SCENE_STORAGE_KEY = "web-gi.last-scene";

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
  if (params.has("scene") || isBenchmarkLink(params)) return settings;
  const scene = storedScene();
  return scene === undefined
    ? settings
    : { ...settings, ...sceneChangePatch(scene, settings) };
};
