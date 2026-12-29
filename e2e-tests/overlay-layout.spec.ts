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
  { width: 640, height: 513 },
  { width: 375, height: 553 },
  { width: 360, height: 560 },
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
        page.getByRole("group", { name: "Pinch and scroll action" }),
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

const loadStalledScene = async (page: Page): Promise<Locator> => {
  // A download that stalls after its first bytes, so the line has a percentage.
  await page.addInitScript(() => {
    const real = window.fetch;
    window.fetch = (input, init) =>
      typeof input === "string" && input.endsWith(".wgmb")
        ? Promise.resolve(
            new Response(
              new ReadableStream({
                start(stream) {
                  stream.enqueue(new Uint8Array(1024));
                },
              }),
            ),
          )
        : real(input, init);
  });
  await page.goto("/");
  await requireRenderer(page);
  const tray = page.getByRole("group", { name: "Pinned controls" });
  // The longest model name, so the longest detail line.
  await tray.getByRole("combobox", { name: "Scene" }).selectOption("whiteRoom");
  const status = page.getByRole("status").filter({ hasText: "Loading" });
  await expect(status).toContainText("(0%)");
  return status;
};

for (const size of [
  { width: 640, height: 300 },
  { width: 568, height: 320 },
]) {
  test(`shows the whole loading card clear of the controls at ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const status = await loadStalledScene(page);

    const card = status.locator("..");
    await expect(card).toBeInViewport({ ratio: 1 });
    expect(
      await card.evaluate((node) => [
        node.scrollWidth - node.clientWidth,
        node.scrollHeight - node.clientHeight,
      ]),
    ).toEqual([0, 0]);
    await expect(card.getByText("This can take a while")).toBeHidden();
    // Extra pins can grow the tray down to this band, but not into it.
    const box = await card.boundingBox();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(size.height - 64);

    const controls = [
      page.getByRole("application", { name: "Move joystick" }),
      page.getByRole("application", { name: "Look joystick" }),
      page.getByRole("button", { name: "Rise" }),
      page.getByRole("button", { name: "Descend" }),
      page.getByRole("group", { name: "Navigation mode" }),
      page.getByRole("group", { name: "Pinch and scroll action" }),
      page.getByRole("button", { name: "Controls" }),
    ];
    await expectClearOfTray(page, [card, ...controls]);
    for (const other of [
      page.getByRole("region", { name: "Stats" }),
      ...controls,
    ]) {
      await expect(other).toBeInViewport({ ratio: 1 });
      expect(await overlaps(card, other), String(other)).toBe(false);
    }
    await page
      .getByRole("button", { name: "Look around" })
      .click({ trial: true, timeout: 2_000 });
  });
}

for (const size of [
  { width: 360, height: 640 },
  { width: 375, height: 667 },
]) {
  test(`draws the loading card over the pins at ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const status = await loadStalledScene(page);

    const coveredPoints = await status.locator("..").evaluate((card) => {
      // Hit testing skips an element that takes no pointer input.
      card.style.pointerEvents = "auto";
      const { x, y, width, height } = card.getBoundingClientRect();
      const fractions = [0.1, 0.3, 0.5, 0.7, 0.9];
      return fractions.flatMap((across) =>
        fractions.filter((down) => {
          const hit = document.elementFromPoint(
            x + width * across,
            y + height * down,
          );
          return !card.contains(hit);
        }),
      ).length;
    });
    expect(coveredPoints).toBe(0);
  });
}
