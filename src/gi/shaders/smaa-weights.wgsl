// SMAA 1x, pass 2: blending weight calculation (preset "high"). Edge fetches use the linear sampler on
// purpose: SMAA reads two neighbouring edges with one bilinear tap.
// Port of SMAA.hlsl, Copyright (C) 2013 Jorge Jimenez, Jose I. Echevarria, Belen Masia,
// Fernando Navarro, Diego Gutierrez; MIT license, github.com/iryoku/smaa.

@group(0) @binding(3) var edgesTex: texture_2d<f32>;
@group(0) @binding(4) var areaTex: texture_2d<f32>;
@group(0) @binding(5) var searchTex: texture_2d<f32>;

const BASE_SEARCH_STEPS: f32 = 16.0;
const BASE_SEARCH_STEPS_DIAG: f32 = 8.0;
// SMAA's Ultra preset value; it keeps diagonal distances inside AREATEX_MAX_DISTANCE_DIAG.
const MAX_SEARCH_STEPS_DIAG_CAP: f32 = 16.0;
const CORNER_ROUNDING_NORM: f32 = 0.25;
const AREATEX_MAX_DISTANCE: f32 = 16.0;
const AREATEX_MAX_DISTANCE_DIAG: f32 = 20.0;
const AREATEX_PIXEL_SIZE: vec2f = vec2f(1.0 / 160.0, 1.0 / 560.0);
const AREATEX_SUBTEX_SIZE: f32 = 1.0 / 7.0;
const SEARCHTEX_SIZE: vec2f = vec2f(66.0, 33.0);
const SEARCHTEX_PACKED_SIZE: vec2f = vec2f(64.0, 16.0);

var<private> metrics: vec2f;

fn maxSearchSteps() -> f32 {
  return BASE_SEARCH_STEPS * f32(aa.searchScale);
}

fn maxSearchStepsDiag() -> f32 {
  return min(BASE_SEARCH_STEPS_DIAG * f32(aa.searchScale), MAX_SEARCH_STEPS_DIAG_CAP);
}

fn edgesAt(uv: vec2f) -> vec2f {
  return textureSampleLevel(edgesTex, linearSampler, physicalUv(uv), 0.0).rg;
}

fn edgesOffset(uv: vec2f, offset: vec2i) -> vec2f {
  return edgesAt(uv + vec2f(offset) * metrics);
}

// ------------------------------------------------------------ diagonals

fn decodeDiag2(e: vec2f) -> vec2f {
  return round(vec2f(e.r * abs(5.0 * e.r - 5.0 * 0.75), e.g));
}

fn decodeDiag4(e: vec4f) -> vec4f {
  return round(vec4f(e.r * abs(5.0 * e.r - 5.0 * 0.75), e.g, e.b * abs(5.0 * e.b - 5.0 * 0.75), e.a));
}

/** `.xy` = (steps, last tap > 0.9), `.zw` = the last edges fetched. */
fn searchDiag1(uv: vec2f, dir: vec2f) -> vec4f {
  var coord = vec4f(uv, -1.0, 1.0);
  var e = vec2f(0.0);
  while (coord.z < maxSearchStepsDiag() - 1.0 && coord.w > 0.9) {
    coord = vec4f(coord.xyz + vec3f(metrics, 1.0) * vec3f(dir, 1.0), coord.w);
    e = edgesAt(coord.xy);
    coord.w = dot(e, vec2f(0.5));
  }
  return vec4f(coord.zw, e);
}

fn searchDiag2(uv: vec2f, dir: vec2f) -> vec4f {
  var coord = vec4f(uv, -1.0, 1.0);
  coord.x += 0.25 * metrics.x;
  var e = vec2f(0.0);
  while (coord.z < maxSearchStepsDiag() - 1.0 && coord.w > 0.9) {
    coord = vec4f(coord.xyz + vec3f(metrics, 1.0) * vec3f(dir, 1.0), coord.w);
    e = decodeDiag2(edgesAt(coord.xy));
    coord.w = dot(e, vec2f(0.5));
  }
  return vec4f(coord.zw, e);
}

fn areaDiag(dist: vec2f, e: vec2f, offset: f32) -> vec2f {
  var uv = vec2f(AREATEX_MAX_DISTANCE_DIAG) * e + dist;
  uv = AREATEX_PIXEL_SIZE * uv + 0.5 * AREATEX_PIXEL_SIZE;
  uv.x += 0.5;
  uv.y += AREATEX_SUBTEX_SIZE * offset;
  return textureSampleLevel(areaTex, linearSampler, uv, 0.0).rg;
}

