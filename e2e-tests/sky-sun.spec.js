import { expect, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

// windowRoom under the sun and sky, in every technique. The scene is staged
// through the renderer's test controls and each pixel is classified by an
// independent CPU trace, so the expected radiance never comes from the shaders.

const TECHNIQUES = [
  {
    name: "ReSTIR GI",
    patch: { mode: "restir", restirMethod: "gi" },
    directOnly: { giEnabled: false },
  },
  {
    name: "denoised path tracer",
    patch: { mode: "path-traced", restirMethod: "gi" },
    directOnly: { maxBounces: 0 },
  },
  {
    name: "reference",
    patch: { mode: "reference", restirMethod: "gi" },
    directOnly: { maxBounces: 0 },
    frames: 48,
  },
  {
    name: "ReSTIR BDPT",
    patch: { mode: "restir", restirMethod: "bdpt" },
    directOnly: { maxBounces: 0 },
  },
];

const BASE = {
  lightingDivisor: 1,
  maxBounces: 3,
  diEnabled: true,
  giEnabled: true,
  diTemporal: false,
  diSpatial: false,
  giTemporal: false,
  giSpatial: false,
  denoise: false,
};

const render = async (page, { technique, lights, directOnly, sunAngles }) =>
  page.evaluate(
    async ({ patch, base, extra, lights, frames, sunAngles }) => {
      const { cameraBasis, DEFAULT_CAMERA } = await import("/src/gi/camera.ts");
      const { buildScene, sunDirection, BLACK_SKY } =
        await import("/src/gi/scene.ts");
      const hooks = globalThis.__gi;
      const built = buildScene("windowRoom");
      const scene = {
        ...built,
        quads: lights.emitter
          ? built.quads
          : built.quads.map((q) => ({
              ...q,
              material: { ...q.material, emission: { x: 0, y: 0, z: 0 } },
            })),
        lights: lights.emitter ? built.lights : [],
        sky: lights.sky ? built.sky : BLACK_SKY,
        sun: lights.sun
          ? built.sun
          : { ...built.sun, irradiance: { x: 0, y: 0, z: 0 } },
      };
      const azimuthDeg = sunAngles?.azimuthDeg ?? built.sun.azimuthDeg;
      const elevationDeg = sunAngles?.elevationDeg ?? built.sun.elevationDeg;
      // From above and in front, so the floor, the blocks and the window wall
      // are all in view.
      const camera = { ...DEFAULT_CAMERA, pitch: 0.75 };
      hooks.setCamera(camera);
      const before = hooks.accumFrames();
      hooks.configure({
        ...base,
        ...extra,
        ...patch,
        sunAzimuthDeg: azimuthDeg,
        sunElevationDeg: elevationDeg,
      });
      hooks.useScene(scene);

      let image = null;
      const deadline = performance.now() + 120_000;
      // A BDPT frame in flight defers the reset, so wait for the old count to
      // drop before waiting for the new one to climb.
      const resetBy = performance.now() + 5_000;
      while (
        before > 0 &&
        hooks.accumFrames() >= before &&
        performance.now() < resetBy
      ) {
        await new Promise((r) => setTimeout(r, 20));
      }
      while (hooks.accumFrames() < frames && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 20));
      }
      while (image === null && performance.now() < deadline) {
        image = await hooks.capture();
        if (image === null) await new Promise((r) => setTimeout(r, 100));
      }
      if (image === null) return null;

      const { width, height, data } = image;
      const basis = cameraBasis(camera, width / height);
      const toSun = sunDirection(azimuthDeg, elevationDeg);
      const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
      const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
      const at = (p, d, t) => ({
        x: p.x + d.x * t,
        y: p.y + d.y * t,
        z: p.z + d.z * t,
      });
      const hitQuad = (q, ro, rd, tMax, cull) => {
        const denom = dot(q.normal, rd);
        if (Math.abs(denom) < 1e-9 || (cull && denom > 0)) return -1;
        const t = dot(q.normal, sub(q.origin, ro)) / denom;
        if (t <= 1e-4 || t >= tMax) return -1;
        const p = sub(at(ro, rd, t), q.origin);
        const a = dot(p, q.u) / dot(q.u, q.u);
        const b = dot(p, q.v) / dot(q.v, q.v);
        return a < 0 || a > 1 || b < 0 || b > 1 ? -1 : t;
      };
      const positions = built.mesh?.mesh.positions ?? new Float32Array(0);
      const hitMesh = (ro, rd, tMax, cull) => {
        let best = -1;
        for (let i = 0; i < positions.length; i += 9) {
          const p0 = {
            x: positions[i],
            y: positions[i + 1],
            z: positions[i + 2],
          };
          const e1 = {
            x: positions[i + 3] - p0.x,
            y: positions[i + 4] - p0.y,
            z: positions[i + 5] - p0.z,
          };
          const e2 = {
            x: positions[i + 6] - p0.x,
            y: positions[i + 7] - p0.y,
            z: positions[i + 8] - p0.z,
          };
          const cross = (a, b) => ({
            x: a.y * b.z - a.z * b.y,
            y: a.z * b.x - a.x * b.z,
            z: a.x * b.y - a.y * b.x,
          });
          const pv = cross(rd, e2);
          const det = dot(e1, pv);
          if (Math.abs(det) < 1e-12 || (cull && det < 0)) continue;
          const s = sub(ro, p0);
          const u = dot(s, pv) / det;
          const q = cross(s, e1);
          const v = dot(rd, q) / det;
          const t = dot(e2, q) / det;
          if (u < 0 || v < 0 || u + v > 1 || t <= 1e-4 || t >= tMax) continue;
          if (best < 0 || t < best) best = t;
        }
        return best;
      };
      const nearest = (ro, rd) => {
        let best = null;
        let bestT = 1e20;
        for (const q of built.quads) {
          const t = hitQuad(q, ro, rd, bestT, true);
          if (t > 0) {
            bestT = t;
            best = q;
          }
        }
        const meshT = hitMesh(ro, rd, bestT, true);
        if (meshT > 0) return { quad: null, t: meshT };
        return best === null ? null : { quad: best, t: bestT };
      };
      const blocked = (ro, rd, tMax) =>
        built.quads.some((q) => hitQuad(q, ro, rd, tMax, false) > 0) ||
        hitMesh(ro, rd, tMax, false) > 0;
      const emitter = built.quads[built.lights[0].quadIndex];
      const emitterPoints = [0.1, 0.5, 0.9].flatMap((a) =>
        [0.1, 0.5, 0.9].map((b) => ({
          x: emitter.origin.x + emitter.u.x * a + emitter.v.x * b,
          y: emitter.origin.y + emitter.u.y * a + emitter.v.y * b,
          z: emitter.origin.z + emitter.u.z * a + emitter.v.z * b,
        })),
      );
      const classify = (px, py) => {
        const ndcX = ((px + 0.5) / width) * 2 - 1;
        const ndcY = 1 - ((py + 0.5) / height) * 2;
        const ray = {
          x:
            basis.forward.x +
            basis.right.x * ndcX * basis.tanHalfFov * basis.aspect +
            basis.up.x * ndcY * basis.tanHalfFov,
          y:
            basis.forward.y +
            basis.right.y * ndcX * basis.tanHalfFov * basis.aspect +
            basis.up.y * ndcY * basis.tanHalfFov,
          z:
            basis.forward.z +
            basis.right.z * ndcX * basis.tanHalfFov * basis.aspect +
            basis.up.z * ndcY * basis.tanHalfFov,
        };
        const len = Math.sqrt(dot(ray, ray));
        const dir = { x: ray.x / len, y: ray.y / len, z: ray.z / len };
        const hit = nearest(basis.pos, dir);
        if (
          hit === null ||
          hit.quad === null ||
          hit.quad.material.emission.x > 0
        )
          return null;
        const normal =
          dot(hit.quad.normal, dir) > 0
            ? {
                x: -hit.quad.normal.x,
                y: -hit.quad.normal.y,
                z: -hit.quad.normal.z,
              }
            : hit.quad.normal;
        const point = at(basis.pos, dir, hit.t);
        const lifted = at(point, normal, 1e-3);
        const cosSun = dot(normal, toSun);
        const sunReaches = cosSun > 0 && !blocked(lifted, toSun, 1e20);
        const emitterReaches = emitterPoints.some((target) => {
          const to = sub(target, lifted);
          const dist = Math.sqrt(dot(to, to));
          const wi = { x: to.x / dist, y: to.y / dist, z: to.z / dist };
          return (
            dot(normal, wi) > 0 &&
            dot(emitter.normal, { x: -wi.x, y: -wi.y, z: -wi.z }) > 0 &&
            !blocked(lifted, wi, dist - 2e-3)
          );
        });
        return {
          sunReaches,
          emitterReaches,
          cosSun,
          albedo: hit.quad.material.albedo,
          floor: hit.quad.normal.y === 1 && hit.quad.origin.y === 0,
        };
      };

      // A pixel counts for a class only when its four corners and centre agree,
      // so edges of shadows and silhouettes are left out.
      const classes = new Map();
      const sum = { x: 0, y: 0, z: 0 };
      for (let py = 0; py < height; py++) {
        for (let px = 0; px < width; px++) {
          const i = (py * width + px) * 4;
          sum.x += data[i];
          sum.y += data[i + 1];
          sum.z += data[i + 2];
          const centre = classify(px, py);
          if (centre === null) continue;
          const stable = [
            [-0.5, -0.5],
            [0.5, -0.5],
            [-0.5, 0.5],
            [0.5, 0.5],
          ].every(([dx, dy]) => {
            const c = classify(px + dx * 0.999, py + dy * 0.999);
            return (
              c !== null &&
              c.sunReaches === centre.sunReaches &&
              c.emitterReaches === centre.emitterReaches &&
              c.floor === centre.floor
            );
          });
          if (!stable) continue;
          const keys = [];
          if (centre.sunReaches) keys.push("sunLit");
          else if (centre.cosSun <= 0) keys.push("backFacing");
          else keys.push("sunShadowed");
          if (centre.floor && centre.sunReaches) keys.push("floorSunLit");
          if (centre.floor && !centre.sunReaches && centre.cosSun > 0)
            keys.push("floorSunShadowed");
          if (!centre.sunReaches && !centre.emitterReaches)
            keys.push("noDirectLight");
          if (centre.floor && !centre.sunReaches && centre.emitterReaches)
            keys.push("floorEmitterOnly");
          for (const key of keys) {
            const entry = classes.get(key) ?? {
              count: 0,
              mean: [0, 0, 0],
              expectedSun: [0, 0, 0],
              samples: [],
            };
            entry.count++;
            for (let c = 0; c < 3; c++) {
              entry.mean[c] += data[i + c];
            }
            const irradiance = built.sun.irradiance;
            const albedo = centre.albedo;
            entry.expectedSun[0] +=
              (albedo.x * irradiance.x * Math.max(centre.cosSun, 0)) / Math.PI;
            entry.expectedSun[1] +=
              (albedo.y * irradiance.y * Math.max(centre.cosSun, 0)) / Math.PI;
            entry.expectedSun[2] +=
              (albedo.z * irradiance.z * Math.max(centre.cosSun, 0)) / Math.PI;
            classes.set(key, entry);
          }
        }
      }
      const result = {};
      for (const [key, entry] of classes) {
        result[key] = {
          count: entry.count,
          mean: entry.mean.map((v) => v / entry.count),
          expectedSun: entry.expectedSun.map((v) => v / entry.count),
        };
      }
      const pixels = width * height;
      return {
        classes: result,
        mean: [sum.x / pixels, sum.y / pixels, sum.z / pixels],
      };
    },
    {
      patch: technique.patch,
      base: BASE,
      extra: directOnly ? technique.directOnly : {},
      lights,
      frames: technique.frames ?? 1,
      sunAngles: sunAngles ?? null,
    },
  );

