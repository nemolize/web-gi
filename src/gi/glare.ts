// Display-only passes: they read the linear image and write only their own textures.

import blurWgsl from "@/gi/shaders/glare-blur.wgsl?raw";
import extractWgsl from "@/gi/shaders/glare-extract.wgsl?raw";
import flareWgsl from "@/gi/shaders/glare-flare.wgsl?raw";

/** Blur widths as a fraction of the render height, injected into `glare-blur.wgsl`. */
const GLARE_NEAR_SIGMA = 0.02;
const GLARE_WIDE_SIGMA = 0.1;
const NEAR_PIXELS = 4;
const WIDE_PIXELS = 16;
const HALO_FORMAT: GPUTextureFormat = "rgba16float";
const FLARE_STATE_BYTES = 32;
const WORKGROUP = 8;

export type GlareLayouts = {
  readonly extract: GPUBindGroupLayout;
  readonly blur: GPUBindGroupLayout;
  readonly flare: GPUBindGroupLayout;
  readonly present: GPUBindGroupLayout;
};

const sampled = (
  binding: number,
  visibility: number,
): GPUBindGroupLayoutEntry => ({
  binding,
  visibility,
  texture: { sampleType: "unfilterable-float" },
});

export const createGlareLayouts = (device: GPUDevice): GlareLayouts => {
  const compute = GPUShaderStage.COMPUTE;
  const fragment = GPUShaderStage.FRAGMENT;
  return {
    extract: device.createBindGroupLayout({
      label: "glare-extract",
      entries: [
        sampled(0, compute),
        sampled(1, compute),
        sampled(2, compute),
        {
          binding: 3,
          visibility: compute,
          storageTexture: { access: "write-only", format: HALO_FORMAT },
        },
      ],
    }),
    blur: device.createBindGroupLayout({
      label: "glare-blur",
      entries: [
        sampled(0, compute),
        {
          binding: 1,
          visibility: compute,
          storageTexture: { access: "write-only", format: HALO_FORMAT },
        },
      ],
    }),
    flare: device.createBindGroupLayout({
      label: "glare-flare",
      entries: [
        { binding: 0, visibility: compute, buffer: { type: "storage" } },
      ],
    }),
    present: device.createBindGroupLayout({
      label: "glare-present",
      entries: [
        sampled(0, fragment),
        sampled(1, fragment),
        {
          binding: 2,
          visibility: fragment,
          buffer: { type: "read-only-storage" },
        },
      ],
    }),
  };
};

const haloSize = (
  size: { readonly width: number; readonly height: number },
  pixels: number,
) => ({
  width: Math.ceil(size.width / pixels),
  height: Math.ceil(size.height / pixels),
});

export type GlareSettings = {
  readonly glare: boolean;
  readonly lensFlare: boolean;
};

export type GlarePipelines = {
  readonly extract: GPUComputePipeline;
  readonly flare: GPUComputePipeline;
  readonly nearHorizontal: GPUComputePipeline;
  readonly nearVertical: GPUComputePipeline;
  readonly downsample: GPUComputePipeline;
  readonly wideHorizontal: GPUComputePipeline;
  readonly wideVertical: GPUComputePipeline;
};

export const createGlarePipelines = (
  device: GPUDevice,
  sceneLayout: GPUBindGroupLayout,
  layouts: GlareLayouts,
  traced: (label: string, body: string) => GPUShaderModule,
): GlarePipelines => {
  const pipeline = (
    label: string,
    body: string,
    passLayout: GPUBindGroupLayout,
  ): GPUComputePipeline =>
    device.createComputePipeline({
      label,
      layout: device.createPipelineLayout({
        bindGroupLayouts: [sceneLayout, passLayout],
      }),
      compute: { module: traced(label, body), entryPoint: "main" },
    });
  const blur = (
    label: string,
    mode: number,
    sigma: number,
    texelPixels: number,
  ): GPUComputePipeline =>
    pipeline(
      label,
      `const GLARE_MODE: u32 = ${String(mode)}u;\nconst GLARE_SIGMA: f32 = ${String(sigma)};\nconst GLARE_TEXEL_PIXELS: f32 = ${String(texelPixels)};\n${blurWgsl}`,
      layouts.blur,
    );
  return {
    extract: pipeline("glare-extract", extractWgsl, layouts.extract),
    flare: pipeline("glare-flare", flareWgsl, layouts.flare),
    nearHorizontal: blur("glare-near-h", 0, GLARE_NEAR_SIGMA, NEAR_PIXELS),
    nearVertical: blur("glare-near-v", 1, GLARE_NEAR_SIGMA, NEAR_PIXELS),
    downsample: blur("glare-down", 2, 0, WIDE_PIXELS),
    wideHorizontal: blur("glare-wide-h", 0, GLARE_WIDE_SIGMA, WIDE_PIXELS),
    wideVertical: blur("glare-wide-v", 1, GLARE_WIDE_SIGMA, WIDE_PIXELS),
  };
};

