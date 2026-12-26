import {
  easeToneCurve,
  type ToneCurve,
  toneCurveOf,
  type ToneSample,
} from "@/gi/tone-map";

/** The exposure state's slot holding the highlight shoulder's white. */
export const PEAK_SLOT = 3;

/** Where `meter.wgsl` writes its (ln luminance, solid-angle weight) pairs inside the exposure state. */
export const TONE_SAMPLE_SLOT = 4;
export const TONE_SAMPLES = 4096;
export const EXPOSURE_STATE_BYTES =
  (TONE_SAMPLE_SLOT + 2 * TONE_SAMPLES) * Float32Array.BYTES_PER_ELEMENT;

const samplesOf = (pairs: Float32Array): ToneSample[] => {
  const samples: ToneSample[] = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const weight = pairs[i + 1] ?? 0;
    if (weight > 0)
      samples.push({ luminance: Math.exp(pairs[i] ?? 0), weight });
  }
  return samples;
};

export const createExposureReadback = (
  device: GPUDevice,
  initial: number,
  onFailure: (error: unknown) => void,
) => {
  const staging = device.createBuffer({
    label: "exposure-readback",
    size: EXPOSURE_STATE_BYTES,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  let state: "idle" | "copied" | "mapping" = "idle";
  let latest = initial;
  let generation = 0;
  let target: ToneCurve | null = null;
  let shown: ToneCurve | null = null;
  let curveGeneration = 0;
  // Stamped with the copy: a reset can fall between it and a later frame's flush.
  let issuedIn = 0;
  let curveIssuedIn = 0;
  let mapped = Promise.resolve();

  const resetToneCurve = () => {
    target = null;
    shown = null;
    curveGeneration += 1;
  };

  return {
    get latest() {
      return latest;
    },
    reset(value: number) {
      latest = value;
      generation += 1;
      resetToneCurve();
    },
    resetToneCurve,
    get hasCurve() {
      return target !== null;
    },
    get mapping() {
      return state === "mapping";
    },
    nextToneCurve(blend: number): ToneCurve | null {
      if (target !== null) shown = easeToneCurve(shown, target, blend);
      return shown;
    },
    record(encoder: GPUCommandEncoder, source: GPUBuffer) {
      // A copy left unflushed by an abandoned frame is overwritten.
      if (state === "mapping") return;
      encoder.copyBufferToBuffer(source, 0, staging, 0, EXPOSURE_STATE_BYTES);
      state = "copied";
      issuedIn = generation;
      curveIssuedIn = curveGeneration;
    },
    /** The returned promise settles once the copy has been read; it never rejects. */
    flush(): Promise<void> {
      if (state !== "copied") return mapped;
      state = "mapping";
      mapped = staging
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          const floats = new Float32Array(staging.getMappedRange().slice(0));
          staging.unmap();
          const value = floats[0];
          if (
            issuedIn === generation &&
            value !== undefined &&
            Number.isFinite(value) &&
            value > 0
          )
            latest = value;
          if (curveIssuedIn === curveGeneration)
            target =
              toneCurveOf(
                samplesOf(floats.subarray(TONE_SAMPLE_SLOT)),
                floats[PEAK_SLOT],
              ) ?? target;
        })
        .catch(onFailure)
        .finally(() => {
          state = "idle";
        });
      return mapped;
    },
    destroy() {
      staging.destroy();
    },
  };
};
