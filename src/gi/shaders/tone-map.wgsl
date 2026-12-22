// Applies the curve `tone-histogram.wgsl` builds (Ward Larson, Rushmeier and Piatko 1997,
// ADR 0024). Mirrored by `tone-map.ts`.

fn intoGamut(rgb: vec3f) -> vec3f {
  let peak = max(max(rgb.x, rgb.y), rgb.z);
  if (peak <= 1.0) {
    return rgb;
  }
  let grey = luminance(rgb);
  if (grey >= 1.0) {
    return vec3f(1.0);
  }
  return vec3f(grey) + (rgb - vec3f(grey)) * ((1.0 - grey) / (peak - grey));
}

fn toneTableAt(edge: u32) -> f32 {
  return uni.toneTable[edge / 4u][edge % 4u];
}

fn displayLuminance(world: f32) -> f32 {
  let lnMin = uni.toneRange.x;
  let position = (log(max(world, WORLD_LUMINANCE_FLOOR)) - lnMin) / (uni.toneRange.y - lnMin) * f32(HISTOGRAM_BINS);
  let clamped = clamp(position, 0.0, f32(HISTOGRAM_BINS));
  let edge = min(u32(clamped), HISTOGRAM_BINS - 1u);
  return exp(mix(toneTableAt(edge), toneTableAt(edge + 1u), clamped - f32(edge)));
}

// Without a metered curve (manual exposure) the exposed radiance is shown linearly.
fn toneCurve(exposed: vec3f) -> vec3f {
  let v = max(exposed, vec3f(0.0));
  if (uni.toneRange.z < 0.5) {
    return intoGamut(v);
  }
  let seen = perceivedRgb(v * (LUMINANCE_PER_UNIT / max(uni.exposure, 1e-6)));
  let y = luminance(seen);
  if (!(y > 0.0)) {
    return vec3f(0.0);
  }
  let linear = max((displayLuminance(y) - DISPLAY_BLACK) / (DISPLAY_WHITE - DISPLAY_BLACK), 0.0);
  return intoGamut(seen * (linear / y));
}
