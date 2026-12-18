import { recordMeshRaster } from "@/gi/mesh-raster";
import type { MeshRasterDraw } from "@/gi/mesh-world-pack";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import probeWgsl from "@/gi/shaders/mesh-trace-probe.wgsl?raw";
import { composeScene } from "@/gi/shaders/scene-source";

const NO_ID = 0xffffffff;
const RAY_ANSWER_BYTES = 32;
const RAY_ANSWER_WORDS = RAY_ANSWER_BYTES / 4;
const PIXEL_ANSWER_BYTES = 64;
const PIXEL_ANSWER_WORDS = PIXEL_ANSWER_BYTES / 4;

export type ProbeRay = {
  readonly origin: readonly [number, number, number];
  readonly direction: readonly [number, number, number];
  readonly anyHitLength: number;
};

export type RayProbe = {
  readonly instance: number | null;
  readonly triangle: number | null;
  readonly t: number | null;
  readonly occluded: boolean;
  readonly normal: readonly [number, number, number];
};

export type SurfaceProbe = {
  readonly instance: number | null;
  readonly triangle: number | null;
  readonly t: number | null;
  readonly surfaceId: number;
  readonly normal: readonly [number, number, number];
};

export type PixelProbe = {
  readonly pixel: readonly [number, number];
  readonly traced: SurfaceProbe;
  readonly raster: SurfaceProbe;
};

export type MeshProbe = {
  readonly rays: readonly RayProbe[];
  readonly pixels: readonly PixelProbe[];
};

export type MeshProbeInputs = {
  readonly sceneLayout: GPUBindGroupLayout;
  readonly sceneBindGroup: GPUBindGroup;
  readonly rasterPipeline: GPURenderPipeline;
  readonly rasterGroup: GPUBindGroup;
  readonly rasterDraws: readonly MeshRasterDraw[];
  readonly rasterInstances: GPUBuffer;
  readonly size: { readonly width: number; readonly height: number };
  readonly withSphereBvh: boolean;
  readonly instanced: boolean;
  readonly rays: readonly ProbeRay[];
  readonly pixels: readonly (readonly [number, number])[];
};

const id = (value: number): number | null => (value === NO_ID ? null : value);

export const decodeMeshProbe = (
  rayWords: Uint32Array,
  pixelWords: Uint32Array,
  rayCount: number,
  pixels: readonly (readonly [number, number])[],
  width: number,
): MeshProbe => {
  const rayFloats = new Float32Array(rayWords.buffer);
  const pixelFloats = new Float32Array(pixelWords.buffer);
  const surface = (base: number, normalAt: number) => {
    const t = pixelFloats[base + 2] ?? -1;
    return {
      instance: id(pixelWords[base] ?? NO_ID),
      triangle: id(pixelWords[base + 1] ?? NO_ID),
      t: t > 0 ? t : null,
      surfaceId: pixelWords[base + 3] ?? 0,
      normal: [
        pixelFloats[normalAt] ?? 0,
        pixelFloats[normalAt + 1] ?? 0,
        pixelFloats[normalAt + 2] ?? 0,
      ] as const,
    };
  };
  return {
    rays: Array.from({ length: rayCount }, (_, index) => {
      const base = index * RAY_ANSWER_WORDS;
      const t = rayFloats[base + 2] ?? -1;
      return {
        instance: id(rayWords[base] ?? NO_ID),
        triangle: id(rayWords[base + 1] ?? NO_ID),
        t: t > 0 ? t : null,
        occluded: rayWords[base + 3] === 1,
        normal: [
          rayFloats[base + 4] ?? 0,
          rayFloats[base + 5] ?? 0,
          rayFloats[base + 6] ?? 0,
        ] as const,
      };
    }),
    pixels: pixels.map(([x, y]) => {
      const base = (y * width + x) * PIXEL_ANSWER_WORDS;
      const rasterBase = base + 4;
      const rasterTriangle = pixelWords[rasterBase] ?? 0;
      const rasterInstance = pixelWords[rasterBase + 1] ?? 0;
      return {
        pixel: [x, y] as const,
        traced: surface(base, base + 8),
        raster: {
          ...surface(rasterBase, base + 12),
          instance: rasterInstance === 0 ? null : rasterInstance - 1,
          triangle: rasterTriangle === 0 ? null : rasterTriangle - 1,
        },
      };
    }),
  };
};

