import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { isPreviewTarget } from "./target";

const common = readFileSync(
  new URL("../src/gi/shaders/common.wgsl", import.meta.url),
  "utf8",
);

test("matches linear traversal for primary, closest and bounded visibility rays", async ({
  page,
}) => {
  test.skip(isPreviewTarget, "requires the development scene packer");
  await page.goto("/@vite/client");
  const result = await page.evaluate(async (source) => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    try {
      const {
        buildScene,
        packSceneBuffers,
        smallSceneLayout,
        GLASS_SHAPE_STRIDE_BYTES,
        shapeCount,
      } = await import("/src/gi/scene.ts");
      const {
        createUniformData,
        SMALL_GLASS_BASE_OFFSET,
        SMALL_LIGHT_BASE_OFFSET,
      } = await import("/src/gi/uniforms.ts");
      const { composeScene } = await import("/src/gi/shaders/scene-source.ts");
      const field = buildScene("sphereField");
      const landmark = field.diffuseSpheres[0];
      const scene = {
        ...field,
        diffuseSpheres: [
          ...field.diffuseSpheres,
          { ...landmark, albedo: { x: 1, y: 1, z: 1 } },
        ],
      };
      const packed = packSceneBuffers(scene);
      const layout = smallSceneLayout(scene);
      const glassOffset = layout.glassBase * 16;
      const shapeBytes = packed.small.byteLength - glassOffset;
      const linearBytes = shapeCount(scene) * GLASS_SHAPE_STRIDE_BYTES;
      const uniform = createUniformData();
      const words = new Uint32Array(uniform);
      words.set(
        [scene.clusters.length, scene.occluderClusterCount, shapeCount(scene)],
        45,
      );
      words[SMALL_LIGHT_BASE_OFFSET / 4] = layout.lightBase;
      words[SMALL_GLASS_BASE_OFFSET / 4] = layout.glassBase;
      const side = 64;
      const explicitRays = 9;
      const rayCount = explicitRays + side * side * 2;
      const byteCount = rayCount * 64;
      const buffer = (data, usage) => {
        const resource = device.createBuffer({
          size: data.byteLength,
          usage: usage | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(resource, 0, data);
        return resource;
      };
      const sceneResources = [
        [0, buffer(uniform, GPUBufferUsage.UNIFORM)],
        [2, buffer(packed.clusters, GPUBufferUsage.STORAGE)],
      ];
      const small = buffer(packed.small, GPUBufferUsage.STORAGE);
      const output = device.createBuffer({
        size: byteCount,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });
      const staging = device.createBuffer({
        size: byteCount,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const kernel = `
        @group(1) @binding(0) var<storage, read_write> result: array<vec4u>;
        fn encode(hit: HitInfo, offset: u32) {
          result[offset] = vec4u(bitcast<u32>(hit.t), hit.quadIndex, hit.materialIndex, u32(hit.frontFace));
        }
        @compute @workgroup_size(64)
        fn main(@builtin(global_invocation_id) id: vec3u) {
          let n = id.x;
          if (n >= ${rayCount}u) { return; }
          let grid = n - ${explicitRays}u;
          let x = f32(grid % ${side}u) / ${side}.0 * 2.0 - 0.5;
          let z = f32(grid / ${side}u % ${side}u) / ${side}.0 * 2.0 - 1.0;
          var ro = vec3f(x, 1.0, z);
          var rd = normalize(vec3f(0.15, -1.0, -0.2));
          if (grid >= ${side * side}u) {
            ro.y = 0.23;
            rd = normalize(vec3f(-0.8, 0.06, 0.5));
          }
          if (n < 2u) {
            ro = glassShapeAt(0u).centerKind.xyz + vec3f(0.0, select(0.0, 0.5, n == 0u), 0.0);
            rd = vec3f(0.0, select(1.0, -1.0, n == 0u), 0.0);
          } else if (n < ${explicitRays}u) {
            let sphere = glassShapeAt(2u);
            let tangent = sphere.extentRadius.w * (0.999 + 0.001 * f32((n - 3u) % 3u));
            let dx = select(tangent, 0.0, n == 2u);
            let height = select(0.5, 20.0, n >= 6u);
            ro = sphere.centerKind.xyz + vec3f(dx, height, 0.0);
            rd = vec3f(0.0, -1.0, 0.0);
          }
          let primary = traceScenePrimary(ro, rd);
          let closest = traceScene(ro, rd);
          let limit = select(0.3, closest.t, closest.hit);
          let offset = n * 4u;
          encode(primary, offset);
          encode(closest, offset + 1u);
          result[offset + 2u] = vec4u(
            u32(traceOccluded(ro, rd, limit - 0.001)),
            u32(traceOccluded(ro, rd, limit + 0.001)),
            u32(traceEnvironmentOccluded(ro, rd)),
            u32(closest.hit),
          );
          result[offset + 3u] = vec4u(bitcast<vec3u>(closest.normal), 0u);
        }
      `;
      const run = async (withBvh, size) => {
        const module = device.createShaderModule({
          code: `${source}\n${composeScene(false, withBvh)}\n${kernel}`,
        });
        const pipeline = await device.createComputePipelineAsync({
          layout: "auto",
          compute: { module, entryPoint: "main" },
        });
        const outputGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(1),
          entries: [{ binding: 0, resource: { buffer: output } }],
        });
        const sceneGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            ...sceneResources.map(([binding, resource]) => ({
              binding,
              resource: { buffer: resource },
            })),
            {
              binding: 1,
              resource: { buffer: small, size: glassOffset + size },
            },
          ],
        });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, sceneGroup);
        pass.setBindGroup(1, outputGroup);
        pass.dispatchWorkgroups(Math.ceil(rayCount / 64));
        pass.end();
        encoder.copyBufferToBuffer(output, 0, staging, 0, byteCount);
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const values = new Uint32Array(staging.getMappedRange()).slice();
        staging.unmap();
        return values;
      };
      const linear = await run(false, linearBytes);
      const accelerated = await run(true, shapeBytes);
      return {
        hasTree: shapeBytes > linearBytes,
        mismatch: accelerated.findIndex(
          (word, index) => word !== linear[index],
        ),
        entryAndExit: [
          accelerated[6],
          accelerated[7],
          accelerated[22],
          accelerated[23],
        ],
        entryOcclusion: [...accelerated.slice(8, 10)],
        tieWinner: accelerated[37],
      };
    } finally {
      device.destroy();
    }
  }, common);
  test.skip(result === null, "requires a WebGPU adapter");
  expect(result).toEqual({
    hasTree: true,
    mismatch: -1,
    entryAndExit: [1, 1, 1, 0],
    entryOcclusion: [0, 1],
    tieWinner: 0x40000002,
  });
});
