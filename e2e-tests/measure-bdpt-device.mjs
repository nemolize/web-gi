// Frame time and stability of ReSTIR BDPT on an attached Android Chrome.
//   adb forward tcp:9222 localabstract:chrome_devtools_remote
//   adb reverse tcp:5198 tcp:5198
//   CDP_ENDPOINT=http://127.0.0.1:9222 node e2e-tests/measure-bdpt-device.mjs \
//     http://localhost:5198 OUT_JSONL PLAN_JSON
// PLAN_JSON is an array of conditions:
//   { "scene": "classic", "neighbors": 4, "bounces": 3, "cap": 0, "resize": false }
// Optional: "settings" (render settings patch), "query" (extra URL parameters).
import { appendFileSync, readFileSync } from "node:fs";
import process from "node:process";

import { chromium } from "playwright";

const [baseURL, outputPath, planPath] = process.argv.slice(2);
const cdpURL = process.env["CDP_ENDPOINT"];
if (!cdpURL || !baseURL || !outputPath || !planPath)
  throw Error(
    "Usage: CDP_ENDPOINT=URL measure-bdpt-device.mjs BASE_URL OUT_JSONL PLAN_JSON",
  );

const STALL_MS = 30_000;
const FIRST_FRAME_MS = 240_000;
const STILL_FRAMES = 30;
const STILL_MS = 10_000;
const MOTION_MS = 10_000;

const instrument = () => {
  const probe = { presents: [], errors: [], workgroups: {} };
  window.__probe = probe;
  const current = GPUCanvasContext.prototype.getCurrentTexture;
  GPUCanvasContext.prototype.getCurrentTexture = function () {
    probe.presents.push(performance.now());
    return current.call(this);
  };
  const requestDevice = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (descriptor) {
    const device = await requestDevice.call(this, descriptor);
    probe.adapter = {
      vendor: this.info.vendor,
      architecture: this.info.architecture,
      device: this.info.device,
      description: this.info.description,
    };
    device.addEventListener("uncapturederror", (event) =>
      probe.errors.push("uncaptured: " + event.error.message),
    );
    void device.lost.then((info) => {
      if (info.reason !== "destroyed")
        probe.errors.push("device lost: " + info.message);
    });
    return device;
  };
  const compile = GPUDevice.prototype.createComputePipelineAsync;
  GPUDevice.prototype.createComputePipelineAsync = function (descriptor) {
    const size = descriptor.compute.constants?.BDPT_WORKGROUP_SIZE;
    return compile.call(this, descriptor).then((pipeline) => {
      if (size !== undefined) probe.workgroups[descriptor.label] = size;
      return pipeline;
    });
  };
};

const failures = (page) =>
  page.evaluate(() => [
    ...window.__probe.errors,
    ...[...document.querySelectorAll('[role="alert"]')].map(
      (node) => node.textContent,
    ),
  ]);

const check = async (page, events) => {
  const found = [...events, ...(await failures(page))];
  if (found.length) throw Error(found.join(" | "));
};

const presentCount = (page) =>
  page.evaluate(() => window.__probe.presents.length);

const waitForPresents = async (page, events, count, first = STALL_MS) => {
  const from = await presentCount(page);
  let seen = from;
  let deadline = Date.now() + first;
  while (seen < from + count) {
    await page.waitForTimeout(250);
    await check(page, events);
    const now = await presentCount(page);
    if (now > seen) {
      seen = now;
      deadline = Date.now() + STALL_MS;
    } else if (Date.now() > deadline) throw Error("stalled: no new frame");
  }
};

const cadence = async (page, since) => {
  const times = await page.evaluate(
    (from) => window.__probe.presents.slice(from),
    since,
  );
  if (times.length < 2) return { frames: times.length, ms: null };
  const gaps = times.slice(1).map((time, index) => time - times[index]);
  const sorted = [...gaps].sort((a, b) => a - b);
  return {
    frames: gaps.length,
    ms: (times.at(-1) - times[0]) / gaps.length,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    maxMs: sorted.at(-1),
  };
};

const still = async (page, events) => {
  const since = await presentCount(page);
  const start = Date.now();
  do await waitForPresents(page, events, 1);
  while (
    (await presentCount(page)) - since <= STILL_FRAMES ||
    Date.now() - start < STILL_MS
  );
  return cadence(page, since);
};

const motion = async (page, events) => {
  const box = await page.locator("canvas").first().boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const since = await presentCount(page);
  const start = Date.now();
  let step = 0;
  let seen = since;
  let lastProgress = Date.now();
  let maxInputMs = 0;
  try {
    while (Date.now() - start < MOTION_MS || seen - since < 10) {
      const sent = Date.now();
      await page.mouse.move(x + 60 * Math.sin(++step / 8), y);
      await page.waitForTimeout(30);
      const now = await presentCount(page);
      maxInputMs = Math.max(maxInputMs, Date.now() - sent);
      if (now > seen) {
        seen = now;
        lastProgress = Date.now();
        await check(page, events);
      } else if (Date.now() - lastProgress > STALL_MS) {
        await check(page, events);
        throw Error("stalled: no frame during camera motion");
      }
    }
    return { ...(await cadence(page, since)), maxInputMs };
  } finally {
    await page.mouse.up();
  }
};

