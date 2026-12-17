// Prints the instancing baseline metrics of #637, one record per fixture.
//
//   node scripts/run-ts.mjs e2e-tests/measure-instancing-baseline.ts \
//     --url http://localhost:5173 --out baseline.json --device Desktop
//
// Phone: attach it over adb, then add `--cdp http://127.0.0.1:9222 --device Fold5`
// (steps in docs/instancing-baseline.md). The dev server must be running.
import { writeFileSync } from "node:fs";
import process from "node:process";

import type { Browser, BrowserContext, Page } from "@playwright/test";
import { chromium } from "@playwright/test";

import type { OrbitCamera } from "../src/gi/camera";
import type {
  BaselineFixture,
  BaselineRecord,
  Metric,
  ReferenceDifference,
} from "../src/gi/instancing-baseline";
import {
  BASELINE_CAMERAS,
  BASELINE_COMPARISON_MS,
  BASELINE_FIXTURE_SCENES,
  BASELINE_FIXTURES,
  BASELINE_REFERENCE_FRAMES,
  BASELINE_RENDER_PIXELS,
  BASELINE_SETTINGS,
  logicalTriangleCount,
  MIN_FRAME_INTERVALS,
  nearestRank,
  parseBaselineFixture,
  summarizeFrameIntervals,
  WALK_FRAMES,
  walkCameraAt,
} from "../src/gi/instancing-baseline";
import { baselineCells } from "../src/gi/instancing-baseline-report";

type Options = {
  readonly url: string;
  readonly out: string;
  readonly device: string;
  readonly fixtures: readonly BaselineFixture[];
  readonly cdp: string | undefined;
  readonly referenceFrames: number;
};

const parseOptions = (args: readonly string[]): Options => {
  const values = new Map<string, string>();
  for (let at = 0; at < args.length; at += 2) {
    const key = args[at];
    const value = args[at + 1];
    if (key === undefined || !key.startsWith("--") || value === undefined) {
      throw new Error(`Expected "--name value" pairs, got "${args.join(" ")}"`);
    }
    values.set(key.slice(2), value);
  }
  const known = new Set([
    "url",
    "out",
    "device",
    "fixtures",
    "cdp",
    "reference-frames",
  ]);
  for (const key of values.keys()) {
    if (!known.has(key)) throw new Error(`Unknown option --${key}`);
  }
  const url = values.get("url");
  const out = values.get("out");
  const device = values.get("device");
  if (url === undefined || out === undefined || device === undefined) {
    throw new Error("--url, --out and --device are required");
  }
  const cdp = values.get("cdp");
  if (
    cdp !== undefined &&
    !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(cdp)
  ) {
    throw new Error("--cdp must be http://127.0.0.1:<port>");
  }
  const referenceFrames = Number(
    values.get("reference-frames") ?? BASELINE_REFERENCE_FRAMES,
  );
  if (!Number.isInteger(referenceFrames) || referenceFrames < 1) {
    throw new Error("--reference-frames must be a positive integer");
  }
  return {
    url,
    out,
    device,
    cdp,
    referenceFrames,
    fixtures: (values.get("fixtures") ?? BASELINE_FIXTURES.join(","))
      .split(",")
      .map(parseBaselineFixture),
  };
};

type HookSurface = {
  readonly sceneStats: () => {
    readonly shownScene: string;
    readonly loading: boolean;
    readonly failure: string | null;
    readonly width: number;
    readonly height: number;
    readonly storedTriangles: number;
    readonly residentBytes: number;
    readonly peakBytes: number;
  };
  readonly configure: (patch: Record<string, unknown>) => void;
  readonly setCamera: (camera: OrbitCamera) => void;
  readonly accumFrames: () => number;
  readonly capture: () => Promise<{
    readonly width: number;
    readonly height: number;
    readonly data: Float32Array;
  } | null>;
  readonly measurePerformance?: () => Promise<{
    readonly capture: {
      readonly runs: readonly {
        readonly measurement:
          | {
              readonly kind: "gpuTimestamp";
              readonly passMs: Readonly<
                Record<string, { readonly median: number }>
              >;
            }
          | { readonly kind: "wallFallback"; readonly reason: string };
      }[];
    };
  }>;
  readonly saveReferenceAfterFrames: (frames: number) => Promise<boolean>;
  readonly compareReferenceAfter: (
    label: string,
    durationMs: number,
  ) => Promise<{
    readonly relativeL2: number;
    readonly requestedDurationMs: number;
    readonly actualDurationMs: number;
    readonly targetFrames: number;
    readonly referenceFrames: number;
  } | null>;
  readonly bvhVisitCensus: () => Promise<BaselineRecord["bvhVisits"]>;
};

declare global {
  var __gi: HookSurface | undefined;
  var __presents: number[];
}

const unavailable = (error: unknown): { unavailable: string } => ({
  unavailable: error instanceof Error ? error.message : String(error),
});

const attempt = async <T>(run: () => Promise<T>): Promise<Metric<T>> => {
  try {
    return await run();
  } catch (error) {
    return unavailable(error);
  }
};

