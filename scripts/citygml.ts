import { SaxesParser } from "saxes";

const BUILDING_NS = "http://www.opengis.net/citygml/building/1.0";
const GML_NS = "http://www.opengis.net/gml";
// ClosureSurface joins the parts of a building; GroundSurface faces the earth.
const HIDDEN_SURFACES = new Set(["ClosureSurface", "GroundSurface"]);
const SURFACES = new Map<string, "roof" | "wall">([
  ["RoofSurface", "roof"],
  ["WallSurface", "wall"],
]);

export type Vertex = readonly [number, number, number];

export type CityPolygon = {
  readonly surface: "roof" | "wall";
  /** The exterior ring first, then the holes; no closing point. */
  readonly rings: readonly (readonly Vertex[])[];
};

export type CityBuilding = {
  readonly id: string;
  readonly polygons: readonly CityPolygon[];
};

const parseRing = (text: string, id: string): Vertex[] => {
  const values = text.trim().split(/\s+/).map(Number);
  if (values.length % 3 !== 0 || !values.every(Number.isFinite)) {
    throw new Error(`${id} has a posList that is not a list of 3D points`);
  }
  const points = Array.from({ length: values.length / 3 }, (_, i): Vertex => [
    values[i * 3] ?? 0,
    values[i * 3 + 1] ?? 0,
    values[i * 3 + 2] ?? 0,
  ]);
  const first = points[0];
  const last = points.pop();
  if (points.length < 3 || !first?.every((v, axis) => v === last?.[axis])) {
    throw new Error(`${id} has a ring that is open or under three corners`);
  }
  return points;
};

export const readCityGml = (xml: string, srsName: string): CityBuilding[] => {
  const parser = new SaxesParser({ xmlns: true });
  const buildings: CityBuilding[] = [];
  let srsFound = false;
  let id: string | undefined;
  let polygons: CityPolygon[] = [];
  let surface: CityPolygon["surface"] | undefined;
  let rings: Vertex[][] | undefined;
  let posList: string | undefined;
  let ringRead = false;

  parser.on("opentag", ({ uri, local, attributes }) => {
    const srs = attributes["srsName"]?.value;
    if (srs !== undefined) {
      if (srs !== srsName) throw new Error(`Unexpected srsName ${srs}`);
      srsFound = true;
    }
    if (uri === BUILDING_NS) {
      if (local === "Building") {
        const found = Object.values(attributes).find(
          (a) => a.uri === GML_NS && a.local === "id",
        )?.value;
        if (found === undefined) throw new Error("A Building has no gml:id");
        id = found;
        polygons = [];
      } else if (/^[A-Z]\w*Surface$/.test(local)) {
        surface = SURFACES.get(local);
        if (surface === undefined && !HIDDEN_SURFACES.has(local)) {
          throw new Error(`${id ?? "A building"} has an unexpected ${local}`);
        }
      }
    } else if (uri === GML_NS && surface !== undefined) {
      if (local === "Polygon") rings = [];
      else if (local === "LinearRing") ringRead = false;
      else if (local === "posList") posList = "";
    }
  });
  parser.on("text", (text) => {
    if (posList !== undefined) posList += text;
  });
  parser.on("closetag", ({ uri, local }) => {
    if (uri === BUILDING_NS) {
      if (SURFACES.has(local)) surface = undefined;
      if (local !== "Building" || id === undefined) return;
      if (polygons.length === 0) {
        throw new Error(`${id} has no roof or wall surface`);
      }
      buildings.push({ id, polygons });
      id = undefined;
    } else if (uri === GML_NS && surface !== undefined) {
      if (local === "posList" && posList !== undefined) {
        rings?.push(parseRing(posList, id ?? "A building"));
        posList = undefined;
        ringRead = true;
      } else if (local === "LinearRing" && !ringRead) {
        throw new Error(`${id ?? "A building"} has a ring without a posList`);
      } else if (local === "Polygon" && rings !== undefined) {
        if (rings.length === 0) {
          throw new Error(`${id ?? "A building"} has an empty polygon`);
        }
        polygons.push({ surface, rings });
        rings = undefined;
      }
    }
  });
  parser.write(xml).close();

  if (!srsFound) throw new Error("The CityGML document names no srsName");
  if (buildings.length === 0) throw new Error("No buildings in the document");
  return buildings;
};
