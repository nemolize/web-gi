import { describe, expect, it } from "vitest";

import {
  cameraBasis,
  cameraPosition,
  DEFAULT_CAMERA,
  liftCamera,
  lookAroundCamera,
  MAX_EXTENT,
  MAX_PITCH,
  MAX_ZOOM_FOV_Y,
  MIN_ZOOM_FOV_Y,
  moveCamera,
  orbitCamera,
  panCamera,
  primaryRayDirection,
  projectToUv,
  travelCamera,
  zoomCamera,
  zoomTurnScale,
} from "@/gi/camera";
import { add, dot, length, scale, sub } from "@/gi/math";

const ASPECT = 16 / 9;

describe("cameraBasis", () => {
  it("produces an orthonormal right-handed frame aimed at the target", () => {
    const basis = cameraBasis(DEFAULT_CAMERA, ASPECT);
    expect(length(basis.forward)).toBeCloseTo(1);
    expect(length(basis.right)).toBeCloseTo(1);
    expect(length(basis.up)).toBeCloseTo(1);
    expect(dot(basis.forward, basis.right)).toBeCloseTo(0);
    expect(dot(basis.forward, basis.up)).toBeCloseTo(0);
    expect(dot(basis.right, basis.up)).toBeCloseTo(0);

    const toTarget = sub(DEFAULT_CAMERA.target, basis.pos);
    expect(dot(basis.forward, toTarget)).toBeCloseTo(length(toTarget));
  });

  // Rays leaving the frame corners must still enter the room through its front
  // face, otherwise the cutaway shows background instead of the interior.
  it("frames the room opening at wide aspect ratios", () => {
    const eye = cameraPosition(DEFAULT_CAMERA);
    expect(eye.z).toBeGreaterThan(1);

    const basis = cameraBasis(DEFAULT_CAMERA, ASPECT);
    for (const ndcX of [-1, 1]) {
      for (const ndcY of [-1, 1]) {
        const direction = primaryRayDirection(basis, ndcX, ndcY);
        const entry = add(
          basis.pos,
          scale(direction, (1 - basis.pos.z) / direction.z),
        );
        expect(entry.x).toBeGreaterThan(0);
        expect(entry.x).toBeLessThan(1);
        expect(entry.y).toBeGreaterThan(0);
        expect(entry.y).toBeLessThan(1);
      }
    }
  });

  // A phone in portrait would otherwise see a patch of the back wall: the
  // horizontal half-extent is `tanHalfFov * aspect`, so it shrinks with the
  // viewport unless the vertical field of view opens up to compensate.
  it("keeps the horizontal extent fixed below a square viewport", () => {
    const square = cameraBasis(DEFAULT_CAMERA, 1);
    const portrait = cameraBasis(DEFAULT_CAMERA, 390 / 844);

    expect(portrait.tanHalfFov * portrait.aspect).toBeCloseTo(
      square.tanHalfFov * square.aspect,
    );
    expect(portrait.tanHalfFov).toBeGreaterThan(square.tanHalfFov);
  });

  it("leaves the vertical field of view alone on landscape viewports", () => {
    expect(cameraBasis(DEFAULT_CAMERA, ASPECT).tanHalfFov).toBeCloseTo(
      Math.tan(DEFAULT_CAMERA.fovY / 2),
    );
  });
});

// projectToUv is the temporal-reuse reprojection; it has to invert the primary
// ray generation exactly or every reused reservoir lands on the wrong pixel.
describe("primaryRayDirection / projectToUv round trip", () => {
  const cases: readonly (readonly [number, number])[] = [
    [0, 0],
    [0.3, -0.2],
    [-0.85, 0.6],
    [0.99, 0.99],
  ];

  it.each(cases)("recovers ndc (%p, %p)", (ndcX, ndcY) => {
    const basis = cameraBasis(DEFAULT_CAMERA, ASPECT);
    const direction = primaryRayDirection(basis, ndcX, ndcY);
    const point = add(basis.pos, scale(direction, 0.37));
    const projected = projectToUv(basis, point);

    expect(projected.inFrustum).toBe(true);
    expect(projected.u).toBeCloseTo(ndcX * 0.5 + 0.5, 5);
    expect(projected.v).toBeCloseTo(0.5 - ndcY * 0.5, 5);
  });

  it("reports points behind the eye as outside the frustum", () => {
    const basis = cameraBasis(DEFAULT_CAMERA, ASPECT);
    const behind = sub(basis.pos, scale(basis.forward, 0.1));
    expect(projectToUv(basis, behind).inFrustum).toBe(false);
  });
});

