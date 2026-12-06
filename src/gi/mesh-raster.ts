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
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format: "r32uint" }] },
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
  triangles: number,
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
  pass.draw(triangles * 3);
  pass.end();
};
