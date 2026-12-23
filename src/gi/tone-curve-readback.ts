import {
  displayLuminanceOf,
  HISTOGRAM_BINS,
  type ToneCurve,
  toneCurveOf,
  type ToneSample,
} from "@/gi/tone-map";

/** Where `meter.wgsl` writes its (ln luminance, solid-angle weight) pairs inside the exposure state. */
export const TONE_SAMPLE_SLOT = 4;
export const TONE_SAMPLES = 4096;
const SAMPLE_BYTES = TONE_SAMPLES * 2 * Float32Array.BYTES_PER_ELEMENT;

const samplesOf = (pairs: Float32Array): ToneSample[] => {
  const samples: ToneSample[] = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const weight = pairs[i + 1] ?? 0;
    if (weight > 0)
      samples.push({ luminance: Math.exp(pairs[i] ?? 0), weight });
  }
  return samples;
};

// Blends what both curves show at the same luminance. Blending the tables entry by entry mixes
// different luminances once the ranges differ, which flashed the frame as the moon came into view.
export const easeToneCurve = (
  from: ToneCurve | null,
  to: ToneCurve,
  blend: number,
): ToneCurve => {
  if (from === null) return to;
  const step = (to.lnMax - to.lnMin) / HISTOGRAM_BINS;
  return {
    ...to,
    table: to.table.map((value, edge) => {
      const before = Math.log(
        displayLuminanceOf(from, Math.exp(to.lnMin + edge * step)),
      );
      return before + (value - before) * blend;
    }),
  };
};

/** `toneRange` then `toneTable` of the uniforms; left untouched without a curve. */
export const writeToneCurve = (
  view: DataView,
  offset: number,
  curve: ToneCurve | null,
): void => {
  if (curve === null) return;
  const floats = new Float32Array(
    view.buffer,
    view.byteOffset + offset,
    4 + HISTOGRAM_BINS + 1,
  );
  floats.set([curve.lnMin, curve.lnMax, 1, 0]);
  floats.set(curve.table, 4);
};

/** Builds the tone curve on the CPU from the meter's samples, a few frames behind. */
export const createToneCurveReadback = (device: GPUDevice) => {
  const staging = device.createBuffer({
    label: "tone-samples-readback",
    size: SAMPLE_BYTES,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  let state: "idle" | "copied" | "mapping" = "idle";
  let target: ToneCurve | null = null;
  let shown: ToneCurve | null = null;
  let generation = 0;

  return {
    reset() {
      target = null;
      shown = null;
      generation += 1;
    },
    /** The curve to draw this frame, eased towards the latest one. */
    next(blend: number): ToneCurve | null {
      if (target !== null) shown = easeToneCurve(shown, target, blend);
      return shown;
    },
    record(encoder: GPUCommandEncoder, source: GPUBuffer) {
      if (state !== "idle") return;
      encoder.copyBufferToBuffer(
        source,
        TONE_SAMPLE_SLOT * Float32Array.BYTES_PER_ELEMENT,
        staging,
        0,
        SAMPLE_BYTES,
      );
      state = "copied";
    },
    flush() {
      if (state !== "copied") return;
      state = "mapping";
      const issuedIn = generation;
      staging
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          const pairs = new Float32Array(staging.getMappedRange().slice(0));
          staging.unmap();
          if (issuedIn === generation)
            target = toneCurveOf(samplesOf(pairs)) ?? target;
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
