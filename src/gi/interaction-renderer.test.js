import { describe, expect, it, vi } from "vitest";

import { GiRenderer } from "@/gi/renderer";
import { DEFAULT_SETTINGS } from "@/gi/settings";

// These cases cover the whole-frame switch; reduced lighting resets history on its own.
const BASE = { ...DEFAULT_SETTINGS, lightingDivisor: 1 };

describe("interaction target reuse", () => {
  const rendererWithTargets = (reducedLighting = null) => {
    const renderer = Object.create(GiRenderer.prototype);
    Object.assign(renderer, {
      settings: { ...BASE, smoothMotion: true },
      scene: {
        glassShapes: [],
        sky: { atmosphere: { turbidity: 2.5 } },
        sun: { irradiance: { x: 1, y: 1, z: 1 } },
      },
      targets: {
        width: 800,
        height: 600,
        textures: [],
        buffers: [],
        reducedLighting,
      },
      targetCapacity: { width: 800, height: 600 },
      canvas: { width: 800, height: 600 },
      passProbe: null,
      measuringPerformance: false,
      motionUntil: performance.now() + 200,
      accumFrames: 50,
      historyFrames: 50,
      comparisonGeneration: 0,
      resolveSize: () => ({ width: 800, height: 600 }),
    });
    return renderer;
  };

  it("keeps wall-clock measurements full-sized without timestamp queries", () => {
    const renderer = rendererWithTargets();
    expect(renderer.supportsGpuTiming).toBe(false);
    renderer.setGpuTimingEnabled(true);
    expect(renderer.ensureTargets()).toMatchObject({ width: 800, height: 600 });
    renderer.setGpuTimingEnabled(false);
    expect(renderer.ensureTargets()).toMatchObject({ width: 400, height: 300 });
  });

  it("keeps reservoir and illumination history across resolution transitions", () => {
    const renderer = rendererWithTargets();
    const { textures, buffers } = renderer.targets;
    const moving = renderer.ensureTargets();
    expect(moving).toMatchObject({ width: 400, height: 300 });
    expect(renderer.accumFrames).toBe(50);
    expect(renderer.historyFrames).toBe(50);
    expect(moving.textures).toBe(textures);
    expect(moving.buffers).toBe(buffers);
    renderer.accumFrames = 20;
    renderer.motionUntil = 0;
    const settled = renderer.ensureTargets();
    expect(settled).toMatchObject({ width: 800, height: 600 });
    expect(renderer.accumFrames).toBe(20);
    expect(renderer.historyFrames).toBe(50);
    expect(settled.textures).toBe(textures);
    expect(settled.buffers).toBe(buffers);
  });

  it("drops history, but keeps the restore blend, when the lighting grid changes size", () => {
    const renderer = rendererWithTargets({});
    renderer.settings = {
      ...BASE,
      smoothMotion: true,
      lightingDivisor: 2,
    };
    renderer.ensureTargets();
    expect(renderer.accumFrames).toBe(0);
    expect(renderer.historyFrames).toBe(0);
    renderer.accumFrames = 20;
    renderer.historyFrames = 20;
    renderer.motionUntil = 0;
    renderer.ensureTargets();
    expect(renderer.accumFrames).toBe(0);
    expect(renderer.historyFrames).toBe(0);
    expect(renderer.presentationTransition).toMatchObject({ pending: true });
  });

  it.each([
    [1, {}],
    [2, null],
  ])(
    "reallocates the targets when lighting divisor %i needs a different set",
    (divisor, reducedLighting) => {
      const renderer = rendererWithTargets(reducedLighting);
      const created = { width: 800, height: 600, reducedLighting: {} };
      const createTargets = vi.fn((_w, _h, allocated) => ({
        ...created,
        textures: [],
        buffers: [],
        reducedLighting: allocated > 1 ? {} : null,
      }));
      Object.assign(renderer, {
        createTargets,
        device: { pushErrorScope: vi.fn() },
        releaseBdpt: vi.fn(),
        releaseCapture: vi.fn(),
        watchAllocation: vi.fn(),
        resetAccumulation: vi.fn(),
        settings: { ...BASE, lightingDivisor: divisor },
        motionUntil: 0,
      });
      const next = renderer.ensureTargets();
      expect(createTargets).toHaveBeenCalledWith(800, 600, divisor);
      expect(next.reducedLighting === null).toBe(divisor === 1);
    },
  );

  it("keeps the targets across divisors that share one allocation", () => {
    const renderer = rendererWithTargets({});
    renderer.settings = {
      ...BASE,
      motionResolutionScale: 1,
      lightingDivisor: 4,
    };
    renderer.motionUntil = 0;
    const { textures } = renderer.targets;
    expect(renderer.ensureTargets().textures).toBe(textures);
  });

  it("derives the pixel cap from the reservoirs the active lighting grid allocates", () => {
    const renderer = rendererWithTargets();
    renderer.device = {
      limits: { maxStorageBufferBindingSize: 48_000, maxBufferSize: 1e9 },
    };
    renderer.settings = { ...BASE, lightingDivisor: 1 };
    expect(renderer.reservoirPixelCap()).toBe(1000);
    renderer.settings = { ...BASE, lightingDivisor: 2 };
    const reduced = renderer.reservoirPixelCap();
    expect(reduced).toBeGreaterThan(3000);
    expect(reduced).toBeLessThanOrEqual(4000);
    renderer.settings = { ...BASE, lightingDivisor: 4 };
    expect(renderer.reservoirPixelCap()).toBe(reduced);
  });

  it.each([50, 600])(
    "uses the configured moving scale for %i ms after the last camera input",
    (delay) => {
      const renderer = rendererWithTargets();
      renderer.settings = {
        ...BASE,
        smoothMotion: true,
        motionResolutionScale: 0.25,
        motionRestoreDelayMs: delay,
      };
      const start = performance.now();
      const clock = vi.spyOn(performance, "now").mockReturnValue(start);
      renderer.notifyCameraChanged();
      clock.mockReturnValue(start + delay - 1);
      expect(renderer.ensureTargets()).toMatchObject({
        width: 200,
        height: 150,
      });
      clock.mockReturnValue(start + delay);
      expect(renderer.ensureTargets()).toMatchObject({
        width: 800,
        height: 600,
      });
      clock.mockRestore();
    },
  );

  it("keeps BDPT at full size while the camera moves, so its history is not rebuilt on release", () => {
    const renderer = rendererWithTargets();
    renderer.settings = {
      ...BASE,
      smoothMotion: true,
      mode: "restir",
      restirMethod: "bdpt",
    };
    expect(renderer.ensureTargets()).toMatchObject({ width: 800, height: 600 });
    expect(renderer.accumFrames).toBe(50);
  });

  it("reduces the render size while the camera moves by default", () => {
    const renderer = rendererWithTargets();
    renderer.settings = BASE;
    expect(renderer.ensureTargets()).toMatchObject({ width: 400, height: 300 });
    expect(renderer.accumFrames).toBe(50);
  });

  it("discards illumination history on an explicit accumulation reset", () => {
    const renderer = rendererWithTargets();
    renderer.resetAccumulation();
    expect(renderer.accumFrames).toBe(0);
    expect(renderer.historyFrames).toBe(0);
  });

  it.each([16, 200, 14000])(
    "restores presentation by elapsed time with %i ms frame intervals",
    (interval) => {
      const renderer = rendererWithTargets();
      renderer.ensureTargets();
      renderer.motionUntil = 0;
      renderer.ensureTargets();
      let now = renderer.presentationTransition.updatedAt;
      const advance = () => {
        renderer.advancePresentationTransition(now);
        return renderer.presentationTransition?.blend ?? 0;
      };
      now += 500;
      expect(advance()).toBe(1);
      renderer.presentationTransition.pending = false;
      let previous = 1;
      let frames = 0;
      while (renderer.presentationTransition !== null && frames < 20) {
        now += interval;
        const blend = advance();
        expect(blend).toBeLessThan(previous);
        expect(blend).toBeCloseTo(
          Math.max(0, 1 - ((frames + 1) * interval) / 120),
        );
        previous = blend;
        frames += 1;
      }
      expect(previous).toBe(0);
      expect(frames).toBe(Math.ceil(120 / interval));
      expect(renderer.presentationTransition).toBeNull();
    },
  );

  it.each(["motion", "settings", "measurement", "reset"])(
    "cancels a pending presentation blend on %s",
    (reason) => {
      const renderer = rendererWithTargets();
      renderer.ensureTargets();
      expect(renderer.presentationTransition).toBeNull();
      renderer.motionUntil = 0;
      renderer.ensureTargets();
      expect(renderer.presentationTransition).toMatchObject({
        size: { width: 400, height: 300 },
        pending: true,
      });
      if (reason === "motion") renderer.notifyCameraChanged();
      if (reason === "settings") renderer.setSettings({ ...BASE, exposure: 2 });
      if (reason === "measurement") renderer.setGpuTimingEnabled(true);
      if (reason === "reset") renderer.resetAccumulation();
      expect(renderer.presentationTransition).toBeNull();
    },
  );

  it.each(["sunAzimuthDeg", "sunElevationDeg"])(
    "drops accumulation and reuse history when %s changes",
    (key) => {
      const renderer = rendererWithTargets();
      renderer.setSettings({
        ...BASE,
        [key]: BASE[key] + 10,
      });
      expect(renderer.accumFrames).toBe(0);
      expect(renderer.historyFrames).toBe(0);
    },
  );

  it("keeps accumulation when the sun does not move", () => {
    const renderer = rendererWithTargets();
    renderer.setSettings({ ...BASE });
    expect(renderer.accumFrames).toBe(50);
  });

  it("keeps the tiled BDPT frame when a sun move in an unlit scene and a display toggle arrive together", () => {
    const renderer = rendererWithTargets();
    renderer.scene = {
      glassShapes: [],
      sky: { horizon: { x: 0, y: 0, z: 0 }, zenith: { x: 0, y: 0, z: 0 } },
      sun: { irradiance: { x: 0, y: 0, z: 0 } },
    };
    renderer.bdptFrameActive = true;
    renderer.bdptFrameInvalidated = false;
    const sun = {
      ...renderer.settings,
      sunAzimuthDeg: BASE.sunAzimuthDeg + 10,
    };
    renderer.setSettings(sun);
    renderer.setSettings({ ...sun, glare: false });
    expect(renderer.bdptFrameInvalidated).toBe(false);
    renderer.setSettings({ ...sun, glare: false, exposure: 2 });
    expect(renderer.bdptFrameInvalidated).toBe(true);
  });

  it("keeps accumulation when the sun moves in a scene it does not light", () => {
    const renderer = rendererWithTargets();
    renderer.scene = {
      glassShapes: [],
      sky: { horizon: { x: 0, y: 0, z: 0 }, zenith: { x: 0, y: 0, z: 0 } },
      sun: { irradiance: { x: 0, y: 0, z: 0 } },
    };
    renderer.setSettings({
      ...BASE,
      sunAzimuthDeg: BASE.sunAzimuthDeg + 10,
    });
    expect(renderer.accumFrames).toBe(50);
  });
});