fn diagWeights(uv: vec2f, e: vec2f) -> vec2f {
  var weights = vec2f(0.0);
  var d = vec4f(0.0);

  if (e.r > 0.0) {
    let found = searchDiag1(uv, vec2f(-1.0, 1.0));
    d.x = found.x + select(0.0, 1.0, found.w > 0.9);
    d.z = found.y;
  }
  let backward = searchDiag1(uv, vec2f(1.0, -1.0));
  d.y = backward.x;
  d.w = backward.y;

  if (d.x + d.y > 2.0) {
    let coords = uv.xyxy + vec4f(-d.x + 0.25, d.x, d.y, -d.y - 0.25) * metrics.xyxy;
    let c0 = edgesOffset(coords.xy, vec2i(-1, 0));
    let c1 = edgesOffset(coords.zw, vec2i(1, 0));
    let dec = decodeDiag4(vec4f(c0, c1));
    // The reference writes the decoded taps back as c.yxwz.
    let c = vec4f(dec.y, dec.x, dec.w, dec.z);
    var cc = vec2f(2.0) * c.xz + c.yw;
    if (d.z >= 0.9) { cc.x = 0.0; }
    if (d.w >= 0.9) { cc.y = 0.0; }
    weights += areaDiag(d.xy, cc, 0.0);
  }

  let forward = searchDiag2(uv, vec2f(-1.0, -1.0));
  d.x = forward.x;
  d.z = forward.y;
  if (edgesOffset(uv, vec2i(1, 0)).r > 0.0) {
    let found = searchDiag2(uv, vec2f(1.0, 1.0));
    d.y = found.x + select(0.0, 1.0, found.w > 0.9);
    d.w = found.y;
  } else {
    d.y = 0.0;
    d.w = 0.0;
  }

  if (d.x + d.y > 2.0) {
    let coords = uv.xyxy + vec4f(-d.x, -d.x, d.y, d.y) * metrics.xyxy;
    let right = edgesOffset(coords.zw, vec2i(1, 0));
    let c = vec4f(
      edgesOffset(coords.xy, vec2i(-1, 0)).g,
      edgesOffset(coords.xy, vec2i(0, -1)).r,
      right.g,
      right.r,
    );
    var cc = vec2f(2.0) * c.xz + c.yw;
    if (d.z >= 0.9) { cc.x = 0.0; }
    if (d.w >= 0.9) { cc.y = 0.0; }
    weights += areaDiag(d.xy, cc, 0.0).gr;
  }
  return weights;
}

// ------------------------------------------------------------ orthogonal searches

fn searchLength(e: vec2f, offset: f32) -> f32 {
  var scale = SEARCHTEX_SIZE * vec2f(0.5, -1.0);
  var bias = SEARCHTEX_SIZE * vec2f(offset, 1.0);
  scale += vec2f(-1.0, 1.0);
  bias += vec2f(0.5, -0.5);
  scale *= 1.0 / SEARCHTEX_PACKED_SIZE;
  bias *= 1.0 / SEARCHTEX_PACKED_SIZE;
  return textureSampleLevel(searchTex, pointSampler, scale * e + bias, 0.0).r;
}

fn searchXLeft(start: vec2f, end: f32) -> f32 {
  var uv = start;
  var e = vec2f(0.0, 1.0);
  while (uv.x > end && e.g > 0.8281 && e.r == 0.0) {
    e = edgesAt(uv);
    uv = uv - vec2f(2.0, 0.0) * metrics;
  }
  let offset = -(255.0 / 127.0) * searchLength(e, 0.0) + 3.25;
  return metrics.x * offset + uv.x;
}

fn searchXRight(start: vec2f, end: f32) -> f32 {
  var uv = start;
  var e = vec2f(0.0, 1.0);
  while (uv.x < end && e.g > 0.8281 && e.r == 0.0) {
    e = edgesAt(uv);
    uv = uv + vec2f(2.0, 0.0) * metrics;
  }
  let offset = -(255.0 / 127.0) * searchLength(e, 0.5) + 3.25;
  return -metrics.x * offset + uv.x;
}

fn searchYUp(start: vec2f, end: f32) -> f32 {
  var uv = start;
  var e = vec2f(1.0, 0.0);
  while (uv.y > end && e.r > 0.8281 && e.g == 0.0) {
    e = edgesAt(uv);
    uv = uv - vec2f(0.0, 2.0) * metrics;
  }
  let offset = -(255.0 / 127.0) * searchLength(e.gr, 0.0) + 3.25;
  return metrics.y * offset + uv.y;
}

fn searchYDown(start: vec2f, end: f32) -> f32 {
  var uv = start;
  var e = vec2f(1.0, 0.0);
  while (uv.y < end && e.r > 0.8281 && e.g == 0.0) {
    e = edgesAt(uv);
    uv = uv + vec2f(0.0, 2.0) * metrics;
  }
  let offset = -(255.0 / 127.0) * searchLength(e.gr, 0.5) + 3.25;
  return -metrics.y * offset + uv.y;
}

