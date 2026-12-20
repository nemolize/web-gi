import { SOLAR_IRRADIANCE } from "@/gi/atmosphere";
import {
  FESTIVAL_SHRINE_SCALE,
  FESTIVAL_SHRINE_TIME,
} from "@/gi/festival-shrine";
import {
  GENERATED_TERRAIN_SCALE,
  GENERATED_TERRAIN_TIME,
} from "@/gi/generated-terrain";
import {
  INSTANCING_FIXTURE_SCALE,
  INSTANCING_FIXTURE_TIME,
} from "@/gi/instancing-fixtures";
import type { Vec3 } from "@/gi/math";
import {
  add,
  cross,
  degToRad,
  dot,
  length,
  normalize,
  rotateY,
  scale,
  sub,
  vec3,
} from "@/gi/math";
import type { Fog, SceneScale } from "@/gi/medium";
import { assertFog } from "@/gi/medium";
import { mengerSponge } from "@/gi/menger-sponge";
import type { MeshMaterial, SceneMesh, TriangleMesh } from "@/gi/mesh";
import { makeSceneMesh, MESH_RECORD_LIMIT, triangleCount } from "@/gi/mesh";
import type { MeshEmitter } from "@/gi/mesh-lights";
import {
  collectMeshEmitters,
  collectWorldEmitters,
  emittedPower,
} from "@/gi/mesh-lights";
import {
  meshLayout,
  meshPositionBytes,
  meshShadingBytes,
  packMeshRegion,
} from "@/gi/mesh-pack";
import { appendQuad, icosphere } from "@/gi/mesh-shapes";
import type { MeshWorld } from "@/gi/mesh-world";
import { identityMeshWorld, isFlatWorld } from "@/gi/mesh-world";
import type { MeshRasterDraw } from "@/gi/mesh-world-pack";
import { packMeshWorld, worldLayout } from "@/gi/mesh-world-pack";
import { ROOFTOP_CITY_SCALE, ROOFTOP_CITY_TIME } from "@/gi/rooftop-city";
import type { Location } from "@/gi/sky-model";
import { solarAngles } from "@/gi/sky-model";
import { buildSphereBvh } from "@/gi/sphere-bvh";
import {
  makeSphereField,
  sphereFieldGlass,
  sphereFieldGroundY,
  sphereFieldLandmarks,
} from "@/gi/sphere-field";
import {
  STREET_LOW_OCCLUDERS_SCALE,
  STREET_LOW_OCCLUDERS_TIME,
} from "@/gi/street-low-occluders";
import { SUNSET_DUNES_SCALE, SUNSET_DUNES_TIME } from "@/gi/sunset-dunes";

export type Material = {
  readonly albedo: Vec3;
  readonly emission: Vec3;
};

type GlassMaterial = {
  readonly tint: Vec3;
  readonly ior: number;
};

export type GlassSphere = GlassMaterial & {
  readonly kind: "sphere";
  readonly center: Vec3;
  readonly radius: number;
};

export type GlassBox = GlassMaterial & {
  readonly kind: "box";
  readonly center: Vec3;
  readonly halfExtents: Vec3;
};

export type GlassShape = GlassSphere | GlassBox;

export type DiffuseSphere = {
  readonly center: Vec3;
  readonly radius: number;
  readonly albedo: Vec3;
};

export type Sky = {
  readonly horizon: Vec3;
  readonly zenith: Vec3;
  /** Present: the physical atmosphere (`atmosphere.ts`) replaces the gradient. */
  readonly atmosphere?: SceneScale;
};

/**
 * Delta directional light; with an atmosphere sky `irradiance` is incident and
 * attenuated once by the render. The angles are the default; the settings' render.
 */
export type Sun = {
  readonly irradiance: Vec3;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
};

export const BLACK_SKY: Sky = {
  horizon: vec3(0, 0, 0),
  zenith: vec3(0, 0, 0),
};

export const NO_SUN: Sun = {
  irradiance: vec3(0, 0, 0),
  azimuthDeg: 0,
  elevationDeg: 45,
};

export const skyRadiance = (sky: Sky, dir: Vec3): Vec3 => {
  const t = Math.max(dir.y, 0);
  const mix = (a: number, b: number): number => a * (1 - t) + b * t;
  return vec3(
    mix(sky.horizon.x, sky.zenith.x),
    mix(sky.horizon.y, sky.zenith.y),
    mix(sky.horizon.z, sky.zenith.z),
  );
};

export const sunDirection = (
  azimuthDeg: number,
  elevationDeg: number,
): Vec3 => {
  const azimuth = degToRad(azimuthDeg);
  const elevation = degToRad(elevationDeg);
  return vec3(
    Math.cos(elevation) * Math.sin(azimuth),
    Math.sin(elevation),
    Math.cos(elevation) * Math.cos(azimuth),
  );
};

export type PlanarSurface = {
  readonly origin: Vec3;
  readonly u: Vec3;
  readonly v: Vec3;
  readonly normal: Vec3;
  readonly area: number;
  readonly material: Material;
};

/**
 * Parallelogram primitive with perpendicular edges, so the intersection
 * shader can invert `p = a*u + b*v` with two dot products.
 */
export type Quad = PlanarSurface;

export type LightRef = {
  /** Index into the packed surface buffer, which ends with mesh emitters. */
  readonly quadIndex: number;
  readonly meshEmitter?: MeshEmitter;
  /** Selection probability, proportional to emitted power. */
  readonly selectPdf: number;
  /** Inclusive prefix sum of `selectPdf`; the last entry is 1. */
  readonly cdf: number;
};

/**
 * A bounded run of quads. A ray that misses the bound skips every quad inside
 * it, which is exact because the bound contains them all.
 */
export type OccluderCluster = {
  readonly min: Vec3;
  readonly max: Vec3;
  readonly start: number;
  readonly count: number;
};

