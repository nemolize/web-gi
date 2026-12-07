// FXAA 3.11 (Timothy Lottes), quality path with the 12-step search of preset 12,
// on gamma-encoded colour. Luma is computed per fetch, so the source needs no alpha.

@group(0) @binding(3) var colorTex: texture_2d<f32>;

const EDGE_THRESHOLD: f32 = 0.125;
const EDGE_THRESHOLD_MIN: f32 = 0.0312;
const SUBPIX: f32 = 0.75;
const SEARCH_STEPS: i32 = 7;

fn fetch(uv: vec2f) -> vec3f {
  return textureSampleLevel(colorTex, linearSampler, physicalUv(uv), 0.0).rgb;
}

fn luma(c: vec3f) -> f32 {
  return dot(c, vec3f(0.299, 0.587, 0.114));
}

fn stepLength(i: i32) -> f32 {
  var steps = array<f32, 7>(1.5, 2.0, 2.0, 2.0, 2.0, 4.0, 8.0);
  return steps[i];
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(aa.extent);
  let posM = pos.xy * texel;
  let rgbM = fetch(posM);
  let lumaM = luma(rgbM);
  let lumaS = luma(fetch(posM + vec2f(0.0, texel.y)));
  let lumaN = luma(fetch(posM + vec2f(0.0, -texel.y)));
  let lumaE = luma(fetch(posM + vec2f(texel.x, 0.0)));
  let lumaW = luma(fetch(posM + vec2f(-texel.x, 0.0)));

  let rangeMax = max(max(lumaS, lumaN), max(max(lumaE, lumaW), lumaM));
  let rangeMin = min(min(lumaS, lumaN), min(min(lumaE, lumaW), lumaM));
  let range = rangeMax - rangeMin;
  if (range < max(EDGE_THRESHOLD_MIN, rangeMax * EDGE_THRESHOLD)) {
    return vec4f(rgbM, 1.0);
  }

  let lumaNW = luma(fetch(posM + vec2f(-texel.x, -texel.y)));
  let lumaSE = luma(fetch(posM + vec2f(texel.x, texel.y)));
  let lumaNE = luma(fetch(posM + vec2f(texel.x, -texel.y)));
  let lumaSW = luma(fetch(posM + vec2f(-texel.x, texel.y)));

  let lumaNS = lumaN + lumaS;
  let lumaWE = lumaW + lumaE;
  let subpixRcpRange = 1.0 / range;
  let subpixNSWE = lumaNS + lumaWE;
  let edgeHorz1 = -2.0 * lumaM + lumaNS;
  let edgeVert1 = -2.0 * lumaM + lumaWE;

  let lumaNESE = lumaNE + lumaSE;
  let lumaNWNE = lumaNW + lumaNE;
  let edgeHorz2 = -2.0 * lumaE + lumaNESE;
  let edgeVert2 = -2.0 * lumaN + lumaNWNE;

  let lumaNWSW = lumaNW + lumaSW;
  let lumaSWSE = lumaSW + lumaSE;
  let edgeHorz4 = abs(edgeHorz1) * 2.0 + abs(edgeHorz2);
  let edgeVert4 = abs(edgeVert1) * 2.0 + abs(edgeVert2);
  let edgeHorz3 = -2.0 * lumaW + lumaNWSW;
  let edgeVert3 = -2.0 * lumaS + lumaSWSE;
  let edgeHorz = abs(edgeHorz3) + edgeHorz4;
  let edgeVert = abs(edgeVert3) + edgeVert4;

  let subpixNWSWNESE = lumaNWSW + lumaNESE;
  let horzSpan = edgeHorz >= edgeVert;
  let subpixA = subpixNSWE * 2.0 + subpixNWSWNESE;

  // Along a horizontal span the neighbours that matter are N and S, else W and E.
  let lumaNeg = select(lumaW, lumaN, horzSpan);
  let lumaPos = select(lumaE, lumaS, horzSpan);
  var lengthSign = select(texel.x, texel.y, horzSpan);
  let subpixB = subpixA * (1.0 / 12.0) - lumaM;

  let gradientN = lumaNeg - lumaM;
  let gradientS = lumaPos - lumaM;
  var lumaNN = lumaNeg + lumaM;
  let lumaSS = lumaPos + lumaM;
  let pairN = abs(gradientN) >= abs(gradientS);
  let gradient = max(abs(gradientN), abs(gradientS));
  if (pairN) {
    lengthSign = -lengthSign;
  }
  let subpixC = clamp(abs(subpixB) * subpixRcpRange, 0.0, 1.0);

  var posB = posM;
  let offNP = select(vec2f(0.0, texel.y), vec2f(texel.x, 0.0), horzSpan);
  if (horzSpan) {
    posB.y += lengthSign * 0.5;
  } else {
    posB.x += lengthSign * 0.5;
  }

  var posN = posB - offNP;
  var posP = posB + offNP;
  let subpixD = -2.0 * subpixC + 3.0;
  var lumaEndN = luma(fetch(posN));
  let subpixE = subpixC * subpixC;
  var lumaEndP = luma(fetch(posP));
  if (!pairN) {
    lumaNN = lumaSS;
  }
  let gradientScaled = gradient * 0.25;
  let lumaMM = lumaM - lumaNN * 0.5;
  let subpixF = subpixD * subpixE;
  let lumaMLTZero = lumaMM < 0.0;

  lumaEndN -= lumaNN * 0.5;
  lumaEndP -= lumaNN * 0.5;
  var doneN = abs(lumaEndN) >= gradientScaled;
  var doneP = abs(lumaEndP) >= gradientScaled;
  if (!doneN) {
    posN -= offNP * stepLength(0);
  }
  if (!doneP) {
    posP += offNP * stepLength(0);
  }

  for (var i = 0; i < SEARCH_STEPS && !(doneN && doneP); i++) {
    if (!doneN) {
      lumaEndN = luma(fetch(posN)) - lumaNN * 0.5;
      doneN = abs(lumaEndN) >= gradientScaled;
    }
    if (!doneP) {
      lumaEndP = luma(fetch(posP)) - lumaNN * 0.5;
      doneP = abs(lumaEndP) >= gradientScaled;
    }
    if (doneN && doneP) {
      break;
    }
    let advance = stepLength(min(i + 1, SEARCH_STEPS - 1));
    if (!doneN) {
      posN -= offNP * advance;
    }
    if (!doneP) {
      posP += offNP * advance;
    }
  }

  let dstN = select(posM.y - posN.y, posM.x - posN.x, horzSpan);
  let dstP = select(posP.y - posM.y, posP.x - posM.x, horzSpan);
  let directionN = dstN < dstP;
  let dst = min(dstN, dstP);
  let spanLength = dstN + dstP;
  let pixelOffset = dst * (-1.0 / spanLength) + 0.5;
  let goodSpanN = (lumaEndN < 0.0) != lumaMLTZero;
  let goodSpanP = (lumaEndP < 0.0) != lumaMLTZero;
  let goodSpan = select(goodSpanP, goodSpanN, directionN);
  let pixelOffsetGood = select(0.0, pixelOffset, goodSpan);
  let pixelOffsetSubpix = max(pixelOffsetGood, subpixF * subpixF * SUBPIX);

  var posOut = posM;
  if (horzSpan) {
    posOut.y += pixelOffsetSubpix * lengthSign;
  } else {
    posOut.x += pixelOffsetSubpix * lengthSign;
  }
  return vec4f(fetch(posOut), 1.0);
}
