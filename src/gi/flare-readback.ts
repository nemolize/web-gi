import { FLARE_STATE_BYTES } from "@/gi/glare";

export const readFlareStrength = async (
  device: GPUDevice,
  flareState: GPUBuffer,
): Promise<number> => {
  const staging = device.createBuffer({
    label: "flare-state-readback",
    size: FLARE_STATE_BYTES,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  try {
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(flareState, 0, staging, 0, FLARE_STATE_BYTES);
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    return new Float32Array(staging.getMappedRange())[2] ?? Number.NaN;
  } finally {
    staging.destroy();
  }
};
