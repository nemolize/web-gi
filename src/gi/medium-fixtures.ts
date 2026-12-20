import { atmosphereModel, SOLAR_IRRADIANCE } from "@/gi/atmosphere";
import type { CameraBasis, OrbitCamera } from "@/gi/camera";
import { primaryRayDirection, projectToUv } from "@/gi/camera";
import type { LinearImage } from "@/gi/compare";
import type { Vec3 } from "@/gi/math";
import { add, cross, dot, normalize, scale, sub, vec3 } from "@/gi/math";
import type { Fog, SceneScale } from "@/gi/medium";
import {
  CLEAR_MEDIUM,
  FOG_PHASE_G,
  phaseValue,
  transmittance,
} from "@/gi/medium";
import { makeSceneMesh } from "@/gi/mesh";
import type { Scene } from "@/gi/scene";
import { buildMeshScene, NO_SUN, sunDirection, withFog } from "@/gi/scene";
import { skyRadianceFromTable, skyTable } from "@/gi/sky-table";

type Triangles = {
  readonly positions: number[];
  readonly materialIds: number[];
};

const addQuad = (
  sink: Triangles,
  origin: Vec3,
  u: Vec3,
  v: Vec3,
  material: number,
  facing: Vec3,
): void => {
  const [a, b] = dot(cross(u, v), facing) >= 0 ? [u, v] : [v, u];
  const corners = [
    origin,
    add(origin, a),
    add(add(origin, a), b),
    add(origin, b),
  ];
  for (const index of [0, 1, 2, 0, 2, 3]) {
    const corner = corners[index];
    if (corner === undefined) continue;
    sink.positions.push(corner.x, corner.y, corner.z);
    if (sink.positions.length % 9 === 0) sink.materialIds.push(material);
  }
};

/** A unit cube whose six walls emit this radiance inwards. */
export const ROOM_RADIANCE = 0.8;
export const ROOM_SCALE: SceneScale = { metresPerUnit: 1, referenceHeight: 0 };
/** Homogeneous at room scale: its scale height is a million rooms. */
export const ROOM_FOG: Fog = {
  extinctionPerMetre: 4,
  scaleHeightMetres: 1e6,
};

/** The same room a hundred times larger, so a panel fog of 5 m visibility is dense across it. */
export const SEALED_ROOM_SCALE: SceneScale = {
  metresPerUnit: 100,
  referenceHeight: -1,
};

export const ROOM_CAMERA: OrbitCamera = {
  target: vec3(0.5, 0.5, 0.5),
  radius: 0.4,
  yaw: 0.3,
  pitch: 0.1,
  fovY: (50 * Math.PI) / 180,
};

const ROOM_CENTRE = vec3(0.5, 0.5, 0.5);

export const emissiveRoomScene = (
  fog: Fog | undefined,
  glassSphere = false,
  wallAlbedo = 0,
  sunlitSky = false,
): Scene => {
  const sink: Triangles = { positions: [], materialIds: [] };
  const faces: readonly (readonly [Vec3, Vec3, Vec3])[] = [
    [vec3(0, 0, 0), vec3(1, 0, 0), vec3(0, 1, 0)],
    [vec3(0, 0, 1), vec3(1, 0, 0), vec3(0, 1, 0)],
    [vec3(0, 0, 0), vec3(1, 0, 0), vec3(0, 0, 1)],
    [vec3(0, 1, 0), vec3(1, 0, 0), vec3(0, 0, 1)],
    [vec3(0, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)],
    [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)],
  ];
  for (const [origin, u, v] of faces) {
    addQuad(sink, origin, u, v, 0, sub(ROOM_CENTRE, origin));
  }
  const mesh = makeSceneMesh({
    positions: new Float32Array(sink.positions),
    materialIds: new Uint32Array(sink.materialIds),
    materials: [
      {
        albedo: vec3(wallAlbedo, wallAlbedo, wallAlbedo),
        emission: vec3(ROOM_RADIANCE, ROOM_RADIANCE, ROOM_RADIANCE),
      },
    ],
  });
  const lit = buildMeshScene(
    mesh,
    [],
    undefined,
    sunlitSky ? SEALED_ROOM_SCALE : ROOM_SCALE,
  );
  const dark: Scene = {
    ...lit,
    sun: sunlitSky ? lit.sun : NO_SUN,
    ...(glassSphere
      ? {
          glassShapes: [
            {
              kind: "sphere" as const,
              center: ROOM_CENTRE,
              radius: 0.2,
              tint: vec3(1, 1, 1),
              ior: 1.5,
            },
          ],
        }
      : {}),
  };
  return fog === undefined ? dark : withFog(dark, fog);
};

