import { describe, expect, it } from "vitest";

import type { Projection } from "./nyc-geojson";
import { readBuildings } from "./sf-buildings";

const metres: Projection = (lon, lat) => [lon * 1000, lat * 1000];

const feature = (properties: object) => ({
  type: "Feature",
  properties,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ],
  },
});

const read = (...properties: object[]) =>
  readBuildings(
    { type: "FeatureCollection", features: properties.map(feature) },
    metres,
  );

describe("DataSF footprint input", () => {
  it("reads string heights through the given projection", () => {
    expect(
      read({ sf16_bldgid: "201006.0000001", median_1st_m: "73.26" }),
    ).toMatchObject([
      {
        id: "201006.0000001",
        centre: [500, 500],
        roofElevationMetres: 73.26,
      },
    ]);
  });

  it.each([
    ["an empty height", { sf16_bldgid: "a", median_1st_m: "" }],
    ["a missing height", { sf16_bldgid: "a" }],
    ["a missing ID", { median_1st_m: "1" }],
  ])("rejects %s", (_, properties) => {
    expect(() => read(properties)).toThrow();
  });

  it("rejects a repeated ID", () => {
    const one = { sf16_bldgid: "a", median_1st_m: "1" };

    expect(() => read(one, one)).toThrow("Duplicate");
  });
});
