import { readFileSync } from "node:fs";

export const RESERVOIR_FLOATS = 12;

export const giShader = (name, prelude = "") =>
  [
    prelude,
    ...["common", "scene", name].map((file) =>
      readFileSync(
        new URL(`../src/gi/shaders/${file}.wgsl`, import.meta.url),
        "utf8",
      ),
    ),
  ].join("\n");

/**
 * Runs one GI pass over `scene`, empty when omitted; `null` without a WebGPU adapter. Group 1 is
 * `textures`, then the reservoirs. `floats` and `integers` are uniform `[word, values]`.
 */
export const runGiPass = (page, options) =>
  page.evaluate(
    async ({
      code,
      capacity,
      textures,
      reservoirs,
      floats = [],
      integers = [],
      scene = {},
    }) => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      const errors = [];
      device.addEventListener("uncapturederror", (event) =>
        errors.push(event.error.message),
      );
      try {
        device.pushErrorScope("validation");
        const {
          createUniformData,
          RESERVOIR_STRIDE_OFFSET,
          SMALL_GLASS_BASE_OFFSET,
          SMALL_LIGHT_BASE_OFFSET,
        } = await import("/src/gi/uniforms.ts");
        const sized = (data, usage) => {
          const resource = device.createBuffer({
            size: Math.max(16, data.byteLength),
            usage: usage | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(resource, 0, data);
          return resource;
        };
        const quadFloats = new Float32Array(scene.quads ?? 64);
        const lightFloats = 8;
        const small = new Float32Array(quadFloats.length + lightFloats + 24);
        small.set(quadFloats);
        const sceneBuffers = [
          small,
          new Float32Array(scene.clusters ?? 16),
        ].map((contents) => sized(contents, GPUBufferUsage.STORAGE));
        const views = textures.map((data) => {
          const resource = device.createTexture({
            size: [capacity, capacity],
            format: "rgba32float",
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
          });
          device.queue.writeTexture(
            { texture: resource },
            new Float32Array(data),
            { bytesPerRow: capacity * 16 },
            [capacity, capacity],
          );
          return resource.createView();
        });
        const entry = (binding, type) => ({
          binding,
          visibility: GPUShaderStage.COMPUTE,
          ...type,
        });
        const readOnly = { buffer: { type: "read-only-storage" } };
        const layout0 = device.createBindGroupLayout({
          entries: [
            entry(0, { buffer: { type: "uniform" } }),
            ...[1, 2].map((binding) => entry(binding, readOnly)),
          ],
        });
        const layout1 = device.createBindGroupLayout({
          entries: [
            ...views.map((_, binding) =>
              entry(binding, {
                texture: { sampleType: "unfilterable-float" },
              }),
            ),
            entry(views.length, readOnly),
            entry(views.length + 1, { buffer: { type: "storage" } }),
          ],
        });
        const module = device.createShaderModule({ code });
        const diagnostics = await module.getCompilationInfo();
        errors.push(
          ...diagnostics.messages
            .filter((message) => message.type === "error")
            .map((message) => message.message),
        );
        const pipeline = await device.createComputePipelineAsync({
          layout: device.createPipelineLayout({
            bindGroupLayouts: [layout0, layout1],
          }),
          compute: { module, entryPoint: "main" },
        });

        const uniforms = createUniformData();
        const asFloats = new Float32Array(uniforms);
        const asIntegers = new Uint32Array(uniforms);
        for (const [word, values] of floats) asFloats.set(values, word);
        for (const [word, values] of integers) asIntegers.set(values, word);
        asIntegers[RESERVOIR_STRIDE_OFFSET / 4] = capacity;
        asIntegers[SMALL_LIGHT_BASE_OFFSET / 4] = quadFloats.length / 4;
        asIntegers[SMALL_GLASS_BASE_OFFSET / 4] =
          (quadFloats.length + lightFloats) / 4;

        const input = new Float32Array(reservoirs);
        const output = device.createBuffer({
          size: input.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        });
        const staging = device.createBuffer({
          size: input.byteLength,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const group0 = device.createBindGroup({
          layout: layout0,
          entries: [
            sized(uniforms, GPUBufferUsage.UNIFORM),
            ...sceneBuffers,
          ].map((resource, binding) => ({
            binding,
            resource: { buffer: resource },
          })),
        });
        const group1 = device.createBindGroup({
          layout: layout1,
          entries: [
            ...views,
            { buffer: sized(input, GPUBufferUsage.STORAGE) },
            { buffer: output },
          ].map((resource, binding) => ({ binding, resource })),
        });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group0);
        pass.setBindGroup(1, group1);
        pass.dispatchWorkgroups(capacity / 8, capacity / 8);
        pass.end();
        encoder.copyBufferToBuffer(output, 0, staging, 0, output.size);
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const data = Array.from(new Float32Array(staging.getMappedRange()));
        staging.unmap();
        const validation = await device.popErrorScope();
        if (validation) errors.push(validation.message);
        return { data, errors };
      } finally {
        device.destroy();
      }
    },
    options,
  );