describe("camera controls", () => {
  it.each([390 / 844, 16 / 9])(
    "pans the view by the requested screen displacement at aspect %f",
    (aspect) => {
      const camera = {
        ...orbitCamera(DEFAULT_CAMERA, 0.5, 0.3),
        radius: DEFAULT_CAMERA.radius * 0.6,
      };
      const moved = panCamera(camera, 0.2, -0.4, aspect);
      const projected = projectToUv(cameraBasis(moved, aspect), camera.target);

      expect(projected.u).toBeCloseTo(0.6);
      expect(projected.v).toBeCloseTo(0.7);
      expect(moved.radius).toBe(camera.radius);
      expect(moved.yaw).toBe(camera.yaw);
      expect(moved.pitch).toBe(camera.pitch);
    },
  );

  it("moves eye and target together along the view axes", () => {
    const camera = orbitCamera(DEFAULT_CAMERA, 0.7, 0.2);
    const before = cameraBasis(camera, 1);
    const moved = moveCamera(camera, 0.3, -0.2);
    const after = cameraBasis(moved, 1);
    const expected = add(scale(before.forward, 0.3), scale(before.right, -0.2));

    expect(sub(after.pos, before.pos).x).toBeCloseTo(expected.x);
    expect(sub(after.pos, before.pos).y).toBeCloseTo(expected.y);
    expect(sub(after.pos, before.pos).z).toBeCloseTo(expected.z);
    expect(moved.radius).toBe(camera.radius);
    expect(dot(after.forward, before.forward)).toBeCloseTo(1);
  });

  it("lifts eye and target straight up the world vertical", () => {
    const camera = orbitCamera(DEFAULT_CAMERA, 0.7, 0.4);
    const lifted = liftCamera(camera, 0.25);
    const shift = sub(cameraPosition(lifted), cameraPosition(camera));

    expect(shift.x).toBeCloseTo(0);
    expect(shift.y).toBeCloseTo(0.25);
    expect(shift.z).toBeCloseTo(0);
    expect(lifted.yaw).toBe(camera.yaw);
    expect(lifted.pitch).toBe(camera.pitch);
    expect(lifted.radius).toBe(camera.radius);
  });

  it("clamps pitch to keep the eye off the poles", () => {
    const tilted = orbitCamera(DEFAULT_CAMERA, 0, 10);
    expect(tilted.pitch).toBeCloseTo(MAX_PITCH);
    expect(orbitCamera(DEFAULT_CAMERA, 0, -10).pitch).toBeCloseTo(-MAX_PITCH);
  });

  it("travels along the view direction by -radius * ln(factor) and keeps the radius", () => {
    const camera = orbitCamera(DEFAULT_CAMERA, 0.7, 0.2);
    const { forward } = cameraBasis(camera, ASPECT);
    for (const factor of [0.5, 2]) {
      const moved = travelCamera(camera, factor);
      const delta = sub(cameraPosition(moved), cameraPosition(camera));
      const expected = scale(forward, -camera.radius * Math.log(factor));
      expect(delta.x).toBeCloseTo(expected.x);
      expect(delta.y).toBeCloseTo(expected.y);
      expect(delta.z).toBeCloseTo(expected.z);
      expect(moved.radius).toBe(camera.radius);
      expect(moved.yaw).toBe(camera.yaw);
      expect(moved.pitch).toBe(camera.pitch);
    }
  });

  it("travels past the former target without stopping", () => {
    let camera = DEFAULT_CAMERA;
    const { forward } = cameraBasis(camera, ASPECT);
    for (let step = 0; step < 200; step++) camera = travelCamera(camera, 0.9);
    const travelled = dot(
      sub(cameraPosition(camera), cameraPosition(DEFAULT_CAMERA)),
      forward,
    );
    expect(travelled).toBeGreaterThan(DEFAULT_CAMERA.radius * 10);
    expect(camera.radius).toBe(DEFAULT_CAMERA.radius);
  });

  it.each([0.9, 0.5, Math.exp(-0.15)])(
    "travels back exactly after the reciprocal factor %f",
    (factor) => {
      const camera = orbitCamera(DEFAULT_CAMERA, 0.7, 0.2);
      const there = travelCamera(camera, factor);
      expect(there).not.toBe(camera);
      const back = travelCamera(there, 1 / factor);
      expect(back.target.x).toBeCloseTo(camera.target.x);
      expect(back.target.y).toBeCloseTo(camera.target.y);
      expect(back.target.z).toBeCloseTo(camera.target.z);
    },
  );

  it.each([0, -1, NaN, Infinity, -Infinity, 1])(
    "leaves the camera unchanged for factor %f",
    (factor) => {
      expect(travelCamera(DEFAULT_CAMERA, factor)).toBe(DEFAULT_CAMERA);
    },
  );

  it("ignores a move that would leave the precision bound", () => {
    const edge = {
      ...DEFAULT_CAMERA,
      target: { ...DEFAULT_CAMERA.target, z: -MAX_EXTENT },
    };
    expect(travelCamera(edge, 0.5)).toBe(edge);
    const back = travelCamera(edge, 2);
    expect(back).not.toBe(edge);
  });

  it("leaves yaw unwrapped so orbiting is continuous", () => {
    expect(orbitCamera(DEFAULT_CAMERA, 1.5, 0).yaw).toBeCloseTo(
      DEFAULT_CAMERA.yaw + 1.5,
    );
  });
});

