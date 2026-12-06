import { describe, expect, it } from "vitest";

import type { RenderSizeRequest } from "@/gi/render-size";
import {
  allocatedLightingDivisor,
  MAX_RENDER_PIXELS,
  reservoirPixelLimit,
  resolveInteractionSize,
  resolveLightingSize,
  resolveRenderSize,
} from "@/gi/render-size";

const MAX_RENDER_DIMENSION = 8192;

describe("interaction resolution", () => {
  it("reduces the already capped high-DPI size and restores its exact dimensions", () => {
    const full = resolveRenderSize({
      cssWidth: 412,
      cssHeight: 915,
      resolutionScale: 0.75,
      devicePixelRatio: 3,
      maxDimension: MAX_RENDER_DIMENSION,
    });
    const moving = resolveInteractionSize(full, 0.5);
    expect(moving.width * moving.height).toBeLessThanOrEqual(
      MAX_RENDER_PIXELS / 4,
    );
    expect(moving.width / moving.height).toBeCloseTo(
      full.width / full.height,
      2,
    );
    expect(resolveInteractionSize(full, 1)).toEqual(full);
  });

  it("applies the requested scale per axis and ignores a scale of 1 or more", () => {
    const full = { width: 800, height: 600 };
    expect(resolveInteractionSize(full, 0.25)).toEqual({
      width: 200,
      height: 150,
    });
    expect(resolveInteractionSize(full, 0.7)).toEqual({
      width: 560,
      height: 420,
    });
    expect(resolveInteractionSize(full, 1)).toEqual(full);
    expect(resolveInteractionSize(full, Number.NaN)).toEqual(full);
    expect(resolveInteractionSize(full, 0)).toEqual({
      width: 1,
      height: 1,
    });
  });

  it("keeps a one-pixel extent usable", () => {
    expect(resolveInteractionSize({ width: 1, height: 3 }, 0.5)).toEqual({
      width: 1,
      height: 1,
    });
  });
});

type Overrides = Partial<RenderSizeRequest> &
  Pick<RenderSizeRequest, "cssWidth" | "cssHeight">;

/** Fills in the fields a case is not exercising, so only those it is show up. */
const resolve = (request: Overrides) =>
  resolveRenderSize({
    resolutionScale: 1,
    devicePixelRatio: 1,
    maxDimension: MAX_RENDER_DIMENSION,
    ...request,
  });

