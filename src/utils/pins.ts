export const PIN_SECTIONS = [
  { title: "Renderer", ids: ["mode", "restirMethod", "scene"] },
  {
    title: "Sun",
    ids: ["latitude", "longitude", "date", "sunHour", "moonAge"],
  },
  {
    title: "Camera",
    ids: [
      "autoExposure",
      "exposure",
      "glare",
      "lensFlare",
      "lensFlareBlades",
      "lensFlareImperfections",
    ],
  },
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
    title: "Quality & performance",
    ids: [
      "resolutionScale",
      "lightingDivisor",
      "antiAliasing",
      "smoothMotion",
      "motionResolutionScale",
      "motionRestoreDelayMs",
    ],
  },
  { title: "Navigation", ids: ["joysticks"] },
] as const;

export type PinId = (typeof PIN_SECTIONS)[number]["ids"][number];

export const PIN_IDS = PIN_SECTIONS.flatMap<PinId>((section) => section.ids);

export type PinSectionTitle = (typeof PIN_SECTIONS)[number]["title"];
