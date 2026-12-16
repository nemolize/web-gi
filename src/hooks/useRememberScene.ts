import { useEffect } from "react";

import type { SelectableScene } from "@/gi/scene";
import { isBenchmarkLink, sanitizedRenderQueryParams } from "@/gi/settings";
import { LAST_SCENE_STORAGE_KEY } from "@/utils/lastScene";
import { writeStored } from "@/utils/storage";

export const useRememberScene = (
  selected: SelectableScene,
  presented: SelectableScene | null,
  loadFailed: boolean,
): void => {
  useEffect(() => {
    // A mesh scene still loading presents nothing, and a failed one falls
    // back to the backdrop, so neither is what the user last looked at.
    if (loadFailed || presented !== selected) return;
    // A benchmark's scene must not become the user's.
    const params = sanitizedRenderQueryParams(window.location.search);
    if (isBenchmarkLink(params)) return;
    writeStored(LAST_SCENE_STORAGE_KEY, presented);
  }, [selected, presented, loadFailed]);
};
