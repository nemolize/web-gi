import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

const source = (name) =>
  readFileSync(
    new URL(`../src/gi/shaders/${name}.wgsl`, import.meta.url),
    "utf8",
  );

const shader = [
  source("common"),
  "@group(0) @binding(0) var<uniform> uni: Uniforms;",
  "fn materialAlbedo(index: u32) -> vec3f { return vec3f(1.0); }",
  "fn nextEventEstimation(p: vec3f, n: vec3f, a: vec3f) -> vec3f { return vec3f(2.0); }",
  "fn celestialDiffuse(p: vec3f, n: vec3f, a: vec3f) -> vec3f { return vec3f(1.0); }",
  `fn pathRadiance(p: vec3f, n: vec3f, a: vec3f, m: u32, f: bool, i: vec3f, b: u32) -> vec3f {
    return vec3f(10.0);
  }`,
  `fn cameraPathRadiance(p: vec3f, n: vec3f, a: vec3f, m: u32, f: bool, i: vec3f, b: u32) -> vec3f {
    return pathRadiance(p, n, a, m, f, i, b);
  }`,
  source("illumination-fallback"),
  source("lighting-upsample"),
].join("\n");

const DI = 1;
const GI = 8;
const PATH_TRACED = 32768;
const DIVISOR_SHIFT = 65536;

const MIRROR = 2048;

