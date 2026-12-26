// Applies the curve `tone-map.ts` builds (Ward Larson, Rushmeier and Piatko 1997,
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

const SHOULDER_SOFTNESS: f32 = 4.0;

// Mirrors `highlight-shoulder.ts`.
fn highlightShoulder(x: f32, white: f32, adapted: f32) -> f32 {
  if (white <= 1.0) {
    return min(x, 1.0);
  }
  let softness = SHOULDER_SOFTNESS * adapted;
  let top = softness * asinh(white / softness);
  var linear = 0.0;
  if (top < 1.0) {
    linear = (1.0 - top) / (white - top);
  }
  return min((1.0 - linear) * softness * asinh(x / softness) + linear * x, 1.0);
}

fn toneTableAt(edge: u32) -> f32 {
  return uni.toneTable[edge / 4u][edge % 4u];
}

fn tableLuminance(world: f32) -> f32 {
  let lnMin = uni.toneRange.x;
  let position = (log(max(world, WORLD_LUMINANCE_FLOOR)) - lnMin) / (uni.toneRange.y - lnMin) * f32(HISTOGRAM_BINS);
  let clamped = clamp(position, 0.0, f32(HISTOGRAM_BINS));
  let edge = min(u32(clamped), HISTOGRAM_BINS - 1u);
  let shown = exp(mix(toneTableAt(edge), toneTableAt(edge + 1u), clamped - f32(edge)));
  let below = world / exp(lnMin);
  if (below < 1.0) {
    return SCREEN_BLACK + (shown - SCREEN_BLACK) * below;
  }
  return shown;
}

fn displayLuminance(world: f32) -> f32 {
  let range = DISPLAY_WHITE - SCREEN_BLACK;
  // The white is the meter's, not eased with the curve: a source just come into view would clip.
  let perDisplay = uni.toneShoulder.x / range;
  let shoulder = highlightShoulder(world * perDisplay, exposureState[PEAK_SLOT] * perDisplay, uni.toneShoulder.y * perDisplay);
  return min(tableLuminance(world), SCREEN_BLACK + range * shoulder);
}

// The curve for a manual exposure, which fixes the camera instead of adapting a viewer. Its
// shoulder never reaches TONE_PEAK, so the sun keeps a gradient.
const TONE_KNEE_IN: f32 = 0.982353;
const TONE_KNEE_OUT: f32 = 0.8;
const TONE_KNEE_SLOPE: f32 = 0.2148;
const TONE_PEAK: f32 = 0.98;

fn acesFilmic(x: vec3f) -> vec3f {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

fn cameraCurve(v: vec3f) -> vec3f {
  let shoulder = TONE_PEAK - TONE_KNEE_OUT;
  let rise = log(max(v, vec3f(TONE_KNEE_IN)) / TONE_KNEE_IN) * (TONE_KNEE_SLOPE / shoulder);
  let above = vec3f(TONE_KNEE_OUT) + shoulder * (rise / (vec3f(1.0) + rise));
  return select(acesFilmic(v), above, v > vec3f(TONE_KNEE_IN));
}

// Without a metered curve (manual exposure) the camera curve shows the exposed radiance.
fn toneCurve(exposed: vec3f) -> vec3f {
  let v = max(exposed, vec3f(0.0));
  if (uni.toneRange.z < 0.5) {
    return cameraCurve(v);
  }
  let seen = v * (LUMINANCE_PER_UNIT / max(uni.exposure, 1e-6));
  let y = luminance(seen);
  if (!(y > 0.0)) {
    return vec3f(0.0);
  }
  let linear = max((displayLuminance(y) - SCREEN_BLACK) / (DISPLAY_WHITE - SCREEN_BLACK), 0.0);
  return intoGamut(seen * (linear / y));
}
