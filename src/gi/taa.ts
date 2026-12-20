// Temporal anti-aliasing: the history it keeps and the rule for when that history may be used.

import type { CameraBasis } from "@/gi/camera";
import type { Vec3 } from "@/gi/math";

export const TAA_FRESH = 0;
export const TAA_STILL = 1;
export const TAA_MOVING = 2;
export type TaaMode = typeof TAA_FRESH | typeof TAA_STILL | typeof TAA_MOVING;

export type TaaFrameState = {
  readonly previousRecorded: boolean;
  readonly sameSize: boolean;
  readonly historyFrames: number;
  readonly cameraStill: boolean;
};

/** Exposure is not an input: the history holds radiance before exposure. */
export const taaMode = (state: TaaFrameState): TaaMode => {
  if (!state.previousRecorded || !state.sameSize || state.historyFrames === 0) {
    return TAA_FRESH;
  }
  return state.cameraStill ? TAA_STILL : TAA_MOVING;
};

const vec3Equal = (a: Vec3, b: Vec3): boolean =>
  a.x === b.x && a.y === b.y && a.z === b.z;

export const cameraBasesEqual = (a: CameraBasis, b: CameraBasis): boolean =>
  a.tanHalfFov === b.tanHalfFov &&
  a.aspect === b.aspect &&
  vec3Equal(a.pos, b.pos) &&
  vec3Equal(a.forward, b.forward) &&
  vec3Equal(a.right, b.right) &&
  vec3Equal(a.up, b.up);

type Size = { readonly width: number; readonly height: number };

type SurfaceTextures = {
  readonly depth: readonly GPUTexture[];
  readonly normal: readonly GPUTexture[];
  readonly emission: GPUTexture;
};

export type TaaTargets = {
  readonly textures: readonly GPUTexture[];
  readonly buffers: readonly GPUBuffer[];
  readonly color: GPUTextureView;
  readonly mode: GPUBuffer;
  readonly full: readonly GPUBindGroup[];
  readonly reduced: readonly GPUBindGroup[] | null;
};

export const createTaaTargets = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  size: Size,
  surfaces: SurfaceTextures,
  illumination: {
    readonly full: GPUTextureView;
    readonly reduced: GPUTextureView | null;
  },
): TaaTargets => {
  const texture = (label: string): GPUTexture =>
    device.createTexture({
      label,
      size,
      format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  const history = [texture("taa-history-0"), texture("taa-history-1")];
  const mediumTexture = (label: string): GPUTexture =>
    device.createTexture({
      label,
      size,
      format: "rgba32float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  const mediumHistory = [
    mediumTexture("taa-medium-history-0"),
    mediumTexture("taa-medium-history-1"),
  ];
  const output = texture("taa-color");
  const mode = device.createBuffer({
    label: "taa-mode",
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const at = <T>(items: readonly T[], index: number): T => {
    const value = items[index];
    if (value === undefined) throw new Error("Missing TAA resource");
    return value;
  };
  const groups = (source: GPUTextureView): GPUBindGroup[] =>
    [0, 1].map((p) =>
      device.createBindGroup({
        layout,
        entries: [
          source,
          at(surfaces.depth, p).createView(),
          at(surfaces.normal, p).createView(),
          at(surfaces.depth, 1 - p).createView(),
          at(surfaces.normal, 1 - p).createView(),
          at(history, 1 - p).createView(),
          at(history, p).createView(),
          output.createView(),
          { buffer: mode },
          surfaces.emission.createView(),
          at(mediumHistory, 1 - p).createView(),
          at(mediumHistory, p).createView(),
        ].map((resource, binding) => ({ binding, resource })),
      }),
    );
  return {
    textures: [...history, ...mediumHistory, output],
    buffers: [mode],
    color: output.createView(),
    mode,
    full: groups(illumination.full),
    reduced:
      illumination.reduced === null ? null : groups(illumination.reduced),
  };
};

export const writeTaaMode = (
  device: GPUDevice,
  targets: TaaTargets,
  mode: TaaMode,
  surfaces: boolean,
): void => {
  device.queue.writeBuffer(
    targets.mode,
    0,
    new Uint32Array([mode, surfaces ? 1 : 0, 0, 0]),
  );
};

const WORKGROUP = 8;

export const createTaaLayout = (device: GPUDevice): GPUBindGroupLayout => {
  const compute = GPUShaderStage.COMPUTE;
  const texture = (
    binding: number,
    sampleType: GPUTextureSampleType,
  ): GPUBindGroupLayoutEntry => ({
    binding,
    visibility: compute,
    texture: { sampleType },
  });
  const storage = (
    binding: number,
    format: GPUTextureFormat = "rgba16float",
  ): GPUBindGroupLayoutEntry => ({
    binding,
    visibility: compute,
    storageTexture: { access: "write-only", format },
  });
  return device.createBindGroupLayout({
    label: "taa",
    entries: [
      texture(0, "float"),
      texture(1, "unfilterable-float"),
      texture(2, "float"),
      texture(3, "unfilterable-float"),
      texture(4, "float"),
      texture(5, "float"),
      storage(6),
      storage(7),
      { binding: 8, visibility: compute, buffer: { type: "uniform" } },
      texture(9, "float"),
      texture(10, "unfilterable-float"),
      storage(11, "rgba32float"),
    ],
  });
};

export const recordTaa = (
  encoder: GPUCommandEncoder,
  pipeline: GPUComputePipeline,
  sceneGroup: GPUBindGroup,
  group: GPUBindGroup,
  size: Size,
  descriptor?: GPUComputePassDescriptor,
): void => {
  const pass = encoder.beginComputePass(descriptor);
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, sceneGroup);
  pass.setBindGroup(1, group);
  pass.dispatchWorkgroups(
    Math.ceil(size.width / WORKGROUP),
    Math.ceil(size.height / WORKGROUP),
  );
  pass.end();
};
