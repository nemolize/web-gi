/**
 * Every image that holds scene radiance. Half float bottoms out at 6e-8, about where a moonlit
 * scene lies in render units (ADR 0015), so it loses the colour and gradation of a night (ADR 0024).
 */
export const RADIANCE_FORMAT: GPUTextureFormat = "rgba32float";
