import { beforeEach, describe, expect, it, vi } from "vitest";

import { createExposureReadback } from "@/gi/exposure-readback";

beforeEach(() => {
  vi.stubGlobal("GPUBufferUsage", { MAP_READ: 1, COPY_DST: 2 });
  vi.stubGlobal("GPUMapMode", { READ: 1 });
});

const setup = () => {
  const value = { current: new Float32Array([0]) };
  const mapping = { resolve: () => {}, reject: () => {} };
  const staging = {
    mapAsync: vi.fn(
      () =>
        new Promise((resolve, reject) => {
          mapping.resolve = resolve;
          mapping.reject = reject;
        }),
    ),
    getMappedRange: () => value.current.buffer,
    unmap: vi.fn(),
    destroy: vi.fn(),
  };
  const device = { createBuffer: () => staging };
  const encoder = { copyBufferToBuffer: vi.fn() };
  const source = {};
  const onFailure = vi.fn();
  const readback = createExposureReadback(device, 1, onFailure);
  const record = () => {
    readback.record(encoder, source);
  };
  return { readback, record, staging, encoder, value, mapping, onFailure };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createExposureReadback", () => {
  it("publishes the mapped value after a record and a flush", async () => {
    const { readback, record, value, mapping } = setup();
    value.current = new Float32Array([2.5]);
    record();
    readback.flush();
    mapping.resolve();
    await settle();
    expect(readback.latest).toBe(2.5);
  });

  it("maps nothing when no copy was recorded", () => {
    const { readback, staging } = setup();
    readback.flush();
    expect(staging.mapAsync).not.toHaveBeenCalled();
  });

  it("copies nothing while a map is in flight", async () => {
    const { readback, record, encoder, mapping } = setup();
    record();
    readback.flush();
    expect(readback.mapping).toBe(true);
    record();
    expect(encoder.copyBufferToBuffer).toHaveBeenCalledTimes(1);
    mapping.resolve();
    await settle();
    record();
    expect(readback.mapping).toBe(false);
    expect(encoder.copyBufferToBuffer).toHaveBeenCalledTimes(2);
  });

  it("overwrites a copy that an abandoned frame never flushed", () => {
    const { record, encoder } = setup();
    record();
    record();
    expect(encoder.copyBufferToBuffer).toHaveBeenCalledTimes(2);
  });

  it("settles the flushed promise once the curve has been built", async () => {
    const { readback, record, value, mapping } = setup();
    value.current = new Float32Array([1, 0, 0, 0, Math.log(100), 1]);
    record();
    const done = readback.flush();
    expect(readback.hasCurve).toBe(false);
    mapping.resolve();
    await done;
    expect(readback.hasCurve).toBe(true);
  });

  it.each([Number.NaN, 0, -1, Number.POSITIVE_INFINITY])(
    "ignores the unusable value %s",
    async (bad) => {
      const { readback, record, value, mapping } = setup();
      value.current = new Float32Array([bad]);
      record();
      readback.flush();
      mapping.resolve();
      await settle();
      expect(readback.latest).toBe(1);
    },
  );

  it("reports a failed map, returns to idle and keeps the last value", async () => {
    const { readback, record, encoder, mapping, onFailure } = setup();
    record();
    const done = readback.flush();
    const failure = new Error("lost");
    mapping.reject(failure);
    await done;
    expect(onFailure).toHaveBeenCalledWith(failure);
    expect(readback.hasCurve).toBe(false);
    expect(readback.latest).toBe(1);
    record();
    expect(encoder.copyBufferToBuffer).toHaveBeenCalledTimes(2);
  });

  it("builds a tone curve from the samples, unless reset while in flight", async () => {
    const { readback, record, value, mapping } = setup();
    // Exposure, three unused slots, then one (ln luminance, weight) pair.
    value.current = new Float32Array([1, 0, 0, 0, Math.log(100), 1]);
    const read = async (between) => {
      record();
      readback.flush();
      between();
      mapping.resolve();
      await settle();
    };
    await read(() => readback.resetToneCurve());
    expect(readback.nextToneCurve(1)).toBeNull();
    await read(() => {});
    expect(readback.nextToneCurve(1)).not.toBeNull();
  });

  it("drops what was copied before a reset and mapped after it", async () => {
    const { readback, record, value, mapping } = setup();
    value.current = new Float32Array([3, 0, 0, 0, Math.log(100), 1]);
    record();
    readback.reset(0.5);
    readback.flush();
    mapping.resolve();
    await settle();
    expect(readback.latest).toBe(0.5);
    expect(readback.nextToneCurve(1)).toBeNull();
  });

  it("drops a value that was already in flight when reset", async () => {
    const { readback, record, value, mapping } = setup();
    value.current = new Float32Array([3]);
    record();
    readback.flush();
    readback.reset(0.5);
    mapping.resolve();
    await settle();
    expect(readback.latest).toBe(0.5);
  });
});
