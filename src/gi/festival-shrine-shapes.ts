import type { MeshMaterial, TriangleMesh } from "@/gi/mesh";
import type { MeshTexture } from "@/gi/mesh-texture";

export type Point = readonly [number, number, number];

export type ShapeSink = {
  readonly positions: number[];
  readonly normals: number[];
  readonly materialIds: number[];
};

export type TriangleRange = { readonly start: number; readonly count: number };

export const createSink = (): ShapeSink => ({
  positions: [],
  normals: [],
  materialIds: [],
});

export const triangleTotal = (sink: ShapeSink): number =>
  sink.materialIds.length;

export const rangeSince = (sink: ShapeSink, start: number): TriangleRange => ({
  start,
  count: sink.materialIds.length - start,
});

const minus = (a: Point, b: Point): Point => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];

const crossOf = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const dotOf = (a: Point, b: Point): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const unit = (a: Point): Point => {
  const l = Math.hypot(...a);
  return l === 0 ? [0, 1, 0] : [a[0] / l, a[1] / l, a[2] / l];
};

const centroidOf = (a: Point, b: Point, c: Point): Point => [
  (a[0] + b[0] + c[0]) / 3,
  (a[1] + b[1] + c[1]) / 3,
  (a[2] + b[2] + c[2]) / 3,
];

const pushTriangle = (
  sink: ShapeSink,
  materialId: number,
  corners: readonly [Point, Point, Point],
  facing: Point,
  shading?: readonly [Point, Point, Point],
): void => {
  const [a, b, c] = corners;
  const geometric = crossOf(minus(b, a), minus(c, a));
  const flip = dotOf(geometric, facing) < 0;
  const ordered: [Point, Point, Point] = flip ? [a, c, b] : [a, b, c];
  const flat = unit(
    flip ? [-geometric[0], -geometric[1], -geometric[2]] : geometric,
  );
  const normals: readonly [Point, Point, Point] =
    shading === undefined
      ? [flat, flat, flat]
      : flip
        ? [shading[0], shading[2], shading[1]]
        : shading;
  ordered.forEach((p, i) => {
    sink.positions.push(...p);
    sink.normals.push(...(normals[i] ?? flat));
  });
  sink.materialIds.push(materialId);
};

export const appendTriangleFacing = (
  sink: ShapeSink,
  materialId: number,
  a: Point,
  b: Point,
  c: Point,
  facing: Point,
): void => {
  pushTriangle(sink, materialId, [a, b, c], facing);
};

export const appendQuadFacing = (
  sink: ShapeSink,
  materialId: number,
  a: Point,
  b: Point,
  c: Point,
  d: Point,
  facing: Point,
): void => {
  pushTriangle(sink, materialId, [a, b, c], facing);
  pushTriangle(sink, materialId, [a, c, d], facing);
};

export const appendBox = (
  sink: ShapeSink,
  materialId: number,
  min: Point,
  max: Point,
  withBottom = true,
): void => {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const face = (a: Point, b: Point, c: Point, d: Point, n: Point): void => {
    appendQuadFacing(sink, materialId, a, b, c, d, n);
  };
  face([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]);
  face([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]);
  face([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0]);
  face([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], [0, 0, 1]);
  face([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1]);
  if (withBottom)
    face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
};

export type FrustumOptions = {
  readonly cx: number;
  readonly cz: number;
  readonly y0: number;
  readonly y1: number;
  readonly r0: number;
  readonly r1: number;
  readonly sides: number;
  readonly rotation?: number;
  readonly smooth?: boolean;
  readonly bottomCap?: boolean;
  readonly topCap?: boolean;
};

export const appendFrustum = (
  sink: ShapeSink,
  materialId: number,
  {
    cx,
    cz,
    y0,
    y1,
    r0,
    r1,
    sides,
    rotation = 0,
    smooth = false,
    bottomCap = false,
    topCap = false,
  }: FrustumOptions,
): void => {
  const angle = (i: number): number => rotation + (2 * Math.PI * i) / sides;
  const ring = (i: number, y: number, r: number): Point => [
    cx + r * Math.cos(angle(i)),
    y,
    cz + r * Math.sin(angle(i)),
  ];
  const slope = (r0 - r1) / (y1 - y0);
  const radial = (theta: number): Point =>
    unit([Math.cos(theta), slope, Math.sin(theta)]);
  for (let i = 0; i < sides; i++) {
    const a = ring(i, y0, r0);
    const b = ring(i + 1, y0, r0);
    const c = ring(i + 1, y1, r1);
    const d = ring(i, y1, r1);
    const middle = radial(angle(i) + Math.PI / sides);
    if (smooth) {
      const na = radial(angle(i));
      const nb = radial(angle(i + 1));
      pushTriangle(sink, materialId, [a, b, c], middle, [na, nb, nb]);
      pushTriangle(sink, materialId, [a, c, d], middle, [na, nb, na]);
    } else {
      appendQuadFacing(sink, materialId, a, b, c, d, middle);
    }
  }
  const cap = (y: number, r: number, facing: Point): void => {
    for (let i = 1; i < sides - 1; i++)
      appendTriangleFacing(
        sink,
        materialId,
        ring(0, y, r),
        ring(i, y, r),
        ring(i + 1, y, r),
        facing,
      );
  };
  if (bottomCap) cap(y0, r0, [0, -1, 0]);
  if (topCap) cap(y1, r1, [0, 1, 0]);
};

export const appendShadedMesh = (
  sink: ShapeSink,
  materialId: number,
  mesh: TriangleMesh,
  offset: Point,
): void => {
  const { positions, normals = positions } = mesh;
  for (let i = 0; i < positions.length; i += 3) {
    sink.positions.push(
      (positions[i] ?? 0) + offset[0],
      (positions[i + 1] ?? 0) + offset[1],
      (positions[i + 2] ?? 0) + offset[2],
    );
    sink.normals.push(
      normals[i] ?? 0,
      normals[i + 1] ?? 0,
      normals[i + 2] ?? 0,
    );
  }
  for (let t = 0; t < mesh.materialIds.length; t++)
    sink.materialIds.push(materialId);
};

export const finishMesh = (
  sink: ShapeSink,
  materials: readonly MeshMaterial[],
  unitsPerMetre: number,
  texture?: MeshTexture,
): TriangleMesh => ({
  positions: Float32Array.from(sink.positions, (v) => v * unitsPerMetre),
  normals: Float32Array.from(sink.normals),
  materialIds: Uint32Array.from(sink.materialIds),
  materials,
  ...(texture === undefined ? {} : { texture }),
});

export const centroidOfTriangle = (
  positions: Float32Array,
  triangle: number,
): Point => {
  const at = (corner: number): Point => [
    positions[triangle * 9 + corner * 3] ?? 0,
    positions[triangle * 9 + corner * 3 + 1] ?? 0,
    positions[triangle * 9 + corner * 3 + 2] ?? 0,
  ];
  return centroidOf(at(0), at(1), at(2));
};

export type Builder = {
  readonly sink: ShapeSink;
  readonly random: () => number;
};

export const part = (builder: Builder, build: () => void): TriangleRange => {
  const start = triangleTotal(builder.sink);
  build();
  return rangeSince(builder.sink, start);
};

export const jitter = (random: () => number, amount: number): number =>
  (random() - 0.5) * 2 * amount;