export type Scene = {
  /**
   * Occluders first, then the room walls of a closed scene; see
   * `occluderCount`. An open scene has no walls: every quad is an occluder.
   */
  readonly quads: readonly Quad[];
  readonly glassShapes: readonly GlassShape[];
  readonly diffuseSpheres: readonly DiffuseSphere[];
  readonly lights: readonly LightRef[];
  readonly sky: Sky;
  readonly sun: Sun;
  readonly closed: boolean;
  /**
   * Quads a shadow ray has to test. In a closed scene the room is convex and
   * every surface-to-surface shadow ray lies inside it, so no wall can lie
   * across one — the walls sort last and `traceOccluded` stops before them.
   * An open scene tests every quad.
   */
  readonly occluderCount: number;
  /** Covers every quad, one entry per group, occluder groups first. */
  readonly clusters: readonly OccluderCluster[];
  /** `clusters[0 .. occluderClusterCount)` are the ones a shadow ray tests. */
  readonly occluderClusterCount: number;
  readonly mesh?: SceneMesh;
  readonly world?: MeshWorld;
  /** Fog over a daylight scene (`sky.atmosphere`), rendered by every method but ReSTIR BDPT (`docs/medium.md`). */
  readonly fog?: Fog;
};

/** Declares fog on a daylight scene; anything else has no scale to give the extinction metres. */
export const withFog = (scene: Scene, fog: Fog): Scene => {
  if (scene.sky.atmosphere === undefined) {
    throw new RangeError("Only a daylight scene can declare fog");
  }
  assertFog(fog);
  return { ...scene, fog };
};

export const SCENE_VARIANTS = [
  "classic",
  "glassShapes",
  "manyLights",
  "doorway",
  "cove",
  "pillars",
  "windowRoom",
  "outdoor",
  "sphereField",
  "whiteFurnace",
] as const;
export type SceneVariant = (typeof SCENE_VARIANTS)[number];

export const BENCHMARK_ONLY_SCENES: readonly SelectableScene[] = [
  "manyLights",
  "instancingTrees",
  "instancingVending",
  "streetLowOccluders",
];

export const MESH_SCENE_VARIANTS = [
  "cornellKnot",
  "mengerSponge",
  "sunsetDunes",
  "rooftopCity",
  "generatedTerrain",
  "festivalShrine",
  "bistro",
  "sponza",
  "whiteRoom",
  "tokyoStation",
  "shibuya",
  "shinjuku",
  "london",
  "newYork",
  "sanFrancisco",
  "chicago",
  "berlin",
  "instancingTrees",
  "instancingVending",
  "streetLowOccluders",
] as const;
export type MeshSceneVariant = (typeof MESH_SCENE_VARIANTS)[number];
export type SelectableScene = SceneVariant | MeshSceneVariant;

/** What shows until the initial mesh scene has loaded. */
export const MESH_SCENE_BACKDROP: SceneVariant = "outdoor";

export const isMeshScene = (
  scene: SelectableScene,
): scene is MeshSceneVariant =>
  MESH_SCENE_VARIANTS.some((variant) => variant === scene);

export const SCENE_LABELS: Record<SelectableScene, string> = {
  bistro: "Bistro",
  sponza: "Sponza",
  whiteRoom: "The White Room",
  tokyoStation: "Tokyo Station",
  shibuya: "Shibuya",
  shinjuku: "Shinjuku",
  london: "London",
  newYork: "New York",
  sanFrancisco: "San Francisco",
  chicago: "Chicago",
  berlin: "Berlin",
  classic: "Cornell box",
  cornellKnot: "Cornell torus knot",
  glassShapes: "Glass sphere & cuboids",
  manyLights: "30 lights",
  doorway: "Two rooms",
  cove: "Cove light",
  pillars: "Pillars",
  windowRoom: "Window room",
  outdoor: "Outdoor",
  sphereField: "Sphere field",
  whiteFurnace: "White furnace",
  mengerSponge: "Menger sponge",
  sunsetDunes: "Sunset dunes",
  rooftopCity: "Rooftop city",
  instancingTrees: "Instancing baseline: 10,000 trees",
  instancingVending: "Instancing baseline: 1,000 vending machines",
  streetLowOccluders: "Ray offsets: 20 cm and 50 cm boxes",
  generatedTerrain: "Generated terrain",
  festivalShrine: "Festival shrine",
};

/**
 * `centerKind.w` of a diffuse sphere; glass spheres are 0 and boxes 1. Negative
 * so the box test `w > 0.5` still sends it down the sphere path.
 */
export const DIFFUSE_SPHERE_KIND = -1;

export const sunMatters = (scene: Scene): boolean =>
  scene.sky.atmosphere !== undefined ||
  Math.max(
    scene.sun.irradiance.x,
    scene.sun.irradiance.y,
    scene.sun.irradiance.z,
  ) > 0;

export const shapeCount = (scene: Scene): number =>
  scene.glassShapes.length + scene.diffuseSpheres.length;

/** A storage binding may not be empty: an unused one keeps one vec4f. */
const EMPTY_BINDING_BYTES = 16;
export const QUAD_STRIDE_BYTES = 96;
export const GLASS_SHAPE_STRIDE_BYTES = 48;
export const LIGHT_STRIDE_BYTES = 16;
export const CLUSTER_STRIDE_BYTES = 32;

const PERPENDICULAR_TOLERANCE = 1e-6;

export const makeQuad = (
  origin: Vec3,
  u: Vec3,
  v: Vec3,
  material: Material,
): Quad => {
  const lu = length(u);
  const lv = length(v);
  if (Math.abs(dot(u, v)) > PERPENDICULAR_TOLERANCE * lu * lv) {
    throw new Error("Quad edges must be perpendicular");
  }
  return {
    origin,
    u,
    v,
    normal: normalize(cross(u, v)),
    area: lu * lv,
    material,
  };
};

const diffuse = (albedo: Vec3): Material => ({
  albedo,
  emission: vec3(0, 0, 0),
});

const WHITE = diffuse(vec3(0.725, 0.71, 0.68));
const RED = diffuse(vec3(0.63, 0.065, 0.05));
const GREEN = diffuse(vec3(0.14, 0.45, 0.091));
const SLATE = diffuse(vec3(0.32, 0.34, 0.38));
const AMBER = diffuse(vec3(0.62, 0.4, 0.16));
const TEAL = diffuse(vec3(0.13, 0.4, 0.42));

const emitter = (emission: Vec3): Material => ({
  albedo: vec3(0, 0, 0),
  emission,
});

