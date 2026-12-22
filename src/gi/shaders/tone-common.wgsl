// Shared by the histogram and the display shader. Luminances are in cd/m2;
// `tone.test.ts` pins the constants to `tone-map.ts`.

const SOLAR_ILLUMINANCE_LUX: f32 = 133334.0;
const SOLAR_IRRADIANCE_UNITS: f32 = 7.0;
const LUMINANCE_PER_UNIT: f32 = SOLAR_ILLUMINANCE_LUX / SOLAR_IRRADIANCE_UNITS;
const DISPLAY_WHITE: f32 = 125.0;
const DISPLAY_BLACK: f32 = 4.0;
const HISTOGRAM_BINS: u32 = 100u;
const WORLD_LUMINANCE_FLOOR: f32 = 1e-4;
const MESOPIC_LOW: f32 = 0.0056;
const MESOPIC_HIGH: f32 = 5.6;

// Larson et al. eq. 13, from linear sRGB.
fn scotopicLuminance(c: vec3f) -> f32 {
  let x = dot(c, vec3f(0.4124, 0.3576, 0.1805));
  if (!(x > 0.0)) {
    return 0.0;
  }
  let y = luminance(c);
  let z = dot(c, vec3f(0.0193, 0.1192, 0.9505));
  return max(y * (1.33 * (1.0 + (y + z) / x) - 1.68), 0.0);
}

// Colour fades to the rods' grey across the mesopic range.
fn perceivedRgb(rgb: vec3f) -> vec3f {
  let cones = clamp((luminance(rgb) - MESOPIC_LOW) / (MESOPIC_HIGH - MESOPIC_LOW), 0.0, 1.0);
  return vec3f(scotopicLuminance(rgb) * (1.0 - cones)) + rgb * cones;
}
