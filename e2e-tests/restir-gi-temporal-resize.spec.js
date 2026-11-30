import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

const shader = ["common", "scene", "restir-gi"]
  .map((name) =>
    readFileSync(
      new URL(`../src/gi/shaders/${name}.wgsl`, import.meta.url),
      "utf8",
    ),
  )
  .join("\n");

const CAPACITY = 8;
const RESERVOIR_FLOATS = 12;
const FLAG_GI_ENABLED = 8;
const FLAG_GI_TEMPORAL = 16;

// Tilted on both axes so a position wrongly reconstructed in x or in y alone
// leaves the plane; a plane facing the camera would not notice.
const NORMAL = [0.2, 0.2, Math.sqrt(0.92)];
const PLANE_OFFSET = -2.5;
// Offset so no pixel centre projects onto a previous pixel boundary.
const PREVIOUS_EYE = [0.05, 0.05, 0];
const camera = (eye) => [...eye, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, -1, 0];
const CURRENT_EYE = [0, 0, 0];
const BOUNDARY_MARGIN = 0.005;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ray = (pixel, size) => [
  ((pixel[0] + 0.5) / size) * 2 - 1,
  1 - ((pixel[1] + 0.5) / size) * 2,
  -1,
];
const depthAt = (eye, pixel, size) => {
  const direction = ray(pixel, size);
  return (PLANE_OFFSET - dot(NORMAL, eye)) / dot(NORMAL, direction);
};
const tag = (index) => 0.01 * (index + 1);

const previousPixel = (pixel, current, previous) => {
  const direction = ray(pixel, current);
  const depth = depthAt(CURRENT_EYE, pixel, current);
  const point = direction.map((v, i) => CURRENT_EYE[i] + v * depth);
  const offset = point.map((v, i) => v - PREVIOUS_EYE[i]);
  const z = -offset[2];
  const uv = [(offset[0] / z) * 0.5 + 0.5, 0.5 - (offset[1] / z) * 0.5];
  return uv.map((u) => {
    const scaled = u * previous;
    const distance = Math.abs(scaled - Math.round(scaled));
    if (distance < BOUNDARY_MARGIN) {
      throw new Error(`pixel ${pixel} sits on a previous pixel boundary`);
    }
    return Math.min(Math.floor(scaled), previous - 1);
  });
};

const depthTexture = (eye, size) => {
  const data = new Array(CAPACITY * CAPACITY * 4).fill(0);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      data[(y * CAPACITY + x) * 4] = depthAt(eye, [x, y], size);
    }
  }
  return data;
};

const switches = {
  reduce: { current: CAPACITY / 2, previous: CAPACITY },
  restore: { current: CAPACITY, previous: CAPACITY / 2 },
  steady: { current: CAPACITY, previous: CAPACITY },
};