/** Six outward-facing faces of a box rotated about its own Y axis. */
export const makeBox = (
  center: Vec3,
  halfSize: Vec3,
  rotationYDeg: number,
  material: Material,
): Quad[] => {
  const angle = degToRad(rotationYDeg);
  const ex = scale(rotateY(vec3(1, 0, 0), angle), halfSize.x);
  const ey = scale(vec3(0, 1, 0), halfSize.y);
  const ez = scale(rotateY(vec3(0, 0, 1), angle), halfSize.z);
  const corner = (sx: number, sy: number, sz: number): Vec3 =>
    add(center, add(add(scale(ex, sx), scale(ey, sy)), scale(ez, sz)));
  const two = (a: Vec3): Vec3 => scale(a, 2);

  return [
    // +X / -X
    makeQuad(corner(1, -1, -1), two(ey), two(ez), material),
    makeQuad(corner(-1, -1, -1), two(ez), two(ey), material),
    // +Y / -Y
    makeQuad(corner(-1, 1, -1), two(ez), two(ex), material),
    makeQuad(corner(-1, -1, -1), two(ex), two(ez), material),
    // +Z / -Z
    makeQuad(corner(-1, -1, 1), two(ex), two(ey), material),
    makeQuad(corner(-1, -1, -1), two(ey), two(ex), material),
  ];
};

type SceneDefinition = {
  /**
   * One entry per cluster bound, so quads belonging to one object go in one
   * entry: a ray that misses the bound skips the whole run.
   */
  readonly occluderGroups: readonly (readonly Quad[])[];
  /**
   * Present only on a closed scene: trails as a single group, which a
   * closest-hit ray almost always reaches, and which a shadow ray skips.
   */
  readonly closedWalls?: readonly Quad[];
  readonly glassShapes?: readonly GlassShape[];
  readonly diffuseSpheres?: readonly DiffuseSphere[];
  readonly sky?: Sky;
  readonly sun?: Sun;
  readonly mesh?: SceneMesh;
  readonly world?: MeshWorld;
};

type WallMaterials = {
  readonly floor: Material;
  readonly ceiling: Material;
  readonly back: Material;
  /** Behind the eye; primary rays cull it, bounces still light off it. */
  readonly front: Material;
  readonly left: Material;
  readonly right: Material;
};

const room = (walls: Partial<WallMaterials> = {}): Quad[] => {
  const m: WallMaterials = {
    floor: WHITE,
    ceiling: WHITE,
    back: WHITE,
    front: WHITE,
    left: WHITE,
    right: WHITE,
    ...walls,
  };
  const up = vec3(0, 1, 0);
  const across = vec3(1, 0, 0);
  const depth = vec3(0, 0, 1);
  return [
    makeQuad(vec3(0, 0, 0), depth, across, m.floor),
    makeQuad(vec3(0, 1, 0), across, depth, m.ceiling),
    makeQuad(vec3(0, 0, 0), across, up, m.back),
    makeQuad(vec3(0, 0, 1), up, across, m.front),
    makeQuad(vec3(0, 0, 0), up, depth, m.left),
    makeQuad(vec3(1, 0, 0), depth, up, m.right),
  ];
};

/** One group per box, so each keeps its own bound in `clusters`. */
const blocks = (tallBlockZ = 0.34): Quad[][] => [
  makeBox(vec3(0.33, 0.33, tallBlockZ), vec3(0.145, 0.33, 0.145), 17, WHITE),
  makeBox(vec3(0.66, 0.165, 0.66), vec3(0.15, 0.165, 0.15), -17, WHITE),
];

const MIRROR_WALL_MATERIAL: MeshMaterial = {
  albedo: vec3(0, 0, 0),
  emission: vec3(0, 0, 0),
  surface: "mirror",
  cutaway: true,
};

const mirrorMesh = (quads: readonly Quad[]): TriangleMesh => {
  const sink: { positions: number[]; materialIds: number[] } = {
    positions: [],
    materialIds: [],
  };
  for (const quad of quads) {
    const [a, b, c, d] = quadCorners(quad).map(
      ({ x, y, z }): [number, number, number] => [x, y, z],
    );
    if (a && b && c && d) appendQuad(sink, 0, a, b, c, d);
  }
  return {
    positions: new Float32Array(sink.positions),
    materialIds: new Uint32Array(sink.materialIds),
    materials: [MIRROR_WALL_MATERIAL],
  };
};

const boxBetween = (min: Vec3, max: Vec3, material: Material): Quad[] =>
  makeBox(scale(add(min, max), 0.5), scale(sub(max, min), 0.5), 0, material);

const ceilingLight = (
  x: readonly [number, number],
  z: readonly [number, number],
  emission: Vec3,
): Quad =>
  makeQuad(
    vec3(x[0], 0.998, z[0]),
    vec3(x[1] - x[0], 0, 0),
    vec3(0, 0, z[1] - z[0]),
    emitter(emission),
  );

const classicLight = (): Quad[] => [
  ceilingLight([0.35, 0.65], [0.36, 0.64], vec3(18, 15, 10)),
];

/**
 * A grid of small, differently tinted ceiling emitters. Many-light scenes are
 * where ReSTIR DI's resampling pays off, so this variant makes the difference
 * between "8 candidates" and "8 candidates + reuse" visible.
 */
const manyLights = (): Quad[] => {
  const quads: Quad[] = [];
  const gridX = 6;
  const gridZ = 5;
  const size = 0.05;
  for (let iz = 0; iz < gridZ; iz++) {
    for (let ix = 0; ix < gridX; ix++) {
      const hue = (ix + iz * gridX) / (gridX * gridZ);
      const tint = vec3(
        0.6 + 0.4 * Math.cos(2 * Math.PI * hue),
        0.6 + 0.4 * Math.cos(2 * Math.PI * (hue + 1 / 3)),
        0.6 + 0.4 * Math.cos(2 * Math.PI * (hue + 2 / 3)),
      );
      const x = 0.12 + ix * 0.13;
      const z = 0.14 + iz * 0.15;
      quads.push(
        // Tuned so total emitted power roughly matches the classic variant.
        ceilingLight([x, x + size], [z, z + size], scale(tint, 26)),
      );
    }
  }
  return quads;
};

/**
 * A partition with a single doorway. Only one half is lit directly, so in the
 * other the indirect term is the whole image rather than a tint on top of one.
 */
