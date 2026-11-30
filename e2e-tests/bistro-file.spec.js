import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";

import { expect, test } from "@playwright/test";

const MODES = [
  ["restir-pt", { mode: "restir", restirMethod: "pt-fallback" }],
  ["path-traced", { mode: "path-traced", restirMethod: "gi" }],
  ["reference", { mode: "reference", restirMethod: "gi" }],
  ["bdpt", { mode: "restir", restirMethod: "bdpt" }],
];

for (const [name, patch] of MODES) {
  test(`a converted Bistro file renders in ${name}`, async ({ page }) => {
    test.skip(
      process.env.BISTRO_FILE === undefined,
      "No converted Bistro file",
    );
    test.setTimeout(300_000);
    const file = readFileSync(process.env.BISTRO_FILE);
    const sha256 = createHash("sha256").update(file).digest("hex");
    const errors = [];
    page.on("console", (m) => {
      if (/GPU ERROR|uncaptured/.test(m.text())) errors.push(m.text());
    });
    await page.route("https://models.example.test/bistro.wgmb", (route) =>
      route.fulfill({ status: 200, body: file }),
    );
    await page.goto("/");
    await expect(page.getByTestId("stat-accumulated")).not.toHaveText("0", {
      timeout: 30_000,
    });
    await page.evaluate(
      async ({ bytes, sha256, patch }) => {
        const { registerMeshManifest } = await import("/src/gi/mesh-models.ts");
        registerMeshManifest("bistro", {
          name: "Bistro",
          url: "https://models.example.test/bistro.wgmb",
          bytes,
          sha256,
          credit: "x",
        });
        globalThis.__gi.configure({ ...patch, scene: "bistro" });
      },
      { bytes: file.length, sha256, patch },
    );
    await expect(page.getByTestId("stat-triangles")).toBeVisible({
      timeout: 60_000,
    });
    await page.waitForTimeout(name === "bdpt" ? 25_000 : 6_000);
    if (process.env.BISTRO_SHOTS !== undefined) {
      await page.screenshot({
        path: `${process.env.BISTRO_SHOTS}/${name}.png`,
      });
    }
    expect(errors).toEqual([]);
  });
}