const roomWallDistance = (origin: Vec3, direction: Vec3): number => {
  let nearest = Infinity;
  for (const axis of ["x", "y", "z"] as const) {
    const d = direction[axis];
    if (d === 0) continue;
    const t = ((d > 0 ? 1 : 0) - origin[axis]) / d;
    if (t > 0) nearest = Math.min(nearest, t);
  }
  return nearest;
};

const midpoint = (index: number, count: number): number =>
  (index + 0.5) / count;

/** The wall seen through the fog plus the first-order in-scattering, by quadrature; the fog must be homogeneous. */
export const roomSingleScatterRadiance = (
  origin: Vec3,
  direction: Vec3,
  fog: Fog,
): number => {
  const sigma = fog.extinctionPerMetre;
  const wall = roomWallDistance(origin, direction);
  const axisA = normalize(
    cross(
      direction,
      Math.abs(direction.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0),
    ),
  );
  const axisB = cross(direction, axisA);
  const steps = 48;
  const polarSteps = 360;
  const azimuthSteps = 72;
  let inScatter = 0;
  for (let i = 0; i < steps; i++) {
    const t = midpoint(i, steps) * wall;
    const x = add(origin, scale(direction, t));
    let incident = 0;
    for (let p = 0; p < polarSteps; p++) {
      const theta = midpoint(p, polarSteps) * Math.PI;
      const cosine = Math.cos(theta);
      const sine = Math.sin(theta);
      let ring = 0;
      for (let a = 0; a < azimuthSteps; a++) {
        const phi = midpoint(a, azimuthSteps) * 2 * Math.PI;
        const w = add(
          scale(direction, cosine),
          add(
            scale(axisA, sine * Math.cos(phi)),
            scale(axisB, sine * Math.sin(phi)),
          ),
        );
        ring += Math.exp(-sigma * roomWallDistance(x, w));
      }
      incident +=
        ((ring / azimuthSteps) *
          phaseValue({ kind: "henyeyGreenstein", g: FOG_PHASE_G }, cosine) *
          sine *
          Math.PI) /
        polarSteps;
    }
    inScatter +=
      sigma * Math.exp(-sigma * t) * (2 * Math.PI) * incident * (wall / steps);
  }
  return ROOM_RADIANCE * (Math.exp(-sigma * wall) + inScatter);
};

export const HAZE_SCALE: SceneScale = {
  metresPerUnit: 1000,
  referenceHeight: 0,
};

/** Behind the camera, so every target faces the sun and the view runs away from it. */
export const HAZE_SUN = { sunAzimuthDeg: 180, sunElevationDeg: 45 };

export const HAZE_EYE = vec3(0, 0.01, 0);

export const HAZE_ALBEDO = { dark: 0.05, light: 0.9, ground: 0.3 };

export const HAZE_TARGETS = [
  { distance: 0.01, yawDeg: -12 },
  { distance: 1, yawDeg: -4 },
  { distance: 10, yawDeg: 4 },
  { distance: 100, yawDeg: 12 },
] as const;

export const HAZE_TARGET_HALF_ANGLE_DEG = 0.6;

export const hazeCamera: OrbitCamera = {
  target: vec3(0, 0.01, 1),
  radius: 1,
  yaw: Math.PI,
  pitch: 0,
  fovY: (20 * Math.PI) / 180,
};

export const hazeTargetDirection = (yawDeg: number): Vec3 =>
  normalize(
    vec3(
      Math.sin((yawDeg * Math.PI) / 180),
      0,
      Math.cos((yawDeg * Math.PI) / 180),
    ),
  );

export type HazeTarget = { readonly distance: number; readonly yawDeg: number };

/** A 10 m target for the surface contrast and one 100 km out straight ahead, which a glass slab can stand in front of. */
export const GLASS_HAZE_TARGETS: readonly HazeTarget[] = [
  { distance: 0.01, yawDeg: -12 },
  { distance: 100, yawDeg: 0 },
];

/** The slab's near and far faces, in km from the eye along the view. */
export const GLASS_SLAB = { from: 20, to: 80 };