const doorway = (): SceneDefinition => ({
  occluderGroups: [
    // The partition faces the default camera, which puts the doorway and the
    // dark half in the same frame.
    [
      ...boxBetween(vec3(0, 0, 0.485), vec3(0.55, 1, 0.515), WHITE),
      ...boxBetween(vec3(0.85, 0, 0.485), vec3(1, 1, 0.515), WHITE),
      ...boxBetween(vec3(0.55, 0.62, 0.485), vec3(0.85, 1, 0.515), WHITE),
    ],
    makeBox(vec3(0.33, 0.18, 0.72), vec3(0.13, 0.18, 0.13), 25, WHITE),
    [ceilingLight([0.15, 0.45], [0.14, 0.42], vec3(30, 26, 20))],
  ],
  // Only the lit half sees the amber wall, so the colour reaching the dark half
  // has bounced at least twice.
  closedWalls: room({ back: AMBER }),
});

/**
 * Cove lighting: the emitter faces the ceiling, so every surface below it is
 * reached by the bounce off the ceiling rather than by the source.
 */
const cove = (): SceneDefinition => ({
  occluderGroups: [
    [
      ...boxBetween(vec3(0.16, 0.6, 0.04), vec3(0.84, 0.64, 0.2), WHITE),
      ...boxBetween(vec3(0.16, 0.64, 0.19), vec3(0.84, 0.76, 0.2), WHITE),
    ],
    makeBox(vec3(0.32, 0.26, 0.55), vec3(0.1, 0.26, 0.1), 14, WHITE),
    makeBox(vec3(0.68, 0.15, 0.42), vec3(0.12, 0.15, 0.12), -22, WHITE),
    [
      // `u x v` is +Y, so the primary trace culls the emitter from below and
      // the lip hides it at low angles; pitched up, the eye looks into it.
      makeQuad(
        vec3(0.2, 0.645, 0.05),
        vec3(0, 0, 0.13),
        vec3(0.6, 0, 0),
        // Roughly twice the classic emitter's power: everything the eye sees
        // has lost an albedo factor on the ceiling first.
        emitter(vec3(34, 31, 25)),
      ),
    ],
  ],
  closedWalls: room({ front: AMBER, floor: SLATE }),
});

const PILLAR_HEIGHTS = [0.42, 0.22, 0.34, 0.18, 0.5, 0.26, 0.3, 0.44, 0.2];

/**
 * A grid of pillars under one broad ceiling emitter: overlapping penumbrae and
 * pillar-to-floor contact are where spatial reuse and the a-trous filter smear.
 */
const pillars = (): SceneDefinition => ({
  occluderGroups: [
    ...PILLAR_HEIGHTS.map((height, index) =>
      makeBox(
        vec3(
          0.22 + (index % 3) * 0.28,
          height / 2,
          0.22 + Math.floor(index / 3) * 0.28,
        ),
        vec3(0.07, height / 2, 0.07),
        index * 12,
        WHITE,
      ),
    ),
    [ceilingLight([0.2, 0.8], [0.2, 0.8], vec3(5, 4.6, 3.9))],
  ],
  closedWalls: room({ floor: SLATE, back: TEAL }),
});

const glassScene = (): SceneDefinition => ({
  occluderGroups: [
    makeBox(vec3(0.5, 0.04, 0.55), vec3(0.36, 0.04, 0.16), 0, WHITE),
    makeBox(vec3(0.24, 0.24, 0.14), vec3(0.075, 0.24, 0.035), -8, RED),
    makeBox(vec3(0.76, 0.2, 0.14), vec3(0.075, 0.2, 0.035), 8, TEAL),
    [ceilingLight([0.22, 0.78], [0.24, 0.76], vec3(7, 6.5, 5.8))],
  ],
  glassShapes: [
    {
      kind: "sphere",
      center: vec3(0.36, 0.25, 0.55),
      radius: 0.16,
      tint: vec3(0.96, 0.985, 1),
      ior: 1.52,
    },
    {
      kind: "box",
      center: vec3(0.66, 0.25, 0.55),
      halfExtents: vec3(0.095, 0.16, 0.1),
      tint: vec3(0.985, 0.97, 0.94),
      ior: 1.52,
    },
    {
      kind: "box",
      center: vec3(0.5, 0.35, 0.12),
      halfExtents: vec3(0.08, 0.34, 0.035),
      tint: vec3(1, 1, 1),
      ior: 1.52,
    },
  ],
  closedWalls: room({ floor: SLATE, left: RED, right: GREEN }),
});

/**
 * 0.06 nearer the back wall than the classic block: at its classic place it
 * stands on the line from the room centre to the window centre.
 */
const WINDOW_TALL_BLOCK_Z = 0.28;

const WINDOW_Y: readonly [number, number] = [0.3, 0.8];

const WINDOW_Z: readonly [number, number] = [0.25, 0.75];

const WINDOW_WALLS = room({ right: GREEN });
const WINDOW_MIRROR_WALLS = WINDOW_WALLS.slice(2, 4);

const windowShell = (): Quad[] => {
  const [y0, y1] = WINDOW_Y;
  const [z0, z1] = WINDOW_Z;
  const strip = (ya: number, yb: number, za: number, zb: number): Quad =>
    makeQuad(vec3(0, ya, za), vec3(0, yb - ya, 0), vec3(0, 0, zb - za), RED);
  return [
    ...WINDOW_WALLS.slice(0, 2),
    ...WINDOW_WALLS.slice(5),
    strip(0, y0, 0, 1),
    strip(y1, 1, 0, 1),
    strip(y0, y1, 0, z0),
    strip(y0, y1, z1, 1),
  ];
};

const WINDOW_ROOM_SCALE: SceneScale = { metresPerUnit: 5, referenceHeight: 0 };

const windowRoom = (): SceneDefinition => ({
  sky: {
    horizon: vec3(1.1, 1.15, 1.2),
    zenith: vec3(0.35, 0.6, 1.2),
    atmosphere: WINDOW_ROOM_SCALE,
  },
  sun: {
    irradiance: SOLAR_IRRADIANCE,
    azimuthDeg: -100,
    elevationDeg: 42,
  },
  occluderGroups: [
    ...blocks(WINDOW_TALL_BLOCK_Z),
    classicLight(),
    windowShell(),
  ],
  mesh: makeSceneMesh(mirrorMesh(WINDOW_MIRROR_WALLS)),
});

