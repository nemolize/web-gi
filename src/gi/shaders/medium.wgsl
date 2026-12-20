// The air, aerosol and fog of a daylight scene as the medium-capable methods see
// them (docs/medium.md, docs/adr/0021): coefficients, transmittance and phase
// functions. The tracking and the path integrator are in `medium-path.wgsl`.

/** The medium is on for this frame's method and scene. */
fn mediumOn() -> bool {
  return uni.mediumScale.z > 0.5;
}

const MEDIUM_AIR_SCATTERING_R: f32 = 5.802e-6;
const MEDIUM_AIR_SCATTERING_G: f32 = 13.558e-6;
const MEDIUM_AIR_SCATTERING_B: f32 = 33.1e-6;
const MEDIUM_AIR_SCALE_HEIGHT: f32 = 8000.0;
const MEDIUM_AEROSOL_SCATTERING: f32 = 3.996e-6;
const MEDIUM_AEROSOL_ABSORPTION: f32 = 4.44e-7;
const MEDIUM_AEROSOL_SCALE_HEIGHT: f32 = 1200.0;
const MEDIUM_AEROSOL_G: f32 = 0.8;
const MEDIUM_FOG_G: f32 = 0.85;

struct MediumPoint {
  air: vec3f,
  aerosol: vec3f,
  fog: vec3f,
  absorption: vec3f,
}

fn mean3(v: vec3f) -> f32 {
  return (v.x + v.y + v.z) / 3.0;
}

fn mediumHeight(p: vec3f) -> f32 {
  return (p.y - uni.mediumScale.y) * uni.mediumScale.x;
}

/** Density is held at its reference value below the reference height, as in `medium.ts`. */
fn mediumPointAtHeight(heightMetres: f32, atmosphere: bool) -> MediumPoint {
  let h = max(heightMetres, 0.0);
  var m: MediumPoint;
  let air = vec3f(MEDIUM_AIR_SCATTERING_R, MEDIUM_AIR_SCATTERING_G, MEDIUM_AIR_SCATTERING_B)
    * exp(-h / MEDIUM_AIR_SCALE_HEIGHT);
  let aerosolDensity = exp(-h / MEDIUM_AEROSOL_SCALE_HEIGHT);
  m.air = select(vec3f(0.0), air, atmosphere);
  m.aerosol = select(vec3f(0.0), vec3f(MEDIUM_AEROSOL_SCATTERING * aerosolDensity), atmosphere);
  m.absorption = select(vec3f(0.0), vec3f(MEDIUM_AEROSOL_ABSORPTION * aerosolDensity), atmosphere);
  m.fog = vec3f(uni.mediumFog.x * exp(-h / max(uni.mediumFog.y, 1e-3)));
  return m;
}

fn mediumScattering(m: MediumPoint) -> vec3f {
  return m.air + m.aerosol + m.fog;
}

// ---------------------------------------------------------------- transmittance

/** `1 - exp(-x)` for x >= 0, without cancelling when x is small. */
fn oneMinusExpNegative(x: f32) -> f32 {
  if (x < 1e-3) {
    return x * (1.0 - 0.5 * x * (1.0 - x / 3.0));
  }
  return 1.0 - exp(-x);
}

/** `densityIntegral` of `medium.ts`: the density along a segment, in metres of reference-density air. */
fn densityIntegral(scaleHeight: f32, startHeight: f32, rise: f32, lengthMetres: f32) -> f32 {
  if (rise == 0.0) {
    return lengthMetres * exp(-max(startHeight, 0.0) / scaleHeight);
  }
  let climb = abs(rise);
  let endHeight = startHeight + rise;
  let lowest = min(startHeight, endHeight);
  let highest = max(startHeight, endHeight);
  var belowSpan = 0.0;
  if (highest <= 0.0) {
    belowSpan = climb;
  } else if (lowest < 0.0) {
    belowSpan = -lowest;
  }
  let aboveFrom = max(lowest, 0.0);
  var aboveSpan = 0.0;
  if (highest > 0.0) {
    aboveSpan = select(highest, climb, lowest >= 0.0);
  }
  let above = scaleHeight * exp(-aboveFrom / scaleHeight) * oneMinusExpNegative(aboveSpan / scaleHeight);
  return (belowSpan + above) * lengthMetres / climb;
}

/** Transmittance of every component along a finite segment; `dir` is a unit vector, `length` in scene units. */
fn mediumTransmittance(start: vec3f, dir: vec3f, length: f32) -> vec3f {
  let lengthMetres = length * uni.mediumScale.x;
  let startHeight = mediumHeight(start);
  let rise = dir.y * lengthMetres;
  var depth = vec3f(MEDIUM_AIR_SCATTERING_R, MEDIUM_AIR_SCATTERING_G, MEDIUM_AIR_SCATTERING_B)
    * densityIntegral(MEDIUM_AIR_SCALE_HEIGHT, startHeight, rise, lengthMetres);
  depth += vec3f(MEDIUM_AEROSOL_SCATTERING + MEDIUM_AEROSOL_ABSORPTION)
    * densityIntegral(MEDIUM_AEROSOL_SCALE_HEIGHT, startHeight, rise, lengthMetres);
  if (uni.mediumFog.x > 0.0) {
    depth += vec3f(uni.mediumFog.x)
      * densityIntegral(uni.mediumFog.y, startHeight, rise, lengthMetres);
  }
  return exp(-depth);
}

