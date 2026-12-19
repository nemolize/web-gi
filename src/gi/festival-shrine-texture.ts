import type { MeshTexture, MeshTile } from "@/gi/mesh-texture";
import { linearToSrgb } from "@/gi/tone";

const SIDE = 128;
const ATLAS_SIDE = 512;
const COLUMNS = ATLAS_SIDE / SIDE;

type Rgb = readonly [number, number, number];
type Canvas = Float32Array;

type Generator = (random: () => number) => Canvas;

export type PlantTileSpec = {
  readonly name: string;
  readonly metres: number;
  readonly masked: boolean;
  readonly generate: Generator;
};

const seeded = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const lattice = (ix: number, iy: number, seed: number): number => {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const periodicNoise = (
  x: number,
  y: number,
  period: [number, number],
  seed: number,
) => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const wrap = (i: number, p: number): number => ((i % p) + p) % p;
  const at = (dx: number, dy: number): number =>
    lattice(wrap(x0 + dx, period[0]), wrap(y0 + dy, period[1]), seed);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = at(0, 0) * (1 - sx) + at(1, 0) * sx;
  const bottom = at(0, 1) * (1 - sx) + at(1, 1) * sx;
  return top * (1 - sy) + bottom * sy;
};

const fbm = (
  u: number,
  v: number,
  cells: [number, number],
  octaves: number,
  seed: number,
): number => {
  let sum = 0;
  let weight = 0;
  for (let o = 0; o < octaves; o++) {
    const scale = 2 ** o;
    const period: [number, number] = [cells[0] * scale, cells[1] * scale];
    const amplitude = 0.5 ** o;
    sum +=
      amplitude * periodicNoise(u * period[0], v * period[1], period, seed + o);
    weight += amplitude;
  }
  return sum / weight;
};

const newCanvas = (underlay: Rgb | undefined): Canvas => {
  const canvas = new Float32Array(SIDE * SIDE * 4);
  if (underlay !== undefined)
    for (let i = 0; i < SIDE * SIDE; i++)
      canvas.set([underlay[0], underlay[1], underlay[2], 1], i * 4);
  return canvas;
};

const paint = (canvas: Canvas, x: number, y: number, colour: Rgb): void => {
  const at = (((y + SIDE) % SIDE) * SIDE + ((x + SIDE) % SIDE)) * 4;
  canvas.set([colour[0], colour[1], colour[2], 1], at);
};

type Stamp = {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly angle: number;
  readonly colour: Rgb;
  readonly rib: number;
};

const stamp = (
  canvas: Canvas,
  { cx, cy, rx, ry, angle, colour, rib }: Stamp,
): void => {
  const reach = Math.ceil(Math.max(rx, ry)) + 1;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const along = (dx * cos + dy * sin) / rx;
      const across = (-dx * sin + dy * cos) / ry;
      const taper = 1 - Math.abs(along) * 0.35;
      if (along * along + (across / taper) ** 2 > 1) continue;
      const lift = 1 + rib * Math.max(0, 1 - Math.abs(across) * 5);
      paint(canvas, Math.round(cx + dx), Math.round(cy + dy), [
        colour[0] * lift,
        colour[1] * lift,
        colour[2] * lift,
      ]);
    }
};

const scaled = (colour: Rgb, factor: number): Rgb => [
  colour[0] * factor,
  colour[1] * factor,
  colour[2] * factor,
];

type Foliage = {
  readonly palette: readonly Rgb[];
  readonly underlay: Rgb | undefined;
  readonly count: number;
  readonly length: number;
  readonly width: number;
  readonly rib: number;
  readonly density: number;
};

const foliage =
  (spec: Foliage): Generator =>
  (random) => {
    const canvas = newCanvas(spec.underlay);
    const stamps: Stamp[] = Array.from({ length: spec.count }, () => {
      const shade = 0.55 + random() * 0.75;
      const base = spec.palette[Math.floor(random() * spec.palette.length)];
      return {
        cx: random() * SIDE,
        cy: random() * SIDE,
        rx: spec.length * (0.7 + random() * 0.6),
        ry: spec.width * (0.7 + random() * 0.6),
        angle: random() * Math.PI * 2,
        colour: scaled(base ?? spec.palette[0] ?? [0.1, 0.1, 0.1], shade),
        rib: spec.rib,
      };
    });
    stamps
      .sort((a, b) => a.colour[1] - b.colour[1])
      .forEach((s) => {
        stamp(canvas, s);
      });
    return canvas;
  };