const GRASS = diffuse(vec3(0.22, 0.38, 0.14));
const STONE = diffuse(vec3(0.55, 0.53, 0.5));
const CLAY = diffuse(vec3(0.62, 0.3, 0.2));

const outdoorDaylight = (
  scale: SceneScale,
): { readonly sky: Sky; readonly sun: Sun } => ({
  sky: {
    horizon: vec3(1.0, 1.1, 1.25),
    zenith: vec3(0.28, 0.5, 1.1),
    atmosphere: scale,
  },
  sun: {
    irradiance: SOLAR_IRRADIANCE,
    azimuthDeg: -86,
    elevationDeg: 49,
  },
});

const OUTDOOR_SCALE: SceneScale = { metresPerUnit: 10, referenceHeight: 0 };

const outdoor = (): SceneDefinition => ({
  occluderGroups: [
    boxBetween(vec3(0.12, 0, 0.55), vec3(0.34, 0.3, 0.8), STONE),
    makeBox(vec3(0.62, 0.22, 0.3), vec3(0.09, 0.22, 0.09), 20, CLAY),
    makeBox(vec3(0.82, 0.12, 0.62), vec3(0.08, 0.12, 0.08), -15, STONE),
    boxBetween(vec3(0.2, 0, 0.1), vec3(0.8, 0.14, 0.16), STONE),
    // The ground is a big quad, last so a closest-hit ray reaches it first.
    [makeQuad(vec3(-4, 0, -4), vec3(0, 0, 9), vec3(9, 0, 0), GRASS)],
  ],
  diffuseSpheres: [
    {
      center: vec3(0.45, 0.14, 0.5),
      radius: 0.14,
      albedo: vec3(0.75, 0.72, 0.65),
    },
    {
      center: vec3(0.68, 0.08, 0.78),
      radius: 0.08,
      albedo: vec3(0.7, 0.25, 0.2),
    },
  ],
  ...outdoorDaylight(OUTDOOR_SCALE),
});

const SPHERE_FIELD_SCALE: SceneScale = {
  metresPerUnit: 10,
  referenceHeight: sphereFieldGroundY(0),
};

const sphereField = (): SceneDefinition => ({
  occluderGroups: [
    [
      makeQuad(
        vec3(-12, sphereFieldGroundY(-12), -12),
        vec3(0, sphereFieldGroundY(12) - sphereFieldGroundY(-12), 24),
        vec3(24, 0, 0),
        diffuse(vec3(0.29, 0.27, 0.21)),
      ),
    ],
  ],
  diffuseSpheres: [...sphereFieldLandmarks, ...makeSphereField().slice(0, 208)],
  glassShapes: sphereFieldGlass,
  ...outdoorDaylight(SPHERE_FIELD_SCALE),
});

const collectLights = (
  quads: readonly Quad[],
  mesh?: SceneMesh,
  world?: MeshWorld,
): LightRef[] => {
  const powers = quads.map((quad, quadIndex) => ({
    quadIndex,
    power: emittedPower(quad),
  }));
  const emissive: {
    quadIndex: number;
    power: number;
    meshEmitter?: MeshEmitter;
  }[] = powers.filter((entry) => entry.power > 0);
  const meshEmitters =
    world !== undefined && isInstancedScene({ world })
      ? collectWorldEmitters(world)
      : mesh === undefined
        ? []
        : collectMeshEmitters(mesh);
  meshEmitters.forEach((meshEmitter, index) => {
    emissive.push({
      quadIndex: quads.length + index,
      power: emittedPower(meshEmitter.geometry),
      meshEmitter,
    });
  });
  const total = emissive.reduce((sum, entry) => sum + entry.power, 0);
  if (total <= 0) return [];

  let running = 0;
  return emissive.map(({ power, ...light }, index) => {
    const selectPdf = power / total;
    running += selectPdf;
    return {
      ...light,
      selectPdf,
      // Guard against float drift so the last CDF entry is exactly 1.
      cdf: index === emissive.length - 1 ? 1 : running,
    };
  });
};

const clusterOf = (group: readonly Quad[], start: number): OccluderCluster => {
  const corners = group.flatMap(quadCorners);
  const reduce = (pick: (a: number, b: number) => number): Vec3 =>
    corners.reduce(
      (acc, c) => vec3(pick(acc.x, c.x), pick(acc.y, c.y), pick(acc.z, c.z)),
      corners[0] ?? vec3(0, 0, 0),
    );
  return {
    min: reduce(Math.min),
    max: reduce(Math.max),
    start,
    count: group.length,
  };
};

export const FURNACE_SPHERE = {
  center: vec3(0.5, 0.5, 0.5),
  radius: 0.3,
} as const;

const furnaceDefinition = (albedo: Vec3, skyColor: Vec3): SceneDefinition => ({
  occluderGroups: [],
  diffuseSpheres: [{ ...FURNACE_SPHERE, albedo }],
  sky: { horizon: skyColor, zenith: skyColor },
});

const SCENE_DEFINITIONS: Record<SceneVariant, () => SceneDefinition> = {
  classic: () => ({
    occluderGroups: [...blocks(), classicLight()],
    closedWalls: room({ left: RED, right: GREEN }),
  }),
  glassShapes: glassScene,
  manyLights: () => ({
    occluderGroups: [...blocks(), manyLights()],
    closedWalls: room({ left: RED, right: GREEN }),
  }),
  doorway,
  cove,
  pillars,
  windowRoom,
  outdoor,
  sphereField,
  whiteFurnace: () => furnaceDefinition(vec3(0.5, 0.5, 0.5), vec3(1, 1, 1)),
};

/** Equal to the shaders' `MIRROR_MATERIAL`; a glass shape's index + 1 stays below it. */
export const MIRROR_MATERIAL = 2048;

const assembleScene = ({
  occluderGroups,
  closedWalls,
  glassShapes = [],
  diffuseSpheres = [],
  sky = BLACK_SKY,
  sun = NO_SUN,
  mesh,
  world,
}: SceneDefinition): Scene => {
  if (glassShapes.length >= MIRROR_MATERIAL) {
    throw new RangeError(
      `${glassShapes.length} glass shapes reach the mirror's material index ${MIRROR_MATERIAL}`,
    );
  }
  const groups =
    closedWalls === undefined
      ? occluderGroups
      : [...occluderGroups, closedWalls];
  const quads = groups.flat();

  let start = 0;
  const clusters = groups.map((group) => {
    const cluster = clusterOf(group, start);
    start += group.length;
    return cluster;
  });

  return {
    quads,
    glassShapes,
    diffuseSpheres,
    lights: collectLights(quads, mesh, world),
    sky,
    sun,
    closed: closedWalls !== undefined,
    occluderCount: occluderGroups.flat().length,
    clusters,
    occluderClusterCount: occluderGroups.length,
    ...(mesh === undefined
      ? {}
      : { mesh, world: world ?? identityMeshWorld(mesh) }),
  };
};

