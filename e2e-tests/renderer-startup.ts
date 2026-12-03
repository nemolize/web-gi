import { expect, type Page, test } from "@playwright/test";

type StartupOptions = { minFrames?: number; timeout?: number };

export const waitForRendererStartup = async (
  page: Page,
  { minFrames = 1, timeout = 20_000 }: StartupOptions = {},
): Promise<"ready" | "unsupported"> => {
  const notice = page.getByRole("alert");
  const unsupported = notice.filter({
    has: page.getByRole("heading", {
      name: "WebGPU is not available",
      exact: true,
    }),
  });
  const failure = notice.filter({
    has: page.getByRole("heading", {
      name: "Renderer unavailable",
      exact: true,
    }),
  });
  const accumulated = page.getByTestId("stat-accumulated");
  let unavailable = false;

  await expect
    .poll(
      async () => {
        unavailable = (await unsupported.count()) > 0;
        if (unavailable) return true;
        const [message] = await failure.allTextContents();
        if (message !== undefined) throw new Error(message);
        // Stats are absent during startup. An auto-wait here would block
        // polling even if the unsupported notice appeared in the meantime.
        const [frames] = await accumulated.allTextContents();
        return Number(frames) >= minFrames;
      },
      {
        timeout,
        message: `Waiting for WebGPU startup or ${minFrames} accumulated frame(s)`,
      },
    )
    .toBe(true);

  return unavailable ? "unsupported" : "ready";
};

export const requireRenderer = async (
  page: Page,
  options?: StartupOptions,
): Promise<void> => {
  const outcome = await waitForRendererStartup(page, options);
  test.skip(outcome === "unsupported", "requires WebGPU");
};
