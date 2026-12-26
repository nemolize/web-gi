// Shared by the meter and the display shader. Luminances are in cd/m2;
// `tone.test.ts` pins the constants to `tone-map.ts`.

const SOLAR_ILLUMINANCE_LUX: f32 = 133334.0;
const SOLAR_IRRADIANCE_UNITS: f32 = 7.0;
const LUMINANCE_PER_UNIT: f32 = SOLAR_ILLUMINANCE_LUX / SOLAR_IRRADIANCE_UNITS;
const DISPLAY_WHITE: f32 = 125.0;
const DISPLAY_BLACK: f32 = 4.0;
const SCREEN_BLACK: f32 = 0.2;
const HISTOGRAM_BINS: u32 = 100u;
const WORLD_LUMINANCE_FLOOR: f32 = 1e-4;
/** The slot of the exposure state holding the highlight shoulder's white. */
const PEAK_SLOT: u32 = 3u;