test("GI temporal reuse reads the previous frame at its own size", async ({
  page,
}) => {
  await page.goto("/");
  const inputs = Object.fromEntries(
    Object.entries(switches).map(([name, { current, previous }]) => [
      name,
      {
        current,
        previous,
        depth: depthTexture(CURRENT_EYE, current),
        previousDepth: depthTexture(PREVIOUS_EYE, previous),
      },
    ]),
  );
  const result = await page.evaluate(
    async ({
      code,
      capacity,
      reservoirFloats,
      flags,
      cases,
      cameras,
      normal,
      tags,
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
        const { createUniformData, UNIFORM_BYTES, RESERVOIR_STRIDE_OFFSET } =
          await import("/src/gi/uniforms.ts");
        const sized = (data, usage) => {
          const resource = device.createBuffer({
            size: Math.max(16, data.byteLength),
            usage: usage | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(resource, 0, data);
          return resource;
        };
        const [quads, lights, clusters, glass] = [64, 8, 16, 32].map((floats) =>
          sized(new Float32Array(floats), GPUBufferUsage.STORAGE),
        );
        const texture = (data) => {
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
        };
        const constant = (value) =>
          texture(
            Array.from({ length: capacity * capacity }, () => value).flat(),
          );
        const entry = (binding, type) => ({
          binding,
          visibility: GPUShaderStage.COMPUTE,
          ...type,
        });
        const sampled = { texture: { sampleType: "unfilterable-float" } };
        const layout0 = device.createBindGroupLayout({
          entries: [
            entry(0, { buffer: { type: "uniform" } }),
            ...[1, 2, 3, 4].map((binding) =>
              entry(binding, { buffer: { type: "read-only-storage" } }),
            ),
          ],
        });
        const layout1 = device.createBindGroupLayout({
          entries: [
            ...[0, 1, 2, 3, 4].map((binding) => entry(binding, sampled)),
            entry(5, { buffer: { type: "read-only-storage" } }),
            entry(6, { buffer: { type: "storage" } }),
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

        const samplePosition = normal.map((v) => v * 0.5);
        const previousReservoirs = new Float32Array(
          capacity * capacity * reservoirFloats,
        );
        for (let i = 0; i < capacity * capacity; i++) {
          previousReservoirs.set(
            [
              ...samplePosition,
              tags[i],
              ...normal.map((v) => -v),
              1,
              1,
              1,
              1,
              1,
            ],
            i * reservoirFloats,
          );
        }

        const run = async ({ current, previous, depth, previousDepth }) => {
          const uniforms = createUniformData();
          const floats = new Float32Array(uniforms);
          const integers = new Uint32Array(uniforms);
          floats.set(cameras.current, 0);
          floats.set(cameras.previous, 16);
          integers.set([current, current, 0, 1], 32);
          integers[42] = flags;
          integers[50] = previous;
          integers[51] = previous;
          integers[RESERVOIR_STRIDE_OFFSET / 4] = capacity;
          if (uniforms.byteLength !== UNIFORM_BYTES) errors.push("size");
          const uniform = sized(uniforms, GPUBufferUsage.UNIFORM);
          const reservoirs = sized(previousReservoirs, GPUBufferUsage.STORAGE);
          const output = device.createBuffer({
            size: previousReservoirs.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
          });
          const staging = device.createBuffer({
            size: previousReservoirs.byteLength,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const surfaceNormal = [...normal, 0];
          const views = [
            texture(depth),
            constant(surfaceNormal),
            constant([1, 1, 1, 0]),
            texture(previousDepth),
            constant(surfaceNormal),
          ];
          const group0 = device.createBindGroup({
            layout: layout0,
            entries: [uniform, quads, lights, clusters, glass].map(
              (resource, binding) => ({
                binding,
                resource: { buffer: resource },
              }),
            ),
          });
          const group1 = device.createBindGroup({
            layout: layout1,
            entries: [
              ...views.map((resource, binding) => ({ binding, resource })),
              { binding: 5, resource: { buffer: reservoirs } },
              { binding: 6, resource: { buffer: output } },
            ],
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
          const data = new Float32Array(staging.getMappedRange().slice(0));
          staging.unmap();
          const m = [];
          for (let y = 0; y < current; y++) {
            for (let x = 0; x < current; x++) {
              m.push([x, y, data[(y * capacity + x) * reservoirFloats + 3]]);
            }
          }
          return m;
        };
        const outputs = {};
        for (const [name, options] of Object.entries(cases)) {
          outputs[name] = await run(options);
        }
        const validation = await device.popErrorScope();
        if (validation) errors.push(validation.message);
        return { outputs, errors };
      } finally {
        device.destroy();
      }
    },
    {
      code: shader,
      capacity: CAPACITY,
      reservoirFloats: RESERVOIR_FLOATS,
      flags: FLAG_GI_ENABLED | FLAG_GI_TEMPORAL,
      cases: inputs,
      cameras: { current: camera(CURRENT_EYE), previous: camera(PREVIOUS_EYE) },
      normal: NORMAL,
      tags: Array.from({ length: CAPACITY * CAPACITY }, (_, i) => tag(i)),
    },
  );
  test.skip(result === null, "requires a WebGPU adapter");
  expect(result.errors).toEqual([]);
  for (const [name, { current, previous }] of Object.entries(switches)) {
    const pixels = result.outputs[name];
    expect(pixels, name).toHaveLength(current * current);
    for (const [x, y, m] of pixels) {
      const [px, py] = previousPixel([x, y], current, previous);
      expect(m, `${name} (${x}, ${y})`).toBeCloseTo(
        1 + tag(py * CAPACITY + px),
        4,
      );
    }
  }
});