describe("resolveRenderSize", () => {
  it("uses CSS pixels on a standard-density display", () => {
    expect(resolve({ cssWidth: 800, cssHeight: 600 })).toEqual({
      width: 800,
      height: 600,
    });
  });

  it("uses device pixels on a high-density display", () => {
    expect(
      resolve({ cssWidth: 200, cssHeight: 100, devicePixelRatio: 2 }),
    ).toEqual({ width: 400, height: 200 });
  });

  it("applies the resolution scale relative to device pixels", () => {
    expect(
      resolve({
        cssWidth: 200,
        cssHeight: 100,
        resolutionScale: 0.75,
        devicePixelRatio: 2,
      }),
    ).toEqual({ width: 300, height: 150 });
  });

  it("preserves the aspect ratio within the pixel budget", () => {
    const size = resolve({
      cssWidth: 1600,
      cssHeight: 900,
      devicePixelRatio: 2,
    });

    expect(size).toEqual({ width: 1333, height: 750 });
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_RENDER_PIXELS);
  });

  it("keeps narrow targets useful when an exact ratio wastes the budget", () => {
    expect(
      resolve({
        cssWidth: 2,
        cssHeight: 1_000_000,
        maxDimension: 1_000_000,
      }),
    ).toEqual({ width: 1, height: 707_106 });
  });

  it("limits each axis to the device capability", () => {
    expect(resolve({ cssWidth: 20_000, cssHeight: 10 })).toEqual({
      width: MAX_RENDER_DIMENSION,
      height: 4,
    });
  });

  it("changes smoothly across a one-pixel resize", () => {
    const before = resolve({ cssWidth: 1366, cssHeight: 768 });
    const after = resolve({ cssWidth: 1367, cssHeight: 768 });

    expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
    expect(before.width * before.height).toBeGreaterThan(
      MAX_RENDER_PIXELS * 0.99,
    );
    expect(after.width * after.height).toBeGreaterThan(
      MAX_RENDER_PIXELS * 0.99,
    );
  });

  it.each([
    [2_000_000, 1, { width: MAX_RENDER_DIMENSION, height: 1 }],
    [1, 2_000_000, { width: 1, height: MAX_RENDER_DIMENSION }],
  ] as const)(
    "keeps an extreme %d × %d aspect ratio within every limit",
    (cssWidth, cssHeight, expected) => {
      const size = resolve({ cssWidth, cssHeight });

      expect(size).toEqual(expected);
      expect(size.width * size.height).toBeLessThanOrEqual(MAX_RENDER_PIXELS);
      expect(size.width).toBeLessThanOrEqual(MAX_RENDER_DIMENSION);
      expect(size.height).toBeLessThanOrEqual(MAX_RENDER_DIMENSION);
    },
  );

  // The renderer lowers the budget when a device cannot allocate the targets.
  it("honours a caller-supplied pixel budget", () => {
    const size = resolve({ cssWidth: 800, cssHeight: 600, maxPixels: 65_536 });

    expect(size.width * size.height).toBeLessThanOrEqual(65_536);
    expect(size.width / size.height).toBeCloseTo(800 / 600, 2);
  });

  it.each<Overrides>([
    { cssWidth: Number.POSITIVE_INFINITY, cssHeight: 600 },
    {
      cssWidth: 800,
      cssHeight: 600,
      resolutionScale: Number.POSITIVE_INFINITY,
    },
    {
      cssWidth: 800,
      cssHeight: 600,
      resolutionScale: Number.MAX_VALUE,
      devicePixelRatio: Number.MAX_VALUE,
    },
    { cssWidth: 800, cssHeight: 600, maxPixels: 0 },
    { cssWidth: 800, cssHeight: 600, maxPixels: Number.NaN },
    // The only budget the finiteness check catches on its own: every other
    // invalid value also collapses the shrink factor further down.
    { cssWidth: 800, cssHeight: 600, maxPixels: Number.POSITIVE_INFINITY },
  ])("falls back safely for invalid or overflowing inputs", (request) => {
    expect(resolve(request)).toEqual({ width: 1, height: 1 });
  });
});

describe("lighting resolution", () => {
  it.each([
    [2, { width: 401, height: 300 }],
    [3, { width: 267, height: 200 }],
    [4, { width: 201, height: 150 }],
  ])(
    "divides each dimension by %i, rounding up so every render pixel is covered",
    (divisor, expected) => {
      expect(resolveLightingSize({ width: 801, height: 600 }, divisor)).toEqual(
        expected,
      );
    },
  );

  it("never goes below one pixel", () => {
    expect(resolveLightingSize({ width: 1, height: 1 }, 4)).toEqual({
      width: 1,
      height: 1,
    });
  });

  it("is the render size when lighting is not reduced", () => {
    const size = { width: 801, height: 601 };
    expect(resolveLightingSize(size, 1)).toEqual(size);
  });
});

describe("allocatedLightingDivisor", () => {
  it.each([
    [1, 1],
    [2, 2],
    [3, 2],
    [4, 2],
  ])("sizes allocations for divisor %i at %i", (active, allocated) => {
    expect(allocatedLightingDivisor(active)).toBe(allocated);
  });
});

describe("reservoirPixelLimit", () => {
  const limits = { maxStorageBufferBindingSize: 48_000, maxBufferSize: 1e9 };

  it("is the element count the smaller device limit holds at full lighting", () => {
    expect(reservoirPixelLimit(limits, 48, 1)).toBe(1000);
    expect(
      reservoirPixelLimit({ ...limits, maxBufferSize: 24_000 }, 48, 1),
    ).toBe(500);
  });

  it("allows about divisor squared more pixels when the grid is reduced", () => {
    const reduced = reservoirPixelLimit(limits, 48, 2);
    expect(reduced).toBeGreaterThan(3000);
    expect(reduced).toBeLessThanOrEqual(4000);
  });
});