/** One diffuse sphere under a uniform sky with the sun off. */
export const buildFurnaceScene = (albedo: Vec3, skyColor: Vec3): Scene =>
  assembleScene(furnaceDefinition(albedo, skyColor));

export const buildEmitterQuadScene = (
  origin: Vec3,
  u: Vec3,
  v: Vec3,
  emission: Vec3,
): Scene =>
  assembleScene({
    occluderGroups: [[makeQuad(origin, u, v, emitter(emission))]],
  });

export const buildFurnaceMeshScene = (albedo: Vec3, skyColor: Vec3): Scene =>
  assembleScene({
    occluderGroups: [],
    sky: { horizon: skyColor, zenith: skyColor },
    mesh: makeSceneMesh(
      icosphere(FURNACE_SPHERE.center, FURNACE_SPHERE.radius, 4, {
        albedo,
        emission: vec3(0, 0, 0),
      }),
    ),
  });

export const STAND_IN_SCALE: SceneScale = {
  metresPerUnit: 10,
  referenceHeight: 0,
};

export const buildMeshScene = (
  mesh: SceneMesh,
  occluderGroups: SceneDefinition["occluderGroups"] = [],
  closedWalls?: SceneDefinition["closedWalls"],
  scale: SceneScale = STAND_IN_SCALE,
): Scene =>
  assembleScene(
    closedWalls === undefined
      ? { occluderGroups, ...outdoorDaylight(scale), mesh }
      : { occluderGroups, closedWalls, mesh },
  );

export const buildMeshWorldScene = (
  world: MeshWorld,
  scale: SceneScale = STAND_IN_SCALE,
): Scene => {
  const [mesh] = world.prototypes;
  return assembleScene({
    occluderGroups: [],
    ...outdoorDaylight(scale),
    ...(mesh === undefined ? {} : { mesh }),
    world,
  });
};

export const CORNELL_KNOT_PEDESTAL_TOP = 0.22;

export const buildCornellKnotScene = (mesh: SceneMesh): Scene =>
  buildMeshScene(
    mesh,
    [
      boxBetween(
        vec3(0.25, 0, 0.32),
        vec3(0.75, CORNELL_KNOT_PEDESTAL_TOP, 0.72),
        WHITE,
      ),
      classicLight(),
    ],
    room({ left: RED, right: GREEN }),
  );

const MENGER_GROUND_Y = 0.22;

const MENGER_SCALE: SceneScale = {
  metresPerUnit: 10,
  referenceHeight: MENGER_GROUND_Y,
};

export const makeMengerSpongeMesh = (): TriangleMesh => {
  const size = 0.44;
  return mengerSponge(
    vec3(0.5, MENGER_GROUND_Y + size / 2, 0.5),
    size,
    3,
    CLAY,
    degToRad(25),
  );
};

export const buildMengerSpongeScene = (mesh: SceneMesh): Scene =>
  buildMeshScene(
    mesh,
    [
      [
        makeQuad(
          vec3(-4, MENGER_GROUND_Y, -4),
          vec3(0, 0, 9),
          vec3(9, 0, 0),
          STONE,
        ),
      ],
    ],
    undefined,
    MENGER_SCALE,
  );

const buildTimedDaylightScene = (
  mesh: SceneMesh,
  time: { sunDayOfYear: number; sunHour: number } & Location,
  scale: SceneScale,
): Scene => {
  const { sky, sun } = outdoorDaylight(scale);
  return assembleScene({
    occluderGroups: [],
    sky,
    sun: {
      ...sun,
      ...solarAngles(time.sunDayOfYear, time.sunHour, time),
    },
    mesh,
  });
};

export const buildSunsetDunesScene = (mesh: SceneMesh): Scene =>
  buildTimedDaylightScene(mesh, SUNSET_DUNES_TIME, SUNSET_DUNES_SCALE);

export const buildRooftopCityScene = (mesh: SceneMesh): Scene =>
  buildTimedDaylightScene(mesh, ROOFTOP_CITY_TIME, ROOFTOP_CITY_SCALE);

export const buildInstancingFixtureScene = (mesh: SceneMesh): Scene =>
  buildTimedDaylightScene(
    mesh,
    INSTANCING_FIXTURE_TIME,
    INSTANCING_FIXTURE_SCALE,
  );

export const buildStreetLowOccludersScene = (mesh: SceneMesh): Scene =>
  buildTimedDaylightScene(
    mesh,
    STREET_LOW_OCCLUDERS_TIME,
    STREET_LOW_OCCLUDERS_SCALE,
  );

export const buildGeneratedTerrainScene = (mesh: SceneMesh): Scene =>
  buildTimedDaylightScene(
    mesh,
    GENERATED_TERRAIN_TIME,
    GENERATED_TERRAIN_SCALE,
  );

export const buildFestivalShrineScene = (mesh: SceneMesh): Scene =>
  buildTimedDaylightScene(mesh, FESTIVAL_SHRINE_TIME, FESTIVAL_SHRINE_SCALE);

const packedQuadCount = (scene: Scene): number =>
  scene.quads.length + scene.lights.filter((light) => light.meshEmitter).length;

/** Bytes per storage binding: quads + lights + glass, clusters + mesh header, positions, shading. */
export type SceneBindingBytes = {
  readonly small: number;
  readonly clusters: number;
  readonly positions: number;
  readonly shading: number;
};

export const smallSceneLayout = (
  scene: Scene,
): { lightBase: number; glassBase: number; records: number } => {
  const lightBase = 1 + (packedQuadCount(scene) * QUAD_STRIDE_BYTES) / 16;
  const glassBase = lightBase + scene.lights.length;
  const glassRecords = glassRecordCount(scene);
  return {
    lightBase,
    glassBase,
    records: glassBase + (glassRecords * GLASS_SHAPE_STRIDE_BYTES) / 16,
  };
};

