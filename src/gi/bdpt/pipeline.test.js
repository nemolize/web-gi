import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BDPT_REGION_STRIDE,
  BdptCompileDeviceLostError,
  bdptVertexLimit,
  configureBdptWorkgroups,
  createBdptDispatch,
  createBdptPipeline,
  dispatchBdptPipeline,
  markTracedSceneLayout,
  recordBdptDispatch,
  reportBdptCompileDeviceLoss,
} from "./pipeline";

class PipelineError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const fixture = () => {
  vi.stubGlobal("GPUPipelineError", PipelineError);
  vi.stubGlobal("GPUShaderStage", { COMPUTE: 4 });
  return {
    lost: new Promise(() => undefined),
    createShaderModule: vi.fn(() => ({
      getCompilationInfo: async () => ({ messages: [] }),
    })),
    createPipelineLayout: vi.fn(() => ({})),
    createBindGroupLayout: vi.fn(() => ({})),
    createComputePipelineAsync: vi.fn(),
  };
};

afterEach(() => vi.unstubAllGlobals());

describe("BDPT compiler compatibility", () => {
  it("uses geometric emitter normals in the mesh pipeline", async () => {
    const device = fixture();
    device.createComputePipelineAsync.mockResolvedValue({});
    const analytic = {};
    const mesh = markTracedSceneLayout({}, true, false);
    await createBdptPipeline(device, analytic, "camera", "", {});
    await createBdptPipeline(device, mesh, "camera", "", {});
    const [analyticCode, meshCode] = device.createShaderModule.mock.calls.map(
      ([descriptor]) => descriptor.code,
    );
    expect(analyticCode).not.toContain("GEOMETRIC_EMITTER_NORMALS");
    expect(meshCode).toContain("const GEOMETRIC_EMITTER_NORMALS = true;");
  });

  it("retries internal failures with smaller groups and caches the successful size", async () => {
    const device = fixture();
    const pipeline = {};
    device.createComputePipelineAsync
      .mockRejectedValueOnce(new PipelineError("internal"))
      .mockRejectedValueOnce(new PipelineError("internal"))
      .mockResolvedValue(pipeline);
    const layout = {};
    const compiled = await createBdptPipeline(device, layout, "camera", "", {});
    expect(compiled).toEqual({ pipeline, workgroupSize: 1 });
    expect(
      device.createComputePipelineAsync.mock.calls.map(
        ([descriptor]) => descriptor.compute.constants.BDPT_WORKGROUP_SIZE,
      ),
    ).toEqual([8, 4, 1]);
    expect(await createBdptPipeline(device, layout, "camera", "", {})).toBe(
      compiled,
    );
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(3);
    const pass = { setPipeline: vi.fn(), dispatchWorkgroups: vi.fn() };
    dispatchBdptPipeline(pass, compiled, 39, 31);
    expect(pass.setPipeline).toHaveBeenCalledWith(pipeline);
    expect(pass.dispatchWorkgroups).toHaveBeenCalledWith(39, 31);
    dispatchBdptPipeline(pass, { pipeline, workgroupSize: 4 }, 39, 31);
    expect(pass.dispatchWorkgroups).toHaveBeenLastCalledWith(10, 8);
  });

  it("does not retry validation or unrelated failures", async () => {
    for (const error of [
      new PipelineError("validation"),
      new Error("device unavailable"),
    ]) {
      const device = fixture();
      device.createComputePipelineAsync.mockRejectedValue(error);
      await expect(
        createBdptPipeline(device, {}, "camera", "", {}),
      ).rejects.toBe(error);
      expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(1);
    }
  });

  it("reports each attempted size when every internal compilation fails", async () => {
    const device = fixture();
    device.createComputePipelineAsync.mockRejectedValue(
      new PipelineError("internal"),
    );
    await expect(
      createBdptPipeline(device, {}, "camera", "", {}),
    ).rejects.toThrow("8x8: internal\n4x4: internal\n1x1: internal");
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(3);
  });
});

it("serializes compilation on each device and continues after a failed request", async () => {
  const device = fixture();
  let release;
  device.createComputePipelineAsync
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          release = () => reject(new PipelineError("validation"));
        }),
    )
    .mockResolvedValue({});
  const first = createBdptPipeline(device, {}, "first", "", {}).catch(
    (error) => error,
  );
  const second = createBdptPipeline(device, {}, "second", "", {});
  await vi.waitFor(() =>
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(1),
  );
  release();
  expect(await first).toBeInstanceOf(PipelineError);
  await second;
  expect(
    device.createComputePipelineAsync.mock.calls.map(([d]) => d.label),
  ).toEqual(["first", "second"]);
});

