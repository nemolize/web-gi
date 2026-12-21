import { expect, it, vi } from "vitest";

import { collectPrecompiled, createSceneCompute } from "@/gi/renderer";

const fakeDevice = () => {
  const createComputePipeline = vi.fn((descriptor) => ({
    label: descriptor.label,
  }));
  return {
    device: {
      createShaderModule: () => ({
        getCompilationInfo: async () => ({ messages: [] }),
      }),
      createPipelineLayout: () => ({}),
      createComputePipeline,
    },
    createComputePipeline,
  };
};

it("hands out a precompiled pipeline without creating another", () => {
  const { device, createComputePipeline } = fakeDevice();
  const ready = { label: "shade" };
  const compute = createSceneCompute(
    device,
    {},
    false,
    false,
    new Map([["shade", ready]]),
  );

  expect(compute("shade", "", {})).toBe(ready);
  expect(createComputePipeline).not.toHaveBeenCalled();
});

it("compiles synchronously a label that has no precompiled pipeline", () => {
  const { device, createComputePipeline } = fakeDevice();
  const compute = createSceneCompute(device, {}, false, false, new Map());

  compute("gbuffer", "", {});
  expect(createComputePipeline).toHaveBeenCalledTimes(1);
});

it("pairs each label with its own compiled pipeline and drops a rejected one", async () => {
  const gi = { label: "restir-gi" };
  const di = { label: "restir-di" };
  const precompiled = await collectPrecompiled(
    new Map([
      ["restir-gi", Promise.resolve(gi)],
      ["restir-di", Promise.resolve(di)],
      ["shade", Promise.reject(new Error("compile failed"))],
    ]),
    new Promise(() => undefined),
  );

  expect([...precompiled]).toEqual([
    ["restir-gi", gi],
    ["restir-di", di],
  ]);
});

it("stops waiting when the device is lost", async () => {
  const precompiled = await collectPrecompiled(
    new Map([["shade", new Promise(() => undefined)]]),
    Promise.resolve(),
  );

  expect(precompiled.size).toBe(0);
});
