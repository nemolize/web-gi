export type ObjMesh = {
  readonly vertices: readonly number[];
  readonly triangles: readonly number[];
};

export type Piece = {
  readonly mesh: ObjMesh;
  readonly triangles: readonly number[];
  readonly min: readonly [number, number];
  readonly max: readonly [number, number];
};

// PLATEAU OBJ axes: x east, y north, z up, in metres.
export type Rect = {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
};

export const rectAround = (
  x: number,
  y: number,
  halfX: number,
  halfY: number = halfX,
): Rect => ({
  minX: x - halfX,
  maxX: x + halfX,
  minY: y - halfY,
  maxY: y + halfY,
});

export const rectHas = (rect: Rect, x: number, y: number): boolean =>
  x >= rect.minX && x <= rect.maxX && y >= rect.minY && y <= rect.maxY;

const cornerIndex = (corner: string, vertexCount: number): number => {
  const index = Number.parseInt(corner, 10);
  if (!Number.isInteger(index) || index < 1 || index > vertexCount) {
    throw new Error(`OBJ index out of range: ${corner}`);
  }
  return index - 1;
};

export const parseObj = (text: string): ObjMesh => {
  const vertices: number[] = [];
  const triangles: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("v ")) {
      const [, x, y, z] = line.split(/\s+/);
      const point = [Number(x), Number(y), Number(z)];
      if (!point.every(Number.isFinite)) {
        throw new Error(`OBJ vertex is not numeric: ${line}`);
      }
      vertices.push(...point);
    } else if (line.startsWith("f ")) {
      const corners = line
        .slice(2)
        .trim()
        .split(/\s+/)
        .map((corner) => cornerIndex(corner, vertices.length / 3));
      for (let k = 1; k + 1 < corners.length; k++) {
        triangles.push(corners[0] ?? 0, corners[k] ?? 0, corners[k + 1] ?? 0);
      }
    }
  }
  return { vertices, triangles };
};

export const connectedPieces = (mesh: ObjMesh): Piece[] => {
  const parent = new Int32Array(mesh.vertices.length / 3).map((_, i) => i);
  const find = (v: number): number => {
    let root = v;
    while ((parent[root] ?? root) !== root) root = parent[root] ?? root;
    for (let next = v; next !== root;) {
      const up = parent[next] ?? root;
      parent[next] = root;
      next = up;
    }
    return root;
  };
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const first = find(mesh.triangles[t] ?? 0);
    parent[find(mesh.triangles[t + 1] ?? 0)] = first;
    parent[find(mesh.triangles[t + 2] ?? 0)] = first;
  }
  const byRoot = new Map<number, number[]>();
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const root = find(mesh.triangles[t] ?? 0);
    const list = byRoot.get(root) ?? [];
    list.push(
      mesh.triangles[t] ?? 0,
      mesh.triangles[t + 1] ?? 0,
      mesh.triangles[t + 2] ?? 0,
    );
    byRoot.set(root, list);
  }
  return Array.from(byRoot.values(), (triangles) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const v of triangles) {
      const x = mesh.vertices[v * 3] ?? 0;
      const y = mesh.vertices[v * 3 + 1] ?? 0;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    return { mesh, triangles, min: [minX, minY], max: [maxX, maxY] };
  });
};

const centreOf = (piece: Piece): readonly [number, number] => [
  (piece.min[0] + piece.max[0]) / 2,
  (piece.min[1] + piece.max[1]) / 2,
];

export type ChosenBuilding = { readonly piece: Piece; readonly lod: 1 | 2 };

export const chooseBuildings = (
  lod1: readonly Piece[],
  lod2: readonly Piece[],
  extent: Rect,
  detail: Rect,
): ChosenBuilding[] => {
  const detailed = lod2.filter((piece) => {
    const [x, y] = centreOf(piece);
    return rectHas(extent, x, y) && rectHas(detail, x, y);
  });
  const covered = (x: number, y: number): boolean =>
    detailed.some(
      ({ min, max }) =>
        x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1],
    );
  const coarse = lod1.filter((piece) => {
    const [x, y] = centreOf(piece);
    if (!rectHas(extent, x, y)) return false;
    return !rectHas(detail, x, y) || !covered(x, y);
  });
  return [
    ...detailed.map((piece): ChosenBuilding => ({ piece, lod: 2 })),
    ...coarse.map((piece): ChosenBuilding => ({ piece, lod: 1 })),
  ];
};

export type SoupTriangle = {
  readonly corners: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  readonly up: number;
};