it("keeps every uniform-budget vertex and separates compiled capacities", async () => {
  expect(bdptVertexLimit(3, 0)).toBe(10);
  expect(bdptVertexLimit(6, 3)).toBe(21);
  expect(bdptVertexLimit(12, 20)).toBe(32);
  const device = fixture();
  device.createComputePipelineAsync.mockImplementation(async () => ({}));
  const layout = {};
  const small = await createBdptPipeline(
    device,
    layout,
    "camera",
    "",
    {},
    undefined,
    10,
  );
  const large = await createBdptPipeline(
    device,
    layout,
    "camera",
    "",
    {},
    undefined,
    21,
  );
  expect(large).not.toBe(small);
  expect(
    await createBdptPipeline(device, layout, "camera", "", {}, undefined, 10),
  ).toBe(small);
  expect(
    device.createShaderModule.mock.calls.map(
      ([d]) => /const BDPT_MAX_VERTICES: u32 = (\d+)u;/.exec(d.code)?.[1],
    ),
  ).toEqual(["10", "21"]);
  for (const invalid of [1, 33, 2.5, NaN]) {
    await expect(
      createBdptPipeline(device, layout, "camera", "", {}, undefined, invalid),
    ).rejects.toThrow("vertex capacity");
  }
});

it("starts at the requested group limit and keeps device caches separate", async () => {
  const device = fixture();
  device.createComputePipelineAsync.mockResolvedValue({});
  const layout = {};
  const compile = () => createBdptPipeline(device, layout, "camera", "", {});
  const normal = await compile();
  expect(configureBdptWorkgroups(device, "?bdptWorkgroupSize=4")).toBe(4);
  device.createComputePipelineAsync.mockRejectedValueOnce(
    new PipelineError("internal"),
  );
  expect((await compile()).workgroupSize).toBe(1);
  configureBdptWorkgroups(device, "?bdptWorkgroupSize=1");
  expect((await compile()).workgroupSize).toBe(1);
  configureBdptWorkgroups(device, "?bdptWorkgroupSize=8");
  expect(await compile()).toBe(normal);
  expect(
    device.createComputePipelineAsync.mock.calls.map(
      ([d]) => d.compute.constants.BDPT_WORKGROUP_SIZE,
    ),
  ).toEqual([8, 4, 1, 1]);
  const other = fixture();
  other.createComputePipelineAsync.mockResolvedValue({});
  expect(
    (await createBdptPipeline(other, {}, "camera", "", {})).workgroupSize,
  ).toBe(8);
  for (const raw of ["", "0", "2", "16", "4.0", "04", "garbage"]) {
    expect(configureBdptWorkgroups(device, `?bdptWorkgroupSize=${raw}`)).toBe(
      8,
    );
  }
});

it("defaults Qualcomm and Adreno to 4x4 while preserving explicit overrides", async () => {
  for (const adapter of [
    { vendor: "Qualcomm", architecture: "", description: "" },
    { vendor: "", architecture: "adreno-8xx", description: "" },
    { vendor: "", architecture: "", description: "Adreno 830" },
  ]) {
    const device = fixture();
    device.createComputePipelineAsync.mockResolvedValue({});
    for (const search of ["", "?bdptWorkgroupSize=2", "?bdptWorkgroupSize=bad"])
      expect(configureBdptWorkgroups(device, search, adapter)).toBe(4);
    expect(
      (await createBdptPipeline(device, {}, "camera", "", {})).workgroupSize,
    ).toBe(4);
    expect(
      configureBdptWorkgroups(device, "?bdptWorkgroupSize=8", adapter),
    ).toBe(8);
    expect(
      configureBdptWorkgroups(device, "?bdptWorkgroupSize=1", adapter),
    ).toBe(1);
  }
  expect(
    configureBdptWorkgroups(fixture(), "", {
      vendor: "apple",
      architecture: "",
      description: "",
    }),
  ).toBe(8);
});