export const hazeScene = (
  targets: readonly HazeTarget[] = HAZE_TARGETS,
  glassSlab = false,
  groundDepthKm?: number,
): Scene => {
  const sink: Triangles = { positions: [], materialIds: [] };
  const toward = vec3(0, 0, -1);
  if (groundDepthKm !== undefined) {
    addQuad(
      sink,
      vec3(-400, -groundDepthKm, -400),
      vec3(800, 0, 0),
      vec3(0, 0, 800),
      2,
      vec3(0, 1, 0),
    );
  }
  for (const { distance, yawDeg } of targets) {
    const direction = hazeTargetDirection(yawDeg);
    const centre = add(HAZE_EYE, scale(direction, distance / direction.z));
    const half =
      distance * Math.tan((HAZE_TARGET_HALF_ANGLE_DEG * Math.PI) / 180);
    const down = vec3(0, -half, 0);
    const darkOrigin = add(sub(centre, vec3(half, 0, 0)), scale(down, -1));
    addQuad(sink, darkOrigin, vec3(half, 0, 0), scale(down, 2), 0, toward);
    addQuad(
      sink,
      add(centre, scale(down, -1)),
      vec3(half, 0, 0),
      scale(down, 2),
      1,
      toward,
    );
  }
  const mesh = makeSceneMesh({
    positions: new Float32Array(sink.positions),
    materialIds: new Uint32Array(sink.materialIds),
    materials: [
      {
        albedo: vec3(HAZE_ALBEDO.dark, HAZE_ALBEDO.dark, HAZE_ALBEDO.dark),
        emission: vec3(0, 0, 0),
      },
      {
        albedo: vec3(HAZE_ALBEDO.light, HAZE_ALBEDO.light, HAZE_ALBEDO.light),
        emission: vec3(0, 0, 0),
      },
      {
        albedo: vec3(
          HAZE_ALBEDO.ground,
          HAZE_ALBEDO.ground,
          HAZE_ALBEDO.ground,
        ),
        emission: vec3(0, 0, 0),
      },
    ],
  });
  const scene = buildMeshScene(mesh, [], undefined, HAZE_SCALE);
  if (!glassSlab) return scene;
  const { from, to } = GLASS_SLAB;
  return {
    ...scene,
    glassShapes: [
      {
        kind: "box",
        center: vec3(0, HAZE_EYE.y, (from + to) / 2),
        halfExtents: vec3(5, 2, (to - from) / 2),
        tint: vec3(1, 1, 1),
        ior: 1.5,
      },
    ],
  };
};

export const WATER_SCALE: SceneScale = {
  metresPerUnit: 100,
  referenceHeight: 0,
};
export const WATER_FOG: Fog = {
  extinctionPerMetre: 2e-3,
  scaleHeightMetres: 100,
};
export const WATER_SUN = { sunAzimuthDeg: 0, sunElevationDeg: 30 };

/** The eye 2 m above the water, looking at the sun's mirror image. */
export const waterCamera = (): OrbitCamera => {
  const toSun = sunDirection(
    WATER_SUN.sunAzimuthDeg,
    WATER_SUN.sunElevationDeg,
  );
  return {
    target: vec3(toSun.x, 0.02 - toSun.y, toSun.z),
    radius: 1,
    yaw: Math.atan2(-toSun.x, -toSun.z),
    pitch: Math.asin(toSun.y),
    fovY: (20 * Math.PI) / 180,
  };
};

/** A level water plane under a daylight sky, with `fog` over it when given. */
export const waterScene = (fog: Fog | undefined): Scene => {
  const sink: Triangles = { positions: [], materialIds: [] };
  addQuad(
    sink,
    vec3(-50, 0, -50),
    vec3(100, 0, 0),
    vec3(0, 0, 100),
    0,
    vec3(0, 1, 0),
  );
  const mesh = makeSceneMesh({
    positions: new Float32Array(sink.positions),
    materialIds: new Uint32Array(sink.materialIds),
    materials: [
      {
        albedo: vec3(0.05, 0.1, 0.12),
        emission: vec3(0, 0, 0),
        surface: "water",
      },
    ],
  });
  const scene = buildMeshScene(mesh, [], undefined, WATER_SCALE);
  return fog === undefined ? scene : withFog(scene, fog);
};

export const SHADOW_SCALE: SceneScale = {
  metresPerUnit: 100,
  referenceHeight: 0,
};
export const SHADOW_FOG: Fog = {
  extinctionPerMetre: 4e-3,
  scaleHeightMetres: 100,
};
export const SHADOW_SUN = { sunAzimuthDeg: 180, sunElevationDeg: 50 };
export const SHADOW_EYE = vec3(0, 0, 0);