export const isInstancedScene = <S extends Pick<Scene, "world">>(
  scene: S,
): scene is S & { readonly world: MeshWorld } =>
  scene.world !== undefined &&
  !isFlatWorld(scene.world.prototypes, scene.world.instances);

export const scenePrototypes = (
  scene: Pick<Scene, "mesh" | "world">,
): readonly SceneMesh[] =>
  scene.world?.prototypes ?? (scene.mesh ? [scene.mesh] : []);

const clusterRecordCount = (scene: Scene): number => {
  if (scene.mesh === undefined) return scene.clusters.length;
  return isInstancedScene(scene)
    ? worldLayout(scene.world, scene.clusters.length).end
    : meshLayout(scene.mesh, scene.clusters.length).end;
};

export const storedTriangleCount = (scene: Scene): number =>
  scenePrototypes(scene).reduce(
    (total, { mesh }) => total + triangleCount(mesh),
    0,
  );

const logicalTriangleCount = ({ world }: Scene): number =>
  world?.instances.reduce((total, { prototypeId }) => {
    const prototype = world.prototypes[prototypeId];
    return (
      total + (prototype === undefined ? 0 : triangleCount(prototype.mesh))
    );
  }, 0) ?? 0;

export const sceneBindingBytes = (scene: Scene): SceneBindingBytes => ({
  small: Math.max(smallSceneLayout(scene).records, 1) * 16,
  clusters: Math.max(clusterRecordCount(scene), 1) * CLUSTER_STRIDE_BYTES,
  positions: Math.max(
    scenePrototypes(scene).reduce((n, mesh) => n + meshPositionBytes(mesh), 0),
    EMPTY_BINDING_BYTES,
  ),
  shading: Math.max(
    scenePrototypes(scene).reduce((n, mesh) => n + meshShadingBytes(mesh), 0),
    EMPTY_BINDING_BYTES,
  ),
});

export const meshSceneFitsDevice = (
  scene: Scene,
  limits: { maxStorageBufferBindingSize: number; maxBufferSize: number },
): string | null => {
  if (scene.mesh === undefined) return null;
  const bytes = sceneBindingBytes(scene);
  const largest = Math.max(
    bytes.small,
    bytes.clusters,
    bytes.positions,
    bytes.shading,
  );
  const limit = Math.min(
    limits.maxStorageBufferBindingSize,
    limits.maxBufferSize,
  );
  if (largest > limit) {
    return `The model needs ${(largest / 1048576).toFixed(0)} MiB in its largest GPU buffer; this device allows ${(limit / 1048576).toFixed(0)} MiB per buffer.`;
  }
  if (
    clusterRecordCount(scene) >= MESH_RECORD_LIMIT ||
    smallSceneLayout(scene).records >= MESH_RECORD_LIMIT ||
    storedTriangleCount(scene) >= MESH_RECORD_LIMIT ||
    logicalTriangleCount(scene) >= MESH_RECORD_LIMIT ||
    (isInstancedScene(scene) &&
      worldLayout(scene.world, scene.clusters.length).shadingRows >=
        MESH_RECORD_LIMIT) ||
    packedQuadCount(scene) >= MESH_RECORD_LIMIT
  ) {
    return "The model has more records than the shader can address.";
  }
  return null;
};

export const buildScene = (variant: SceneVariant): Scene =>
  assembleScene(SCENE_DEFINITIONS[variant]());

const glassRecordCount = (scene: Scene): number => {
  const count = shapeCount(scene);
  const { length } = buildSphereBvh(
    scene.diffuseSpheres,
    scene.glassShapes.length,
  );
  return length === 0 ? count : count + 1 + length;
};

export const packGlassShapes = (scene: Scene): ArrayBuffer => {
  const count = shapeCount(scene);
  const nodes = buildSphereBvh(scene.diffuseSpheres, scene.glassShapes.length);
  const records = Math.max(glassRecordCount(scene), 1);
  const buffer = new ArrayBuffer(records * GLASS_SHAPE_STRIDE_BYTES);
  const f32 = new Float32Array(buffer);
  scene.diffuseSpheres.forEach((sphere, index) => {
    const base =
      ((scene.glassShapes.length + index) * GLASS_SHAPE_STRIDE_BYTES) / 4;
    f32.set(
      [sphere.center.x, sphere.center.y, sphere.center.z, DIFFUSE_SPHERE_KIND],
      base,
    );
    f32.set([0, 0, 0, sphere.radius], base + 4);
    f32.set([sphere.albedo.x, sphere.albedo.y, sphere.albedo.z, 0], base + 8);
  });
  scene.glassShapes.forEach((shape, index) => {
    const base = (index * GLASS_SHAPE_STRIDE_BYTES) / 4;
    f32.set(
      [
        shape.center.x,
        shape.center.y,
        shape.center.z,
        shape.kind === "box" ? 1 : 0,
      ],
      base,
    );
    f32.set(
      shape.kind === "sphere"
        ? [0, 0, 0, shape.radius]
        : [shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z, 0],
      base + 4,
    );
    f32.set([shape.tint.x, shape.tint.y, shape.tint.z, shape.ior], base + 8);
  });
  if (nodes.length > 0) {
    const lanes = GLASS_SHAPE_STRIDE_BYTES / 4;
    // Escape offsets are relative to the first node; leaf indices address the original shapes.
    f32[count * lanes] = scene.glassShapes.length;
    nodes.forEach(({ lo, hi, end, indices }, index) => {
      const base = (count + 1 + index) * lanes;
      f32.set([lo.x, lo.y, lo.z, end], base);
      f32.set([hi.x, hi.y, hi.z, indices.length], base + 4);
      f32.set(indices, base + 8);
    });
  }
  return buffer;
};

