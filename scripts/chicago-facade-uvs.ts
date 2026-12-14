import type { Point, Polygon } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";

export type Uv = readonly [number, number, number, number, number, number];
/** The metres one texture image covers. */
export type Span = {
  readonly widthMetres: number;
  readonly heightMetres: number;
};

const key = ([x, y]: Point): string => `${String(x)},${String(y)}`;

/** Each edge of a polygon by its ends, with its ring's metres up to it. */
const ringEdges = (polygon: Polygon) =>
  new Map(
    polygon.flatMap((ring) => {
      let along = 0;
      const edges = ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length] ?? a;
        const edge = { a, b, along };
        along += Math.hypot(b[0] - a[0], b[1] - a[1]);
        return edge;
      });
      return edges.map((edge) => [
        `${key(edge.a)}|${key(edge.b)}`,
        { ...edge, perimeter: along },
      ]);
    }),
  );

const uvOf = ([a = 0, b = 0, c = 0, d = 0, e = 0, f = 0]: number[]): Uv => [
  a,
  b,
  c,
  d,
  e,
  f,
];

const corners = ({ triangle: { corners: c } }: Layer) =>
  [0, 3, 6].map((i) => ({
    x: c[i] ?? 0,
    y: c[i + 1] ?? 0,
    z: c[i + 2] ?? 0,
  }));

export const roofUv = (layer: Layer, { widthMetres, heightMetres }: Span): Uv =>
  uvOf(
    corners(layer).flatMap(({ x, y }) => [x / widthMetres, y / heightMetres]),
  );

/** Coordinates for the walls extruded from `polygon`. */
export const wallUvs = (
  polygon: Polygon,
  { widthMetres, heightMetres }: Span,
): ((layer: Layer) => Uv) => {
  const edges = ringEdges(polygon);
  return (layer) => {
    const points = corners(layer);
    // A wall triangle's footprint is one edge of a ring.
    const edge = points
      .flatMap((a) =>
        points.map((b) => edges.get(`${key([a.x, a.y])}|${key([b.x, b.y])}`)),
      )
      .find((found) => found !== undefined);
    if (!edge) throw new Error("A wall does not stand on the footprint");
    const {
      a: [ax, ay],
      b: [bx, by],
      along,
      perimeter,
    } = edge;
    const length = Math.hypot(bx - ax, by - ay) || 1;
    // A whole number of tiles round the ring, so that it closes without a seam.
    const tiles = Math.max(1, Math.round(perimeter / widthMetres));
    return uvOf(
      points.flatMap(({ x, y, z }) => [
        ((along + ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length) /
          perimeter) *
          tiles,
        z / heightMetres,
      ]),
    );
  };
};
