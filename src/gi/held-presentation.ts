import type { ToneCurve } from "@/gi/tone-map";
import {
  TONE_CURVE_BYTES,
  TONE_CURVE_OFFSET,
  writeToneCurve,
} from "@/gi/uniforms";

interface PresentationSurface {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly uniformBuffer: GPUBuffer;
  readonly uniformData: ArrayBuffer;
}

/** A frame rendered before its scene had a metered curve. */
interface HeldFrame {
  readonly metered: Promise<void>;
  /** False once the frame must no longer reach the canvas. */
  readonly isCurrent: () => boolean;
  readonly takeCurve: () => ToneCurve | null;
  readonly display: (encoder: GPUCommandEncoder) => void;
  readonly onPresented: () => void;
  readonly onFailure: (error: unknown) => void;
}

const clearToBlack = (
  encoder: GPUCommandEncoder,
  context: GPUCanvasContext,
): void => {
  encoder
    .beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          loadOp: "clear",
          storeOp: "store",
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        },
      ],
    })
    .end();
};

/** Shows the held frame once its curve arrives, without rendering it again. */
export const presentWhenMetered = async (
  { device, context, uniformBuffer, uniformData }: PresentationSurface,
  frame: HeldFrame,
): Promise<void> => {
  try {
    await frame.metered;
    if (!frame.isCurrent()) return;
    const encoder = device.createCommandEncoder();
    const curve = frame.takeCurve();
    if (curve === null) {
      // Black rather than the manual curve; the next frame meters again.
      clearToBlack(encoder, context);
    } else {
      writeToneCurve(new DataView(uniformData), TONE_CURVE_OFFSET, curve);
      // Only the curve: the exposure in the uniform buffer is the meter's.
      device.queue.writeBuffer(
        uniformBuffer,
        TONE_CURVE_OFFSET,
        uniformData,
        TONE_CURVE_OFFSET,
        TONE_CURVE_BYTES,
      );
      frame.display(encoder);
    }
    device.queue.submit([encoder.finish()]);
    frame.onPresented();
  } catch (error) {
    frame.onFailure(error);
  }
};
