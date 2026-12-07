// SMAA 1x, pass 3: neighbourhood blending.
// Port of SMAA.hlsl, Copyright (C) 2013 Jorge Jimenez, Jose I. Echevarria, Belen Masia,
// Fernando Navarro, Diego Gutierrez; MIT license, github.com/iryoku/smaa.

@group(0) @binding(3) var colorTex: texture_2d<f32>;
@group(0) @binding(4) var blendTex: texture_2d<f32>;

fn colorAt(uv: vec2f) -> vec4f {
  return textureSampleLevel(colorTex, linearSampler, physicalUv(uv), 0.0);
}

fn weightAt(uv: vec2f) -> vec4f {
  return textureSampleLevel(blendTex, pointSampler, physicalUv(uv), 0.0);
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let m = 1.0 / vec2f(aa.extent);
  let uv = pos.xy * m;
  let offset = uv.xyxy + m.xyxy * vec4f(1.0, 0.0, 0.0, 1.0);

  let here = weightAt(uv);
  let a = vec4f(weightAt(offset.xy).a, weightAt(offset.zw).g, here.z, here.x);
  if (dot(a, vec4f(1.0)) < 1e-5) {
    return vec4f(colorAt(uv).rgb, 1.0);
  }

  let h = max(a.x, a.z) > max(a.y, a.w);
  let blendingOffset = select(vec4f(0.0, a.y, 0.0, a.w), vec4f(a.x, 0.0, a.z, 0.0), h);
  var blendingWeight = select(a.yw, a.xz, h);
  blendingWeight /= dot(blendingWeight, vec2f(1.0));

  let blendingCoord = uv.xyxy + blendingOffset * vec4f(m.x, m.y, -m.x, -m.y);
  let color = blendingWeight.x * colorAt(blendingCoord.xy) + blendingWeight.y * colorAt(blendingCoord.zw);
  return vec4f(color.rgb, 1.0);
}
