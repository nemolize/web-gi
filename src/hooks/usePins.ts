import { useCallback, useState } from "react";

// Also the order of the pinned controls on screen.
export const PIN_IDS = [
  "mode",
  "restirMethod",
  "scene",
  "latitude",
  "longitude",
  "date",
  "sunHour",
  "diEnabled",
  "diTemporal",
  "diSpatial",
  "diCandidates",
  "giEnabled",
  "giTemporal",
  "giSpatial",
  "maxBounces",
  "spatialSamples",
  "spatialRadius",
  "atrousTangentSigma",
  "maxHistory",
  "denoise",
  "smoothMotion",
  "motionResolutionScale",
  "motionRestoreDelayMs",
  "lightingDivisor",
  "resolutionScale",
  "autoExposure",
  "exposure",
  "antiAliasing",
  "glare",
  "lensFlare",
  "joysticks",
] as const;

export type PinId = (typeof PIN_IDS)[number];

export const PINS_STORAGE_KEY = "web-gi.pinned-controls";

const DEFAULT_PINS: readonly PinId[] = ["sunHour"];

const parsePins = (stored: string): readonly PinId[] => {
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch (error) {
    if (error instanceof SyntaxError) return DEFAULT_PINS;
    throw error;
  }
  if (!Array.isArray(value)) return DEFAULT_PINS;
  return PIN_IDS.filter((id) => value.includes(id));
};

// Browsers that block site data throw a DOMException on any storage access.
const ignoreBlockedStorage = (error: unknown): void => {
  if (!(error instanceof DOMException)) throw error;
};

const loadPins = (): readonly PinId[] => {
  try {
    const stored = window.localStorage.getItem(PINS_STORAGE_KEY);
    return stored === null ? DEFAULT_PINS : parsePins(stored);
  } catch (error) {
    ignoreBlockedStorage(error);
    return DEFAULT_PINS;
  }
};

export const usePins = () => {
  const [pins, setPins] = useState(loadPins);

  const togglePin = useCallback((id: PinId): void => {
    setPins((current) => {
      const next = current.includes(id)
        ? current.filter((pinned) => pinned !== id)
        : [...current, id];
      try {
        window.localStorage.setItem(PINS_STORAGE_KEY, JSON.stringify(next));
      } catch (error) {
        ignoreBlockedStorage(error);
      }
      return next;
    });
  }, []);

  return { pins, togglePin };
};
