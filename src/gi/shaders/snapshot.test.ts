import { expect, it } from "vitest";

import presentWgsl from "@/gi/shaders/present.wgsl?raw";
import snapshotWgsl from "@/gi/shaders/snapshot.wgsl?raw";

// The tone curve divides by the current exposure, so the cross-fade has to be exposed with it too.
it("exposes the faded-out frame with the current exposure, not the one it was taken at", () => {
  expect(snapshotWgsl).not.toContain("uni.exposure");
  expect(presentWgsl).toContain(
    "displayExposed(transitionRadiance(coord.xy) * uni.exposure",
  );
});
