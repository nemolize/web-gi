import { useCallback, useState } from "react";

import { readStored, writeStored } from "@/utils/storage";

export const PIN_SECTIONS = [
  { title: "Renderer", ids: ["mode", "restirMethod", "scene"] },
  { title: "Sun", ids: ["latitude", "longitude", "date", "sunHour"] },
  {
    title: "Direct light",
    ids: ["diEnabled", "diTemporal", "diSpatial", "diCandidates"],
  },
  {
    title: "Indirect light",
    ids: ["giEnabled", "giTemporal", "giSpatial", "maxBounces"],
  },
  {
    title: "Reuse & filtering",
    ids: [
      "spatialSamples",
      "spatialRadius",
      "atrousTangentSigma",
      "maxHistory",
      "denoise",
    ],
  },
  {
    title: "Output",
    ids: [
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
    ],
  },
] as const;

export type PinId = (typeof PIN_SECTIONS)[number]["ids"][number];

export const PIN_IDS = PIN_SECTIONS.flatMap<PinId>((section) => section.ids);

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

const loadPins = (): readonly PinId[] => {
  const stored = readStored(PINS_STORAGE_KEY);
  return stored === null ? DEFAULT_PINS : parsePins(stored);
};

export const usePins = () => {
  const [pins, setPins] = useState(loadPins);

  const togglePin = useCallback((id: PinId): void => {
    setPins((current) => {
      const next = current.includes(id)
        ? current.filter((pinned) => pinned !== id)
        : [...current, id];
      writeStored(PINS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return { pins, togglePin };
};