export const packQuads = (scene: Scene): ArrayBuffer => {
  const buffer = new ArrayBuffer(packedQuadCount(scene) * QUAD_STRIDE_BYTES);
  const f32 = new Float32Array(buffer);
  const pack = (surface: PlanarSurface, i: number, triangle: boolean): void => {
    const base = (i * QUAD_STRIDE_BYTES) / 4;
    const write = (offset: number, v: Vec3, w: number): void => {
      f32[base + offset] = v.x;
      f32[base + offset + 1] = v.y;
      f32[base + offset + 2] = v.z;
      f32[base + offset + 3] = w;
    };
    write(0, surface.origin, surface.area);
    // Inverse squared edge lengths: `intersectQuad` needs them on every
    // ray/quad test, and the edges never change once packed.
    write(4, surface.u, 1 / dot(surface.u, surface.u));
    write(8, surface.v, 1 / dot(surface.v, surface.v));
    write(12, surface.normal, triangle ? 1 : 0);
    write(16, surface.material.albedo, 0);
    write(20, surface.material.emission, 0);
  };
  scene.quads.forEach((quad, i) => pack(quad, i, false));
  for (const light of scene.lights) {
    if (light.meshEmitter !== undefined) {
      pack(light.meshEmitter.geometry, light.quadIndex, true);
    }
  }
  return buffer;
};

export type SceneBuffers = {
  readonly small: ArrayBuffer;
  readonly clusters: ArrayBuffer;
  readonly positions: ArrayBuffer;
  readonly shading: ArrayBuffer;
  readonly rasterInstanceIds: Uint32Array<ArrayBuffer>;
  readonly rasterDraws: readonly MeshRasterDraw[];
};

const copyInto = (
  target: Uint8Array,
  source: ArrayBuffer,
  offset: number,
  bytes: number,
): void => {
  target.set(new Uint8Array(source, 0, bytes), offset);
};

const totalLightPower = (scene: Scene): number =>
  scene.lights.reduce((sum, { quadIndex, meshEmitter }) => {
    const surface = meshEmitter?.geometry ?? scene.quads[quadIndex];
    return surface === undefined ? sum : sum + emittedPower(surface);
  }, 0);

const packSmallScene = (scene: Scene): ArrayBuffer => {
  const { lightBase, glassBase, records } = smallSceneLayout(scene);
  const out = new Uint8Array(Math.max(records, 1) * 16);
  new Float32Array(out.buffer, 0, 3).set([
    lightBase,
    glassBase,
    totalLightPower(scene),
  ]);
  const quads = packQuads(scene);
  copyInto(out, quads, 16, quads.byteLength);
  copyInto(out, packLights(scene), lightBase * 16, scene.lights.length * 16);
  if (shapeCount(scene) > 0) {
    const glass = packGlassShapes(scene);
    copyInto(out, glass, glassBase * 16, glass.byteLength);
  }
  return out.buffer;
};

export const packSceneBuffers = (scene: Scene): SceneBuffers => {
  const clusterRecords = scene.clusters.length;
  const records = clusterRecordCount(scene);
  const clusters = new ArrayBuffer(Math.max(records, 1) * CLUSTER_STRIDE_BYTES);
  const f32 = new Float32Array(clusters);
  scene.clusters.forEach((cluster, i) => {
    const base = (i * CLUSTER_STRIDE_BYTES) / 4;
    // Counts ride in the w lanes as floats: small integers are exact, and the
    // vec4 layout is what every other GPU struct here uses.
    f32.set([cluster.min.x, cluster.min.y, cluster.min.z, cluster.start], base);
    f32.set(
      [cluster.max.x, cluster.max.y, cluster.max.z, cluster.count],
      base + 4,
    );
  });
  let positions = new ArrayBuffer(EMPTY_BINDING_BYTES);
  let shading = new ArrayBuffer(EMPTY_BINDING_BYTES);
  let rasterInstanceIds = Uint32Array.of(0);
  let rasterDraws: readonly MeshRasterDraw[] = scene.mesh
    ? [
        {
          triangles: triangleCount(scene.mesh.mesh),
          instances: 1,
          firstInstance: 0,
        },
      ]
    : [];
  if (scene.mesh && isInstancedScene(scene)) {
    const packed = packMeshWorld(
      scene.world,
      clusterRecords,
      scene.quads.length,
    );
    f32.set(packed.clusterRecords, (clusterRecords * CLUSTER_STRIDE_BYTES) / 4);
    if (packed.positions.byteLength > 0) positions = packed.positions.buffer;
    if (packed.shading.byteLength > 0) shading = packed.shading.buffer;
    rasterInstanceIds = packed.rasterInstanceIds;
    rasterDraws = packed.rasterDraws;
  } else if (scene.mesh) {
    const emitters = new Map<number, number>();
    for (const light of scene.lights) {
      if (light.meshEmitter !== undefined) {
        emitters.set(light.meshEmitter.triangleIndex, light.quadIndex);
      }
    }
    const packed = packMeshRegion(scene.mesh, clusterRecords, emitters);
    f32.set(packed.clusterRecords, (clusterRecords * CLUSTER_STRIDE_BYTES) / 4);
    if (packed.positions.byteLength > 0) positions = packed.positions.buffer;
    if (packed.shading.byteLength > 0) shading = packed.shading.buffer;
  }
  return {
    small: packSmallScene(scene),
    clusters,
    positions,
    shading,
    rasterInstanceIds,
    rasterDraws,
  };
};

export const packLights = (scene: Scene): ArrayBuffer => {
  const buffer = new ArrayBuffer(
    Math.max(scene.lights.length, 1) * LIGHT_STRIDE_BYTES,
  );
  const view = new DataView(buffer);
  scene.lights.forEach((light, i) => {
    const base = i * LIGHT_STRIDE_BYTES;
    view.setFloat32(base, light.quadIndex, true);
    view.setFloat32(base + 4, light.cdf, true);
    view.setFloat32(base + 8, light.selectPdf, true);
  });
  return buffer;
};

/** Distance from the box centre to the nearest interior wall, for camera clamping. */
export const sceneBounds = { min: vec3(0, 0, 0), max: vec3(1, 1, 1) } as const;

export const isInsideRoom = (point: Vec3, margin: number): boolean => {
  const lo = add(sceneBounds.min, vec3(margin, margin, margin));
  const hi = sub(sceneBounds.max, vec3(margin, margin, margin));
  return (
    point.x >= lo.x &&
    point.y >= lo.y &&
    point.z >= lo.z &&
    point.x <= hi.x &&
    point.y <= hi.y &&
    point.z <= hi.z
  );
};

export const quadCorners = (quad: Quad): Vec3[] => [
  quad.origin,
  add(quad.origin, quad.u),
  add(quad.origin, add(quad.u, quad.v)),
  add(quad.origin, quad.v),
];
