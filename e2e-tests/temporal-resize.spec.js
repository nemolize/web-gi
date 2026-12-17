import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

const shader = [
  readFileSync(
    new URL("../src/gi/shaders/common.wgsl", import.meta.url),
    "utf8",
  ),
  "@group(0) @binding(0) var<uniform> uni: Uniforms;",
  readFileSync(
    new URL("../src/gi/shaders/denoise-temporal.wgsl", import.meta.url),
    "utf8",
  ),
].join("\n");

const LIGHTING_DIVISOR_SHIFT = 16;

const CASES = [
  { divisor: 1, render: 4, previous: 2, history: 7 },
  { divisor: 2, render: 8, previous: 4, history: 8.5 },
  { divisor: 2, render: 8, previous: 3, history: 6.625 },
  { divisor: 1, render: 4, previous: 2, history: 7, animatedWater: true },
  { divisor: 2, render: 4, previous: 4, history: 99, historyLength: 64 },
  {
    divisor: 2,
    render: 4,
    previous: 4,
    history: 75,
    historyLength: 26 + 2 / 3,
    prevShiftX: 0.5,
  },
  {
    divisor: 2,
    render: 4,
    previous: 4,
    history: 99,
    historyLength: 16,
    prevShiftX: 0.5,
    rejectLeft: true,
  },
];

for (const {
  divisor,
  render: renderSize,
  previous,
  history,
  historyLength = 16,
  prevShiftX = 0,
  rejectLeft = false,
  animatedWater = false,
} of CASES) {
  const surface = animatedWater ? "animated water" : "diffuse";
  const change =
    renderSize === previous
      ? `same-size reprojection ${prevShiftX === 0 ? "keeps exact" : "interpolates"}${rejectLeft ? " one-sided" : ""} history`
      : `resolution changes interpolate ${surface} history and reject other surfaces`;
  test(`${change} at lighting 1/${String(divisor)}, ${String(renderSize)}px from ${String(previous)}px`, async ({
    page,
  }) => {
    await page.goto("/");
    const result = await page.evaluate(
      async ({
        code,
        divisor,
        renderSize,
        previous,
        divisorShift,
        animatedWater,
        prevShiftX,
        rejectLeft,
      }) => {
        const adapter = await navigator.gpu?.requestAdapter();
        if (!adapter) return null;
        const device = await adapter.requestDevice();
        try {
          device.pushErrorScope("validation");
          const { createUniformData, UNIFORM_BYTES } =
            await import("/src/gi/uniforms.ts");
          const { FLAG_BDPT, FLAG_HAS_WATER } =
            await import("/src/gi/settings.ts");
          const uniforms = createUniformData();
          const floats = new Float32Array(uniforms);
          const integers = new Uint32Array(uniforms);
          for (const offset of [0, 16]) {
            floats.set(
              [0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0],
              offset,
            );
          }
          floats[16] = prevShiftX;
          integers.set([renderSize, renderSize, 0, 0], 32);
          integers[42] =
            (divisor << divisorShift) |
            (animatedWater ? FLAG_BDPT | FLAG_HAS_WATER : 0);
          integers[41] = 512;
          integers.set([64, previous, previous], 49);
          const uniform = device.createBuffer({
            size: UNIFORM_BYTES,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
          });
          device.queue.writeBuffer(uniform, 0, uniforms);
          const texture = (pixel) => {
            const t = device.createTexture({
              size: [4, 4],
              format: "rgba32float",
              usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
            });
            const data = new Float32Array(64);
            for (let y = 0; y < 4; y++) {
              for (let x = 0; x < 4; x++)
                data.set(pixel(x, y), (y * 4 + x) * 4);
            }
            device.queue.writeTexture(
              { texture: t },
              data,
              { bytesPerRow: 64 },
              [4, 4],
            );
            return t;
          };
          const inputs = [
            texture(() => [12, 12, 12, 1]),
            texture(() => [1, 0, 0, 0]),
            texture(() => [0, 0, 1, 0]),
            texture(() => [1, 0, 0, 0]),
            texture((x) => [0, 0, rejectLeft && x === 0 ? -1 : 1, 0]),
            texture((x) => (x === 1 ? [99, 99, 99, 64] : [51, 51, 51, 32])),
          ];
          const output = device.createTexture({
            size: [4, 4],
            format: "rgba32float",
            usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
          });
          const filtered = texture((x, y) => {
            const color = x < 2 && y < 2 ? 4 + x * 4 + y * 8 : 999;
            return [color, color, color, animatedWater ? -2 : 64];
          });
          const emission = texture(() => [0, 0, 0, animatedWater ? 1 : 0]);
          const textures = [...inputs, output, filtered, emission];
          const group0 = device.createBindGroupLayout({
            entries: [
              {
                binding: 0,
                visibility: GPUShaderStage.COMPUTE,
                buffer: { type: "uniform" },
              },
            ],
          });
          const group1 = device.createBindGroupLayout({
            entries: textures.map((_, binding) => ({
              binding,
              visibility: GPUShaderStage.COMPUTE,
              ...(binding === 6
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
            entries: textures.map((t, binding) => ({
              binding,
              resource: t.createView(),
            })),
          });
          const staging = device.createBuffer({
            size: 1024,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const render = async () => {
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
            return Array.from(data.slice(68, 72));
          };
          const transferred = await render();
          const reversedNormals = new Float32Array(64);
          for (let i = 0; i < 16; i++) reversedNormals[i * 4 + 2] = -1;
          device.queue.writeTexture(
            { texture: inputs[4] },
            reversedNormals,
            { bytesPerRow: 64 },
            [4, 4],
          );
          const rejected = await render();
          const error = await device.popErrorScope();
          return { transferred, rejected, error: error?.message ?? null };
        } finally {
          device.destroy();
        }
      },
      {
        code: shader,
        divisor,
        renderSize,
        previous,
        divisorShift: LIGHTING_DIVISOR_SHIFT,
        animatedWater,
        prevShiftX,
        rejectLeft,
      },
    );
    test.skip(result === null, "requires a WebGPU adapter");
    expect(result.error).toBeNull();
    const expected = animatedWater
      ? (history + 12) / 2
      : (history * historyLength + 12) / (historyLength + 1);
    for (const value of result.transferred.slice(0, 3))
      expect(value).toBeCloseTo(expected, 4);
    expect(result.transferred[3]).toBeCloseTo(
      animatedWater ? -2 : historyLength + 1,
      4,
    );
    expect(result.rejected).toEqual([12, 12, 12, animatedWater ? -1 : 1]);
  });
}