/** The camera looks this far (in azimuth) from the sun, where the fog's forward scattering of the sun dominates. */
const SHADOW_VIEW_OFFSET_DEG = 12;
/** A small square facing the sun, so far and narrow that it blocks no sky; units of 100 m. */
export const SHADOW_OCCLUDER = { distance: 20, lateral: 0.6, halfSize: 0.3 };

const shadowAxes = (): { toSun: Vec3; side: Vec3; rise: Vec3 } => {
  const toSun = sunDirection(
    SHADOW_SUN.sunAzimuthDeg,
    SHADOW_SUN.sunElevationDeg,
  );
  const azimuth = (SHADOW_SUN.sunAzimuthDeg * Math.PI) / 180;
  const side = vec3(Math.cos(azimuth), 0, -Math.sin(azimuth));
  return { toSun, side, rise: normalize(cross(toSun, side)) };
};

const shadowViewDirection = (): Vec3 =>
  sunDirection(
    SHADOW_SUN.sunAzimuthDeg + SHADOW_VIEW_OFFSET_DEG,
    SHADOW_SUN.sunElevationDeg,
  );

export const shadowCamera = (): OrbitCamera => {
  const forward = shadowViewDirection();
  return {
    target: forward,
    radius: 1,
    yaw: Math.atan2(-forward.x, -forward.z),
    pitch: Math.asin(-forward.y),
    fovY: (8 * Math.PI) / 180,
  };
};

export const fogShadowScene = (occluder: boolean): Scene => {
  const sink: Triangles = { positions: [], materialIds: [] };
  const { toSun, side, rise } = shadowAxes();
  const { distance, lateral, halfSize } = SHADOW_OCCLUDER;
  const centre = add(scale(toSun, distance), scale(side, lateral));
  const origin = occluder ? centre : vec3(5000, 5000, 5000);
  addQuad(
    sink,
    add(origin, add(scale(side, -halfSize), scale(rise, -halfSize))),
    scale(side, 2 * halfSize),
    scale(rise, 2 * halfSize),
    0,
    toSun,
  );
  const mesh = makeSceneMesh({
    positions: new Float32Array(sink.positions),
    materialIds: new Uint32Array(sink.materialIds),
    materials: [{ albedo: vec3(0, 0, 0), emission: vec3(0, 0, 0) }],
  });
  return withFog(buildMeshScene(mesh, [], undefined, SHADOW_SCALE), SHADOW_FOG);
};

export const occluderBlocksSun = (point: Vec3): boolean => {
  const { toSun, side, rise } = shadowAxes();
  const { distance, lateral, halfSize } = SHADOW_OCCLUDER;
  const centre = add(scale(toSun, distance), scale(side, lateral));
  const along = dot(sub(centre, point), toSun);
  if (along <= 0) return false;
  const hit = sub(add(point, scale(toSun, along)), centre);
  return (
    Math.abs(dot(hit, side)) <= halfSize && Math.abs(dot(hit, rise)) <= halfSize
  );
};

/** Sun single scattering along a unit `direction` through `SHADOW_FOG`, per unit of sun irradiance, to `reachMetres`. */
export const fogSunInScatter = (
  direction: Vec3,
  shadowed: boolean,
  reachMetres = 4000,
): number => {
  const { extinctionPerMetre: sigma, scaleHeightMetres: scaleHeight } =
    SHADOW_FOG;
  const { metresPerUnit } = SHADOW_SCALE;
  const { toSun } = shadowAxes();
  const phase = phaseValue(
    { kind: "henyeyGreenstein", g: FOG_PHASE_G },
    dot(direction, toSun),
  );
  const steps = 1600;
  const stepLength = reachMetres / steps;
  let total = 0;
  let opticalDepth = 0;
  for (let i = 0; i < steps; i++) {
    const t = midpoint(i, steps) * reachMetres;
    const point = add(SHADOW_EYE, scale(direction, t / metresPerUnit));
    const density = Math.exp(
      -Math.max(point.y * metresPerUnit, 0) / scaleHeight,
    );
    opticalDepth += sigma * density * stepLength;
    if (shadowed && occluderBlocksSun(point)) continue;
    const sunDepth = (sigma * scaleHeight * density) / toSun.y;
    total +=
      sigma * density * phase * Math.exp(-opticalDepth - sunDepth) * stepLength;
  }
  return total;
};

