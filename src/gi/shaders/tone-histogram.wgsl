// The visibility-matching histogram adjustment of Ward Larson, Rushmeier and Piatko 1997,
// built by one invocation from the meter's samples. Mirrored by `tone-map.ts`.
// exposureState: 4 = lnMin, 5 = lnMax, 6 = 1 once built, from TONE_TABLE_SLOT the curve,
// from TONE_SAMPLE_SLOT one (ln luminance, solid-angle weight) pair per sample.

const HISTOGRAM_TOLERANCE: f32 = 0.025;
const TONE_RANGE_SLOT: u32 = 4u;
const TONE_TABLE_SLOT: u32 = 8u;
const TONE_SAMPLE_SLOT: u32 = 112u;
const TONE_SAMPLES: u32 = 4096u;

var<private> counts: array<f32, HISTOGRAM_BINS>;

fn log10of(x: f32) -> f32 {
  return log2(x) * 0.30102999566;
}

// Just noticeable difference: Ferwerda's fit, Larson et al. table 1.
fn thresholdAt(la: f32) -> f32 {
  let l = log10of(la);
  var e: f32;
  if (l < -3.94) {
    e = -2.86;
  } else if (l < -1.44) {
    e = pow(0.405 * l + 1.6, 2.18) - 2.86;
  } else if (l < -0.0184) {
    e = l - 0.395;
  } else if (l < 1.9) {
    e = pow(0.249 * l + 0.65, 2.7) - 0.72;
  } else {
    e = l - 1.255;
  }
  return pow(10.0, e);
}

fn countTotal() -> f32 {
  var total = 0.0;
  for (var i = 0u; i < HISTOGRAM_BINS; i++) {
    total += counts[i];
  }
  return total;
}

// Trims each bin to eq. 7c; false when the display range is ample.
fn trimCounts(lnMin: f32, binWidth: f32) -> bool {
  let lnRange = log(DISPLAY_WHITE / DISPLAY_BLACK);
  let tolerance = HISTOGRAM_TOLERANCE * countTotal();
  for (var iteration = 0u; iteration < 100u; iteration++) {
    let total = countTotal();
    if (total < tolerance) {
      return false;
    }
    var below = 0.0;
    var trimmings = 0.0;
    for (var bin = 0u; bin < HISTOGRAM_BINS; bin++) {
      let count = counts[bin];
      let world = exp(lnMin + (f32(bin) + 0.5) * binWidth);
      let display = DISPLAY_BLACK * exp(lnRange * (below + 0.5 * count) / total);
      let ceiling = thresholdAt(display) / thresholdAt(world) * total * binWidth * world / (lnRange * display);
      if (count > ceiling) {
        trimmings += count - ceiling;
        counts[bin] = ceiling;
      }
      below += count;
    }
    if (trimmings <= tolerance) {
      break;
    }
  }
  return true;
}

// `blend` eases the curve towards this frame's, as the exposure is eased.
fn buildToneCurve(blend: f32) {
  var low = 1e30;
  var high = -1e30;
  for (var i = 0u; i < TONE_SAMPLES; i++) {
    if (exposureState[TONE_SAMPLE_SLOT + 2u * i + 1u] > 0.0) {
      let sampled = exposureState[TONE_SAMPLE_SLOT + 2u * i];
      low = min(low, sampled);
      high = max(high, sampled);
    }
  }
  if (low > high) {
    return;
  }
  high = max(high, low + 1e-3);
  let binWidth = (high - low) / f32(HISTOGRAM_BINS);
  for (var i = 0u; i < HISTOGRAM_BINS; i++) {
    counts[i] = 0.0;
  }
  for (var i = 0u; i < TONE_SAMPLES; i++) {
    let weight = exposureState[TONE_SAMPLE_SLOT + 2u * i + 1u];
    if (weight > 0.0) {
      let bin = min(u32((exposureState[TONE_SAMPLE_SLOT + 2u * i] - low) / binWidth), HISTOGRAM_BINS - 1u);
      counts[bin] += weight;
    }
  }
  let lnBlack = log(DISPLAY_BLACK);
  let lnRange = log(DISPLAY_WHITE / DISPLAY_BLACK);
  var adjusted = false;
  if (high - low > lnRange) {
    adjusted = trimCounts(low, binWidth);
  }
  let total = countTotal();
  // The scene fits: a linear scale, centred in the display range. The axis spans the
  // whole display, so light the meter missed still reaches white.
  if (!adjusted) {
    let centre = 0.5 * (low + high);
    low = centre - 0.5 * lnRange;
    high = centre + 0.5 * lnRange;
  }
  let eased = select(1.0, blend, exposureState[TONE_RANGE_SLOT + 2u] > 0.5);
  var below = 0.0;
  for (var edge = 0u; edge <= HISTOGRAM_BINS; edge++) {
    var value = lnBlack + lnRange * f32(edge) / f32(HISTOGRAM_BINS);
    if (adjusted) {
      value = lnBlack + lnRange * below / total;
      if (edge < HISTOGRAM_BINS) {
        below += counts[edge];
      }
    }
    exposureState[TONE_TABLE_SLOT + edge] = mix(exposureState[TONE_TABLE_SLOT + edge], value, eased);
  }
  exposureState[TONE_RANGE_SLOT] = mix(exposureState[TONE_RANGE_SLOT], low, eased);
  exposureState[TONE_RANGE_SLOT + 1u] = mix(exposureState[TONE_RANGE_SLOT + 1u], high, eased);
  exposureState[TONE_RANGE_SLOT + 2u] = 1.0;
}
