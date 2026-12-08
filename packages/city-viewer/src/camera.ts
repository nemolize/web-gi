import { cameraBasis, type OrbitCamera } from "@web-gi/camera";

export const viewProjection = (
  camera: OrbitCamera,
  aspect: number,
): Float32Array => {
  const { pos, forward, right, up, tanHalfFov } = cameraBasis(camera, aspect);
  const near = 0.1;
  const far = 200;
  const f = 1 / tanHalfFov;
  const depth = (far + near) / (near - far);
  const dotEye = (v: { x: number; y: number; z: number }): number =>
    v.x * pos.x + v.y * pos.y + v.z * pos.z;
  const m = new Float32Array(16);
  m.set([
    (f / aspect) * right.x,
    f * up.x,
    depth * -forward.x,
    forward.x,
    (f / aspect) * right.y,
    f * up.y,
    depth * -forward.y,
    forward.y,
    (f / aspect) * right.z,
    f * up.z,
    depth * -forward.z,
    forward.z,
    -(f / aspect) * dotEye(right),
    -f * dotEye(up),
    depth * dotEye(forward) + (2 * far * near) / (near - far),
    -dotEye(forward),
  ]);
  return m;
};
