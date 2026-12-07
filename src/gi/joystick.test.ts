import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cameraBasis,
  DEFAULT_CAMERA,
  lookAroundCamera,
  orbitCamera,
} from "@/gi/camera";
import {
  applyLookStick,
  applyMoveStick,
  defaultJoysticksVisible,
  LOOK_RADIANS_PER_SECOND,
  MOVE_UNITS_PER_SECOND,
  NEUTRAL_STICK,
  stickVector,
} from "@/gi/joystick";
import { dot, length, sub } from "@/gi/math";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("stickVector", () => {
  it("reads the centre and the dead zone as neutral", () => {
    expect(stickVector(0, 0, 28)).toBe(NEUTRAL_STICK);
    expect(stickVector(1, -1, 28)).toBe(NEUTRAL_STICK);
  });

  it("scales deflection with the offset and clamps it to one", () => {
    expect(stickVector(14, 0, 28)).toEqual({ x: 0.5, y: 0 });
    const clamped = stickVector(280, 280, 28);
    expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(1);
    expect(clamped.x).toBeCloseTo(clamped.y);
  });

  it("reads a degenerate radius as neutral", () => {
    expect(stickVector(10, 10, 0)).toBe(NEUTRAL_STICK);
  });
});

describe("applyMoveStick", () => {
  it("travels forward when pushed up, at a speed set by the deflection", () => {
    const camera = orbitCamera(DEFAULT_CAMERA, 0.4, 0.1);
    const forward = cameraBasis(camera, 1).forward;
    const moved = applyMoveStick(camera, { x: 0, y: -1 }, 0.5);
    const travel = sub(cameraBasis(moved, 1).pos, cameraBasis(camera, 1).pos);

    expect(length(travel)).toBeCloseTo(MOVE_UNITS_PER_SECOND * 0.5);
    expect(dot(travel, forward)).toBeCloseTo(MOVE_UNITS_PER_SECOND * 0.5);
  });

  it("travels right when pushed right", () => {
    const camera = DEFAULT_CAMERA;
    const right = cameraBasis(camera, 1).right;
    const moved = applyMoveStick(camera, { x: 0.5, y: 0 }, 1);
    const travel = sub(cameraBasis(moved, 1).pos, cameraBasis(camera, 1).pos);

    expect(dot(travel, right)).toBeCloseTo(MOVE_UNITS_PER_SECOND * 0.5);
  });

  it("leaves the camera alone at neutral", () => {
    expect(applyMoveStick(DEFAULT_CAMERA, NEUTRAL_STICK, 1)).toEqual(
      DEFAULT_CAMERA,
    );
  });
});

describe("applyLookStick", () => {
  const stick = { x: 0.5, y: -0.25 };

  it("turns like a drag in orbit mode", () => {
    expect(applyLookStick(DEFAULT_CAMERA, stick, 0.2, "orbit")).toEqual(
      orbitCamera(
        DEFAULT_CAMERA,
        -0.5 * LOOK_RADIANS_PER_SECOND * 0.2,
        -0.25 * LOOK_RADIANS_PER_SECOND * 0.2,
      ),
    );
  });

  it("turns like a drag in look-around mode", () => {
    expect(applyLookStick(DEFAULT_CAMERA, stick, 0.2, "look-around")).toEqual(
      lookAroundCamera(
        DEFAULT_CAMERA,
        -0.5 * LOOK_RADIANS_PER_SECOND * 0.2,
        -0.25 * LOOK_RADIANS_PER_SECOND * 0.2,
      ),
    );
  });
});

describe("defaultJoysticksVisible", () => {
  it("is on when the primary pointer is coarse", () => {
    const matchMedia = vi.fn().mockReturnValue({ matches: true });
    vi.stubGlobal("matchMedia", matchMedia);

    expect(defaultJoysticksVisible()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith("(pointer: coarse)");
  });

  it("is off when the primary pointer is fine", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false }));

    expect(defaultJoysticksVisible()).toBe(false);
  });

  it("is off when matchMedia is unavailable", () => {
    vi.stubGlobal("matchMedia", undefined);

    expect(defaultJoysticksVisible()).toBe(false);
  });
});
