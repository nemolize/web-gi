// Renders scenes in Reference mode and compares two such renders, so a shader
// change can be shown not to move the converged image.
//
//   node scripts/run-ts.mjs e2e-tests/render-difference.ts render \
//     --url http://localhost:5173 --out before --scenes classic,instancingTrees
//   node scripts/run-ts.mjs e2e-tests/render-difference.ts compare before after
//
// `render` needs the dev server running; run it once on the base commit and
// once on the change. `--frames N` sets the accumulated frames (default 1,024).
import { readFileSync, writeFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

import { chromium } from "@playwright/test";

import { cameraForScene } from "../src/gi/camera";
import { compareLinear } from "../src/gi/compare";
import {
  BASELINE_CAMERAS,
  BASELINE_REFERENCE_FRAMES,
  BASELINE_RENDER_PIXELS,
  BASELINE_SETTINGS,
} from "../src/gi/instancing-baseline";
import type { SelectableScene } from "../src/gi/scene";

const SCENES: Readonly<Record<string, SelectableScene>> = {
  classic: "classic",
  glassShapes: "glassShapes",
  sphereField: "sphereField",
  trees: "instancingTrees",
  vending: "instancingVending",
  shinjuku: "shinjuku",
};

const cameraOf = (name: string) => {
  const scene = SCENES[name];
  if (scene === undefined) throw new Error(`Unknown scene ${name}`);
  if (name === "trees") return BASELINE_CAMERAS.trees;
  if (name === "vending") return BASELINE_CAMERAS.vending;
  if (name === "shinjuku") return BASELINE_CAMERAS.city;
  return cameraForScene(scene);
};

const option = (args: readonly string[], name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};

const render = async (args: readonly string[]): Promise<void> => {
  const url = option(args, "url");
  const out = option(args, "out");
  if (url === undefined || out === undefined) {
    throw new Error("--url and --out are required");
  }
  const known = new Set(["--url", "--out", "--scenes", "--frames"]);
  for (const flag of args.filter((arg) => arg.startsWith("--"))) {
    if (!known.has(flag)) throw new Error(`Unknown option ${flag}`);
  }
  const frames = Number(option(args, "frames") ?? BASELINE_REFERENCE_FRAMES);
  if (!Number.isInteger(frames) || frames < 1) {
    throw new Error("--frames must be a positive integer");
  }
  const names = (option(args, "scenes") ?? Object.keys(SCENES).join(",")).split(
    ",",
  );
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    headless: false,
    args: [
      "--enable-unsafe-webgpu",
      ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    ],
  });
  try {
    for (const name of names) {
      const scene = SCENES[name];
      if (scene === undefined) throw new Error(`Unknown scene ${name}`);
      const page = await (await browser.newContext()).newPage();
      await page.addInitScript((value) => {
        localStorage.setItem("web-gi.last-scene", value);
      }, scene);
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(url);
      await page.waitForFunction(() => globalThis.__gi !== undefined, null, {
        timeout: 60_000,
      });
      await page.waitForFunction(
        (wanted) => {
          const stats = globalThis.__gi?.sceneStats();
          return (
            stats !== undefined &&
            stats.shownScene === wanted &&
            !stats.loading &&
            stats.width > 0
          );
        },
        scene,
        { timeout: 600_000 },
      );
      const image = await page.evaluate(
        async ({ pixels, settings, camera, wanted }) => {
          const hooks = globalThis.__gi;
          if (hooks === undefined) throw new Error("No dev hooks");
          const canvas = document.querySelector("canvas");
          if (canvas === null) throw new Error("No canvas");
          const rect = canvas.getBoundingClientRect();
          const resolutionScale = Math.min(
            1,
            Math.sqrt(
              pixels /
                (rect.width * rect.height * window.devicePixelRatio ** 2),
            ),
          );
          hooks.configure({ ...settings, resolutionScale, mode: "reference" });
          hooks.setCamera(camera);
          const start = performance.now();
          while (hooks.accumFrames() < wanted) {
            if (performance.now() - start > 1_800_000) {
              throw new Error("Timed out accumulating");
            }
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          const captured = await hooks.capture();
          if (captured === null) throw new Error("No capture");
          return {
            width: captured.width,
            height: captured.height,
            data: Array.from(captured.data),
          };
        },
        {
          pixels: BASELINE_RENDER_PIXELS,
          settings: BASELINE_SETTINGS,
          camera: cameraOf(name),
          wanted: frames,
        },
      );
      writeFileSync(
        join(out, `${name}.json`),
        JSON.stringify({ width: image.width, height: image.height, frames }),
      );
      writeFileSync(
        join(out, `${name}.f32`),
        Buffer.from(Float32Array.from(image.data).buffer),
      );
      process.stdout.write(`rendered ${name} (${String(frames)} frames)\n`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
};

const load = (dir: string, name: string) => {
  const meta: unknown = JSON.parse(
    readFileSync(join(dir, `${name}.json`), "utf8"),
  );
  if (
    typeof meta !== "object" ||
    meta === null ||
    !("width" in meta) ||
    !("height" in meta) ||
    typeof meta.width !== "number" ||
    typeof meta.height !== "number"
  ) {
    throw new Error(`${name}.json has no size`);
  }
  const bytes = readFileSync(join(dir, `${name}.f32`));
  const data = new Float32Array(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength / 4,
  );
  return { width: meta.width, height: meta.height, data };
};

const compare = (args: readonly string[]): void => {
  const [before, after] = args;
  if (before === undefined || after === undefined) {
    throw new Error("compare takes two render directories");
  }
  for (const name of Object.keys(SCENES)) {
    try {
      const stats = compareLinear(load(after, name), load(before, name));
      process.stdout.write(
        `${name}: relativeL2 ${stats.relativeL2.toFixed(5)}, luminance ratio ${stats.luminanceRatio.toFixed(5)}\n`,
      );
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      )) {
        throw error;
      }
    }
  }
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [command, ...rest] = args;
  if (command === "render") await render(rest);
  else if (command === "compare") compare(rest);
  else throw new Error("Use `render` or `compare`");
};
