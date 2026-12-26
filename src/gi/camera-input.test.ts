import { afterEach, describe, expect, it } from "vitest";

import type { OrbitCamera } from "@/gi/camera";
import { cameraPosition, DEFAULT_CAMERA, zoomCamera } from "@/gi/camera";
import type { CameraInputSettings, NavigationMode } from "@/gi/camera-input";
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

const SETTINGS: CameraInputSettings = {
  navigationMode: "orbit",
  pinchMode: "move",
  sceneFovY: DEFAULT_CAMERA.fovY,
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
      () => ({ ...SETTINGS, navigationMode: mode }),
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
      () => SETTINGS,
    );
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
    expect(camera.radius).toBe(DEFAULT_CAMERA.radius);
    expect(Math.sign(camera.target.z - DEFAULT_CAMERA.target.z)).toBe(sign);
  });

  const bind = (
    settings: Partial<CameraInputSettings>,
    start = DEFAULT_CAMERA,
  ) => {
    const canvas = document.createElement("canvas");
    const state = { camera: start };
    unbind = bindCameraInput(
      canvas,
      (transform) => {
        state.camera = transform(state.camera);
      },
      () => ({ ...SETTINGS, ...settings }),
    );
    return { canvas, state };
  };

  it.each([
    [-100, -1],
    [100, 1],
  ])("zooms the lens in place on wheel deltaY %d", (deltaY, sign) => {
    const { canvas, state } = bind({ pinchMode: "zoom" });
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
    expect(state.camera.target).toEqual(DEFAULT_CAMERA.target);
    expect(state.camera.radius).toBe(DEFAULT_CAMERA.radius);
    expect(Math.sign(state.camera.fovY - DEFAULT_CAMERA.fovY)).toBe(sign);
  });

  it("magnifies by the spread of a two-finger pinch in zoom mode", async () => {
    const { canvas, state } = bind({ pinchMode: "zoom" });
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
    canvas.hasPointerCapture = () => false;
    canvas.setPointerCapture = () => undefined;
    const send = (type: string, pointerId: number, x: number) =>
      canvas.dispatchEvent(
        Object.assign(new MouseEvent(type, { clientX: x, clientY: 200 }), {
          pointerId,
          pointerType: "touch",
        }),
      );
    send("pointerdown", 1, 150);
    send("pointerdown", 2, 250);
    send("pointermove", 1, 100);
    send("pointermove", 2, 300);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    expect(state.camera.target).toEqual(DEFAULT_CAMERA.target);
    expect(Math.tan(state.camera.fovY / 2)).toBeCloseTo(
      Math.tan(DEFAULT_CAMERA.fovY / 2) / 2,
    );
  });

  it("turns less per pixel while magnified", () => {
    const start = zoomCamera(DEFAULT_CAMERA, 0.25);
    const { canvas, state } = bind({}, start);
    drag(canvas, 40, 0);
    const plain = run("orbit");
    expect(state.camera.yaw / plain.yaw).toBeCloseTo(0.25);
  });
});
