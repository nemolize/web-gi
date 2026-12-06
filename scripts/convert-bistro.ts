import { convertObj, type Triplet } from "./convert-obj";

const USAGE = `Convert the Amazon Lumberyard Bistro exterior (OBJ + MTL + textures) into the mesh file the renderer loads.

  node scripts/run-ts.mjs scripts/convert-bistro.ts <exterior.obj> <exterior.mtl> <out.wgmb> [targetTriangles=250000]

Prints the manifest fields (bytes, sha256) to record next to the published URL.
The MTL's ..\\BuildingTextures, ..\\PropTextures and ..\\OtherTextures paths must resolve next to the MTL's directory.
Bistro: Amazon Lumberyard, via the McGuire Computer Graphics Archive, CC BY 4.0. This conversion decimates
the geometry, packs the base colour and mask textures into one small atlas
and gives each material without a texture an approximate colour.`;

const MODEL_SPAN = 2;
const GROUND_Y = 0;
const MODEL_CENTRE_XZ = 0.5;

const PALETTE: readonly (readonly [RegExp, Triplet])[] = [
  [/glass|window|mirror/i, [0.55, 0.62, 0.65]],
  [/leaf|leaves|foliage|buxus|plant|grass|tree|vine|bush/i, [0.18, 0.32, 0.1]],
  [
    /cobble|pavement|street|asphalt|road|stone|concrete|curb/i,
    [0.38, 0.36, 0.33],
  ],
  [/brick/i, [0.5, 0.26, 0.2]],
  [
    /wood|door|panel|chair|table|shutter|barrel|crate|board/i,
    [0.42, 0.28, 0.16],
  ],
  [
    /metal|iron|steel|lamp|pipe|rail|chrome|aluminium|copper/i,
    [0.35, 0.35, 0.37],
  ],
  [/roof|tile|slate|zinc/i, [0.33, 0.3, 0.3]],
  [/plaster|wall|paint|stucco|facade|trim/i, [0.68, 0.62, 0.52]],
  [/cloth|awning|flag|fabric|umbrella|canvas/i, [0.6, 0.18, 0.15]],
];
const FALLBACK_COLOUR: Triplet = [0.5, 0.48, 0.45];

const colourFor = (name: string): Triplet =>
  PALETTE.find(([pattern]) => pattern.test(name))?.[1] ?? FALLBACK_COLOUR;

const placeBistro = (positions: Float32Array): void => {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    lo[axis] = Math.min(lo[axis] ?? 0, positions[i] ?? 0);
    hi[axis] = Math.max(hi[axis] ?? 0, positions[i] ?? 0);
  }
  const span = Math.max(
    (hi[0] ?? 0) - (lo[0] ?? 0),
    (hi[2] ?? 0) - (lo[2] ?? 0),
  );
  const scale = MODEL_SPAN / span;
  const centre = [
    ((lo[0] ?? 0) + (hi[0] ?? 0)) / 2,
    lo[1] ?? 0,
    ((lo[2] ?? 0) + (hi[2] ?? 0)) / 2,
  ];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    const placed = ((positions[i] ?? 0) - (centre[axis] ?? 0)) * scale;
    positions[i] = placed + (axis === 1 ? GROUND_Y : MODEL_CENTRE_XZ);
  }
};

export const main = (args: readonly string[]): Promise<void> =>
  convertObj(args, {
    usage: USAGE,
    targetTriangles: 250000,
    place: placeBistro,
    colourFor,
    textures: true,
  });