const blades =
  (palette: readonly Rgb[], underlay: Rgb, count: number, reach: number) =>
  (random: () => number): Canvas => {
    const canvas = newCanvas(underlay);
    for (let i = 0; i < count; i++) {
      const x = random() * SIDE;
      const y = random() * SIDE;
      const lean = (random() - 0.5) * 0.5;
      const length = reach * (0.5 + random());
      const base = palette[Math.floor(random() * palette.length)] ?? underlay;
      const shade = 0.6 + random() * 0.8;
      for (let s = 0; s < length; s++) {
        const tip = s / length;
        paint(
          canvas,
          Math.round(x + lean * s),
          Math.round(y - s),
          scaled(base, shade * (0.7 + 0.5 * tip)),
        );
      }
    }
    return canvas;
  };

const BARK: Rgb = [0.14, 0.1, 0.09];

const bark: Generator = () => {
  const canvas = newCanvas(undefined);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const u = x / SIDE;
      const v = y / SIDE;
      const ridges = fbm(u, v, [9, 2], 3, 11);
      const crack = Math.abs(fbm(u, v, [6, 1], 2, 29) - 0.5) < 0.04 ? 0.35 : 1;
      paint(canvas, x, y, scaled(BARK, (0.45 + ridges * 1.1) * crack));
    }
  return canvas;
};

const CANE: Rgb = [0.2, 0.32, 0.1];

const cane: Generator = () => {
  const canvas = newCanvas(undefined);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const streak = fbm(x / SIDE, y / SIDE, [14, 1], 2, 41);
      const node = Math.abs((y % 64) - 32) > 28 ? 0.55 : 1;
      paint(canvas, x, y, scaled(CANE, (0.7 + streak * 0.6) * node));
    }
  return canvas;
};

const mottled =
  (low: Rgb, high: Rgb, cells: number): Generator =>
  () => {
    const canvas = newCanvas(undefined);
    for (let y = 0; y < SIDE; y++)
      for (let x = 0; x < SIDE; x++) {
        const t = fbm(x / SIDE, y / SIDE, [cells, cells], 4, 53);
        paint(canvas, x, y, [
          low[0] + (high[0] - low[0]) * t,
          low[1] + (high[1] - low[1]) * t,
          low[2] + (high[2] - low[2]) * t,
        ]);
      }
    return canvas;
  };

const blossom = (petal: Rgb, shadow: Rgb): Generator =>
  foliage({
    palette: [petal, scaled(petal, 1.1), [0.1, 0.2, 0.05]],
    underlay: shadow,
    count: 520,
    length: 6,
    width: 5,
    rib: 0,
    density: 0,
  });

export const PLANT_TILES: readonly PlantTileSpec[] = [
  {
    name: "blossom",
    metres: 1.6,
    masked: false,
    generate: blossom([0.86, 0.6, 0.68], [0.3, 0.15, 0.18]),
  },
  {
    name: "blossomB",
    metres: 1.6,
    masked: false,
    generate: blossom([0.9, 0.7, 0.74], [0.32, 0.18, 0.2]),
  },
  {
    name: "blossomC",
    metres: 1.6,
    masked: false,
    generate: blossom([0.8, 0.5, 0.6], [0.28, 0.12, 0.16]),
  },
  {
    name: "maple",
    metres: 1.6,
    masked: true,
    generate: foliage({
      palette: [
        [0.55, 0.12, 0.05],
        [0.7, 0.25, 0.04],
        [0.35, 0.04, 0.03],
      ],
      underlay: undefined,
      count: 420,
      length: 9,
      width: 6,
      rib: 0.5,
      density: 0.15,
    }),
  },
  {
    name: "cedar",
    metres: 1.4,
    masked: true,
    generate: foliage({
      palette: [
        [0.04, 0.09, 0.06],
        [0.07, 0.14, 0.07],
        [0.03, 0.06, 0.05],
      ],
      underlay: undefined,
      count: 900,
      length: 10,
      width: 1.6,
      rib: 0.6,
      density: 0.1,
    }),
  },
  {
    name: "grass",
    metres: 0.6,
    masked: false,
    generate: blades(
      [
        [0.12, 0.2, 0.07],
        [0.2, 0.3, 0.08],
        [0.1, 0.17, 0.05],
      ],
      [0.05, 0.08, 0.03],
      700,
      34,
    ),
  },
  {
    name: "reed",
    metres: 0.8,
    masked: false,
    generate: blades(
      [
        [0.25, 0.3, 0.12],
        [0.35, 0.36, 0.14],
        [0.2, 0.26, 0.09],
      ],
      [0.1, 0.12, 0.05],
      600,
      46,
    ),
  },
  { name: "bambooCane", metres: 0.5, masked: false, generate: cane },
  { name: "trunk", metres: 1.2, masked: false, generate: bark },
  {
    name: "hill",
    metres: 8,
    masked: false,
    generate: mottled([0.03, 0.06, 0.045], [0.08, 0.13, 0.08], 6),
  },
];