/** Polls the running renderer until it holds `frames` accumulated frames, then reads the image. */
export const captureAfterFrames = async (
  frames: number,
  timeoutMs: number,
): Promise<LinearImage | null> => {
  const hooks = globalThis.__gi;
  const deadline = performance.now() + timeoutMs;
  while (hooks !== undefined && performance.now() < deadline) {
    if (hooks.accumFrames() >= frames) {
      const image = await hooks.capture();
      if (image !== null) return image;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
};

/** The mean radiance of the pixels around the point's projection, and the unit ray through each. */
export const sampleWindow = (
  image: LinearImage,
  basis: CameraBasis,
  point: Vec3,
  halfWidth: number,
  halfHeight: number,
): { radiance: number[]; rays: Vec3[] } => {
  const { width, height, data } = image;
  const { u, v } = projectToUv(basis, point);
  const centreX = Math.round(u * width);
  const centreY = Math.round(v * height);
  const radiance = [0, 0, 0];
  const rays: Vec3[] = [];
  for (let y = centreY - halfHeight; y <= centreY + halfHeight; y++) {
    for (let x = centreX - halfWidth; x <= centreX + halfWidth; x++) {
      for (let c = 0; c < 3; c++) {
        radiance[c] = (radiance[c] ?? 0) + (data[(y * width + x) * 4 + c] ?? 0);
      }
      rays.push(
        primaryRayDirection(
          basis,
          ((x + 0.5) / width) * 2 - 1,
          1 - ((y + 0.5) / height) * 2,
        ),
      );
    }
  }
  return { radiance: radiance.map((sum) => sum / rays.length), rays };
};

export type HazeReading = {
  readonly distance: number;
  readonly dark: number[];
  readonly light: number[];
  readonly contrast: number[];
  /** Mean transmittance of the sampled rays over the whole path to the target. */
  readonly transmittance: number[];
  /** The same without the part inside the glass slab. */
  readonly outside: number[];
  /** The sky's radiance toward the horizon behind the target. */
  readonly horizon: number[];
};

export const readHazeTargets = (
  image: LinearImage,
  basis: CameraBasis,
  targets: readonly HazeTarget[],
): HazeReading[] => {
  const table = skyTable(
    atmosphereModel(),
    HAZE_SUN.sunElevationDeg,
    SOLAR_IRRADIANCE,
  );
  const toSun = sunDirection(HAZE_SUN.sunAzimuthDeg, HAZE_SUN.sunElevationDeg);
  return targets.map(({ distance, yawDeg }) => {
    const direction = hazeTargetDirection(yawDeg);
    const centre = add(HAZE_EYE, scale(direction, distance / direction.z));
    const half =
      distance * Math.tan((HAZE_TARGET_HALF_ANGLE_DEG * Math.PI) / 180);
    const dark = sampleWindow(
      image,
      basis,
      add(centre, vec3(-half / 2, 0, 0)),
      3,
      7,
    );
    const light = sampleWindow(
      image,
      basis,
      add(centre, vec3(half / 2, 0, 0)),
      3,
      7,
    );
    const rays = [...dark.rays, ...light.rays];
    const mean = (of: (ray: Vec3) => Vec3): number[] => {
      const sums = [0, 0, 0];
      for (const ray of rays) {
        const t = of(ray);
        sums[0] = (sums[0] ?? 0) + t.x / rays.length;
        sums[1] = (sums[1] ?? 0) + t.y / rays.length;
        sums[2] = (sums[2] ?? 0) + t.z / rays.length;
      }
      return sums;
    };
    const along = (ray: Vec3, from: number, to: number): Vec3 =>
      transmittance(
        CLEAR_MEDIUM,
        HAZE_SCALE,
        add(HAZE_EYE, scale(ray, from / ray.z)),
        ray,
        (to - from) / ray.z,
      );
    const { from, to } = GLASS_SLAB;
    const horizon = skyRadianceFromTable(
      table,
      vec3(direction.x, 0.002, direction.z),
      toSun,
    );
    return {
      distance,
      dark: dark.radiance,
      light: light.radiance,
      contrast: light.radiance.map(
        (value, c) => value - (dark.radiance[c] ?? 0),
      ),
      transmittance: mean((ray) => along(ray, 0, distance)),
      outside: mean((ray) => {
        if (distance <= to) return along(ray, 0, distance);
        const before = along(ray, 0, from);
        const after = along(ray, to, distance);
        return vec3(before.x * after.x, before.y * after.y, before.z * after.z);
      }),
      horizon: [horizon.x, horizon.y, horizon.z],
    };
  });
};
