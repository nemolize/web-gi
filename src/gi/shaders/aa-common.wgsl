// Display anti-aliasing, shared header. The source texture is allocated at
// `capacity`; only its top-left `extent` rectangle holds this frame, and
// `physicalUv` maps image coordinates there, clamped to that rectangle.

struct AaUniform {
  extent: vec2u,
  capacity: vec2u,
  searchScale: u32,
}

@group(0) @binding(0) var<uniform> aa: AaUniform;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var pointSampler: sampler;

fn physicalUv(uv: vec2f) -> vec2f {
  let size = vec2f(aa.extent);
  return clamp(uv * size, vec2f(0.5), size - vec2f(0.5)) / vec2f(aa.capacity);
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  var corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(corners[index], 0.0, 1.0);
}