describe("BDPT tiled region binding", () => {
  const dispatchFixture = () => {
    vi.stubGlobal("GPUShaderStage", { COMPUTE: 4 });
    vi.stubGlobal("GPUBufferUsage", { UNIFORM: 64, COPY_DST: 8 });
    const writes = [];
    return {
      writes,
      device: {
        createBuffer: vi.fn(() => ({ destroy: vi.fn() })),
        createBindGroupLayout: vi.fn((descriptor) => descriptor),
        createBindGroup: vi.fn(() => ({})),
        queue: {
          writeBuffer: vi.fn((_buffer, offset, data) =>
            writes.push([offset, ...data]),
          ),
        },
      },
    };
  };

  it("keeps the slot stride at the alignment WebGPU guarantees", () => {
    // A dynamic uniform offset must be a multiple of
    // minUniformBufferOffsetAlignment, whose maximum permitted value is 256.
    // A smaller stride packs the slots tighter and is rejected at bind time.
    expect(BDPT_REGION_STRIDE).toBe(256);
  });

  it("gives every tile its own region slot and binds each dispatch to it", () => {
    const { device, writes } = dispatchFixture();
    // 8x8 capped at 16 pixels -> tiles of 8x2 -> four stacked rows.
    const dispatch = createBdptDispatch(device, 8, 8, 16);
    expect(dispatch.regions).toEqual([
      [0, 0, 8, 2],
      [0, 2, 8, 2],
      [0, 4, 8, 2],
      [0, 6, 8, 2],
    ]);

    // Each region is written once, to its own slot, before any submission.
    expect(writes).toEqual([
      [0, 0, 0, 8, 2],
      [BDPT_REGION_STRIDE, 0, 2, 8, 2],
      [BDPT_REGION_STRIDE * 2, 0, 4, 8, 2],
      [BDPT_REGION_STRIDE * 3, 0, 6, 8, 2],
    ]);

    const offsets = [];
    const encoder = {
      beginComputePass: () => ({
        setBindGroup: (index, _group, dynamicOffsets) => {
          if (index === 2) offsets.push(dynamicOffsets?.[0]);
        },
        setPipeline: () => undefined,
        dispatchWorkgroups: () => undefined,
        end: () => undefined,
      }),
    };
    recordBdptDispatch(
      encoder,
      { pipeline: { label: "bdpt-spatial" }, workgroupSize: 4 },
      {},
      {},
      dispatch,
      () => encoder,
    );
    expect(offsets).toEqual([
      0,
      BDPT_REGION_STRIDE,
      BDPT_REGION_STRIDE * 2,
      BDPT_REGION_STRIDE * 3,
    ]);
  });

  it("keeps the untiled path on a single full-image region at slot 0", () => {
    const { device, writes } = dispatchFixture();
    const dispatch = createBdptDispatch(device, 8, 8);
    expect(dispatch.regions).toEqual([[0, 0, 8, 8]]);
    expect(writes).toEqual([[0, 0, 0, 8, 8]]);

    const offsets = [];
    const encoder = {
      beginComputePass: () => ({
        setBindGroup: (index, _group, dynamicOffsets) => {
          if (index === 2) offsets.push(dynamicOffsets?.[0]);
        },
        setPipeline: () => undefined,
        dispatchWorkgroups: () => undefined,
        end: () => undefined,
      }),
    };
    recordBdptDispatch(
      encoder,
      { pipeline: { label: "bdpt-spatial" }, workgroupSize: 4 },
      {},
      {},
      dispatch,
      () => encoder,
    );
    expect(offsets).toEqual([0]);
  });
});

