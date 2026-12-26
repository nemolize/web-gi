import { describe, expect, it, vi } from "vitest";

import { presentWhenMetered } from "@/gi/held-presentation";
import { HISTOGRAM_BINS } from "@/gi/tone-map";
import { TONE_CURVE_BYTES, TONE_CURVE_OFFSET } from "@/gi/uniforms";

const curve = {
  lnMin: 0,
  lnMax: 1,
  table: new Array(HISTOGRAM_BINS + 1).fill(2),
};

const setup = (metered, overrides = {}) => {
  const pass = { end: vi.fn() };
  const encoder = {
    beginRenderPass: vi.fn(() => pass),
    finish: () => "commands",
  };
  const queue = { submit: vi.fn(), writeBuffer: vi.fn() };
  const surface = {
    device: { createCommandEncoder: () => encoder, queue },
    context: { getCurrentTexture: () => ({ createView: () => "canvas" }) },
    uniformBuffer: {},
    uniformData: new ArrayBuffer(TONE_CURVE_OFFSET + TONE_CURVE_BYTES),
  };
  const frame = {
    metered: Promise.resolve(),
    isCurrent: () => true,
    takeCurve: () => metered,
    display: vi.fn(),
    onPresented: vi.fn(),
    onFailure: vi.fn(),
    ...overrides,
  };
  const present = () => presentWhenMetered(surface, frame);
  return { surface, encoder, queue, frame, present };
};

describe("a frame held for its first metered curve", () => {
  it("uploads only the curve and then presents the held frame", async () => {
    const { surface, queue, frame, present } = setup(curve);
    await present();
    expect(queue.writeBuffer).toHaveBeenCalledExactlyOnceWith(
      surface.uniformBuffer,
      TONE_CURVE_OFFSET,
      surface.uniformData,
      TONE_CURVE_OFFSET,
      TONE_CURVE_BYTES,
    );
    expect(frame.display).toHaveBeenCalledOnce();
    expect(queue.submit).toHaveBeenCalledOnce();
    expect(frame.onPresented).toHaveBeenCalledOnce();
  });

  it("clears the canvas to black when nothing was metered", async () => {
    const { encoder, queue, frame, present } = setup(null);
    await present();
    expect(frame.display).not.toHaveBeenCalled();
    expect(encoder.beginRenderPass.mock.calls[0][0]).toMatchObject({
      colorAttachments: [
        { loadOp: "clear", clearValue: { r: 0, g: 0, b: 0, a: 1 } },
      ],
    });
    expect(queue.submit).toHaveBeenCalledOnce();
  });

  it("is dropped once it is no longer current", async () => {
    const { queue, frame, present } = setup(curve, { isCurrent: () => false });
    await present();
    expect(queue.submit).not.toHaveBeenCalled();
    expect(frame.onPresented).not.toHaveBeenCalled();
  });

  it("reports a failure to draw instead of rejecting", async () => {
    const failure = new Error("no canvas texture");
    const { frame, present } = setup(curve, {
      display: () => {
        throw failure;
      },
    });
    await present();
    expect(frame.onFailure).toHaveBeenCalledWith(failure);
    expect(frame.onPresented).not.toHaveBeenCalled();
  });
});
