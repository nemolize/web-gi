export type RenderSize = {
  readonly width: number;
  readonly height: number;
};

/** Keeps the reservoir buffers well inside the default storage-binding limit. */
export const MAX_RENDER_PIXELS = 1_000_000;

const MIN_RENDER_SIZE: RenderSize = { width: 1, height: 1 };

export const resolveInteractionSize = (
  size: RenderSize,
  scale: number,
): RenderSize => {
  if (!Number.isFinite(scale) || scale >= 1) return size;
  const clamped = Math.max(scale, 0);
  return {
    width: Math.max(1, Math.floor(size.width * clamped)),
    height: Math.max(1, Math.floor(size.height * clamped)),
  };
};

/** Mirrored by `lightingResolution` in common.wgsl. */
export const resolveLightingSize = (
  size: RenderSize,
  divisor: number,
): RenderSize =>
  divisor > 1
    ? {
        width: Math.ceil(size.width / divisor),
        height: Math.ceil(size.height / divisor),
      }
    : size;

/** Coarser divisors use a corner of the allocation sized for this one. */
export const FINEST_REDUCED_DIVISOR = 2;

export const allocatedLightingDivisor = (divisor: number): number =>
  divisor > 1 ? FINEST_REDUCED_DIVISOR : 1;

/** Most render pixels whose reservoirs, allocated for `divisor`, fit one buffer. */
export const reservoirPixelLimit = (
  limits: Pick<
    GPUSupportedLimits,
    "maxStorageBufferBindingSize" | "maxBufferSize"
  >,
  reservoirBytes: number,
  divisor: number,
): number => {
  const elements = Math.floor(
    Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize) /
      reservoirBytes,
  );
  if (divisor === 1) return elements;
  // Each axis rounds up, so a grid of w / d x h / d may hold up to one extra row and column.
  const side = Math.max(1, Math.sqrt(elements) - 1);
  return Math.floor(side * side * divisor * divisor);
};

export type RenderSizeRequest = {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly resolutionScale: number;
  readonly devicePixelRatio: number;
  /** Largest extent either axis may take, from the device's own limits. */
  readonly maxDimension: number;
  /**
   * The caller's memory budget. Every target scales with it, so a device that
   * cannot allocate at the default renders at a smaller one.
   */
  readonly maxPixels?: number;
};

export const resolveRenderSize = ({
  cssWidth,
  cssHeight,
  resolutionScale,
  devicePixelRatio,
  maxDimension,
  maxPixels = MAX_RENDER_PIXELS,
}: RenderSizeRequest): RenderSize => {
  if (
    !Number.isFinite(cssWidth) ||
    !Number.isFinite(cssHeight) ||
    !Number.isFinite(resolutionScale) ||
    !Number.isFinite(devicePixelRatio) ||
    !Number.isFinite(maxDimension) ||
    !Number.isFinite(maxPixels) ||
    cssWidth < 0 ||
    cssHeight < 0 ||
    resolutionScale <= 0 ||
    devicePixelRatio <= 0 ||
    maxDimension < 1 ||
    maxPixels < 1
  ) {
    return MIN_RENDER_SIZE;
  }
  const pixelLimit = Math.floor(maxPixels);

  const scale = resolutionScale * devicePixelRatio;
  const targetWidth = cssWidth * scale;
  const targetHeight = cssHeight * scale;
  if (
    !Number.isFinite(scale) ||
    !Number.isFinite(targetWidth) ||
    !Number.isFinite(targetHeight)
  ) {
    return MIN_RENDER_SIZE;
  }

  const dimensionLimit = Math.floor(maxDimension);
  const rawWidth = Math.max(1, Math.floor(targetWidth));
  const rawHeight = Math.max(1, Math.floor(targetHeight));
  if (
    rawWidth <= dimensionLimit &&
    rawHeight <= dimensionLimit &&
    rawWidth * rawHeight <= pixelLimit
  ) {
    return { width: rawWidth, height: rawHeight };
  }

  const shrink = Math.min(
    1,
    dimensionLimit / targetWidth,
    dimensionLimit / targetHeight,
    Math.sqrt(pixelLimit / targetWidth / targetHeight),
  );
  if (!Number.isFinite(shrink) || shrink <= 0) return MIN_RENDER_SIZE;

  const width = Math.min(
    dimensionLimit,
    Math.max(1, Math.floor(targetWidth * shrink)),
  );
  const height = Math.min(
    dimensionLimit,
    Math.max(1, Math.floor(targetHeight * shrink)),
  );
  if (width * height <= pixelLimit) return { width, height };
  return width > height
    ? { width: Math.max(1, Math.floor(pixelLimit / height)), height }
    : { width, height: Math.max(1, Math.floor(pixelLimit / width)) };
};

export const bdptPixelLimitFromSearch = (search: string): number => {
  const raw = new URLSearchParams(search).get("bdptPixels");
  if (raw === null || !/^[1-9][0-9]*$/.test(raw)) return MAX_RENDER_PIXELS;
  const pixels = Number(raw);
  return Number.isSafeInteger(pixels)
    ? Math.min(pixels, MAX_RENDER_PIXELS)
    : MAX_RENDER_PIXELS;
};
