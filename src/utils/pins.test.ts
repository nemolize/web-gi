import { describe, expect, it } from "vitest";

import { PIN_SECTIONS } from "@/utils/pins";

describe("the pinned tray's regrouped sections", () => {
  it.each([
    [
      "Camera",
      [
        "autoExposure",
        "exposure",
        "glare",
        "lensFlare",
        "lensFlareBlades",
        "lensFlareImperfections",
      ],
    ],
    [
      "Quality & performance",
      [
        "resolutionScale",
        "lightingDivisor",
        "antiAliasing",
        "smoothMotion",
        "motionResolutionScale",
        "motionRestoreDelayMs",
      ],
    ],
    ["Navigation", ["joysticks"]],
  ])("keeps the saved pin ids under %s", (title, ids) => {
    expect(
      PIN_SECTIONS.find((section) => section.title === title)?.ids,
    ).toEqual(ids);
  });
});
