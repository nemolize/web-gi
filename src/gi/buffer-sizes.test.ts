import { describe, expect, it } from "vitest";

import { formatBytes, summarizeBuffers } from "@/gi/buffer-sizes";

const texture = (
  label: string,
  width: number,
  height: number,
  format: GPUTextureFormat,
) => ({ label, width, height, format });
const buffer = (label: string, size: number) => ({ label, size });

describe("summarizeBuffers", () => {
  it("sizes a texture by its format and groups numbered copies into one row", () => {
    const rows = summarizeBuffers(
      [
        texture("depth-0", 10, 4, "r32float"),
        texture("depth-1", 10, 4, "r32float"),
        texture("history-0", 10, 4, "rgba32float"),
        texture("albedo-0", 10, 4, "rgba8unorm"),
        texture("atrous-0", 10, 4, "rgba16float"),
      ],
      [],
    );
    expect(rows).toEqual([
      { label: "depth", count: 2, dimensions: "10×4", bytes: 320 },
      { label: "history", count: 1, dimensions: "10×4", bytes: 640 },
      { label: "albedo", count: 1, dimensions: "10×4", bytes: 160 },
      { label: "atrous", count: 1, dimensions: "10×4", bytes: 320 },
    ]);
  });

  it("reports a buffer by its byte size without dimensions", () => {
    expect(
      summarizeBuffers(
        [],
        [buffer("di-final-0", 1000), buffer("di-final-1", 1000)],
      ),
    ).toEqual([{ label: "di-final", count: 2, dimensions: null, bytes: 2000 }]);
  });

  it("refuses a format whose texel size is unknown rather than under-reporting", () => {
    expect(() =>
      summarizeBuffers([texture("x-0", 2, 2, "rgb10a2unorm")], []),
    ).toThrow(/rgb10a2unorm/);
  });
});

describe("formatBytes", () => {
  it.each([
    [16, "16 B"],
    [512, "512 B"],
    [1024, "1.0 KB"],
    [1536, "1.5 KB"],
    [3 * 1024 * 1024, "3.0 MB"],
  ])("formats %i bytes as %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
