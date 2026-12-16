import { expect, it } from "vitest";

import { chainRoads } from "./chicago-road-chains";
import type { Road } from "./chicago-road-network";
import { ROAD_CLASS } from "./chicago-road-network";
import { EXTENSIONS, tracedRoads } from "./chicago-traced-roads";
import type { Point } from "./nyc-geojson";

const project = (lon: number, lat: number): Point => [
  lon * 80_000,
  lat * 111_000,
];

const endingAt = (index: number, offset = 0): Road => {
  const extension = EXTENSIONS[index];
  if (!extension) throw new Error("No such extension");
  const [lon, lat] = extension.endsAt;
  const [x, y] = project(lon, lat);
  return {
    name: extension.name,
    street: extension.name,
    roadClass: ROAD_CLASS.local,
    line: [
      [x - 500, y],
      [x + offset, y],
    ],
  };
};

it("carries each road on from the end the centrelines stop at", () => {
  const roads = EXTENSIONS.map((_, i) => endingAt(i));
  const traced = tracedRoads(roads, project);
  expect(traced).toHaveLength(EXTENSIONS.length);
  traced.forEach(({ line }, i) => {
    expect(line[0]).toEqual(roads[i]?.line[1]);
    expect(line.length).toBe(1 + (EXTENSIONS[i]?.continuesThrough.length ?? 0));
  });
});

it("chains a traced stretch onto the centreline it continues", () => {
  const roads = EXTENSIONS.map((_, i) => endingAt(i));
  const traced = tracedRoads(roads, project);
  expect(
    chainRoads([...roads.slice(0, 1), ...traced.slice(0, 1)]),
  ).toHaveLength(1);
});

it("fails when the data no longer ends where the tracing starts", () => {
  expect(() => tracedRoads([endingAt(0, 50), endingAt(1)], project)).toThrow(
    /No end of "E Ohio St"/,
  );
});

it("fails when the data gains a road along the traced stretch", () => {
  const roads = EXTENSIONS.map((_, i) => endingAt(i));
  const first = EXTENSIONS[0];
  const [lon, lat] = first?.continuesThrough[1] ?? [0, 0];
  const [x, y] = project(lon, lat);
  const continuation: Road = {
    ...endingAt(0),
    line: [
      [x - 20, y],
      [x + 20, y],
    ],
  };
  expect(() => tracedRoads([...roads, continuation], project)).toThrow(
    /The data now has/,
  );
});
