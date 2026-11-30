import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

const shader = ["common", "scene", "restir-di"]
  .map((name) =>
    readFileSync(
      new URL(`../src/gi/shaders/${name}.wgsl`, import.meta.url),
      "utf8",
    ),
  )
  .join("\n");

const CAPACITY = 8;
const TEMPORAL_M_CAP = 20;

test("DI temporal reuse reads the previous frame's reservoir at its own size", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(
    async ({ code, capacity }) => {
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
        const quad = new Float32Array([
          ...[0, 0, -1, 1],
          ...[1, 0, 0, 1],
          ...[0, 1, 0, 1],
          ...[0, 0, 1, 0],
          ...[1, 1, 1, 0],
          ...[1, 1, 1, 0],
        ]);
        const light = new ArrayBuffer(16);
        new Uint32Array(light)[0] = 0;
        new Float32Array(light).set([1, 1], 1);
        const quads = sized(quad, GPUBufferUsage.STORAGE);
        const lights = sized(new Uint8Array(light), GPUBufferUsage.STORAGE);
        const clusters = sized(new Float32Array(8), GPUBufferUsage.STORAGE);
        const glass = sized(new Float32Array(12), GPUBufferUsage.STORAGE);

        const texture = (pixel) => {
          const resource = device.createTexture({
            size: [capacity, capacity],
            format: "rgba32float",
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
          });
          const data = new Float32Array(capacity * capacity * 4);
          for (let y = 0; y < capacity; y++) {
            for (let x = 0; x < capacity; x++) {
              data.set(pixel(x, y), (y * capacity + x) * 4);
            }
          }
          device.queue.writeTexture(
            { texture: resource },
            data,
            { bytesPerRow: capacity * 16 },
            [capacity, capacity],
          );
          return resource;
        };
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

        const camera = [0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, -1, 0];
        const depth = 2;
        const reservoirFloats = 8;
        const run = async ({ current, previous, seed, previousHit }) => {
          const uniforms = createUniformData();
          const floats = new Float32Array(uniforms);
          const integers = new Uint32Array(uniforms);
          floats.set(camera, 0);
          floats.set(camera, 16);
          integers.set([current, current, 0, 1, 1, 1, 1], 32);
          integers[42] = 1 | 2;
          integers[50] = previous;
          integers[51] = previous;
          integers[RESERVOIR_STRIDE_OFFSET / 4] = capacity;
          const uniform = sized(uniforms, GPUBufferUsage.UNIFORM);
          if (uniforms.byteLength !== UNIFORM_BYTES) errors.push("size");
          const prevReservoirs = new Float32Array(
            capacity * capacity * reservoirFloats,
          );
          for (let i = 0; i < capacity * capacity; i++) {
            prevReservoirs[i * reservoirFloats + 6] = seed(i);
          }
          const reservoirs = sized(prevReservoirs, GPUBufferUsage.STORAGE);
          const output = device.createBuffer({
            size: prevReservoirs.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
          });
          const staging = device.createBuffer({
            size: prevReservoirs.byteLength,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const views = [
            texture(() => [depth, 0, 0, 0]),
            texture(() => [0, 0, 1, 0]),
            texture(() => [1, 1, 1, 0]),
            texture((x, y) => [previousHit(x, y) ? depth : 0, 0, 0, 0]),
            texture(() => [0, 0, 1, 0]),
          ].map((resource) => resource.createView());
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
          const m = new Map();
          for (let y = 0; y < current; y++) {
            for (let x = 0; x < current; x++) {
              m.set(
                `${x},${y}`,
                data[(y * capacity + x) * reservoirFloats + 6],
              );
            }
          }
          return m;
        };
        const tagged = (i) => 0.01 * (i + 1);
        const everywhere = () => true;
        const topLeft = (size) => (x, y) => x < size && y < size;
        const cases = {};
        const record = async (name, options) => {
          const m = await run(options);
          cases[name] = [...m.entries()];
        };
        await record("reduce", {
          current: capacity / 2,
          previous: capacity,
          seed: tagged,
          previousHit: everywhere,
        });
        await record("restore", {
          current: capacity,
          previous: capacity / 2,
          seed: tagged,
          previousHit: topLeft(capacity / 2),
        });
        const huge = () => 1000;
        await record("reduce-capped", {
          current: capacity / 2,
          previous: capacity,
          seed: huge,
          previousHit: everywhere,
        });
        await record("restore-capped", {
          current: capacity,
          previous: capacity / 2,
          seed: huge,
          previousHit: topLeft(capacity / 2),
        });
        await record("steady-capped", {
          current: capacity,
          previous: capacity,
          seed: huge,
          previousHit: everywhere,
        });
        const validation = await device.popErrorScope();
        if (validation) errors.push(validation.message);
        return { cases, errors };
      } finally {
        device.destroy();
      }
    },
    { code: shader, capacity: CAPACITY },
  );
  test.skip(result === null, "requires a WebGPU adapter");
  expect(result.errors).toEqual([]);
  const { cases } = result;
  const half = CAPACITY / 2;
  const index = (x, y) => y * CAPACITY + x;
  const tagged = (i) => 0.01 * (i + 1);
  for (const [key, m] of cases["reduce"]) {
    const [x, y] = key.split(",").map(Number);
    expect(m).toBeCloseTo(1 + tagged(index(2 * x + 1, 2 * y + 1)), 4);
  }
  for (const [key, m] of cases["restore"]) {
    const [x, y] = key.split(",").map(Number);
    expect(m).toBeCloseTo(1 + tagged(index(x >> 1, y >> 1)), 4);
  }
  const capped = (name) => new Set(cases[name].map(([, m]) => m));
  expect(capped("steady-capped")).toEqual(new Set([1 + TEMPORAL_M_CAP]));
  expect(capped("reduce-capped")).toEqual(new Set([1 + TEMPORAL_M_CAP]));
  expect(capped("restore-capped")).toEqual(
    new Set([1 + (TEMPORAL_M_CAP * (half * half)) / (CAPACITY * CAPACITY)]),
  );
});
