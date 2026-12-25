import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { OrbitCamera } from "@/gi/camera";
import { reproFromSearch, reproUrl } from "@/gi/repro";
import type { SelectableScene } from "@/gi/scene";
import {
  isBenchmarkLink,
  type RenderSettings,
  sanitizedRenderQueryParams,
} from "@/gi/settings";

// Safari throws past 100 history writes in 30 seconds.
const ADDRESS_SYNC_INTERVAL_MS = 500;

export const useReproductionLink = (
  canvasRef: RefObject<HTMLCanvasElement | null>,
  settingsRef: RefObject<RenderSettings>,
  cameraRef: RefObject<OrbitCamera>,
  rendererRef: RefObject<object | null>,
  running: boolean,
) => {
  const [link] = useState(() => reproFromSearch(window.location.search));
  // Held until its scene is installed, which would otherwise reframe over it.
  const linkedRef = useRef(
    link?.camera ? { camera: link.camera, scene: link.settings.scene } : null,
  );
  const framedSceneRef = useRef<SelectableScene | null>(null);
  const addressHeldRef = useRef(false);

  const linkedCamera = useCallback((): OrbitCamera | null => {
    // A scene switched away from takes its camera with it.
    if (linkedRef.current?.scene !== settingsRef.current.scene)
      linkedRef.current = null;
    return linkedRef.current?.camera ?? null;
  }, [settingsRef]);

  /** Call every frame; returns the linked camera once, when it is due. */
  const takeLinkedCamera = useCallback(
    (installedScene: SelectableScene): OrbitCamera | null => {
      framedSceneRef.current = installedScene;
      const camera = linkedCamera();
      if (camera === null || installedScene !== settingsRef.current.scene)
        return null;
      linkedRef.current = null;
      return camera;
    },
    [linkedCamera, settingsRef],
  );

  const dropLinkedCamera = useCallback((): void => {
    linkedRef.current = null;
  }, []);

  /** An address naming the failed scene stays as is, so a reload retries it. */
  const holdAddress = useCallback((failed: SelectableScene): void => {
    const named = reproFromSearch(window.location.search)?.settings.scene;
    // A bare address retries the remembered scene, so it is kept too.
    addressHeldRef.current = named === undefined || named === failed;
  }, []);
  const releaseAddress = useCallback((): void => {
    addressHeldRef.current = false;
  }, []);

  const reproductionUrl = useCallback((): string | null => {
    const settings = settingsRef.current;
    const camera =
      linkedCamera() ??
      (framedSceneRef.current === settings.scene ? cameraRef.current : null);
    // A renderer that never ran has no framing to record, only settings.
    if (camera === null && rendererRef.current !== null) return null;
    const canvas = canvasRef.current;
    return reproUrl(
      window.location,
      settings,
      camera,
      canvas === null
        ? null
        : {
            width: canvas.clientWidth,
            height: canvas.clientHeight,
            devicePixelRatio: window.devicePixelRatio,
          },
    );
  }, [cameraRef, canvasRef, linkedCamera, rendererRef, settingsRef]);

  // A renderer that failed to start must not rewrite the link it was given.
  useEffect(() => {
    if (!running) return;
    const given = sanitizedRenderQueryParams(window.location.search);
    // A benchmark reads its parameters back from the address while it runs.
    if (isBenchmarkLink(given)) return;
    const interval = window.setInterval(() => {
      if (addressHeldRef.current) return;
      const url = reproductionUrl();
      if (url !== null && url !== window.location.href)
        window.history.replaceState(window.history.state, "", url);
    }, ADDRESS_SYNC_INTERVAL_MS);
    return () => {
      window.clearInterval(interval);
    };
  }, [reproductionUrl, running]);

  return {
    takeLinkedCamera,
    dropLinkedCamera,
    holdAddress,
    releaseAddress,
    reproductionUrl,
  };
};
