import { describe, expect, it } from "vitest";

import { formatDayOfYear, formatHour } from "@/components/format";

describe("panel formatters", () => {
  it("format the hour and the day", () => {
    expect(formatHour(15.25)).toBe("15:15");
    expect(formatHour(24)).toBe("00:00");
    expect(formatDayOfYear(1)).toBe("1/1");
    expect(formatDayOfYear(365)).toBe("12/31");
  });
});
