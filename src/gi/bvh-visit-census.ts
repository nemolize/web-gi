import type { BvhRayType, BvhVisitCount } from "@/gi/bvh-visit-types";
import { BVH_RAY_TYPES } from "@/gi/bvh-visit-types";
import censusWgsl from "@/gi/shaders/bvh-visit-census.wgsl?raw";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import { composeScene } from "@/gi/shaders/scene-source";

const WORKGROUP = 8;
const COUNTER_BYTES = BVH_RAY_TYPES.length * 2 * 4;

export type BvhVisitCensus = Readonly<Record<BvhRayType, BvhVisitCount>>;

export const runBvhVisitCensus = async (
  device: GPUDevice,
  sceneLayout: GPUBindGroupLayout,
  sceneBindGroup: GPUBindGroup,
  size: { readonly width: number; readonly height: number },
  withSphereBvh: boolean,
  instanced: boolean,
): Promise<BvhVisitCensus> => {
  const module = device.createShaderModule({
    label: "bvh-visit-census",
    code: `${commonWgsl}\n${composeScene(true, withSphereBvh, false, true, instanced)}\n${censusWgsl}`,
  });
  const censusLayout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
    ],
  });
  const pipeline = await device.createComputePipelineAsync({
    label: "bvh-visit-census",
    layout: device.createPipelineLayout({
      bindGroupLayouts: [sceneLayout, censusLayout],
    }),
    compute: { module, entryPoint: "main" },
  });
  const counters = device.createBuffer({
    label: "bvh-visit-census",
    size: COUNTER_BYTES,
    usage:
      GPUBufferUsage.STORAGE |
      GPUBufferUsage.COPY_SRC |
      GPUBufferUsage.COPY_DST,
  });
  const staging = device.createBuffer({
    label: "bvh-visit-census-staging",
    size: COUNTER_BYTES,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  try {
    const encoder = device.createCommandEncoder({ label: "bvh-visit-census" });
    encoder.clearBuffer(counters);
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, sceneBindGroup);
    pass.setBindGroup(
      1,
      device.createBindGroup({
        layout: censusLayout,
        entries: [{ binding: 0, resource: { buffer: counters } }],
      }),
    );
    pass.dispatchWorkgroups(
      Math.ceil(size.width / WORKGROUP),
      Math.ceil(size.height / WORKGROUP),
    );
    pass.end();
    encoder.copyBufferToBuffer(counters, 0, staging, 0, COUNTER_BYTES);
    device.pushErrorScope("validation");
    device.queue.submit([encoder.finish()]);
    const failure = await device.popErrorScope();
    if (failure !== null) throw new Error(failure.message);
    await staging.mapAsync(GPUMapMode.READ);
    const words = new Uint32Array(staging.getMappedRange().slice(0));
    staging.unmap();
    const count = (index: number): BvhVisitCount => {
      const rays = words[index * 2] ?? 0;
      const visits = words[index * 2 + 1] ?? 0;
      return { rays, visits, visitsPerRay: rays === 0 ? 0 : visits / rays };
    };
    return {
      primaryClosest: count(0),
      secondaryClosest: count(1),
      finiteVisibility: count(2),
      environmentVisibility: count(3),
    };
  } finally {
    counters.destroy();
    staging.destroy();
  }
};
