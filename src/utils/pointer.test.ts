import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultJoysticksVisible } from "@/utils/pointer";

afterEach(() => {
  vi.unstubAllGlobals();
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
