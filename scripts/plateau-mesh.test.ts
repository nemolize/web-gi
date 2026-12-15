import { expect, it, vi } from "vitest";

import * as budget from "./city-mesh-budget";
import { canopyLayers } from "./crown-mesh";
import { normalsByAngle } from "./mesh-normals";
import { buildCitySceneMesh, cityMaterial } from "./plateau-mesh";

const PLACEMENT = {
  originX: 0,
  originY: 0,
  unitsPerMetre: 1,
  groundY: 0,
  centreXZ: 0,
};
const MATERIALS = [
  cityMaterial([0.1, 0.2, 0.3]),
  cityMaterial([0.3, 0.2, 0.1]),
];
const layers = [
  ...canopyLayers({ x: 0, y: 0, height: 10, radius: 4 }, 0),
  ...canopyLayers({ x: 20, y: 0, height: 10, radius: 4 }, 1),
];
const of = (wanted: number) => ({
  includes: ({ material }: { material: number }) => material === wanted,
});

it("smooths each group at its own crease angle", () => {
  const { mesh } = buildCitySceneMesh(MATERIALS, PLACEMENT, layers, [
    { ...of(0), angleDegrees: 90 },
    { ...of(1), angleDegrees: 10 },
  ]);
  const first = [...Array(20).keys()];
  const smooth = normalsByAngle(mesh.positions, first, 90).subarray(0, 180);
  const flat = normalsByAngle(mesh.positions, []).subarray(180);
  expect(mesh.normals?.subarray(0, 180)).toEqual(smooth);
  expect(mesh.normals?.subarray(180)).toEqual(flat);
  expect(smooth).not.toEqual(
    normalsByAngle(mesh.positions, []).subarray(0, 180),
  );
});

it("refuses a smoothing group that matches no face", () => {
  expect(() =>
    buildCitySceneMesh(MATERIALS, PLACEMENT, layers, [of(0), of(2)]),
  ).toThrow("No faces match");
});

it("checks the finished mesh against the device buffer", () => {
  const check = vi
    .spyOn(budget, "assertCityMeshFitsDevice")
    .mockImplementation(() => undefined);
  const mesh = buildCitySceneMesh(MATERIALS, PLACEMENT, layers);
  expect(check).toHaveBeenCalledWith(mesh);
  check.mockRestore();
});
