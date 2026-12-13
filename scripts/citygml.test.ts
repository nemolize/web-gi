import { describe, expect, it } from "vitest";

import { readCityGml } from "./citygml";

const SRS = "urn:adv:crs:TEST";
const SQUARE = "0 0 0 4 0 0 4 4 0 0 4 0 0 0 0";

const surface = (kind: string, posList = SQUARE) => `
  <bldg:boundedBy><bldg:${kind}><bldg:lod2MultiSurface><gml:MultiSurface>
    <gml:surfaceMember><gml:Polygon>
      <gml:exterior><gml:LinearRing>
        <gml:posList>${posList}</gml:posList>
      </gml:LinearRing></gml:exterior>
    </gml:Polygon></gml:surfaceMember>
  </gml:MultiSurface></bldg:lod2MultiSurface></bldg:${kind}></bldg:boundedBy>`;

const document = (body: string, srs = SRS) => `
  <core:CityModel
    xmlns:core="http://www.opengis.net/citygml/1.0"
    xmlns:bldg="http://www.opengis.net/citygml/building/1.0"
    xmlns:gml="http://www.opengis.net/gml">
    <gml:boundedBy><gml:Envelope srsName="${srs}"/></gml:boundedBy>
    <core:cityObjectMember><bldg:Building gml:id="B1">${body}
    </bldg:Building></core:cityObjectMember>
  </core:CityModel>`;

const part = (body: string) =>
  `<bldg:consistsOfBuildingPart><bldg:BuildingPart gml:id="P">${body}</bldg:BuildingPart></bldg:consistsOfBuildingPart>`;

describe("readCityGml", () => {
  it("reads the roofs and walls of every part of a building", () => {
    const xml = document(
      part(surface("RoofSurface")) + part(surface("WallSurface")),
    );
    const [building, ...others] = readCityGml(xml, SRS);
    expect(others).toEqual([]);
    expect(building?.id).toBe("B1");
    expect(building?.polygons.map((p) => p.surface)).toEqual(["roof", "wall"]);
    expect(building?.polygons[0]?.rings).toEqual([
      [
        [0, 0, 0],
        [4, 0, 0],
        [4, 4, 0],
        [0, 4, 0],
      ],
    ]);
  });

  it("drops closure and ground surfaces", () => {
    const xml = document(
      surface("ClosureSurface") +
        surface("WallSurface") +
        surface("GroundSurface"),
    );
    expect(readCityGml(xml, SRS)[0]?.polygons).toHaveLength(1);
  });

  it.each([
    [
      "a posList that is not 3D points",
      document(surface("WallSurface", "0 0 0 1 1")),
      /not a list of 3D points/,
    ],
    [
      "an open ring",
      document(surface("WallSurface", "0 0 0 4 0 0 4 4 0 0 4 0")),
      /open or under three corners/,
    ],
    [
      "another coordinate system",
      document(surface("WallSurface"), "urn:adv:crs:OTHER"),
      /Unexpected srsName/,
    ],
    [
      "a surface type it does not know",
      document(surface("OuterFloorSurface")),
      /unexpected OuterFloorSurface/,
    ],
    [
      "a building with no roof or wall",
      document(surface("GroundSurface")),
      /no roof or wall surface/,
    ],
    [
      "a truncated document",
      document(surface("WallSurface")).slice(0, -30),
      /unclosed tag/,
    ],
  ])("stops on %s", (_, xml, message) => {
    expect(() => readCityGml(xml, SRS)).toThrow(message);
  });
});
