// Resources that only reduced-resolution lighting uses: its own copy of the G-buffer
// and the bind groups that upsample its illumination to the render size.

import { DEFAULT_WORKGROUP_SIZE } from "@/gi/atrous";
import {
  FINEST_REDUCED_DIVISOR,
  type RenderSize,
  resolveLightingSize,
} from "@/gi/render-size";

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
  readonly fallback: readonly GPUBindGroup[];
  readonly fallbackList: GPUBuffer;
  readonly buffers: readonly GPUBuffer[];
};

type ReducedLightingLayouts = {
  readonly lightingGbuffer: GPUBindGroupLayout;
  readonly upsample: GPUBindGroupLayout;
  readonly upsampleFallback: GPUBindGroupLayout;
};

const EMPTY_FALLBACK_LIST_HEADER = new Uint32Array([0, 1, 1, 0]);

export const createReducedLightingTargets = (
  device: GPUDevice,
  layouts: ReducedLightingLayouts,
  size: RenderSize,
  render: LightingSurfaces,
  filtered: GPUTexture,
  upsampled: GPUTexture,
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
  const upsampledView = upsampled.createView();

  const fallbackList = device.createBuffer({
    label: "lighting-fallback-list",
    size: EMPTY_FALLBACK_LIST_HEADER.byteLength + size.width * size.height * 4,
    usage:
      GPUBufferUsage.STORAGE |
      GPUBufferUsage.INDIRECT |
      GPUBufferUsage.COPY_DST,
  });

  const group = (
    layout: GPUBindGroupLayout,
    resources: readonly (GPUTexture | GPUBuffer | undefined)[],
  ): GPUBindGroup =>
    device.createBindGroup({
      layout,
      entries: resources.map((resource, binding) => {
        if (resource === undefined) {
          throw new Error(`Missing ${layout.label} entry ${String(binding)}`);
        }
        return {
          binding,
          resource:
            "createView" in resource
              ? resource.createView()
              : { buffer: resource },
        };
      }),
    });

  return {
    textures: [...depth, ...normal, albedo],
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
        fallbackList,
      ]),
    ),
    fallback: parities.map((p) =>
      group(layouts.upsampleFallback, [
        render.depth[p],
        render.normal[p],
        upsampled,
        fallbackList,
      ]),
    ),
    fallbackList,
    buffers: [fallbackList],
  };
};

export const recordUpsample = (
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  pipelines: {
    readonly upsample: GPUComputePipeline;
    readonly fallback: GPUComputePipeline;
  },
  targets: Pick<
    ReducedLightingTargets,
    "upsample" | "fallback" | "fallbackList"
  >,
  parity: number,
  size: RenderSize,
): void => {
  const upsample = targets.upsample[parity];
  const fallback = targets.fallback[parity];
  if (upsample === undefined || fallback === undefined) {
    throw new Error(`Missing upsample group ${String(parity)}`);
  }
  device.queue.writeBuffer(targets.fallbackList, 0, EMPTY_FALLBACK_LIST_HEADER);
  pass.setPipeline(pipelines.upsample);
  pass.setBindGroup(1, upsample);
  pass.dispatchWorkgroups(
    Math.ceil(size.width / DEFAULT_WORKGROUP_SIZE),
    Math.ceil(size.height / DEFAULT_WORKGROUP_SIZE),
  );
  pass.setPipeline(pipelines.fallback);
  pass.setBindGroup(1, fallback);
  pass.dispatchWorkgroupsIndirect(targets.fallbackList, 0);
};
