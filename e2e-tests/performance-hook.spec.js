import { expect, test } from "@playwright/test";

test("reads a three-run measurement through window.__gi without any UI", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  const gpuAvailable = await page.evaluate(async () =>
    Boolean(await navigator.gpu?.requestAdapter()),
  );
  test.skip(!gpuAvailable, "WebGPU unavailable.");
  await expect(page.getByTestId("stat-accumulated")).not.toHaveText("0", {
    timeout: 20_000,
  });
  await expect(page.getByRole("button", { name: /Measure/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Copy result/ })).toHaveCount(
    0,
  );
  await expect(page.getByTestId("stat-js-heap")).toHaveCount(0);

  const phases = [];
  await page.exposeFunction("recordProgress", (progress) => {
    phases.push(progress.phase);
  });
  const result = await page.evaluate(() =>
    window.__gi.measurePerformance(window.recordProgress),
  );

  const report = JSON.parse(result.report);
  expect(report.runCount).toBe(3);
  expect(report.runs).toHaveLength(3);
  expect(result.capture.runs).toHaveLength(3);
  expect(phases).toContain("warmup");
  expect(phases).toContain("sampling");
  expect(await page.evaluate(() => window.__gi.autoRun())).toEqual({
    status: "idle",
  });
});
