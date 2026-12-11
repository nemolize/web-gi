import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import { createElement, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cameraBasis,
  cameraPosition,
  DEFAULT_CAMERA,
  lookAroundCamera,
  orbitCamera,
} from "@/gi/camera";
import { length, sub } from "@/gi/math";
import { useGiRenderer } from "@/hooks/useGiRenderer";

const latest = { current: null };
const Harness = ({ createRenderer }) => {
  const value = useGiRenderer(createRenderer);
  useEffect(() => {
    latest.current = value;
  });
  return createElement("canvas", { ref: value.canvasRef });
};

describe("orbit pointer ownership", () => {
  let frame;
  beforeEach(() => {
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback) => {
        frame = callback;
        return 1;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const setup = async () => {
    const renderer = {
      deviceLost: new Promise(() => {}),
      destroy: vi.fn(),
      setSettings: vi.fn(),
      renderFrame: vi.fn(),
      notifyCameraChanged: vi.fn(),
      allocationError: null,
      installedScene: "classic",
      presentedScene: "classic",
    };
    const { container } = render(
      createElement(Harness, { createRenderer: async () => renderer }),
    );
    await waitFor(() => expect(renderer.setSettings).toHaveBeenCalled());
    const canvas = container.querySelector("canvas");
    const captured = new Set();
    canvas.setPointerCapture = vi.fn((id) => captured.add(id));
    canvas.hasPointerCapture = (id) => captured.has(id);
    canvas.releasePointerCapture = vi.fn((id) => captured.delete(id));
    const pointer = (type, pointerId, clientX, clientY) => {
      fireEvent(
        canvas,
        new PointerEvent(type, { pointerId, clientX, clientY }),
      );
    };
    const camera = () => {
      act(() => frame(0));
      return renderer.renderFrame.mock.lastCall[0];
    };
    return { canvas, renderer, pointer, camera };
  };

  it.each(["pointerup", "pointercancel", "lostpointercapture"])(
    "ignores another pointer's movement and %s",
    async (ending) => {
      const { canvas, renderer, pointer, camera } = await setup();
      pointer("pointerdown", 1, 100, 100);
      pointer("pointerdown", 2, 300, 300);
      pointer("pointermove", 2, 350, 350);
      expect(renderer.notifyCameraChanged).not.toHaveBeenCalled();
      expect(camera()).toEqual(DEFAULT_CAMERA);
      pointer(ending, 2, 350, 350);
      pointer("pointermove", 1, 120, 110);
      expect(camera()).toEqual(orbitCamera(DEFAULT_CAMERA, -0.1, 0.05));
      expect(canvas.setPointerCapture.mock.calls).toEqual([[1]]);
    },
  );

  it.each(["pointerup", "pointercancel", "lostpointercapture"])(
    "ends the active drag on %s and accepts a fresh pointer",
    async (ending) => {
      const { pointer, camera } = await setup();
      pointer("pointerdown", 1, 100, 100);
      pointer(ending, 1, 100, 100);
      pointer("pointermove", 1, 200, 200);
      expect(camera()).toEqual(DEFAULT_CAMERA);
      pointer("pointerdown", 2, 300, 300);
      pointer("pointermove", 2, 320, 310);
      expect(camera()).toEqual(orbitCamera(DEFAULT_CAMERA, -0.1, 0.05));
    },
  );
});

describe("navigation mode through the hook", () => {
  let frame;
  beforeEach(() => {
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback) => {
        frame = callback;
        return 1;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const setup = async () => {
    const renderer = {
      deviceLost: new Promise(() => {}),
      destroy: vi.fn(),
      setSettings: vi.fn(),
      renderFrame: vi.fn(),
      notifyCameraChanged: vi.fn(),
      allocationError: null,
      installedScene: "classic",
      presentedScene: "classic",
    };
    const { container } = render(
      createElement(Harness, { createRenderer: async () => renderer }),
    );
    await waitFor(() => expect(renderer.setSettings).toHaveBeenCalled());
    const canvas = container.querySelector("canvas");
    canvas.setPointerCapture = () => undefined;
    canvas.hasPointerCapture = () => false;
    canvas.releasePointerCapture = () => undefined;
    const drag = (dx, dy) => {
      const at = (type, x, y) =>
        fireEvent(
          canvas,
          new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y }),
        );
      at("pointerdown", 100, 100);
      at("pointermove", 100 + dx, 100 + dy);
      at("pointerup", 100 + dx, 100 + dy);
    };
    const camera = () => {
      act(() => frame(0));
      return renderer.renderFrame.mock.lastCall[0];
    };
    return { drag, camera };
  };

  it("turns about the eye once look-around is selected", async () => {
    const { drag, camera } = await setup();
    act(() => {
      latest.current.setNavigationMode("look-around");
    });
    drag(20, 10);
    expect(camera()).toEqual(lookAroundCamera(DEFAULT_CAMERA, -0.1, 0.05));
  });

  it("leaves the view unchanged when the mode is switched", async () => {
    const { drag, camera } = await setup();
    drag(20, 10);
    const before = camera();
    act(() => {
      latest.current.setNavigationMode("look-around");
    });
    const after = camera();
    expect(after).toEqual(before);
    expect(length(sub(cameraPosition(after), cameraPosition(before)))).toBe(0);
    expect(cameraBasis(after, 1).forward).toEqual(
      cameraBasis(before, 1).forward,
    );
  });

  it("resets the camera and keeps the selected mode", async () => {
    const { drag, camera } = await setup();
    act(() => {
      latest.current.setNavigationMode("look-around");
    });
    drag(20, 10);
    act(() => {
      latest.current.resetView();
    });
    expect(camera()).toEqual(DEFAULT_CAMERA);
    expect(latest.current.navigationMode).toBe("look-around");
  });
});