const prepare = async (page) => {
  await page.goto("/");
  const source = await page.request.get("/src/gi/scene.ts");
  test.skip(
    !source.headers()["content-type"]?.includes("javascript"),
    "Development modules unavailable",
  );
  await requireRenderer(page, { timeout: 30_000 });
};

const close = (got, want, relative, absolute) =>
  got.every((v, c) => Math.abs(v - want[c]) <= absolute + relative * want[c]);

for (const technique of TECHNIQUES) {
  test.describe(technique.name, () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(240_000);
      await prepare(page);
    });

    test("the sun lights what it reaches and nothing behind it", async ({
      page,
    }) => {
      const run = await render(page, {
        technique,
        lights: { sun: true },
        directOnly: true,
      });
      expect(run).not.toBeNull();
      const { classes } = run;
      expect(classes.floorSunLit?.count ?? 0).toBeGreaterThan(20);
      const lit = classes.floorSunLit;
      // E_sun * cos / PI, scaled by the floor's albedo (the render is the
      // radiance leaving a diffuse surface, not the irradiance on it).
      expect(
        close(lit.mean, lit.expectedSun, 0.02, 1e-3),
        `lit ${JSON.stringify(lit)}`,
      ).toBe(true);
      for (const key of ["floorSunShadowed", "backFacing"]) {
        const entry = classes[key];
        expect(entry?.count ?? 0, key).toBeGreaterThan(5);
        expect(
          entry.mean.every((v) => Math.abs(v) < 1e-4),
          `${key} ${JSON.stringify(entry)}`,
        ).toBe(true);
      }
    });

    test("moving the sun moves the shadow", async ({ page }) => {
      const before = await render(page, {
        technique,
        lights: { sun: true },
        directOnly: true,
      });
      const after = await render(page, {
        technique,
        lights: { sun: true },
        directOnly: true,
        sunAngles: { azimuthDeg: -80, elevationDeg: 55 },
      });
      expect(before).not.toBeNull();
      expect(after).not.toBeNull();
      expect(after.classes.floorSunLit?.count ?? 0).toBeGreaterThan(5);
      expect(
        before.mean.some((v, c) => Math.abs(v - after.mean[c]) > 1e-3),
      ).toBe(true);
      const lit = after.classes.floorSunLit;
      expect(close(lit.mean, lit.expectedSun, 0.02, 1e-3)).toBe(true);
    });

    test("the emitter and the sun add without double counting", async ({
      page,
    }) => {
      const emitter = await render(page, {
        technique,
        lights: { emitter: true },
      });
      const sun = await render(page, { technique, lights: { sun: true } });
      const both = await render(page, {
        technique,
        lights: { emitter: true, sun: true },
      });
      for (const run of [emitter, sun, both]) expect(run).not.toBeNull();
      const sumOfParts = emitter.mean.map((v, c) => v + sun.mean[c]);
      expect(
        close(both.mean, sumOfParts, 0.04, 1e-3),
        `both ${JSON.stringify(both.mean)} parts ${JSON.stringify(sumOfParts)}`,
      ).toBe(true);
      expect(sun.mean.every((v) => v > 0)).toBe(true);
    });

    test("shows indoor, indirect and outdoor light in one frame", async ({
      page,
    }) => {
      const all = await render(page, {
        technique,
        lights: { emitter: true, sun: true, sky: true },
      });
      expect(all).not.toBeNull();
      const { classes } = all;
      expect(classes.floorEmitterOnly?.count ?? 0).toBeGreaterThan(5);
      expect(classes.floorEmitterOnly.mean.every((v) => v > 0.01)).toBe(true);
      expect(classes.noDirectLight?.count ?? 0).toBeGreaterThan(5);
      expect(classes.noDirectLight.mean.every((v) => v > 0.005)).toBe(true);
      const lit = classes.floorSunLit;
      expect(lit.mean.every((v, c) => v >= lit.expectedSun[c] * 0.97)).toBe(
        true,
      );
    });

    // The sky is lit by the sun, so zeroing the sun would black the sky too:
    // put the sun on the far side of the window instead.
    test("the sky alone lights the interior", async ({ page }) => {
      const skyOnly = await render(page, {
        technique,
        lights: { sun: true, sky: true },
        sunAngles: { azimuthDeg: 80, elevationDeg: 40 },
      });
      expect(skyOnly).not.toBeNull();
      expect(skyOnly.classes.floorSunLit?.count ?? 0).toBe(0);
      expect(skyOnly.mean.every((v) => v > 0.01)).toBe(true);
      const floor = skyOnly.classes.floorSunShadowed;
      expect(floor?.count ?? 0).toBeGreaterThan(5);
      expect(floor.mean.every((v) => v > 0.001)).toBe(true);
    });
  });
}

test.describe("ReSTIR BDPT toggles", () => {
  const bdpt = TECHNIQUES[3];

  test.beforeEach(async ({ page }) => {
    test.setTimeout(240_000);
    await prepare(page);
  });

  test("direct light off drops the sun at the visible vertex", async ({
    page,
  }) => {
    const run = await render(page, {
      technique: { ...bdpt, directOnly: { diEnabled: false } },
      lights: { sun: true },
      directOnly: true,
    });
    const lit = run.classes.floorSunLit;
    expect(lit.count).toBeGreaterThan(20);
    expect(lit.mean[0]).toBeLessThan(0.5 * lit.expectedSun[0]);
  });

  test("indirect light off keeps only the sun at the visible vertex", async ({
    page,
  }) => {
    const run = await render(page, {
      technique: { ...bdpt, directOnly: { giEnabled: false } },
      lights: { sun: true },
      directOnly: true,
    });
    const { floorSunLit: lit, floorSunShadowed: shadowed } = run.classes;
    expect(close(lit.mean, lit.expectedSun, 0.02, 1e-3)).toBe(true);
    expect(shadowed.mean.every((v) => Math.abs(v) < 1e-4)).toBe(true);
  });
});