const instrumentPresents = (): void => {
  const presents: number[] = [];
  Object.assign(window, { __presents: presents });
  const current = GPUCanvasContext.prototype.getCurrentTexture;
  GPUCanvasContext.prototype.getCurrentTexture = function () {
    presents.push(performance.now());
    return current.call(this);
  };
};

const openPage = async (
  context: BrowserContext,
  scene: string,
): Promise<Page> => {
  const page = await context.newPage();
  await page.addInitScript(instrumentPresents);
  await page.addInitScript((value) => {
    localStorage.setItem("web-gi.last-scene", value);
  }, scene);
  return page;
};

const waitUntil = async (
  page: Page,
  label: string,
  predicate: () => Promise<boolean>,
  timeoutMs: number,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline)
      throw new Error(`Timed out waiting for ${label}`);
    await page.waitForTimeout(250);
  }
};

const presentCount = (page: Page): Promise<number> =>
  page.evaluate(() => globalThis.__presents.length);

const framesAfter = async (page: Page, from: number): Promise<number[]> =>
  page.evaluate((start) => globalThis.__presents.slice(start), from);

const intervalsOf = (times: readonly number[]): number[] =>
  times.slice(1).map((time, index) => time - (times[index] ?? time));

const LOAD_TIMEOUT_MS = 600_000;
const FRAME_TIMEOUT_MS = 900_000;
const SETTLE_TIMEOUT_MS = 120_000;

