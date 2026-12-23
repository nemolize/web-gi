import { describe, expect, it } from "vitest";

import {
  formatDayOfYear,
  formatExposure,
  formatHour,
} from "@/components/format";

describe("panel formatters", () => {
  it("format the hour and the day", () => {
    expect(formatHour(15.25)).toBe("15:15");
    expect(formatHour(24)).toBe("00:00");
    expect(formatDayOfYear(1)).toBe("1/1");
    expect(formatDayOfYear(365)).toBe("12/31");
  });
});

describe("formatExposure", () => {
  it.each([
    [0.00018, "1.8e-4"],
    [0.01, "0.0100"],
    [999, "999"],
    [1000, "1.0e+3"],
  ])("shows %d as %s", (exposure, shown) => {
    expect(formatExposure(exposure)).toBe(shown);
  });
});
