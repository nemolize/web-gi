// ReSTIR GI, stage 1: trace one indirect bounce to create a sample point,
// evaluate the radiance it carries, then reuse the reprojected history.

@group(1) @binding(0) var texDepth: texture_2d<f32>;
@group(1) @binding(1) var texNormal: texture_2d<f32>;
@group(1) @binding(2) var texAlbedo: texture_2d<f32>;
@group(1) @binding(3) var texPrevDepth: texture_2d<f32>;
@group(1) @binding(4) var texPrevNormal: texture_2d<f32>;
@group(1) @binding(5) var<storage, read> prevReservoirs: array<GiReservoir>;
@group(1) @binding(6) var<storage, read_write> outReservoirs: array<GiReservoir>;

const PLANE_TOLERANCE: f32 = 0.02;
const NORMAL_TOLERANCE: f32 = 0.9;
const TEMPORAL_M_CAP: f32 = 30.0;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let pixel = gid.xy;
  if (any(pixel >= lightingResolution())) {
    return;
  }
  let index = reservoirIndex(pixel);

  let depth = textureLoad(texDepth, pixel, 0).x;
  let enabled = (uni.flags & FLAG_GI_ENABLED) != 0u;
  if (!surfaceHit(depth) || !enabled) {
    outReservoirs[index] = giReservoirEmpty();
    return;
  }

  let x = surfacePosition(uni.cam, pixel, depth);
  let packedNormal = textureLoad(texNormal, pixel, 0);
  if (abs(packedNormal.w) > 0.5) {
    outReservoirs[index] = giReservoirEmpty();
    return;
  }
  let n = packedNormal.xyz;
  let albedo = textureLoad(texAlbedo, pixel, 0).xyz;
  rngInit(pixel, uni.frame, 4u);

  var reservoir = giReservoirEmpty();

  let dir = cosineSampleHemisphere(n, rand(), rand());
  let cosTheta = dot(n, dir);
  let hit = traceScene(giVisiblePoint(x, n), dir);
  if (hit.hit && hit.materialIndex == 0u && cosTheta > 0.0) {
    // Emissive hits contribute nothing: direct light is ReSTIR DI's job, so
    // counting it again here would double the first bounce.
    let radiance = pathRadiance(
      hit.pos,
      hit.normal,
      hit.albedo,
      hit.materialIndex,
      hit.frontFace,
      dir,
      uni.maxBounces,
    );
    let candidate = giReservoirSample(hit.pos, hit.normal, radiance);
    let targetPdf = giTargetPdf(x, n, albedo, candidate);
    let sourcePdf = cosTheta * INV_PI;
    giReservoirUpdate(
      &reservoir,
      hit.pos,
      hit.normal,
      radiance,
      safeDiv(targetPdf, sourcePdf),
      targetPdf,
      1.0,
      rand(),
    );
  } else {
    giSetM(&reservoir, 1.0);
  }

  let temporal = (uni.flags & FLAG_GI_TEMPORAL) != 0u;
  if (temporal && uni.accumFrames > 0u) {
    let uv = projectToUv(uni.prevCam, x);
    if (uv.z > 0.5) {
      let prevPixel = lightingPixelAt(uv.xy, uni.previousResolution);
      let prevDepth = textureLoad(texPrevDepth, prevPixel, 0).x;
      let prevNormal = textureLoad(texPrevNormal, prevPixel, 0).xyz;
      let prevPosition = surfacePositionAt(uni.prevCam, representativePixel(prevPixel), prevDepth, uni.previousResolution);
      let samePlane = abs(dot(prevPosition - x, n)) < PLANE_TOLERANCE;
      if (surfaceHit(prevDepth) && samePlane && dot(prevNormal, n) > NORMAL_TOLERANCE) {
        let prev = giReservoirCapM(
          prevReservoirs[reservoirIndex(prevPixel)],
          TEMPORAL_M_CAP * historyConfidenceScale(),
        );
        let targetPdf = giTargetPdf(x, n, albedo, prev);
        var jacobian = 0.0;
        if (targetPdf > 0.0) {
          jacobian = reconnectionJacobian(
            giVisiblePoint(prevPosition, prevNormal),
            giVisiblePoint(x, n),
            prev.samplePos.xyz,
            prev.sampleNormal.xyz,
          );
        }
        // Same admission as a spatial neighbour: no contribution still counts M.
        if (giM(prev) > 0.0 && (targetPdf <= 0.0 || jacobian > 0.0)) {
          giReservoirUpdate(
            &reservoir,
            prev.samplePos.xyz,
            prev.sampleNormal.xyz,
            prev.radiance.xyz,
            targetPdf * giReservoirWeight(prev) * jacobian * giM(prev),
            targetPdf,
            giM(prev),
            rand(),
          );
        }
      }
    }
  }

  outReservoirs[index] = reservoir;
}
