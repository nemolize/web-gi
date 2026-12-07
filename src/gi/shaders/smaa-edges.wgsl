// SMAA 1x, pass 1: luma edge detection (preset "high": threshold 0.1).
// Port of SMAA.hlsl, Copyright (C) 2013 Jorge Jimenez, Jose I. Echevarria, Belen Masia,
// Fernando Navarro, Diego Gutierrez; MIT license, github.com/iryoku/smaa.
// Output: x = edge on the left side of the pixel, y = edge on its top side.

@group(0) @binding(3) var colorTex: texture_2d<f32>;

const THRESHOLD: f32 = 0.1;
const LOCAL_CONTRAST_ADAPTATION_FACTOR: f32 = 2.0;

fn lumaAt(uv: vec2f) -> f32 {
  let rgb = textureSampleLevel(colorTex, pointSampler, physicalUv(uv), 0.0).rgb;
  return dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let m = 1.0 / vec2f(aa.extent);
  let uv = pos.xy * m;
  let L = lumaAt(uv);
  let Lleft = lumaAt(uv + vec2f(-m.x, 0.0));
  let Ltop = lumaAt(uv + vec2f(0.0, -m.y));

  var delta = vec4f(abs(L - vec2f(Lleft, Ltop)), 0.0, 0.0);
  var edges = step(vec2f(THRESHOLD), delta.xy);
  if (dot(edges, vec2f(1.0)) == 0.0) {
    return vec4f(0.0);
  }

  let Lright = lumaAt(uv + vec2f(m.x, 0.0));
  let Lbottom = lumaAt(uv + vec2f(0.0, m.y));
  delta = vec4f(delta.xy, abs(L - vec2f(Lright, Lbottom)));
  var maxDelta = max(delta.xy, delta.zw);

  let Lleftleft = lumaAt(uv + vec2f(-2.0 * m.x, 0.0));
  let Ltoptop = lumaAt(uv + vec2f(0.0, -2.0 * m.y));
  delta = vec4f(delta.xy, abs(vec2f(Lleft, Ltop) - vec2f(Lleftleft, Ltoptop)));
  maxDelta = max(maxDelta, delta.zw);
  let finalDelta = max(maxDelta.x, maxDelta.y);

  edges *= step(vec2f(finalDelta), LOCAL_CONTRAST_ADAPTATION_FACTOR * delta.xy);
  return vec4f(edges, 0.0, 0.0);
}
