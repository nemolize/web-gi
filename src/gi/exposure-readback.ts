export const createExposureReadback = (device: GPUDevice, initial: number) => {
  const staging = device.createBuffer({
    label: "exposure-readback",
    size: 4,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  let state: "idle" | "copied" | "mapping" = "idle";
  let latest = initial;
  let generation = 0;

  return {
    get latest() {
      return latest;
    },
    reset(value: number) {
      latest = value;
      generation += 1;
    },
    record(encoder: GPUCommandEncoder, source: GPUBuffer) {
      if (state !== "idle") return;
      encoder.copyBufferToBuffer(source, 0, staging, 0, 4);
      state = "copied";
    },
    flush() {
      if (state !== "copied") return;
      state = "mapping";
      const issuedIn = generation;
      staging
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          const value = new Float32Array(staging.getMappedRange().slice(0))[0];
          staging.unmap();
          if (
            issuedIn === generation &&
            value !== undefined &&
            Number.isFinite(value) &&
            value > 0
          )
            latest = value;
        })
        .catch(() => undefined)
        .finally(() => {
          state = "idle";
        });
    },
    destroy() {
      staging.destroy();
    },
  };
};
