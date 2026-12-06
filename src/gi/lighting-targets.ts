// Resources that only reduced-resolution lighting uses: its own copy of the G-buffer
// and the render-sized illumination the upsample writes.

import { type RenderSize, resolveLightingSize } from "@/gi/render-size";

/** The finest reduced divisor sizes the textures; coarser ones use a corner of them. */
const FINEST_REDUCED_DIVISOR = 2;

export type LightingSurfaces = {
  readonly depth: readonly GPUTexture[];
  readonly normal: readonly GPUTexture[];
  readonly albedo: GPUTexture;
};

export type ReducedLightingTargets = {
  readonly textures: readonly GPUTexture[];
  readonly surfaces: LightingSurfaces;
  readonly upsampled: GPUTextureView;
  readonly gbuffer: readonly GPUBindGroup[];
  readonly upsample: readonly GPUBindGroup[];
};

type ReducedLightingLayouts = {
  readonly lightingGbuffer: GPUBindGroupLayout;
  readonly upsample: GPUBindGroupLayout;
};

export const createReducedLightingTargets = (
  device: GPUDevice,
  layouts: ReducedLightingLayouts,
  size: RenderSize,
  render: LightingSurfaces,
  filtered: GPUTexture,
): ReducedLightingTargets => {
  const texture = (
    label: string,
    format: GPUTextureFormat,
    extent: RenderSize,
  ): GPUTexture =>
    device.createTexture({
      label,
      size: { width: extent.width, height: extent.height },
      format,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  const lighting = resolveLightingSize(size, FINEST_REDUCED_DIVISOR);
  const parities = [0, 1];
  const depth = parities.map((p) =>
    texture(`lighting-depth-${String(p)}`, "r32float", lighting),
  );
  const normal = parities.map((p) =>
    texture(`lighting-normal-${String(p)}`, "rgba16float", lighting),
  );
  const albedo = texture("lighting-albedo", "rgba8unorm", lighting);
  const upsampled = texture("upsampled", "rgba16float", size);
  const upsampledView = upsampled.createView();

  const group = (
    layout: GPUBindGroupLayout,
    textures: readonly (GPUTexture | undefined)[],
  ): GPUBindGroup =>
    device.createBindGroup({
      layout,
      entries: textures.map((resource, binding) => {
        if (resource === undefined) {
          throw new Error(`Missing ${layout.label} texture ${String(binding)}`);
        }
        return { binding, resource: resource.createView() };
      }),
    });

  return {
    textures: [...depth, ...normal, albedo, upsampled],
    surfaces: { depth, normal, albedo },
    upsampled: upsampledView,
    gbuffer: parities.map((p) =>
      group(layouts.lightingGbuffer, [
        render.depth[p],
        render.normal[p],
        render.albedo,
        depth[p],
        normal[p],
        albedo,
      ]),
    ),
    upsample: parities.map((p) =>
      group(layouts.upsample, [
        filtered,
        render.depth[p],
        render.normal[p],
        upsampled,
      ]),
    ),
  };
};