describe("device loss while compiling", () => {
  const lossFixture = () => {
    const device = fixture();
    let lose;
    device.lost = new Promise((resolve) => {
      lose = resolve;
    });
    return { device, lose };
  };
  const events = (report) =>
    report.mock.calls
      .map(([line]) => line)
      .filter((line) => line.startsWith("BDPT_DEVICE_LOST "));

  it("records the pending attempt, aborts, and issues no later pipeline", async () => {
    const { device, lose } = lossFixture();
    device.createComputePipelineAsync
      .mockRejectedValueOnce(new PipelineError("internal"))
      .mockRejectedValueOnce(new PipelineError("internal"))
      .mockReturnValueOnce(new Promise(() => undefined));
    const report = vi.fn();
    const first = createBdptPipeline(
      device,
      {},
      "bdpt-spatial",
      "",
      {},
      report,
      10,
    ).catch((error) => error);
    const queued = createBdptPipeline(device, {}, "later", "", {}, report, 10);
    queued.catch(() => undefined);
    await vi.waitFor(() =>
      expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(3),
    );
    lose({ reason: "unknown", message: "Instance reference gone" });
    expect(await first).toBeInstanceOf(BdptCompileDeviceLostError);
    await expect(queued).rejects.toThrow("already lost");
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(3);
    expect(events(report)).toEqual([
      `BDPT_DEVICE_LOST ${JSON.stringify({
        phase: "createComputePipelineAsync",
        pipeline: "bdpt-spatial",
        workgroupSize: 1,
        attempt: 3,
        maxVertices: 10,
        reason: "unknown",
        message: "Instance reference gone",
      })}`,
    ]);
  });

  it("numbers the attempt within the sizes actually tried", async () => {
    const { device, lose } = lossFixture();
    configureBdptWorkgroups(device, "?bdptWorkgroupSize=4");
    device.createComputePipelineAsync
      .mockRejectedValueOnce(new PipelineError("internal"))
      .mockReturnValueOnce(new Promise(() => undefined));
    const report = vi.fn();
    const result = createBdptPipeline(
      device,
      {},
      "bdpt-spatial",
      "",
      {},
      report,
      10,
    ).catch((error) => error);
    await vi.waitFor(() =>
      expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(2),
    );
    lose({ reason: "unknown", message: "gone" });
    await result;
    expect(
      JSON.parse(events(report)[0].slice("BDPT_DEVICE_LOST ".length)),
    ).toMatchObject({ workgroupSize: 1, attempt: 2 });
  });

  it.each([
    ["resolves", (call) => call.resolve({})],
    ["rejects", (call) => call.reject(new PipelineError("internal"))],
  ])(
    "adopts nothing and records once when the pending compile later %s",
    async (_, settle) => {
      const { device, lose } = lossFixture();
      const call = {};
      device.createComputePipelineAsync.mockReturnValueOnce(
        new Promise((resolve, reject) =>
          Object.assign(call, { resolve, reject }),
        ),
      );
      const report = vi.fn();
      const result = createBdptPipeline(
        device,
        {},
        "camera",
        "",
        {},
        report,
      ).catch((error) => error);
      await vi.waitFor(() =>
        expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(1),
      );
      lose({ reason: "unknown", message: "gone" });
      expect(await result).toBeInstanceOf(BdptCompileDeviceLostError);
      settle(call);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const lines = report.mock.calls.map(([line]) => line);
      expect(events(report)).toHaveLength(1);
      expect(lines.some((line) => line.startsWith("COMPILE PASS"))).toBe(false);
      expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(1);
    },
  );

  it("does not record a loss after the compile finished or an explicit destroy", async () => {
    const finished = lossFixture();
    finished.device.createComputePipelineAsync.mockResolvedValue({});
    const report = vi.fn();
    await createBdptPipeline(finished.device, {}, "camera", "", {}, report);
    finished.lose({ reason: "unknown", message: "during rendering" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events(report)).toEqual([]);
    reportBdptCompileDeviceLoss(
      finished.device,
      { reason: "unknown", message: "late" },
      report,
    );
    expect(events(report)).toEqual([]);

    const destroyed = lossFixture();
    destroyed.device.createComputePipelineAsync.mockReturnValueOnce(
      new Promise(() => undefined),
    );
    const destroyReport = vi.fn();
    const result = createBdptPipeline(
      destroyed.device,
      {},
      "camera",
      "",
      {},
      destroyReport,
    ).catch((error) => error);
    await vi.waitFor(() =>
      expect(destroyed.device.createComputePipelineAsync).toHaveBeenCalled(),
    );
    destroyed.lose({ reason: "destroyed", message: "" });
    expect(await result).not.toBeInstanceOf(BdptCompileDeviceLostError);
    expect(events(destroyReport)).toEqual([]);
  });

  it("lets the first reporter win when two observers see the same loss", async () => {
    const { device, lose } = lossFixture();
    device.createComputePipelineAsync.mockReturnValueOnce(
      new Promise(() => undefined),
    );
    const report = vi.fn();
    const result = createBdptPipeline(
      device,
      {},
      "camera",
      "",
      {},
      report,
    ).catch((error) => error);
    await vi.waitFor(() =>
      expect(device.createComputePipelineAsync).toHaveBeenCalled(),
    );
    const loss = { reason: "unknown", message: "gone" };
    reportBdptCompileDeviceLoss(device, loss, report);
    lose(loss);
    await result;
    expect(events(report)).toHaveLength(1);
  });
});
