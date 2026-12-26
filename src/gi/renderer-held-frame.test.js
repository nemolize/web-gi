import { beforeEach, describe, expect, it, vi } from "vitest";

import { GiRenderer } from "@/gi/renderer";
import { HISTOGRAM_BINS } from "@/gi/tone-map";
import { TONE_CURVE_BYTES, TONE_CURVE_OFFSET } from "@/gi/uniforms";

const curve = {
  lnMin: 0,
  lnMax: 1,
  table: new Array(HISTOGRAM_BINS + 1).fill(2),
};

const setup = (metered) => {
  const pass = { end: vi.fn() };
  const encoder = {
    beginRenderPass: vi.fn(() => pass),
    finish: () => "commands",
  };
  const queue = { submit: vi.fn(), writeBuffer: vi.fn() };
  const scene = {};
  const targets = {};
  const renderer = Object.create(GiRenderer.prototype);
  Object.assign(renderer, {
    destroyed: false,
    deviceIsLost: false,
    allocationFailure: null,
    scene,
    targets,
    settings: { autoExposure: true },
    device: { createCommandEncoder: () => encoder, queue },
    context: { getCurrentTexture: () => ({ createView: () => "canvas" }) },
    uniformBuffer: {},
    uniformData: new ArrayBuffer(TONE_CURVE_OFFSET + TONE_CURVE_BYTES),
    exposureReadback: { nextToneCurve: () => metered },
    lastPresentedScene: null,
  });
  const display = vi.fn();
  const present = () =>
    renderer.presentWhenMetered(
      Promise.resolve(),
      scene,
      targets,
      "classic",
      display,
    );
  return { renderer, encoder, queue, display, present };
};

beforeEach(() => vi.restoreAllMocks());

describe("a frame held for its first metered curve", () => {
  it("uploads only the curve and then presents the held frame", async () => {
    const { renderer, queue, display, present } = setup(curve);
    await present();
    expect(queue.writeBuffer).toHaveBeenCalledExactlyOnceWith(
      renderer.uniformBuffer,
      TONE_CURVE_OFFSET,
      renderer.uniformData,
      TONE_CURVE_OFFSET,
      TONE_CURVE_BYTES,
    );
    expect(display).toHaveBeenCalledOnce();
    expect(queue.submit).toHaveBeenCalledOnce();
    expect(renderer.presentedScene).toBe("classic");
  });

  it("clears the canvas to black when nothing was metered", async () => {
    const { encoder, queue, display, present } = setup(null);
    await present();
    expect(display).not.toHaveBeenCalled();
    expect(encoder.beginRenderPass.mock.calls[0][0]).toMatchObject({
      colorAttachments: [
        { loadOp: "clear", clearValue: { r: 0, g: 0, b: 0, a: 1 } },
      ],
    });
    expect(queue.submit).toHaveBeenCalledOnce();
  });

  it.each([
    ["the scene changed", { scene: {} }],
    ["the targets were replaced", { targets: {} }],
    ["automatic brightness was switched off", { settings: {} }],
    ["the renderer was destroyed", { destroyed: true }],
  ])("is dropped when %s", async (_, change) => {
    const { renderer, queue, present } = setup(curve);
    Object.assign(renderer, change);
    await present();
    expect(queue.submit).not.toHaveBeenCalled();
    expect(renderer.presentedScene).toBeNull();
  });
});
