export const PIN_SECTIONS = [
  { title: "Renderer", ids: ["mode", "restirMethod", "scene"] },
  {
    title: "Sun",
    ids: ["latitude", "longitude", "date", "sunHour", "moonAge"],
  },
  {
    title: "Fog",
    ids: ["fogEnabled", "fogVisibility", "fogScaleHeight", "fogScatterLimit"],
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

export type PinSectionTitle = (typeof PIN_SECTIONS)[number]["title"];