fn area(dist: vec2f, e1: f32, e2: f32, offset: f32) -> vec2f {
  var uv = vec2f(AREATEX_MAX_DISTANCE) * round(4.0 * vec2f(e1, e2)) + dist;
  uv = AREATEX_PIXEL_SIZE * uv + 0.5 * AREATEX_PIXEL_SIZE;
  uv.y = AREATEX_SUBTEX_SIZE * offset + uv.y;
  return textureSampleLevel(areaTex, linearSampler, uv, 0.0).rg;
}

fn horizontalCorner(weights: vec2f, uv: vec4f, d: vec2f) -> vec2f {
  let leftRight = step(d, d.yx);
  var rounding = (1.0 - CORNER_ROUNDING_NORM) * leftRight;
  rounding /= leftRight.x + leftRight.y;
  var factor = vec2f(1.0);
  factor.x -= rounding.x * edgesOffset(uv.xy, vec2i(0, 1)).r;
  factor.x -= rounding.y * edgesOffset(uv.zw, vec2i(1, 1)).r;
  factor.y -= rounding.x * edgesOffset(uv.xy, vec2i(0, -2)).r;
  factor.y -= rounding.y * edgesOffset(uv.zw, vec2i(1, -2)).r;
  return weights * clamp(factor, vec2f(0.0), vec2f(1.0));
}

fn verticalCorner(weights: vec2f, uv: vec4f, d: vec2f) -> vec2f {
  let leftRight = step(d, d.yx);
  var rounding = (1.0 - CORNER_ROUNDING_NORM) * leftRight;
  rounding /= leftRight.x + leftRight.y;
  var factor = vec2f(1.0);
  factor.x -= rounding.x * edgesOffset(uv.xy, vec2i(1, 0)).g;
  factor.x -= rounding.y * edgesOffset(uv.zw, vec2i(1, 1)).g;
  factor.y -= rounding.x * edgesOffset(uv.xy, vec2i(-2, 0)).g;
  factor.y -= rounding.y * edgesOffset(uv.zw, vec2i(-2, 1)).g;
  return weights * clamp(factor, vec2f(0.0), vec2f(1.0));
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  metrics = 1.0 / vec2f(aa.extent);
  let uv = pos.xy * metrics;
  let pixcoord = pos.xy;
  let offset0 = uv.xyxy + metrics.xyxy * vec4f(-0.25, -0.125, 1.25, -0.125);
  let offset1 = uv.xyxy + metrics.xyxy * vec4f(-0.125, -0.25, -0.125, 1.25);
  let offset2 = vec4f(offset0.x, offset0.z, offset1.y, offset1.w)
    + metrics.xxyy * vec4f(-2.0, 2.0, -2.0, 2.0) * maxSearchSteps();

  var weights = vec4f(0.0);
  var e = edgesAt(uv);

  if (e.g > 0.0) {
    weights = vec4f(diagWeights(uv, e), weights.ba);
    if (weights.r == -weights.g) {
      var coords = vec3f(0.0);
      coords.x = searchXLeft(offset0.xy, offset2.x);
      coords.y = offset1.y;
      var d = vec2f(coords.x, 0.0);
      let e1 = edgesAt(coords.xy).r;
      coords.z = searchXRight(offset0.zw, offset2.y);
      d.y = coords.z;
      d = abs(round(d / metrics.x - vec2f(pixcoord.x)));
      let sqrtD = sqrt(d);
      let e2 = edgesOffset(coords.zy, vec2i(1, 0)).r;
      var w = area(sqrtD, e1, e2, 0.0);
      coords.y = uv.y;
      w = horizontalCorner(w, coords.xyzy, d);
      weights = vec4f(w, weights.ba);
    } else {
      e.r = 0.0;
    }
  }

  if (e.r > 0.0) {
    var coords = vec3f(0.0);
    coords.y = searchYUp(offset1.xy, offset2.z);
    coords.x = offset0.x;
    var d = vec2f(coords.y, 0.0);
    let e1 = edgesAt(coords.xy).g;
    coords.z = searchYDown(offset1.zw, offset2.w);
    d.y = coords.z;
    d = abs(round(d / metrics.y - vec2f(pixcoord.y)));
    let sqrtD = sqrt(d);
    let e2 = edgesOffset(coords.xz, vec2i(0, 1)).g;
    var w = area(sqrtD, e1, e2, 0.0);
    coords.x = uv.x;
    w = verticalCorner(w, coords.xyxz, d);
    weights = vec4f(weights.rg, w);
  }
  return weights;
}
