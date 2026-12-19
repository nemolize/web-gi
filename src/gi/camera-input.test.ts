import { afterEach, describe, expect, it } from "vitest";

import type { OrbitCamera } from "@/gi/camera";
import { cameraPosition, DEFAULT_CAMERA } from "@/gi/camera";
import type { NavigationMode } from "@/gi/camera-input";
import { bindCameraInput } from "@/gi/camera-input";
import { length, sub } from "@/gi/math";

const drag = (canvas: HTMLCanvasElement, dx: number, dy: number): void => {
  canvas.hasPointerCapture = () => false;
  canvas.setPointerCapture = () => undefined;
  canvas.releasePointerCapture = () => undefined;
  const init = { pointerId: 1, pointerType: "mouse" };
  const event = (type: string, x: number, y: number) =>
    Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), init);
  canvas.dispatchEvent(event("pointerdown", 100, 100));
  canvas.dispatchEvent(event("pointermove", 100 + dx, 100 + dy));
  canvas.dispatchEvent(event("pointerup", 100 + dx, 100 + dy));
};

describe("bindCameraInput", () => {
  let unbind: (() => void) | null = null;
  afterEach(() => {
    unbind?.();
    unbind = null;
  });

  const run = (mode: NavigationMode): OrbitCamera => {
    const canvas = document.createElement("canvas");
    let camera = DEFAULT_CAMERA;
    unbind = bindCameraInput(
      canvas,
      (transform) => {
        camera = transform(camera);
      },
      () => mode,
    );
    drag(canvas, 40, 25);
    return camera;
  };

  it("orbits around the target in orbit mode", () => {
    const camera = run("orbit");
    expect(camera.target).toEqual(DEFAULT_CAMERA.target);
    expect(
      length(sub(cameraPosition(camera), cameraPosition(DEFAULT_CAMERA))),
    ).toBeGreaterThan(0.01);
  });

  it("turns about the eye in look-around mode", () => {
    const camera = run("look-around");
    expect(camera.yaw).not.toBe(DEFAULT_CAMERA.yaw);
    expect(
      length(sub(cameraPosition(camera), cameraPosition(DEFAULT_CAMERA))),
    ).toBeLessThan(1e-9);
  });

  it.each([
    [-100, -1],
    [100, 1],
  ])("moves along the view direction on wheel deltaY %d", (deltaY, sign) => {
    const canvas = document.createElement("canvas");
    let camera = DEFAULT_CAMERA;
    unbind = bindCameraInput(
      canvas,
      (transform) => {
        camera = transform(camera);
      },
      () => "orbit",
    );
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
    expect(camera.radius).toBe(DEFAULT_CAMERA.radius);
    expect(Math.sign(camera.target.z - DEFAULT_CAMERA.target.z)).toBe(sign);
  });
});
