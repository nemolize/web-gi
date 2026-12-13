import { expect, it } from "vitest";

import { nodeTouches } from "./ept";

const CUBE = [0, 0, 0, 80, 80, 80];
const AREA = { minX: 25, minY: 45, maxX: 35, maxY: 55 };

it("selects the octree nodes over an area at any height", () => {
  expect(nodeTouches("0-0-0-0", CUBE, AREA)).toBe(true);
  expect(nodeTouches("2-1-2-3", CUBE, AREA)).toBe(true);
  expect(nodeTouches("2-0-2-0", CUBE, AREA)).toBe(false);
  expect(nodeTouches("2-1-0-0", CUBE, AREA)).toBe(false);
});
