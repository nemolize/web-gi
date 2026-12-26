import {
  allocatedLightingDivisor,
  resolveLightingSize,
} from "../src/gi/render-size";
import { RESERVOIR_FLOATS } from "./gi-pass";

/**
 * Reads how much of the last frame's temporal-pass output holds reused history.
 * A fresh reservoir has M of at most `diCandidates` (DI) or 1 (GI), so a larger M
 * can only come from the previous frame.
 */
export const installReservoirProbe = (page, diCandidates) =>
  page.addInitScript(
    ({ freshDi, giFloats }) => {
      if (!globalThis.GPUDevice) return;
      // Float32 layout of `DiReservoir` and `GiReservoir` in common.wgsl.
      const layouts = {
        "di-scratch": { floats: 8, m: 6, fresh: freshDi },
        "gi-scratch": { floats: giFloats, m: 3, fresh: 1 },
      };
      const buffers = new Map();
      const createBuffer = globalThis.GPUDevice.prototype.createBuffer;
      globalThis.GPUDevice.prototype.createBuffer = function (descriptor) {
        if (!(descriptor.label in layouts)) {
          return createBuffer.call(this, descriptor);
        }
        const buffer = createBuffer.call(this, {
          ...descriptor,
          usage: descriptor.usage | globalThis.GPUBufferUsage.COPY_SRC,
        });
        buffers.set(descriptor.label, { device: this, buffer });
        return buffer;
      };

      // The copy is submitted before the first await, so a caller that does not
      // yield first reads the frame the renderer submitted last.
      const copy = (label) => {
        const { device, buffer } = buffers.get(label);
        const staging = createBuffer.call(device, {
          size: buffer.size,
          usage:
            globalThis.GPUBufferUsage.COPY_DST |
            globalThis.GPUBufferUsage.MAP_READ,
        });
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(buffer, 0, staging, 0, buffer.size);
        device.queue.submit([encoder.finish()]);
        return {
          label,
          staging,
          mapped: staging.mapAsync(globalThis.GPUMapMode.READ),
        };
      };
      const snapshots = new Map();
      globalThis.__snapshotReservoirs = (name) => {
        snapshots.set(name, [copy("di-scratch"), copy("gi-scratch")]);
      };

      const share = async (
        { label, staging, mapped },
        { grid, reservoirStride },
      ) => {
        await mapped;
        const data = new Float32Array(staging.getMappedRange());
        const { floats, m, fresh } = layouts[label];
        let filled = 0;
        let reused = 0;
        for (let y = 0; y < grid.height; y++) {
          for (let x = 0; x < grid.width; x++) {
            const value = data[(y * reservoirStride + x) * floats + m];
            if (value > 0) filled++;
            if (value > fresh) reused++;
          }
        }
        staging.destroy();
        return filled === 0 ? 0 : reused / filled;
      };
      globalThis.__reservoirShares = async (name, extent) => {
        const [di, gi] = await Promise.all(
          snapshots.get(name).map((copied) => share(copied, extent)),
        );
        return { di, gi };
      };
    },
    { freshDi: diCandidates, giFloats: RESERVOIR_FLOATS },
  );

export const reservoirShares = (page, name, { size, canvasWidth, divisor }) =>
  page.evaluate(
    ([snapshot, extent]) => globalThis.__reservoirShares(snapshot, extent),
    [
      name,
      {
        grid: resolveLightingSize(size, divisor),
        reservoirStride: resolveLightingSize(
          { width: canvasWidth, height: 0 },
          allocatedLightingDivisor(divisor),
        ).width,
      },
    ],
  );