export const soupTriangle = (
  vertices: readonly number[],
  a: number,
  b: number,
  c: number,
): SoupTriangle => {
  const at = (v: number, axis: number): number => vertices[v * 3 + axis] ?? 0;
  const corners = [
    at(a, 0),
    at(a, 1),
    at(a, 2),
    at(b, 0),
    at(b, 1),
    at(b, 2),
    at(c, 0),
    at(c, 1),
    at(c, 2),
  ] as const;
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = corners;
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  return { corners, up: length === 0 ? 0 : nz / length };
};

const clipEdge = (
  polygon: readonly (readonly [number, number, number])[],
  inside: (point: readonly [number, number, number]) => boolean,
  cross: (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
  ) => readonly [number, number, number],
): (readonly [number, number, number])[] => {
  const out: (readonly [number, number, number])[] = [];
  polygon.forEach((current, i) => {
    const previous = polygon[(i + polygon.length - 1) % polygon.length];
    if (previous === undefined) return;
    if (inside(current)) {
      if (!inside(previous)) out.push(cross(previous, current));
      out.push(current);
    } else if (inside(previous)) {
      out.push(cross(previous, current));
    }
  });
  return out;
};

const lerpAt = (
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  axis: 0 | 1,
  value: number,
): readonly [number, number, number] => {
  const t = (value - a[axis]) / (b[axis] - a[axis]);
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
};

export const clipTriangle = (
  triangle: SoupTriangle,
  extent: Rect,
): SoupTriangle[] => {
  const k = triangle.corners;
  let polygon: (readonly [number, number, number])[] = [
    [k[0], k[1], k[2]],
    [k[3], k[4], k[5]],
    [k[6], k[7], k[8]],
  ];
  const sides = [
    { axis: 0, bound: extent.minX, keep: (v: number) => v >= extent.minX },
    { axis: 0, bound: extent.maxX, keep: (v: number) => v <= extent.maxX },
    { axis: 1, bound: extent.minY, keep: (v: number) => v >= extent.minY },
    { axis: 1, bound: extent.maxY, keep: (v: number) => v <= extent.maxY },
  ] as const;
  for (const { axis, bound, keep } of sides) {
    polygon = clipEdge(
      polygon,
      (point) => keep(point[axis]),
      (a, b) => lerpAt(a, b, axis, bound),
    );
    if (polygon.length < 3) return [];
  }
  const [first, ...rest] = polygon;
  if (first === undefined) return [];
  const out: SoupTriangle[] = [];
  for (let i = 0; i + 1 < rest.length; i++) {
    const a = rest[i];
    const b = rest[i + 1];
    if (a === undefined || b === undefined) continue;
    out.push({
      corners: [
        first[0],
        first[1],
        first[2],
        a[0],
        a[1],
        a[2],
        b[0],
        b[1],
        b[2],
      ],
      up: triangle.up,
    });
  }
  return out;
};

export const trianglesWithin = (
  mesh: ObjMesh,
  extent: Rect,
): SoupTriangle[] => {
  const out: SoupTriangle[] = [];
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const triangle = soupTriangle(
      mesh.vertices,
      mesh.triangles[t] ?? 0,
      mesh.triangles[t + 1] ?? 0,
      mesh.triangles[t + 2] ?? 0,
    );
    const k = triangle.corners;
    const outside =
      Math.max(k[0], k[3], k[6]) < extent.minX ||
      Math.min(k[0], k[3], k[6]) > extent.maxX ||
      Math.max(k[1], k[4], k[7]) < extent.minY ||
      Math.min(k[1], k[4], k[7]) > extent.maxY;
    if (!outside) out.push(...clipTriangle(triangle, extent));
  }
  return out;
};

export const pieceTriangles = (piece: Piece): SoupTriangle[] => {
  const out: SoupTriangle[] = [];
  for (let t = 0; t < piece.triangles.length; t += 3) {
    out.push(
      soupTriangle(
        piece.mesh.vertices,
        piece.triangles[t] ?? 0,
        piece.triangles[t + 1] ?? 0,
        piece.triangles[t + 2] ?? 0,
      ),
    );
  }
  return out;
};

export type Placement = {
  readonly originX: number;
  readonly originY: number;
  readonly unitsPerMetre: number;
  readonly groundY: number;
  readonly centreXZ: number;
};

// The default camera looks along -z: east maps to -z, south to +x, so the
// view runs east with the station's west facade towards the eye.
export const placePoint = (
  placement: Placement,
  x: number,
  y: number,
  z: number,
): readonly [number, number, number] => [
  placement.centreXZ - (y - placement.originY) * placement.unitsPerMetre,
  placement.groundY + z * placement.unitsPerMetre,
  placement.centreXZ - (x - placement.originX) * placement.unitsPerMetre,
];
