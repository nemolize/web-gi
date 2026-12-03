import { expect, test } from "@playwright/test";

import { waitForRendererStartup } from "./renderer-startup";

for (const rejected of [false, true]) {
  const outcome = rejected ? "a rejected adapter request" : "no adapter";

  test(`startup detects ${outcome} after initialization begins`, async ({
    page,
  }) => {
    await page.addInitScript((rejectAdapter) => {
      Object.defineProperty(navigator, "gpu", {
        value: {
          requestAdapter: () =>
            new Promise((resolve, reject) => {
              window.addEventListener(
                "finish-adapter-request",
                () => {
                  if (rejectAdapter)
                    reject(new Error("Adapter request failed"));
                  else resolve(null);
                },
                { once: true },
              );
            }),
        },
      });
    }, rejected);
    await page.goto("/");
    await expect(page.getByRole("status")).toContainText("Starting WebGPU");
    await expect(page.getByTestId("stat-accumulated")).toHaveCount(0);
    await page.evaluate(() => {
      setTimeout(
        () => window.dispatchEvent(new Event("finish-adapter-request")),
        500,
      );
    });

    const startup = waitForRendererStartup(page, { timeout: 5_000 });
    if (rejected) {
      await expect(startup).rejects.toThrow("Adapter request failed");
    } else {
      await expect(startup).resolves.toBe("unsupported");
    }
  });
}

test("startup waits for the requested number of frames", async ({ page }) => {
  await page.setContent('<output data-testid="stat-accumulated">1</output>');
  await page.evaluate(() => {
    setTimeout(() => {
      const output = document.querySelector("output");
      if (output !== null) output.value = "30";
    }, 500);
  });

  await expect(
    waitForRendererStartup(page, { minFrames: 30, timeout: 5_000 }),
  ).resolves.toBe("ready");
  expect(await page.getByTestId("stat-accumulated").textContent()).toBe("30");
});
