export type OrbitView = {
  yaw: number;
  pitch: number;
  radius: number;
};

const normalise = (v: readonly number[]): number[] => {
  const length = Math.hypot(...v);
  return v.map((c) => c / length);
};

export const viewProjection = (
  view: OrbitView,
  aspect: number,
): Float32Array => {
  const cosPitch = Math.cos(view.pitch);
  const eye = [
    Math.sin(view.yaw) * cosPitch * view.radius,
    Math.sin(view.pitch) * view.radius,
    Math.cos(view.yaw) * cosPitch * view.radius,
  ];
  const [fx = 0, fy = 0, fz = 0] = normalise(eye.map((c) => -c));
  const [sx = 0, sy = 0, sz = 0] = normalise([-fz, 0, fx]);
  const ux = sy * fz - sz * fy;
  const uy = sz * fx - sx * fz;
  const uz = sx * fy - sy * fx;
  const [ex = 0, ey = 0, ez = 0] = eye;
  const near = 0.1;
  const far = 200;
  const f = 1 / Math.tan(0.4);
  const depth = (far + near) / (near - far);
  const m = new Float32Array(16);
  m.set([
    (f / aspect) * sx,
    f * ux,
    depth * -fx,
    fx,
    (f / aspect) * sy,
    f * uy,
    depth * -fy,
    fy,
    (f / aspect) * sz,
    f * uz,
    depth * -fz,
    fz,
    -(f / aspect) * (sx * ex + sy * ey + sz * ez),
    -f * (ux * ex + uy * ey + uz * ez),
    depth * (fx * ex + fy * ey + fz * ez) + (2 * far * near) / (near - far),
    -(fx * ex + fy * ey + fz * ez),
  ]);
  return m;
};
