import { createBdptPasses } from "@/gi/bdpt/passes";
import type { BdptCheckpoint, BdptProgressReporter } from "@/gi/bdpt/pipeline";
import {
  createBdptDispatch,
  createBdptPipeline,
  dispatchBdptPipeline,
  recordBdptDispatch,
} from "@/gi/bdpt/pipeline";
import { RADIANCE_FORMAT } from "@/gi/radiance-format";
import resolve from "@/gi/shaders/bdpt-resolve.wgsl?raw";
import skyResolve from "@/gi/shaders/bdpt-sky-resolve.wgsl?raw";
import water from "@/gi/shaders/scene-water.wgsl?raw";

export type BdptTimestamps = (
  label: string,
) => GPUComputePassTimestampWrites | undefined;

export const createBdptRuntime = async (
  device: GPUDevice,
  sceneLayout: GPUBindGroupLayout,
  width: number,
  height: number,
  output: GPUTextureView,
  report?: BdptProgressReporter,
  maxDispatchPixels?: number,
  maxVertices = 32,
  reuseMaxVertices = maxVertices,
) => {
  const passes = await createBdptPasses(
    device,
    sceneLayout,
    width,
    height,
    report,
    maxDispatchPixels,
    maxVertices,
    reuseMaxVertices,
  );
  try {
    const layout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "read-only-storage" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: { access: "write-only", format: RADIANCE_FORMAT },
        },
      ],
    });
    const pipeline = await createBdptPipeline(
      device,
      sceneLayout,
      "bdpt-resolve",
      `${water}\n${resolve}`,
      layout,
      report,
      maxVertices,
    );
    const groups = new Map<GPUBuffer, GPUBindGroup>();
    return {
      width,
      height,
      maxVertices,
      submissionCount: passes.dispatch.regions.length * 7,
      initialReservoirs: passes.initialReservoirs,
      dispatchRegion: passes.dispatchRegion,
      get reservoirs() {
        return passes.reservoirs;
      },
      resetHistory: passes.resetHistory,
      destroy: passes.destroy,
      record: (
        encoder: GPUCommandEncoder,
        scene: GPUBindGroup,
        timestamps: BdptTimestamps,
        checkpoint?: BdptCheckpoint,
      ) => {
        encoder = passes.record(encoder, scene, timestamps, checkpoint);
        let group = groups.get(passes.reservoirs);
        if (!group) {
          group = device.createBindGroup({
            layout,
            entries: [
              { binding: 0, resource: { buffer: passes.reservoirs } },
              { binding: 1, resource: output },
            ],
          });
          groups.set(passes.reservoirs, group);
        }
        if (checkpoint) {
          return recordBdptDispatch(
            encoder,
            pipeline,
            scene,
            group,
            passes.dispatch,
            checkpoint,
            timestamps,
          );
        }
        const timestampWrites = timestamps("bdptResolve");
        const pass = encoder.beginComputePass({
          label: "bdpt-resolve",
          ...(timestampWrites ? { timestampWrites } : {}),
        });
        pass.setBindGroup(0, scene);
        pass.setBindGroup(1, group);
        pass.setBindGroup(2, passes.dispatch.group, [0]);
        dispatchBdptPipeline(pass, pipeline, width, height);
        pass.end();
        return encoder;
      },
    };
  } catch (error) {
    passes.destroy();
    throw error;
  }
};

export type BdptRuntime = Awaited<ReturnType<typeof createBdptRuntime>>;

export type BdptRenderRuntime = Omit<
  BdptRuntime,
  "initialReservoirs" | "reservoirs" | "dispatchRegion"
>;

export const createBdptSkyRuntime = async (
  device: GPUDevice,
  sceneLayout: GPUBindGroupLayout,
  width: number,
  height: number,
  output: GPUTextureView,
  report?: BdptProgressReporter,
  maxDispatchPixels?: number,
  maxVertices = 32,
): Promise<BdptRenderRuntime> => {
  const layout = device.createBindGroupLayout({
    entries: [
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        storageTexture: { access: "write-only", format: RADIANCE_FORMAT },
      },
    ],
  });
  const pipeline = await createBdptPipeline(
    device,
    sceneLayout,
    "bdpt-sky-resolve",
    `${water}\n${resolve}\n${skyResolve}`,
    layout,
    report,
    maxVertices,
    "skyMain",
  );
  const group = device.createBindGroup({
    layout,
    entries: [{ binding: 1, resource: output }],
  });
  const dispatch = createBdptDispatch(device, width, height, maxDispatchPixels);
  return {
    width,
    height,
    maxVertices,
    submissionCount: dispatch.regions.length,
    resetHistory: () => undefined,
    destroy: () => dispatch.buffer.destroy(),
    record: (encoder, scene, timestamps, checkpoint) =>
      recordBdptDispatch(
        encoder,
        pipeline,
        scene,
        group,
        dispatch,
        checkpoint ?? ((stageEncoder) => stageEncoder),
        timestamps,
      ),
  };
};