describe("lookAroundCamera", () => {
  const start = { ...DEFAULT_CAMERA, yaw: 0.4, pitch: 0.2 };

  it("keeps the eye in place while the view direction turns", () => {
    const turned = lookAroundCamera(start, 0.3, -0.1);
    const before = cameraPosition(start);
    const after = cameraPosition(turned);
    expect(length(sub(after, before))).toBeLessThan(1e-9);
    expect(turned.yaw).toBeCloseTo(0.7);
    expect(turned.pitch).toBeCloseTo(0.1);
  });

  it("turns the view by the same amount as orbitCamera", () => {
    const orbited = cameraBasis(orbitCamera(start, 0.3, -0.1), ASPECT);
    const looked = cameraBasis(lookAroundCamera(start, 0.3, -0.1), ASPECT);
    expect(length(sub(looked.forward, orbited.forward))).toBeLessThan(1e-9);
    expect(length(sub(looked.up, orbited.up))).toBeLessThan(1e-9);
  });

  it("clamps pitch and still keeps the eye in place", () => {
    const turned = lookAroundCamera(start, 0, 10);
    expect(turned.pitch).toBe(MAX_PITCH);
    expect(
      length(sub(cameraPosition(turned), cameraPosition(start))),
    ).toBeLessThan(1e-9);
  });
});

describe("zoomCamera", () => {
  it.each([
    [1e-9, MIN_ZOOM_FOV_Y],
    [1e9, MAX_ZOOM_FOV_Y],
  ])("stops at the field of view limit for %d", (extentScale, limit) => {
    expect(zoomCamera(DEFAULT_CAMERA, extentScale).fovY).toBe(limit);
  });
});

describe("zoomTurnScale", () => {
  it("does not speed turning up past the scene's own field of view", () => {
    const wide = zoomCamera(DEFAULT_CAMERA, 4);
    expect(zoomTurnScale(wide, DEFAULT_CAMERA.fovY)).toBe(1);
  });
});
