import type { MeshRasterDraw } from "@/gi/mesh-world-pack";

export type { MeshRasterDraw };

const INSTANCE_ID_BYTES = 4;

export type MeshRasterViews = {
  readonly triangle: GPUTextureView;
  readonly depth: GPUTextureView;
};

export const createMeshRasterPipeline = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  module: GPUShaderModule,
): GPURenderPipeline =>
  device.createRenderPipeline({
    label: "mesh-raster",
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: {
      module,
      entryPoint: "vs",
      buffers: [
        {
          arrayStride: INSTANCE_ID_BYTES,
          stepMode: "instance",
          attributes: [{ shaderLocation: 0, offset: 0, format: "uint32" }],
        },
      ],
    },
    fragment: { module, entryPoint: "fs", targets: [{ format: "rg32uint" }] },
    primitive: { topology: "triangle-list", cullMode: "none" },
    depthStencil: {
      format: "depth32float",
      depthWriteEnabled: true,
      depthCompare: "greater",
    },
  });

export const recordMeshRaster = (
  encoder: GPUCommandEncoder,
  pipeline: GPURenderPipeline,
  sceneGroup: GPUBindGroup,
  views: MeshRasterViews,
  size: { readonly width: number; readonly height: number },
  draws: readonly MeshRasterDraw[],
  instanceIds: GPUBuffer,
  timing?: { timestampWrites: GPURenderPassTimestampWrites },
): void => {
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: views.triangle,
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: "clear",
        storeOp: "store",
      },
    ],
    depthStencilAttachment: {
      view: views.depth,
      depthClearValue: 0,
      depthLoadOp: "clear",
      depthStoreOp: "discard",
    },
    ...timing,
  });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, sceneGroup);
  pass.setViewport(0, 0, size.width, size.height, 0, 1);
  pass.setVertexBuffer(0, instanceIds);
  for (const { triangles, instances, firstInstance } of draws) {
    pass.draw(triangles * 3, instances, 0, firstInstance);
  }
  pass.end();
};
