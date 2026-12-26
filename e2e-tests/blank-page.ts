import type { Page } from "@playwright/test";

// Fulfilled here because Vite answers navigations, even to `/@vite/client`,
// with the app, whose renderer can take over `globalThis.__gi`.
export const openBlankPage = async (page: Page): Promise<void> => {
  await page.route("**/e2e-blank", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto("/e2e-blank");
};
