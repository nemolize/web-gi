// Temporal anti-aliasing: the history it keeps and the rule for when that history may be used.
// The pass itself is `shaders/taa.wgsl`; the renderer records it between the resolve and the meter.

import type { CameraBasis } from "@/gi/camera";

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

export const camerasMatch = (a: CameraBasis, b: CameraBasis): boolean =>
  a.tanHalfFov === b.tanHalfFov &&
  a.aspect === b.aspect &&
  [a.pos, a.forward, a.right, a.up].every((vector, i) => {
    const other = [b.pos, b.forward, b.right, b.up][i];
    return (
      other !== undefined &&
      vector.x === other.x &&
      vector.y === other.y &&
      vector.z === other.z
    );
  });

type Size = { readonly width: number; readonly height: number };

type SurfaceTextures = {
  readonly depth: readonly GPUTexture[];
  readonly normal: readonly GPUTexture[];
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
        ].map((resource, binding) => ({ binding, resource })),
      }),
    );
  return {
    textures: [...history, output],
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
): void => {
  device.queue.writeBuffer(targets.mode, 0, new Uint32Array([mode, 0, 0, 0]));
};
