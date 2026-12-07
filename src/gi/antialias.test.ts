import { expect, it } from "vitest";

import { filterUniform } from "@/gi/antialias";

it("lays the filter uniform out as extent, capacity, then the search scale", () => {
  for (const scale of [1, 2, 4] as const) {
    expect(
      Array.from(
        filterUniform(
          { width: 40, height: 20 },
          { width: 64, height: 32 },
          scale,
        ),
      ),
    ).toEqual([40, 20, 64, 32, scale]);
  }
});
