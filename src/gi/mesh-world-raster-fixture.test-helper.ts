import type { OrbitCamera } from "@/gi/camera";
import { vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import type { MeshInstance } from "@/gi/mesh-world";
import { makeMeshWorld } from "@/gi/mesh-world";

const MATERIAL = { albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) };

const square = (half: number): number[] => {
  const corners = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  return [0, 1, 2, 0, 2, 3].flatMap((i) => [...(corners[i] ?? [0, 0]), 0]);
};

const maskedCard = (): TriangleMesh => {
  const atlas = new Uint8Array(4 * 4 * 4);
  [255, 0, 0, 255].forEach((alpha, i) => {
    atlas.set([200, 120, 60, alpha], (Math.floor(i / 2) * 4 + (i % 2)) * 4);
  });
  const normals = [
    [0.3, 0, 1],
    [-0.3, 0.2, 1],
    [0, -0.3, 1],
    [0.3, 0, 1],
    [0, -0.3, 1],
    [0.2, 0.3, 1],
  ].flat();
  return {
    positions: Float32Array.from(square(0.5)),
    normals: Float32Array.from(normals),
    materialIds: new Uint32Array(2),
    materials: [MATERIAL],
    texture: {
      uvs: Float32Array.from([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]),
      atlasSide: 4,
      atlas,
      tiles: [{ x: 0, y: 0, width: 2, height: 2, masked: true }],
    },
  };
};

export const WALL_NORMAL = [0, 0.6, 0.8] as const;

const wall = (): TriangleMesh => ({
  positions: Float32Array.from(square(1)),
  normals: Float32Array.from(
    Array.from({ length: 6 }, () => [...WALL_NORMAL]).flat(),
  ),
  materialIds: new Uint32Array(2),
  materials: [MATERIAL],
});

const about = (axis: "x" | "y" | "z", degrees: number) => {
  const half = (degrees * Math.PI) / 360;
  const s = Math.sin(half);
  return [
    axis === "x" ? s : 0,
    axis === "y" ? s : 0,
    axis === "z" ? s : 0,
    Math.cos(half),
  ] as const;
};

const place = (
  prototypeId: number,
  x: number,
  y: number,
  z: number,
  scale: number,
  rotation: MeshInstance["transform"]["rotation"],
): MeshInstance => ({
  prototypeId,
  transform: { translation: vec3(x, y, z), rotation, scale },
});

/** Masked cards (one seen from behind) before plain walls: instances must read their own prototype's header. */
export const maskedCardWorld = () =>
  makeMeshWorld(
    [makeSceneMesh(maskedCard()), makeSceneMesh(wall())],
    [
      place(0, 0.35, 0.55, 0.7, 0.7, about("y", 20)),
      place(0, 0.7, 0.45, 0.65, 0.5, about("y", 200)),
      place(0, 0.55, 0.3, 0.75, 1.4, about("x", -25)),
      place(1, 0.5, 0.5, 0.2, 0.5, about("z", 8)),
      place(1, 0.9, 0.2, 0.4, 0.3, about("y", -35)),
    ],
  );

export const MASKED_CARD_CAMERA: OrbitCamera = {
  target: vec3(0.5, 0.5, 0.5),
  radius: 2.2,
  yaw: 0,
  pitch: 0,
  fovY: (40 * Math.PI) / 180,
};