export type GlareSource = {
  readonly color: GPUTextureView;
  readonly albedo: GPUTextureView;
  readonly emission: GPUTextureView;
};

export type GlareTargets = {
  readonly textures: readonly GPUTexture[];
  readonly buffers: readonly GPUBuffer[];
  readonly present: GPUBindGroup;
  readonly extract: (source: number) => GPUBindGroup;
  readonly flare: GPUBindGroup;
  readonly nearHorizontal: GPUBindGroup;
  readonly nearVertical: GPUBindGroup;
  readonly downsample: GPUBindGroup;
  readonly wideHorizontal: GPUBindGroup;
  readonly wideVertical: GPUBindGroup;
};

export const createGlareTargets = (
  device: GPUDevice,
  layouts: GlareLayouts,
  width: number,
  height: number,
  sources: readonly GlareSource[],
): GlareTargets => {
  const nearSize = {
    width: Math.ceil(width / NEAR_PIXELS),
    height: Math.ceil(height / NEAR_PIXELS),
  };
  const wideSize = {
    width: Math.ceil(nearSize.width / 4),
    height: Math.ceil(nearSize.height / 4),
  };
  const halo = (label: string, size: { width: number; height: number }) =>
    device.createTexture({
      label,
      size,
      format: HALO_FORMAT,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  const nearA = halo("glare-near-a", nearSize);
  const nearB = halo("glare-near-b", nearSize);
  const wideA = halo("glare-wide-a", wideSize);
  const wideB = halo("glare-wide-b", wideSize);
  const state = device.createBuffer({
    label: "flare-state",
    size: FLARE_STATE_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const group = (
    layout: GPUBindGroupLayout,
    resources: readonly GPUBindingResource[],
  ): GPUBindGroup =>
    device.createBindGroup({
      layout,
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  const view = (texture: GPUTexture): GPUTextureView => texture.createView();
  const extract = sources.map((source) =>
    group(layouts.extract, [
      source.color,
      source.albedo,
      source.emission,
      view(nearA),
    ]),
  );
  return {
    textures: [nearA, nearB, wideA, wideB],
    buffers: [state],
    present: group(layouts.present, [
      view(nearA),
      view(wideA),
      { buffer: state },
    ]),
    extract: (source) => {
      const found = extract[source];
      if (found === undefined) throw new Error("No glare extract group");
      return found;
    },
    flare: group(layouts.flare, [{ buffer: state }]),
    nearHorizontal: group(layouts.blur, [view(nearA), view(nearB)]),
    nearVertical: group(layouts.blur, [view(nearB), view(nearA)]),
    downsample: group(layouts.blur, [view(nearA), view(wideA)]),
    wideHorizontal: group(layouts.blur, [view(wideA), view(wideB)]),
    wideVertical: group(layouts.blur, [view(wideB), view(wideA)]),
  };
};

export const recordGlare = (
  pass: GPUComputePassEncoder,
  pipelines: GlarePipelines,
  targets: GlareTargets,
  settings: GlareSettings,
  source: number,
  renderSize: { readonly width: number; readonly height: number },
): void => {
  const groups = (size: { width: number; height: number }) =>
    [
      Math.ceil(size.width / WORKGROUP),
      Math.ceil(size.height / WORKGROUP),
    ] as const;
  const run = (
    pipeline: GPUComputePipeline,
    bindGroup: GPUBindGroup,
    size: { readonly width: number; readonly height: number },
  ): void => {
    pass.setPipeline(pipeline);
    pass.setBindGroup(1, bindGroup);
    pass.dispatchWorkgroups(...groups(size));
  };
  if (settings.glare) {
    const near = haloSize(renderSize, NEAR_PIXELS);
    const wide = haloSize(renderSize, WIDE_PIXELS);
    run(pipelines.extract, targets.extract(source), near);
    run(pipelines.nearHorizontal, targets.nearHorizontal, near);
    run(pipelines.nearVertical, targets.nearVertical, near);
    run(pipelines.downsample, targets.downsample, wide);
    run(pipelines.wideHorizontal, targets.wideHorizontal, wide);
    run(pipelines.wideVertical, targets.wideVertical, wide);
  }
  if (settings.lensFlare) {
    pass.setPipeline(pipelines.flare);
    pass.setBindGroup(1, targets.flare);
    pass.dispatchWorkgroups(1);
  }
};

export const readFlareStrength = async (
  device: GPUDevice,
  targets: GlareTargets,
): Promise<number> => {
  const [state] = targets.buffers;
  if (state === undefined) throw new Error("No flare state");
  const staging = device.createBuffer({
    label: "flare-state-readback",
    size: FLARE_STATE_BYTES,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  try {
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(state, 0, staging, 0, FLARE_STATE_BYTES);
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    return new Float32Array(staging.getMappedRange())[2] ?? Number.NaN;
  } finally {
    staging.destroy();
  }
};
