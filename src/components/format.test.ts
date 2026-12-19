import { describe, expect, it } from "vitest";

import { formatDayOfYear, formatHour, formatMetres } from "@/components/format";

describe("panel formatters", () => {
  it("switch metres to kilometres at 1000", () => {
    expect(formatMetres(999)).toBe("999 m");
    expect(formatMetres(1000)).toBe("1.0 km");
    expect(formatMetres(10_000)).toBe("10.0 km");
  });

  it("format the hour and the day", () => {
    expect(formatHour(15.25)).toBe("15:15");
    expect(formatHour(24)).toBe("00:00");
    expect(formatDayOfYear(1)).toBe("1/1");
    expect(formatDayOfYear(365)).toBe("12/31");
  });
});
