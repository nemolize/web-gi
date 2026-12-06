export type ObjMesh = {
  readonly vertices: readonly number[];
  readonly triangles: readonly number[];
};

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
