import { describe, expect, it } from "vitest";

import { cameraBasis, DEFAULT_CAMERA, orbitCamera } from "@/gi/camera";
import {
  cameraBasesEqual,
  TAA_FRESH,
  TAA_MOVING,
  TAA_STILL,
  type TaaFrameState,
  taaMode,
} from "@/gi/taa";

const READY: TaaFrameState = {
  previousRecorded: true,
  sameSize: true,
  historyFrames: 5,
  cameraStill: true,
};

describe("taaMode", () => {
  it("accumulates while the camera is still and reprojects while it moves", () => {
    expect(taaMode(READY)).toBe(TAA_STILL);
    expect(taaMode({ ...READY, cameraStill: false })).toBe(TAA_MOVING);
  });

  it.each([
    ["TAA was off on the previous frame", { previousRecorded: false }],
    ["the render size changed", { sameSize: false }],
    ["the renderer reset accumulation", { historyFrames: 0 }],
  ] as const)("starts fresh when %s, moving or not", (_, patch) => {
    expect(taaMode({ ...READY, ...patch })).toBe(TAA_FRESH);
    expect(taaMode({ ...READY, ...patch, cameraStill: false })).toBe(TAA_FRESH);
  });
});

describe("cameraBasesEqual", () => {
  const basis = cameraBasis(DEFAULT_CAMERA, 16 / 9);

  it("matches an identical basis and rejects a moved eye, a turn or a new aspect", () => {
    expect(cameraBasesEqual(basis, cameraBasis(DEFAULT_CAMERA, 16 / 9))).toBe(
      true,
    );
    expect(
      cameraBasesEqual(
        basis,
        cameraBasis(orbitCamera(DEFAULT_CAMERA, 0.01, 0), 16 / 9),
      ),
    ).toBe(false);
    expect(cameraBasesEqual(basis, cameraBasis(DEFAULT_CAMERA, 4 / 3))).toBe(
      false,
    );
  });
});