/** Fog between a point and the top of the layer along the sun's direction; its air and aerosol are in `sunIrradiance`. */
fn sunFogTransmittance(p: vec3f) -> f32 {
  if (uni.mediumFog.x <= 0.0) {
    return 1.0;
  }
  let rise = uni.sunDirection.y;
  if (rise <= 0.0) {
    return 0.0;
  }
  let h = mediumHeight(p);
  let scaleHeight = uni.mediumFog.y;
  var depth = scaleHeight * exp(-max(h, 0.0) / scaleHeight);
  if (h < 0.0) {
    depth += -h;
  }
  return exp(-uni.mediumFog.x * depth / rise);
}

/** Transmittance of the fog alone along a finite segment; `dir` is a unit vector, `length` in scene units. */
fn fogTransmittance(start: vec3f, dir: vec3f, length: f32) -> f32 {
  if (uni.mediumFog.x <= 0.0) {
    return 1.0;
  }
  let lengthMetres = length * uni.mediumScale.x;
  return exp(-uni.mediumFog.x
    * densityIntegral(uni.mediumFog.y, mediumHeight(start), dir.y * lengthMetres, lengthMetres));
}

/** What fog lets through of the sky along a ray that escapes: the sky already holds the air and aerosol. */
fn fogEscapeTransmittance(start: vec3f, dir: vec3f) -> f32 {
  return fogTransmittance(start, dir, fogEscapeLength(start, dir));
}

/** The factor a segment from `origin` along unit `dir` of squared length `dist2` multiplies the light it carries by. */
fn mediumSegmentTransmittance(origin: vec3f, dir: vec3f, dist2: f32) -> vec3f {
  if (!mediumOn()) {
    return vec3f(1.0);
  }
  return mediumTransmittance(origin, dir, sqrt(dist2));
}

// ---------------------------------------------------------------- phase functions

fn rayleighPhase(cosine: f32) -> f32 {
  return (3.0 / (16.0 * PI)) * (1.0 + cosine * cosine);
}

fn henyeyGreensteinPhase(cosine: f32, g: f32) -> f32 {
  let denominator = 1.0 + g * g - 2.0 * g * cosine;
  return (1.0 - g * g) / (4.0 * PI * denominator * sqrt(denominator));
}

fn mediumPhaseWeighted(m: MediumPoint, cosine: f32) -> vec3f {
  return m.air * rayleighPhase(cosine)
    + m.aerosol * henyeyGreensteinPhase(cosine, MEDIUM_AEROSOL_G)
    + m.fog * henyeyGreensteinPhase(cosine, MEDIUM_FOG_G);
}

fn mediumPhaseSampled(m: MediumPoint, cosine: f32) -> f32 {
  return mean3(m.air) * rayleighPhase(cosine)
    + mean3(m.aerosol) * henyeyGreensteinPhase(cosine, MEDIUM_AEROSOL_G)
    + mean3(m.fog) * henyeyGreensteinPhase(cosine, MEDIUM_FOG_G);
}

/** The density, per steradian, that `sampleMediumDirection` draws a direction with. */
fn mediumPhasePdf(m: MediumPoint, cosine: f32) -> f32 {
  return mediumPhaseSampled(m, cosine) / mean3(mediumScattering(m));
}

fn sampleRayleighCosine(u: f32) -> f32 {
  let z = 2.0 * (2.0 * u - 1.0);
  let root = sqrt(z * z + 1.0);
  let a = z + root;
  let b = z - root;
  return pow(a, 1.0 / 3.0) - pow(-b, 1.0 / 3.0);
}

fn sampleHenyeyGreensteinCosine(u: f32, g: f32) -> f32 {
  if (abs(g) < 1e-3) {
    return 1.0 - 2.0 * u;
  }
  let ratio = (1.0 - g * g) / (1.0 - g + 2.0 * g * u);
  return clamp((1.0 + g * g - ratio * ratio) / (2.0 * g), -1.0, 1.0);
}

fn sampleMediumDirection(m: MediumPoint, incoming: vec3f) -> vec3f {
  let air = mean3(m.air);
  let aerosol = mean3(m.aerosol);
  let pick = rand() * (air + aerosol + mean3(m.fog));
  let u = rand();
  var cosine = sampleHenyeyGreensteinCosine(u, MEDIUM_FOG_G);
  if (pick < air) {
    cosine = sampleRayleighCosine(u);
  } else if (pick < air + aerosol) {
    cosine = sampleHenyeyGreensteinCosine(u, MEDIUM_AEROSOL_G);
  }
  let sine = sqrt(max(0.0, 1.0 - cosine * cosine));
  let phi = 2.0 * PI * rand();
  return normalize(onbFromNormal(incoming) * vec3f(sine * cos(phi), sine * sin(phi), cosine));
}
