import { describe, expect, it } from "vitest";

import { parseObj } from "./plateau-obj";

describe("OBJ parsing", () => {
  it("fans a polygon and reads the position of a v/vt/vn corner", () => {
    const mesh = parseObj(
      "v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1/5/9 2/6/9 3/7/9 4/8/9\n",
    );
    expect(mesh.triangles).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it("stops on an index past the vertex count instead of skipping it", () => {
    expect(() => parseObj("v 0 0 0\nf 1 2 3\n")).toThrow(/out of range/);
  });

  it("stops on a vertex that is not numeric", () => {
    expect(() => parseObj("v 0 x 0\n")).toThrow(/not numeric/);
  });
});
