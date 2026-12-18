struct ShapeHit {
  index: u32,
  t: f32,
}

const NO_SHAPE: u32 = 0xffffffffu;

fn traceSphereTree(ro: vec3f, rd: vec3f, invRd: vec3f, tMax: f32, anyHit: bool) -> ShapeHit {
  let base = uni.shapeCount + 1u;
  let root = glassShapeAt(base);
  let extent = max(abs(root.centerKind.xyz - ro), abs(root.extentRadius.xyz - ro));
  // The quadratic can round to a hit just outside the geometric sphere at grazing angles.
  let pad = vec3f(0.002 * max(extent.x, max(extent.y, extent.z)) + originOffset(ro));
  var best = ShapeHit(NO_SHAPE, tMax);
  var node = 0u;
  while (node < u32(root.centerKind.w)) {
    let record = glassShapeAt(base + node);
    if (!segmentHitsBounds(record.centerKind.xyz - pad, record.extentRadius.xyz + pad, ro, invRd, best.t)) {
      node = u32(record.centerKind.w);
      continue;
    }
    for (var i = 0u; i < u32(record.extentRadius.w); i = i + 1u) {
      let index = u32(record.tintIor[i]);
      let t = intersectSphere(index, ro, rd, tMax);
      if (t > 0.0 && (t < best.t || (t == best.t && index < best.index))) {
        if (anyHit) {
          return ShapeHit(index, t);
        }
        best = ShapeHit(index, t);
      }
    }
    node = node + 1u;
  }
  return best;
}

fn traceAnalyticShapes(ro: vec3f, rd: vec3f, invRd: vec3f, tMax: f32, anyHit: bool) -> ShapeHit {
  let end = u32(glassShapeAt(uni.shapeCount).centerKind.x);
  var best = ShapeHit(NO_SHAPE, tMax);
  for (var i = 0u; i < end; i = i + 1u) {
    let t = intersectGlassShape(i, ro, rd, best.t);
    if (t > 0.0) {
      if (anyHit) {
        return ShapeHit(i, t);
      }
      best = ShapeHit(i, t);
    }
  }
  let sphere = traceSphereTree(ro, rd, invRd, best.t, anyHit);
  if (sphere.index != NO_SHAPE) {
    return sphere;
  }
  return best;
}
