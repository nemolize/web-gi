import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

const SEGMENTS = 32;
const DOME_BANDS = 8;

// Metres above ground: https://de.wikipedia.org/wiki/Berliner_Fernsehturm
export const TV_TOWER = {
  foot: { radius: 16, height: 20 },
  shaft: { bottomRadius: 8, topRadius: 4.5, height: 248.78 },
  sphere: { radius: 16, centre: 213.78 },
  antenna: { bottomRadius: 2, topRadius: 1, top: 368.03 },
};

// The dome's width, total height and cross: https://de.wikipedia.org/wiki/Berliner_Dom
// No source gives the rest; chosen by eye from the silhouette.
export const CATHEDRAL = {
  dome: { radius: 16.5, springs: 55, rise: 19 },
  lantern: { radius: 4 },
  cross: { bottomRadius: 1.2, topRadius: 0.4, height: 15 },
  top: 98,
};

type ProfilePoint = readonly [radius: number, height: number];

const revolve = (
  profile: readonly ProfilePoint[],
  [x, y]: readonly [number, number],
  material: number,
): Layer[] => {
  const corner = ([radius, height]: ProfilePoint, step: number) => {
    const angle = ((step % SEGMENTS) * 2 * Math.PI) / SEGMENTS;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle), height];
  };
  return profile.slice(1).flatMap((upper, band) => {
    const lower = profile[band] ?? upper;
    return Array.from({ length: SEGMENTS }, (_, step) => {
      const vertices = [
        ...corner(lower, step),
        ...corner(lower, step + 1),
        ...corner(upper, step + 1),
        ...corner(upper, step),
      ];
      // A ring of no radius is one point, leaving a single triangle.
      return [
        ...(lower[0] > 0 ? [soupTriangle(vertices, 0, 1, 2)] : []),
        ...(upper[0] > 0 ? [soupTriangle(vertices, 0, 2, 3)] : []),
      ].map((triangle) => ({ material, triangle }));
    }).flat();
  });
};

// From the rim to the pole, which a negative `rise` puts below it.
const halfEllipse = (
  radius: number,
  springs: number,
  rise: number,
): ProfilePoint[] =>
  Array.from({ length: DOME_BANDS + 1 }, (_, i): ProfilePoint => {
    const latitude = (i * Math.PI) / (2 * DOME_BANDS);
    return [
      i === DOME_BANDS ? 0 : radius * Math.cos(latitude),
      springs + rise * Math.sin(latitude),
    ];
  });

export const tvTowerLayers = (
  at: readonly [number, number],
  concrete: number,
  steel: number,
): Layer[] => {
  const { foot, shaft, sphere, antenna } = TV_TOWER;
  const shaftRadius = (height: number) =>
    shaft.bottomRadius +
    ((shaft.topRadius - shaft.bottomRadius) * height) / shaft.height;
  const lower = halfEllipse(
    sphere.radius,
    sphere.centre,
    -sphere.radius,
  ).reverse();
  const upper = halfEllipse(sphere.radius, sphere.centre, sphere.radius);
  return [
    ...revolve(
      [
        [foot.radius, 0],
        [shaftRadius(foot.height), foot.height],
      ],
      at,
      concrete,
    ),
    ...revolve(
      [
        [shaft.bottomRadius, 0],
        [shaft.topRadius, shaft.height],
        [0, shaft.height],
      ],
      at,
      concrete,
    ),
    ...revolve([...lower, ...upper.slice(1)], at, steel),
    ...revolve(
      [
        [antenna.bottomRadius, shaft.height],
        [antenna.topRadius, antenna.top],
        [0, antenna.top],
      ],
      at,
      steel,
    ),
  ];
};

export const cathedralDomeLayers = (
  at: readonly [number, number],
  roof: number,
  stone: number,
  copper: number,
  gilt: number,
): Layer[] => {
  const { dome, lantern, cross, top } = CATHEDRAL;
  const apex = dome.springs + dome.rise;
  const crossFoot = top - cross.height;
  return [
    ...revolve(
      [
        [dome.radius, roof],
        [dome.radius, dome.springs],
      ],
      at,
      stone,
    ),
    ...revolve(halfEllipse(dome.radius, dome.springs, dome.rise), at, copper),
    // Starts below the apex so that no gap shows around it.
    ...revolve(
      [
        [lantern.radius, apex - lantern.radius],
        [lantern.radius, crossFoot],
        [0, crossFoot],
      ],
      at,
      copper,
    ),
    ...revolve(
      [
        [cross.bottomRadius, crossFoot],
        [cross.topRadius, top],
        [0, top],
      ],
      at,
      gilt,
    ),
  ];
};