for (const [divisor, marker] of [
  [2, 0],
  [3, 0],
  [2, MIRROR],
]) {
  const surface = marker === MIRROR ? "mirror" : "diffuse";
  test(`the 1/${String(divisor)} upsample on a ${surface} surface rejects other surfaces and the sky, and its fallback follows the lighting toggles`, async ({
    page,
  }) => {
    await page.goto("/");
    const result = await page.evaluate(
      async ({ code, cases, divisor, marker }) => {
        const adapter = await navigator.gpu?.requestAdapter();
        if (!adapter) return null;
        const device = await adapter.requestDevice();
        try {
          device.pushErrorScope("validation");
          const { createUniformData, UNIFORM_BYTES } =
            await import("/src/gi/uniforms.ts");
          const uniforms = createUniformData();
          const floats = new Float32Array(uniforms);
          const integers = new Uint32Array(uniforms);
          floats.set([0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0], 0);
          integers.set([4, 4], 32);
          const uniform = device.createBuffer({
            size: UNIFORM_BYTES,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
          });
          const texture = (size, pixel) => {
            const t = device.createTexture({
              size: [size, size],
              format: "rgba32float",
              usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
            });
            const data = new Float32Array(size * size * 4);
            for (let y = 0; y < size; y++) {
              for (let x = 0; x < size; x++) {
                data.set(pixel(x, y), (y * size + x) * 4);
              }
            }
            device.queue.writeTexture(
              { texture: t },
              data,
              { bytesPerRow: size * 16 },
              [size, size],
            );
            return t;
          };
          const filtered = texture(2, (x, y) =>
            x === 1 && y === 1 ? [999, 999, 999, 1] : [4, 4, 4, 1],
          );
          // With this camera one lighting pixel spans `divisor / 2` world units per unit of depth.
          const depth = texture(4, (x, y) => {
            if (x === divisor && y === divisor) return [0, 0, 0, 0];
            if (x === 0 && y === 1) return [1.1, 0, 0, 0];
            if (x === 1 && y === 2) return [0.2, 0, 0, 0];
            return [1, 0, 0, 0];
          });
          const tilted = (degrees) => [
            Math.sin((degrees * Math.PI) / 180),
            0,
            -Math.cos((degrees * Math.PI) / 180),
            marker,
          ];
          const normal = texture(4, (x, y) => {
            if (x === 1 && y === 1) return tilted(90);
            if (x === 1 && y === 0) return tilted(40);
            if (x === 2 && y === 1) return tilted(70);
            return [0, 0, -1, marker];
          });
          const output = device.createTexture({
            size: [4, 4],
            format: "rgba32float",
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
          });
          const compute = GPUShaderStage.COMPUTE;
          const group0 = device.createBindGroupLayout({
            entries: [
              { binding: 0, visibility: compute, buffer: { type: "uniform" } },
            ],
          });
          const group1 = device.createBindGroupLayout({
            entries: [0, 1, 2, 3].map((binding) => ({
              binding,
              visibility: compute,
              ...(binding === 3
                ? {
                    storageTexture: {
                      access: "write-only",
                      format: "rgba32float",
                    },
                  }
                : { texture: { sampleType: "unfilterable-float" } }),
            })),
          });
          const pipeline = device.createComputePipeline({
            layout: device.createPipelineLayout({
              bindGroupLayouts: [group0, group1],
            }),
            compute: {
              module: device.createShaderModule({ code }),
              entryPoint: "main",
            },
          });
          const bind0 = device.createBindGroup({
            layout: group0,
            entries: [{ binding: 0, resource: { buffer: uniform } }],
          });
          const bind1 = device.createBindGroup({
            layout: group1,
            entries: [filtered, depth, normal, output].map((t, binding) => ({
              binding,
              resource: t.createView(),
            })),
          });
          const staging = device.createBuffer({
            size: 1024,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const rendered = [];
          for (const flags of cases) {
            integers[42] = flags;
            device.queue.writeBuffer(uniform, 0, uniforms);
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, bind0);
            pass.setBindGroup(1, bind1);
            pass.dispatchWorkgroups(1, 1);
            pass.end();
            encoder.copyTextureToBuffer(
              { texture: output },
              { buffer: staging, bytesPerRow: 256 },
              [4, 4],
            );
            device.queue.submit([encoder.finish()]);
            await staging.mapAsync(GPUMapMode.READ);
            const data = new Float32Array(staging.getMappedRange()).slice();
            staging.unmap();
            const red = (x, y) => data[y * 64 + x * 4];
            rendered.push({
              matched: red(0, 0),
              besideSky: red(divisor === 2 ? 3 : 2, divisor === 2 ? 3 : 2),
              sky: red(divisor, divisor),
              unmatched: red(1, 1),
              slightlyTilted: red(1, 0),
              steeplyTilted: red(2, 1),
              offPlaneWithinPixel: red(0, 1),
              offPlaneBeyondPixel: red(1, 2),
            });
          }
          const error = await device.popErrorScope();
          return { rendered, error: error?.message ?? null };
        } finally {
          device.destroy();
        }
      },
      {
        code: shader,
        divisor,
        marker,
        cases: [
          (divisor * DIVISOR_SHIFT) | DI | GI,
          (divisor * DIVISOR_SHIFT) | DI,
          (divisor * DIVISOR_SHIFT) | GI,
          divisor * DIVISOR_SHIFT,
          (divisor * DIVISOR_SHIFT) | PATH_TRACED,
        ],
      },
    );
    test.skip(result === null, "requires a WebGPU adapter");
    expect(result.error).toBeNull();
    for (const pixels of result.rendered) {
      expect(pixels.matched).toBe(4);
      expect(pixels.besideSky).toBe(4);
      expect(pixels.sky).toBe(0);
    }
    const sampled =
      marker === MIRROR ? [10, 10, 10, 10, 10] : [10, 3, 7, 0, 10];
    const nearMatches = ["slightlyTilted", "offPlaneWithinPixel"];
    for (const name of nearMatches) {
      expect(result.rendered.map((pixels) => pixels[name])).toEqual(
        marker === MIRROR ? sampled : [4, 4, 4, 4, 4],
      );
    }
    for (const name of ["unmatched", "steeplyTilted", "offPlaneBeyondPixel"]) {
      expect(result.rendered.map((pixels) => pixels[name])).toEqual(sampled);
    }
  });
}