export const runMeshProbe = async (
  device: GPUDevice,
  inputs: MeshProbeInputs,
): Promise<MeshProbe> => {
  const { size, rays } = inputs;
  const module = device.createShaderModule({
    label: "mesh-trace-probe",
    code: `${commonWgsl}\n${composeScene(true, inputs.withSphereBvh, false, false, inputs.instanced)}\n${probeWgsl}`,
  });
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
        buffer: { type: "storage" },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
      {
        binding: 3,
        visibility: GPUShaderStage.COMPUTE,
        texture: { sampleType: "uint" },
      },
    ],
  });
  const pipelineLayout = device.createPipelineLayout({
    bindGroupLayouts: [inputs.sceneLayout, layout],
  });
  const [traceRays, tracePixels] = await Promise.all(
    ["traceRays", "tracePixels"].map((entryPoint) =>
      device.createComputePipelineAsync({
        label: `mesh-trace-probe-${entryPoint}`,
        layout: pipelineLayout,
        compute: { module, entryPoint },
      }),
    ),
  );
  if (traceRays === undefined || tracePixels === undefined) {
    throw new Error("The probe pipelines were not built");
  }
  const owned: { destroy(): void }[] = [];
  const makeBuffer = (label: string, bytes: number, usage: number) => {
    const buffer = device.createBuffer({
      label,
      size: Math.max(16, bytes),
      usage,
    });
    owned.push(buffer);
    return buffer;
  };
  try {
    const rayData = new Float32Array(Math.max(rays.length, 1) * 8);
    rays.forEach(({ origin, direction, anyHitLength }, index) => {
      rayData.set([...origin, 0, ...direction, anyHitLength], index * 8);
    });
    const rayBuffer = makeBuffer(
      "probe-rays",
      rayData.byteLength,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(rayBuffer, 0, rayData);
    const rayAnswers = makeBuffer(
      "probe-ray-answers",
      Math.max(rays.length, 1) * RAY_ANSWER_BYTES,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    );
    const pixelBytes = size.width * size.height * PIXEL_ANSWER_BYTES;
    const pixelAnswers = makeBuffer(
      "probe-pixel-answers",
      pixelBytes,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    );
    const raster = device.createTexture({
      label: "probe-raster",
      size,
      format: "rg32uint",
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const depth = device.createTexture({
      label: "probe-depth",
      size,
      format: "depth32float",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    owned.push(raster, depth);
    const bindGroup = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: rayBuffer } },
        { binding: 1, resource: { buffer: rayAnswers } },
        { binding: 2, resource: { buffer: pixelAnswers } },
        { binding: 3, resource: raster.createView() },
      ],
    });
    const rayStaging = makeBuffer(
      "probe-ray-staging",
      Math.max(rays.length, 1) * RAY_ANSWER_BYTES,
      GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    );
    const pixelStaging = makeBuffer(
      "probe-pixel-staging",
      pixelBytes,
      GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    );
    const encoder = device.createCommandEncoder({ label: "mesh-trace-probe" });
    recordMeshRaster(
      encoder,
      inputs.rasterPipeline,
      inputs.rasterGroup,
      { triangle: raster.createView(), depth: depth.createView() },
      size,
      inputs.rasterDraws,
      inputs.rasterInstances,
    );
    const pass = encoder.beginComputePass();
    pass.setBindGroup(0, inputs.sceneBindGroup);
    pass.setBindGroup(1, bindGroup);
    pass.setPipeline(traceRays);
    pass.dispatchWorkgroups(Math.ceil(Math.max(rays.length, 1) / 64));
    pass.setPipeline(tracePixels);
    pass.dispatchWorkgroups(
      Math.ceil(size.width / 8),
      Math.ceil(size.height / 8),
    );
    pass.end();
    encoder.copyBufferToBuffer(
      rayAnswers,
      0,
      rayStaging,
      0,
      Math.max(rays.length, 1) * RAY_ANSWER_BYTES,
    );
    encoder.copyBufferToBuffer(pixelAnswers, 0, pixelStaging, 0, pixelBytes);
    device.pushErrorScope("validation");
    device.queue.submit([encoder.finish()]);
    const failure = await device.popErrorScope();
    if (failure !== null) throw new Error(failure.message);
    await Promise.all([
      rayStaging.mapAsync(GPUMapMode.READ),
      pixelStaging.mapAsync(GPUMapMode.READ),
    ]);
    const rayWords = new Uint32Array(rayStaging.getMappedRange().slice(0));
    const pixelWords = new Uint32Array(pixelStaging.getMappedRange().slice(0));
    rayStaging.unmap();
    pixelStaging.unmap();
    return decodeMeshProbe(
      rayWords,
      pixelWords,
      rays.length,
      inputs.pixels,
      size.width,
    );
  } finally {
    for (const resource of owned) resource.destroy();
  }
};
