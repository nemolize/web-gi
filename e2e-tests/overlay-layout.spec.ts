import { expect, type Locator, type Page, test } from "@playwright/test";

import { requireRenderer } from "./renderer-startup";

const SMALL_TEXT_LINE_PX = 16;
// Long enough for the stats to publish a few times.
const STATS_UPDATES_MS = 1_000;

test.use({ hasTouch: true, isMobile: true });

const defaultPinParts = (tray: Locator): Locator[] => [
  tray.getByRole("combobox", { name: "Scene" }),
  tray.getByRole("slider", { name: /Time of day/ }),
  tray.getByRole("heading", { name: "Renderer" }),
  tray.getByRole("heading", { name: "Sun" }),
];

const overlaps = async (a: Locator, b: Locator): Promise<boolean> => {
  const [first, second] = await Promise.all([a.boundingBox(), b.boundingBox()]);
  if (first === null || second === null) {
    throw new Error("cannot compare an element that is not on screen");
  }
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  );
};

const expectClearOfTray = async (page: Page, others: Locator[]) => {
  const tray = page.getByRole("group", { name: "Pinned controls" });
  // The cards, not the tray's own box, are what gets painted and pressed.
  const cards = await tray.locator(":scope > div:visible").all();
  expect(cards).toHaveLength(2);
  for (const card of cards) {
    for (const other of others) {
      expect(await overlaps(card, other), String(other)).toBe(false);
    }
  }
};

for (const size of [
  { width: 640, height: 360 },
  { width: 640, height: 300 },
  { width: 568, height: 320 },
]) {
  test(`shows both default pins without scrolling at ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto("/");

    const tray = page.getByRole("group", { name: "Pinned controls" });
    for (const part of defaultPinParts(tray)) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    expect(
      await tray.evaluate((node) => node.scrollHeight - node.clientHeight),
    ).toBe(0);
  });
}

test.describe("stats panel and pinned controls", () => {
  for (const size of [
    { width: 568, height: 320 },
    { width: 640, height: 300 },
    { width: 800, height: 300 },
    { width: 640, height: 360 },
    { width: 320, height: 640 },
    { width: 390, height: 844 },
    { width: 1280, height: 720 },
  ]) {
    test(`keeps the stats and pinned controls apart at ${String(size.width)}x${String(size.height)}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.route("**/*.wgmb", (route) => route.abort());
      await page.goto("/");
      await requireRenderer(page);

      const stats = page.getByRole("region", { name: "Stats" });
      const controls = [
        page.getByRole("application", { name: "Move joystick" }),
        page.getByRole("application", { name: "Look joystick" }),
        page.getByRole("button", { name: "Rise" }),
        page.getByRole("button", { name: "Descend" }),
        page.getByRole("group", { name: "Navigation mode" }),
        // The desktop sidebar replaces the button.
        ...(size.width < 1024
          ? [page.getByRole("button", { name: "Controls" })]
          : []),
      ];
      await expectClearOfTray(page, [stats, ...controls]);

      await stats.locator("summary").click();
      await expect(stats.getByTestId("stat-buffers")).toBeVisible();
      await expectClearOfTray(page, [stats]);
      // A reader of the targets list is scrolled down when the failure arrives.
      await stats.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });

      await page
        .getByRole("group", { name: "Pinned controls" })
        .getByRole("combobox", { name: "Scene" })
        .selectOption("sponza");
      const failure = stats.getByRole("alert");
      await expect(failure).toBeVisible();
      await expectClearOfTray(page, [stats, ...controls]);
      const [panelBox, failureBox] = await Promise.all([
        stats.boundingBox(),
        failure.boundingBox(),
      ]);
      expect(failureBox?.y).toBeGreaterThanOrEqual(panelBox?.y ?? Infinity);
      expect(
        (failureBox?.y ?? Infinity) + SMALL_TEXT_LINE_PX,
      ).toBeLessThanOrEqual((panelBox?.y ?? 0) + (panelBox?.height ?? 0));

      const scroll = (top: number) =>
        stats.evaluate((node, value) => {
          node.scrollTop = value;
          return node.scrollTop;
        }, top);
      // The stats keep updating; a reader's scroll position has to survive that.
      const read = await scroll(Number.MAX_SAFE_INTEGER);
      await page.waitForTimeout(STATS_UPDATES_MS);
      expect(await stats.evaluate((node) => node.scrollTop)).toBe(read);

      await page
        .getByRole("group", { name: "Pinned controls" })
        .getByRole("combobox", { name: "Scene" })
        .selectOption("sponza");
      await expect.poll(() => stats.evaluate((node) => node.scrollTop)).toBe(0);
    });
  }
});

for (const size of [
  { width: 640, height: 300 },
  { width: 568, height: 320 },
]) {
  test(`keeps the loading card under the controls at ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    // Never answered, so the card stays up.
    await page.route("**/*.wgmb", () => {});
    await page.goto("/");
    await requireRenderer(page);
    const tray = page.getByRole("group", { name: "Pinned controls" });
    await tray.getByRole("combobox", { name: "Scene" }).selectOption("sponza");
    const status = page.getByRole("status").filter({ hasText: "Loading" });
    await expect(status).toBeVisible();
    // The card ignores the pointer, which would hide it from the hit test.
    await status.evaluate((node) => {
      node.parentElement?.parentElement?.style.setProperty(
        "pointer-events",
        "auto",
      );
    });

    for (const control of [
      tray.getByRole("slider", { name: /Time of day/ }),
      page.getByRole("button", { name: "Rise" }),
      page.getByRole("button", { name: "Descend" }),
    ]) {
      await control.click({ trial: true, timeout: 2_000 });
    }
  });
}
