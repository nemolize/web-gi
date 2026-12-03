import { add, normalize, scale, vec3 } from "@/gi/math";
import type { DiffuseSphere, GlassSphere } from "@/gi/scene";

const groundSlope = 0.115;
const groundNormal = normalize(vec3(0, 1, groundSlope));
export const sphereFieldGroundY = (z: number): number => 0.24 - groundSlope * z;

const palette = [
  vec3(0.63, 0.22, 0.13),
  vec3(0.73, 0.47, 0.15),
  vec3(0.16, 0.48, 0.37),
  vec3(0.17, 0.32, 0.54),
  vec3(0.64, 0.61, 0.5),
] as const;

const groundCenter = (x: number, z: number, radius: number) =>
  add(vec3(x, sphereFieldGroundY(z), z), scale(groundNormal, radius));

export const sphereFieldLandmarks: readonly DiffuseSphere[] = [
  {
    center: groundCenter(0.19, 0.41, 0.114),
    radius: 0.114,
    albedo: palette[0],
  },
  {
    center: groundCenter(0.57, -0.1, 0.147),
    radius: 0.147,
    albedo: palette[2],
  },
];

export const sphereFieldGlass: readonly GlassSphere[] = [
  {
    kind: "sphere",
    center: groundCenter(0.83, 0.36, 0.131),
    radius: 0.131,
    tint: vec3(0.97, 1, 0.98),
    ior: 1.52,
  },
  {
    kind: "sphere",
    center: groundCenter(0.46, 0.7, 0.087),
    radius: 0.087,
    tint: vec3(1, 0.95, 0.83),
    ior: 1.46,
  },
];

export const makeSphereField = (): DiffuseSphere[] => {
  let state = 0x34e679d1;
  const random = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const landmarks = [...sphereFieldLandmarks, ...sphereFieldGlass];
  const candidates = Array.from({ length: 20 * 18 }, (_, index) => {
    const x = 0.5 + ((index % 20) - 9.5) * 0.095 + (random() - 0.5) * 0.018;
    const z = 0.97 - Math.floor(index / 20) * 0.1 + (random() - 0.5) * 0.018;
    const radius = 0.021 + random() * 0.016;
    const center = groundCenter(x, z, radius);
    const albedo = palette[Math.floor(random() * palette.length)] ?? palette[0];
    return { sphere: { center, radius, albedo }, order: random() };
  });
  // A seeded order keeps smaller prefixes spread across the field.
  return candidates
    .filter(({ sphere }) =>
      landmarks.every(
        ({ center, radius }) =>
          Math.hypot(sphere.center.x - center.x, sphere.center.z - center.z) >
          sphere.radius + radius + 0.01,
      ),
    )
    .sort((a, b) => a.order - b.order)
    .map(({ sphere }) => sphere);
};