const toByte = (linear: number): number =>
  Math.round(Math.min(1, Math.max(0, linearToSrgb(Math.min(1, linear)))) * 255);

const maskedAlpha = (canvas: Canvas, density: number, index: number): void => {
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const at = (y * SIDE + x) * 4;
      const covered = (canvas[at + 3] ?? 0) > 0;
      const gap = fbm(x / SIDE, y / SIDE, [8, 8], 3, 97 + index) < density;
      canvas[at + 3] = covered && !gap ? 1 : 0;
    }
};

export type PlantAtlas = {
  readonly atlasSide: number;
  readonly atlas: Uint8Array;
  readonly tiles: ReadonlyMap<string, MeshTile>;
  readonly metres: ReadonlyMap<string, number>;
};

export const buildPlantAtlas = (seed: number): PlantAtlas => {
  const atlas = new Uint8Array(ATLAS_SIDE * ATLAS_SIDE * 4);
  const tiles = new Map<string, MeshTile>();
  const metres = new Map<string, number>();
  PLANT_TILES.forEach((spec, index) => {
    const canvas = spec.generate(seeded(seed + index * 7919));
    if (spec.masked) maskedAlpha(canvas, 0.22, index);
    const x0 = (index % COLUMNS) * SIDE;
    const y0 = Math.floor(index / COLUMNS) * SIDE;
    for (let y = 0; y < SIDE; y++)
      for (let x = 0; x < SIDE; x++) {
        const from = (y * SIDE + x) * 4;
        const to = ((y0 + y) * ATLAS_SIDE + x0 + x) * 4;
        atlas.set(
          [
            toByte(canvas[from] ?? 0),
            toByte(canvas[from + 1] ?? 0),
            toByte(canvas[from + 2] ?? 0),
            spec.masked ? Math.round((canvas[from + 3] ?? 0) * 255) : 255,
          ],
          to,
        );
      }
    tiles.set(spec.name, {
      x: x0,
      y: y0,
      width: SIDE,
      height: SIDE,
      masked: spec.masked,
    });
    metres.set(spec.name, spec.metres);
  });
  return { atlasSide: ATLAS_SIDE, atlas, tiles, metres };
};

export const planarUvs = (
  positions: readonly number[],
  materialIds: readonly number[],
  metresOf: (materialId: number) => number | undefined,
): Float32Array => {
  const uvs = new Float32Array(materialIds.length * 6);
  materialIds.forEach((id, t) => {
    const size = metresOf(id);
    if (size === undefined) return;
    const p = (corner: number, axis: number): number =>
      positions[t * 9 + corner * 3 + axis] ?? 0;
    const e1 = [0, 1, 2].map((a) => p(1, a) - p(0, a));
    const e2 = [0, 1, 2].map((a) => p(2, a) - p(0, a));
    const normal = [
      (e1[1] ?? 0) * (e2[2] ?? 0) - (e1[2] ?? 0) * (e2[1] ?? 0),
      (e1[2] ?? 0) * (e2[0] ?? 0) - (e1[0] ?? 0) * (e2[2] ?? 0),
      (e1[0] ?? 0) * (e2[1] ?? 0) - (e1[1] ?? 0) * (e2[0] ?? 0),
    ].map(Math.abs);
    const [nx = 0, ny = 0, nz = 0] = normal;
    const [uAxis, vAxis] =
      ny >= nx && ny >= nz ? [0, 2] : nx >= nz ? [2, 1] : [0, 1];
    for (let c = 0; c < 3; c++) {
      uvs[t * 6 + c * 2] = p(c, uAxis ?? 0) / size;
      uvs[t * 6 + c * 2 + 1] = p(c, vAxis ?? 0) / size;
    }
  });
  return uvs;
};

export const plantTexture = (
  atlas: PlantAtlas,
  positions: readonly number[],
  materialIds: readonly number[],
  materialNames: readonly string[],
): MeshTexture => ({
  uvs: planarUvs(positions, materialIds, (id) =>
    atlas.metres.get(materialNames[id] ?? ""),
  ),
  atlasSide: atlas.atlasSide,
  atlas: atlas.atlas,
  tiles: materialNames.map((name) => atlas.tiles.get(name)),
});
