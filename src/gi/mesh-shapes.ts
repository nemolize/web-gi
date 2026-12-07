import type { Vec3 } from "@/gi/math";
import { add, cross, normalize, scale, vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import type { Material } from "@/gi/scene";

export const makeCornellKnotMesh = (baseY: number): TriangleMesh => {
  const segments = 128;
  const sides = 12;
  const majorRadius = 0.2;
  const minorRadius = 0.085;
  const tubeRadius = 0.04;
  const positions = new Float32Array(segments * sides * 18);
  const normals = new Float32Array(positions.length);
  const vertex = (segment: number, side: number) => {
    // A (2, 3) torus knot with its main ring facing the camera.
    const t = (2 * Math.PI * (segment % segments)) / segments;
    const radial = vec3(Math.cos(2 * t), Math.sin(2 * t), 0);
    const azimuth = vec3(-radial.y, radial.x, 0);
    const radius = majorRadius + minorRadius * Math.cos(3 * t);
    const height = minorRadius * Math.sin(3 * t);
    const center = add(scale(radial, radius), vec3(0.5, 0, 0.5 + height));
    const tangent = normalize(
      add(
        scale(azimuth, 2 * radius),
        add(scale(radial, -3 * height), vec3(0, 0, 3 * (radius - majorRadius))),
      ),
    );
    const binormal = normalize(cross(tangent, radial));
    const normal = cross(binormal, tangent);
    const angle = (2 * Math.PI * (side % sides)) / sides;
    const outward = add(
      scale(normal, Math.cos(angle)),
      scale(binormal, Math.sin(angle)),
    );
    return {
      position: add(center, scale(outward, tubeRadius)),
      normal: outward,
    };
  };

  let offset = 0;
  let minY = Infinity;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const a = vertex(i, j);
      const b = vertex(i, j + 1);
      const c = vertex(i + 1, j);
      const d = vertex(i + 1, j + 1);
      for (const { position: p, normal: n } of [a, b, c, b, d, c]) {
        minY = Math.min(minY, Math.fround(p.y));
        positions.set([p.x, p.y, p.z], offset);
        normals.set([n.x, n.y, n.z], offset);
        offset += 3;
      }
    }
  }
  for (let i = 1; i < positions.length; i += 3) {
    positions[i] = (positions[i] ?? minY) - minY + baseY;
  }
  return {
    positions,
    normals,
    materialIds: new Uint32Array(positions.length / 9),
    materials: [{ albedo: vec3(0.53, 0.62, 0.78), emission: vec3(0, 0, 0) }],
  };
};

export const icosphere = (
  center: Vec3,
  radius: number,
  subdivisions: number,
  material: Material,
  smoothNormals = false,
): TriangleMesh => {
  const phi = (1 + Math.sqrt(5)) / 2;
  const unit = (x: number, y: number, z: number): Vec3 => {
    const l = Math.hypot(x, y, z);
    return vec3(x / l, y / l, z / l);
  };
  const vertices: Vec3[] = [
    unit(-1, phi, 0),
    unit(1, phi, 0),
    unit(-1, -phi, 0),
    unit(1, -phi, 0),
    unit(0, -1, phi),
    unit(0, 1, phi),
    unit(0, -1, -phi),
    unit(0, 1, -phi),
    unit(phi, 0, -1),
    unit(phi, 0, 1),
    unit(-phi, 0, -1),
    unit(-phi, 0, 1),
  ];
  let faces: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  for (let level = 0; level < subdivisions; level++) {
    const midpoints = new Map<string, number>();
    const midpoint = (a: number, b: number): number => {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const known = midpoints.get(key);
      if (known !== undefined) return known;
      const p = vertices[a] ?? vec3(0, 0, 0);
      const q = vertices[b] ?? vec3(0, 0, 0);
      vertices.push(unit(p.x + q.x, p.y + q.y, p.z + q.z));
      midpoints.set(key, vertices.length - 1);
      return vertices.length - 1;
    };
    faces = faces.flatMap(([a, b, c]): [number, number, number][] => {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      return [
        [a, ab, ca],
        [b, bc, ab],
        [c, ca, bc],
        [ab, bc, ca],
      ];
    });
  }
  const positions = new Float32Array(faces.length * 9);
  const normals = new Float32Array(faces.length * 9);
  faces.forEach((face, f) => {
    face.forEach((index, k) => {
      const n = vertices[index] ?? vec3(0, 0, 1);
      positions.set(
        [
          center.x + n.x * radius,
          center.y + n.y * radius,
          center.z + n.z * radius,
        ],
        f * 9 + k * 3,
      );
      normals.set([n.x, n.y, n.z], f * 9 + k * 3);
    });
  });
  return {
    positions,
    ...(smoothNormals ? { normals } : {}),
    materialIds: new Uint32Array(faces.length),
    materials: [material],
  };
};

export const makeMeshLampsMesh = (): TriangleMesh => {
  const columns = 8;
  const rows = 7;
  const positions = new Float32Array(columns * rows * 18);
  const materialIds = new Uint32Array(columns * rows * 2);
  const materials = [vec3(28, 10, 3), vec3(14, 19, 28), vec3(25, 22, 16)].map(
    (emission) => ({ albedo: vec3(0, 0, 0), emission }),
  );
  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < columns; x++) {
      const color = (x + 2 * z) % materials.length;
      const halfWidth = 0.014 + 0.004 * color;
      const cx = (x + 1) / (columns + 1);
      const cz = (z + 1) / (rows + 1);
      const y = 0.983;
      const a = [cx - halfWidth, y, cz - 0.019];
      const b = [cx + halfWidth, y, cz - 0.019];
      const c = [cx + halfWidth, y, cz + 0.019];
      const d = [cx - halfWidth, y, cz + 0.019];
      const lamp = z * columns + x;
      positions.set([...a, ...b, ...d, ...c, ...d, ...b], lamp * 18);
      materialIds.fill(color, lamp * 2, lamp * 2 + 2);
    }
  }
  return { positions, materialIds, materials };
};

export type Vertex = readonly [number, number, number];

export type TriangleSink = {
  readonly positions: number[];
  readonly materialIds: number[];
};

export const appendQuad = (
  sink: TriangleSink,
  materialId: number,
  a: Vertex,
  b: Vertex,
  c: Vertex,
  d: Vertex,
): void => {
  sink.positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  sink.materialIds.push(materialId, materialId);
};

export const appendStandingBox = (
  sink: TriangleSink,
  materialId: number,
  min: Vertex,
  max: Vertex,
): void => {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const quad = (a: Vertex, b: Vertex, c: Vertex, d: Vertex): void => {
    appendQuad(sink, materialId, a, b, c, d);
  };
  quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
  quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
  quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]);
  quad([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]);
  quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
};