const measureFixture = async (
  context: BrowserContext,
  options: Options,
  fixture: BaselineFixture,
): Promise<BaselineRecord> => {
  const scene = BASELINE_FIXTURE_SCENES[fixture];
  const page = await openPage(context, scene);
  try {
    if (options.cdp === undefined) {
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await page.goto(options.url);
    await waitUntil(
      page,
      "the dev hooks",
      () => page.evaluate(() => globalThis.__gi !== undefined),
      60_000,
    );
    await waitUntil(
      page,
      `${scene} to load`,
      async () => {
        const stats = await page.evaluate(() => globalThis.__gi?.sceneStats());
        if (stats?.failure) throw new Error(stats.failure);
        return (
          stats !== undefined &&
          stats.shownScene === scene &&
          !stats.loading &&
          stats.width > 0
        );
      },
      LOAD_TIMEOUT_MS,
    );

    const setup = await page.evaluate(
      async ({ pixels, scene: sceneName, settings, camera }) => {
        const hooks = globalThis.__gi;
        if (hooks === undefined) throw new Error("No dev hooks");
        const canvas = document.querySelector("canvas");
        if (canvas === null) throw new Error("No canvas");
        const rect = canvas.getBoundingClientRect();
        const resolutionScale = Math.min(
          1,
          Math.sqrt(
            pixels / (rect.width * rect.height * window.devicePixelRatio ** 2),
          ),
        );
        hooks.configure({ ...settings, resolutionScale });
        hooks.setCamera(camera);
        const adapter = await navigator.gpu.requestAdapter();
        const info = adapter?.info;
        return {
          adapter: [info?.vendor, info?.architecture, info?.description]
            .filter(Boolean)
            .join(" / "),
          scene: sceneName,
        };
      },
      {
        pixels: BASELINE_RENDER_PIXELS,
        scene,
        settings: BASELINE_SETTINGS,
        camera:
          fixture === "walk" ? walkCameraAt(0) : BASELINE_CAMERAS[fixture],
      },
    );

    const configured = await presentCount(page);
    await waitUntil(
      page,
      "settled frames",
      async () => (await presentCount(page)) - configured > 30,
      FRAME_TIMEOUT_MS,
    );

    const memoryPeak = { residentBytes: 0 };
    let intervalTimes: number[];
    if (fixture === "walk") {
      const from = await presentCount(page);
      const path = Array.from({ length: WALK_FRAMES }, (_, frame) =>
        walkCameraAt(frame),
      );
      const sampled = await page.evaluate(
        async ({ cameras, timeoutMs }) => {
          const hooks = globalThis.__gi;
          const presents = globalThis.__presents;
          const start = presents.length;
          let step = 0;
          let seen = start;
          let resident = 0;
          const deadline = performance.now() + timeoutMs;
          while (step < cameras.length) {
            if (performance.now() > deadline) {
              throw new Error("The walk made no progress before its deadline");
            }
            await new Promise((resolve) => requestAnimationFrame(resolve));
            if (presents.length > seen) {
              seen = presents.length;
              const camera = cameras[step];
              step += 1;
              if (camera !== undefined) hooks?.setCamera(camera);
              resident = Math.max(
                resident,
                hooks?.sceneStats().residentBytes ?? 0,
              );
            }
          }
          return resident;
        },
        { cameras: path, timeoutMs: FRAME_TIMEOUT_MS },
      );
      memoryPeak.residentBytes = sampled;
      intervalTimes = await framesAfter(page, from);
    } else {
      const from = await presentCount(page);
      await waitUntil(
        page,
        `${String(MIN_FRAME_INTERVALS + 1)} frames`,
        async () => (await presentCount(page)) - from > MIN_FRAME_INTERVALS,
        FRAME_TIMEOUT_MS,
      );
      intervalTimes = await framesAfter(page, from);
    }
    const frameTime = summarizeFrameIntervals(intervalsOf(intervalTimes));

    const gpuPassMs = await attempt(async () => {
      const result = await page.evaluate(async () => {
        const capture = await globalThis.__gi?.measurePerformance?.();
        if (capture === undefined) throw new Error("No performance hook");
        return capture.capture.runs.map((run) => run.measurement);
      });
      const perPass = new Map<string, number[]>();
      for (const measurement of result) {
        if (measurement.kind !== "gpuTimestamp") {
          throw new Error(measurement.reason);
        }
        for (const [pass, summary] of Object.entries(measurement.passMs)) {
          perPass.set(pass, [...(perPass.get(pass) ?? []), summary.median]);
        }
      }
      return Object.fromEntries(
        [...perPass].map(([pass, medians]) => [
          pass,
          nearestRank(
            medians.sort((a, b) => a - b),
            50,
          ),
        ]),
      );
    });

    const bvhVisits = await attempt(() =>
      page.evaluate(async () => {
        const census = await globalThis.__gi?.bvhVisitCensus();
        if (census === undefined) throw new Error("No census hook");
        return census;
      }),
    );

    const referenceDifference = await attempt<ReferenceDifference>(async () => {
      if (fixture === "walk") {
        await page.evaluate(
          (camera) => {
            globalThis.__gi?.setCamera(camera);
          },
          walkCameraAt(WALK_FRAMES - 1),
        );
      }
      return page.evaluate(
        async ({ referenceFrames, durationMs, settleMs }) => {
          const hooks = globalThis.__gi;
          if (hooks === undefined) throw new Error("No dev hooks");
          const settle = async (frames: number): Promise<void> => {
            const target = globalThis.__presents.length + frames;
            const deadline = performance.now() + settleMs;
            while (globalThis.__presents.length < target) {
              if (performance.now() > deadline) {
                throw new Error("No frames were presented while settling");
              }
              await new Promise((resolve) => requestAnimationFrame(resolve));
            }
          };
          hooks.configure({ mode: "reference" });
          await settle(10);
          const saved = await hooks.saveReferenceAfterFrames(referenceFrames);
          if (!saved) throw new Error("No stable reference frame to save");
          hooks.configure({ mode: "restir" });
          await settle(10);
          const report = await hooks.compareReferenceAfter(
            "baseline",
            durationMs,
          );
          if (report === null) throw new Error("No comparison report");
          return {
            relativeL2: report.relativeL2,
            requestedDurationMs: report.requestedDurationMs,
            actualDurationMs: report.actualDurationMs,
            frames: report.targetFrames,
            referenceFrames: report.referenceFrames,
          };
        },
        {
          referenceFrames: options.referenceFrames,
          durationMs: BASELINE_COMPARISON_MS,
          settleMs: SETTLE_TIMEOUT_MS,
        },
      );
    });

    const stats = await page.evaluate(() => {
      const value = globalThis.__gi?.sceneStats();
      if (value === undefined) throw new Error("No dev hooks");
      return value;
    });
    return {
      fixture,
      adapter: setup.adapter,
      renderSize: `${String(stats.width)}x${String(stats.height)}`,
      storedTriangles: stats.storedTriangles,
      logicalTriangles: logicalTriangleCount(stats.storedTriangles),
      residentBytes: Math.max(stats.residentBytes, memoryPeak.residentBytes),
      peakBytes: stats.peakBytes,
      gpuPassMs,
      bvhVisits,
      frameTime,
      referenceDifference,
    };
  } finally {
    await page.close();
  }
};

export const main = async (args: readonly string[]): Promise<void> => {
  const options = parseOptions(args);
  let browser: Browser;
  let context: BrowserContext;
  if (options.cdp === undefined) {
    browser = await chromium.launch({
      headless: false,
      args: [
        "--enable-unsafe-webgpu",
        ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
      ],
    });
    context = await browser.newContext({ deviceScaleFactor: 1 });
  } else {
    browser = await chromium.connectOverCDP(options.cdp);
    const existing = browser.contexts()[0];
    if (existing === undefined)
      throw new Error("No browser context on the device");
    context = existing;
  }
  const records: BaselineRecord[] = [];
  try {
    for (const fixture of options.fixtures) {
      const record = await measureFixture(context, options, fixture);
      records.push(record);
      writeFileSync(
        options.out,
        `${JSON.stringify({ device: options.device, records }, null, 2)}\n`,
      );
      process.stdout.write(
        `\n## ${fixture}\n${baselineCells(record)
          .map(([label, value]) => `${label}: ${value}`)
          .join("\n")}\n`,
      );
    }
  } finally {
    await browser.close();
  }
};