const image = (page) =>
  page.evaluate(async () => {
    const capture = await window.__gi.capture();
    if (capture === null) return null;
    let sum = 0;
    let nonFinite = 0;
    let black = 0;
    let bright = 0;
    const { data, width, height } = capture;
    const channels = data.length / (width * height);
    for (let i = 0; i < data.length; i += channels) {
      const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (!Number.isFinite(l)) nonFinite++;
      else {
        sum += l;
        if (l <= 1e-4) black++;
        if (l >= 4) bright++;
      }
    }
    const pixels = width * height;
    return {
      width,
      height,
      meanLuminance: sum / pixels,
      nonFinite,
      blackFraction: black / pixels,
      brightFraction: bright / pixels,
    };
  });

const size = (page) =>
  page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    return [canvas.width, canvas.height];
  });

const run = async (context, condition) => {
  const page = await context.newPage();
  const events = [];
  page.on("crash", () => events.push("page crashed"));
  page.on("pageerror", (error) => events.push("pageerror: " + error.message));
  const result = { ...condition, startedAt: new Date().toISOString() };
  let phase = "load";
  try {
    await page.addInitScript(instrument);
    await page.goto(
      `${baseURL}/?restir=bdpt&bdptDispatchPixels=${condition.cap}${condition.query ?? ""}`,
    );
    page.on("load", () => events.push("page was reloaded"));
    await page.waitForFunction(() => window.__gi !== undefined, null, {
      timeout: FIRST_FRAME_MS,
    });
    await page.evaluate((patch) => window.__gi.configure(patch), {
      scene: condition.scene,
      spatialSamples: condition.neighbors,
      maxBounces: condition.bounces,
      ...condition.settings,
    });
    phase = "compile and warm-up";
    await page.waitForTimeout(2000);
    await waitForPresents(page, events, 10, FIRST_FRAME_MS);
    result.adapter = await page.evaluate(() => window.__probe.adapter);
    result.workgroups = await page.evaluate(() => window.__probe.workgroups);
    result.userAgent = await page.evaluate(() => navigator.userAgent);
    result.renderSize = await size(page);
    phase = "still";
    result.still = await still(page, events);
    result.image = await image(page);
    phase = "camera motion";
    result.motion = await motion(page, events);
    phase = "after motion";
    const released = Date.now();
    const fromRelease = await presentCount(page);
    while (Date.now() - released < 5000) {
      await page.waitForTimeout(100);
      await check(page, events);
    }
    result.framesIn5s = (await presentCount(page)) - fromRelease;
    result.screenshot = `${outputPath}.${result.startedAt.replaceAll(":", "-")}.png`;
    await page.screenshot({ path: result.screenshot });
    await waitForPresents(page, events, 10);
    if (condition.resize) {
      phase = "resolution change";
      await page.evaluate(() =>
        window.__gi.configure({ resolutionScale: 0.25 }),
      );
      await page.waitForTimeout(1000);
      await waitForPresents(page, events, 5, FIRST_FRAME_MS);
      result.reducedSize = await size(page);
      await page.evaluate(() =>
        window.__gi.configure({ resolutionScale: 0.75 }),
      );
      await page.waitForTimeout(1000);
      await waitForPresents(page, events, 5, FIRST_FRAME_MS);
      result.restoredSize = await size(page);
      if (String(result.reducedSize) === String(result.renderSize))
        throw Error("render size did not change");
      result.restoredImage = await image(page);
    }
    await check(page, events);
    result.ok = true;
  } catch (error) {
    result.ok = false;
    result.failedPhase = phase;
    result.error = String(error.message ?? error).slice(0, 2000);
  } finally {
    await page.close().catch(() => undefined);
  }
  return result;
};

const plan = JSON.parse(readFileSync(planPath, "utf8"));
const browser = await chromium.connectOverCDP(cdpURL);
try {
  const context = browser.contexts()[0];
  for (const [index, condition] of plan.entries()) {
    const result = await run(context, condition);
    appendFileSync(outputPath, JSON.stringify(result) + "\n");
    console.log(
      `[${index + 1}/${plan.length}] ${condition.scene} n=${condition.neighbors}` +
        ` b=${condition.bounces} cap=${condition.cap}: ` +
        (result.ok
          ? `still ${result.still.ms?.toFixed(0)} ms, motion ${result.motion.ms?.toFixed(0)} ms`
          : `FAIL (${result.failedPhase}) ${result.error.slice(0, 200)}`),
    );
  }
} finally {
  await browser.close();
}
