import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

const source = (name) =>
  readFileSync(
    new URL(`../src/gi/shaders/${name}.wgsl`, import.meta.url),
    "utf8",
  );

const header = [
  source("common"),
  "@group(0) @binding(0) var<uniform> uni: Uniforms;",
];

const listShader = [...header, source("lighting-upsample")].join("\n");

const traceShader = [
  ...header,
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
  source("lighting-fallback"),
].join("\n");

const DI = 1;
const GI = 8;
const PATH_TRACED = 32768;
const DIVISOR_SHIFT = 65536;

const grid = (size, pixel) =>
  Array.from({ length: size * size }, (_, i) =>
    pixel(i % size, Math.floor(i / size)),
  );
const facing = (marker = 0) => [0, 0, -1, marker];
const tilted = (degrees, marker = 0) => [
  Math.sin((degrees * Math.PI) / 180),
  0,
  -Math.cos((degrees * Math.PI) / 180),
  marker,
];
const upsample = async (page, { fixture, probes, cases }) => {
  await page.goto("/");
  const result = await page.evaluate(
    async ({ codes, cases, fixture, probes }) => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      try {
        device.pushErrorScope("validation");
        const { createUniformData, UNIFORM_BYTES } =
          await import("/src/gi/uniforms.ts");
        const { recordUpsample } = await import("/src/gi/lighting-targets.ts");
        const uniforms = createUniformData();
        const floats = new Float32Array(uniforms);
        const integers = new Uint32Array(uniforms);
        floats.set([0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0], 0);
        const size = Math.sqrt(fixture.depth.length);
        integers.set([size, size], 32);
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
        const from = (size, values) =>
          texture(size, (x, y) => values[y * size + x]);
        const filtered = from(
          Math.sqrt(fixture.filtered.length),
          fixture.filtered,
        );
        const depth = from(size, fixture.depth);
        const normal = from(size, fixture.normal);
        const output = device.createTexture({
          size: [size, size],
          format: "rgba32float",
          usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
        });
        const compute = GPUShaderStage.COMPUTE;
        const group0 = device.createBindGroupLayout({
          entries: [
            { binding: 0, visibility: compute, buffer: { type: "uniform" } },
          ],
        });
        const list = device.createBuffer({
          size: 16 + size * size * 4,
          usage:
            GPUBufferUsage.STORAGE |
            GPUBufferUsage.INDIRECT |
            GPUBufferUsage.COPY_DST,
        });
        const sampled = { texture: { sampleType: "unfilterable-float" } };
        const written = {
          storageTexture: { access: "write-only", format: "rgba32float" },
        };
        const stage = (code, entries, resources) => {
          const layout = device.createBindGroupLayout({
            entries: entries.map((entry, binding) => ({
              binding,
              visibility: compute,
              ...entry,
            })),
          });
          return {
            pipeline: device.createComputePipeline({
              layout: device.createPipelineLayout({
                bindGroupLayouts: [group0, layout],
              }),
              compute: {
                module: device.createShaderModule({ code }),
                entryPoint: "main",
              },
            }),
            group: device.createBindGroup({
              layout,
              entries: resources.map((resource, binding) => ({
                binding,
                resource,
              })),
            }),
          };
        };
        const lister = stage(
          codes.list,
          [sampled, sampled, sampled, written, { buffer: { type: "storage" } }],
          [
            filtered.createView(),
            depth.createView(),
            normal.createView(),
            output.createView(),
            { buffer: list },
          ],
        );
        const tracer = stage(
          codes.trace,
          [
            sampled,
            sampled,
            written,
            { buffer: { type: "read-only-storage" } },
          ],
          [
            depth.createView(),
            normal.createView(),
            output.createView(),
            { buffer: list },
          ],
        );
        const bind0 = device.createBindGroup({
          layout: group0,
          entries: [{ binding: 0, resource: { buffer: uniform } }],
        });
        const staging = device.createBuffer({
          size: 256 * size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const rendered = [];
        for (const flags of cases) {
          integers[42] = flags;
          device.queue.writeBuffer(uniform, 0, uniforms);
          const encoder = device.createCommandEncoder();
          const pass = encoder.beginComputePass();
          pass.setBindGroup(0, bind0);
          recordUpsample(
            device,
            pass,
            { upsample: lister.pipeline, fallback: tracer.pipeline },
            {
              upsample: [lister.group],
              fallback: [tracer.group],
              fallbackList: list,
            },
            0,
            { width: size, height: size },
          );
          pass.end();
          encoder.copyTextureToBuffer(
            { texture: output },
            { buffer: staging, bytesPerRow: 256 },
            [size, size],
          );
          device.queue.submit([encoder.finish()]);
          await staging.mapAsync(GPUMapMode.READ);
          const data = new Float32Array(staging.getMappedRange()).slice();
          staging.unmap();
          rendered.push(
            Object.fromEntries(
              Object.entries(probes).map(([name, [x, y]]) => [
                name,
                data[y * 64 + x * 4],
              ]),
            ),
          );
        }
        const error = await device.popErrorScope();
        return { rendered, error: error?.message ?? null };
      } finally {
        device.destroy();
      }
    },
    { codes: { list: listShader, trace: traceShader }, fixture, probes, cases },
  );
  test.skip(result === null, "requires a WebGPU adapter");
  expect(result.error).toBeNull();
  return result.rendered;
};

// With this camera one lighting pixel spans `divisor / 2` world units per unit of depth.
const scene = (divisor, { lighting, depthAt, normalAt }) => ({
  filtered: grid(2, (x, y) => {
    const value = x === 1 && y === 1 ? 999 : (lighting?.(x, y) ?? 4);
    return [value, value, value, 1];
  }),
  depth: grid(4, (x, y) => [
    x === divisor && y === divisor ? 0 : (depthAt?.(x, y) ?? 1),
    0,
    0,
    0,
  ]),
  normal: grid(4, (x, y) => normalAt?.(x, y) ?? facing()),
});

test("every listed pixel is traced when they fill more than one workgroup", async ({
  page,
}) => {
  const size = 16;
  const pixels = grid(size, (x, y) => [x, y]);
  const onTap = ([x, y]) => x % 2 === 0 && y % 2 === 0;
  const [rendered] = await upsample(page, {
    fixture: {
      filtered: grid(size / 2, () => [4, 4, 4, 1]),
      // Sky under every tap leaves the three other pixels of each block unmatched.
      depth: grid(size, (x, y) => [onTap([x, y]) ? 0 : 1, 0, 0, 0]),
      normal: grid(size, () => facing()),
    },
    probes: Object.fromEntries(pixels.map((pixel) => [pixel.join(), pixel])),
    cases: [(2 * DIVISOR_SHIFT) | DI | GI],
  });
  expect(pixels.map((pixel) => rendered[pixel.join()])).toEqual(
    pixels.map((pixel) => (onTap(pixel) ? 0 : 10)),
  );
});

const MIRROR = 2048;
const GLASS_BACK_FACE = -1;

for (const [divisor, marker, surface] of [
  [2, 0, "diffuse"],
  [3, 0, "diffuse"],
  [2, MIRROR, "mirror"],
  [2, GLASS_BACK_FACE, "glass back face"],
]) {
  test(`the 1/${String(divisor)} upsample on a ${surface} surface rejects other surfaces and the sky and follows the lighting toggles where it falls back`, async ({
    page,
  }) => {
    const fixture = scene(divisor, {
      depthAt: (x, y) => {
        if (x === 0 && y === 1) return 1.1;
        if (x === 1 && y === 2) return 0.2;
        return 1;
      },
      normalAt: (x, y) => {
        if (x === 1 && y === 1) return tilted(90, marker);
        if (x === 1 && y === 0) return tilted(40, marker);
        if (x === 2 && y === 1) return tilted(70, marker);
        return facing(marker);
      },
    });
    const besideSky = divisor === 2 ? 3 : 2;
    const rendered = await upsample(page, {
      fixture,
      probes: {
        matched: [0, 0],
        besideSky: [besideSky, besideSky],
        sky: [divisor, divisor],
        unmatched: [1, 1],
        slightlyTilted: [1, 0],
        steeplyTilted: [2, 1],
        offPlaneWithinPixel: [0, 1],
        offPlaneBeyondPixel: [1, 2],
      },
      cases: [
        (divisor * DIVISOR_SHIFT) | DI | GI,
        (divisor * DIVISOR_SHIFT) | DI,
        (divisor * DIVISOR_SHIFT) | GI,
        divisor * DIVISOR_SHIFT,
        (divisor * DIVISOR_SHIFT) | PATH_TRACED,
      ],
    });
    const column = (name) => rendered.map((pixels) => pixels[name]);
    expect(column("matched")).toEqual([4, 4, 4, 4, 4]);
    expect(column("besideSky")).toEqual([4, 4, 4, 4, 4]);
    expect(column("sky")).toEqual([0, 0, 0, 0, 0]);
    const sampled = marker === 0 ? [10, 3, 7, 0, 10] : [10, 10, 10, 10, 10];
    const borrowed = marker === 0 ? [4, 4, 4, 4, 4] : sampled;
    for (const name of ["slightlyTilted", "offPlaneWithinPixel"]) {
      expect(column(name)).toEqual(borrowed);
    }
    for (const name of ["unmatched", "steeplyTilted", "offPlaneBeyondPixel"]) {
      expect(column(name)).toEqual(sampled);
    }
  });
}

const probeOne = async (page, divisor, fixture, pixel = [1, 0]) => {
  const [pixels] = await upsample(page, {
    fixture,
    probes: { pixel },
    cases: [(divisor * DIVISOR_SHIFT) | DI | GI],
  });
  return pixels.pixel;
};

const distinctLighting = (x, y) => (y === 1 ? 20 : x === 1 ? 8 : 2);

test("the second match weighs taps within 60 degrees by cosine and distance", async ({
  page,
}) => {
  const fixture = scene(2, {
    lighting: distinctLighting,
    normalAt: (x, y) => {
      if (x === 0 && y === 0) return tilted(40);
      if (x === 2 && y === 0) return tilted(65);
      if (x === 0 && y === 2) return tilted(55);
      return facing();
    },
  });
  const near = Math.cos((40 * Math.PI) / 180) / 1.25;
  const far = Math.cos((55 * Math.PI) / 180) / 2.25;
  expect(await probeOne(page, 2, fixture)).toBeCloseTo(
    (2 * near + 20 * far) / (near + far),
    3,
  );
});

test("a first match anywhere in the search wins over nearer second matches", async ({
  page,
}) => {
  const fixture = scene(2, {
    lighting: distinctLighting,
    normalAt: (x, y) => (y === 0 && x !== 1 ? tilted(40) : facing()),
  });
  expect(await probeOne(page, 2, fixture)).toBe(20);
});

for (const divisor of [2, 3]) {
  test(`the 1/${String(divisor)} second match reaches one lighting pixel off the plane and no further`, async ({
    page,
  }) => {
    const onePixelGapDepth = 2 / (2 + divisor);
    for (const [scale, expected] of [
      [1.04, 4],
      [0.96, 10],
    ]) {
      const fixture = scene(divisor, {
        depthAt: (x, y) => (x === 1 && y === 0 ? onePixelGapDepth * scale : 1),
      });
      expect(await probeOne(page, divisor, fixture)).toBe(expected);
    }
  });
}

test("the second match rejects a tap whose own plane passes far from the pixel", async ({
  page,
}) => {
  for (const [turn, expected] of [
    [-1, 4],
    [1, 10],
  ]) {
    const fixture = scene(2, {
      depthAt: (x, y) => (x === 1 && y === 0 ? 0.55 : 1),
      normalAt: (x, y) => {
        if (x === 1 && y === 0) return facing();
        return tilted(x === 2 ? -55 * turn : 55 * turn);
      },
    });
    expect(await probeOne(page, 2, fixture)).toBe(expected);
  }
});
