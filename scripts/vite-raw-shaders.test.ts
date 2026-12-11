import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ViteDevServer } from "vite";
import { createServer } from "vite";
import { expect, test } from "vitest";

import { refreshRawShaders } from "./vite-raw-shaders.ts";

test("refreshes warmed shader imports after an atomic save without a watch event", async () => {
  const root = await mkdtemp(join(tmpdir(), "web-gi-raw-shaders-"));
  let server: ViteDevServer | undefined;
  try {
    const probeDir = join(root, "test-results");
    const shader = join(probeDir, "probe.wgsl");
    await mkdir(probeDir);
    await writeFile(shader, "// original shader\n");
    await writeFile(join(probeDir, "probe.txt"), "plain raw import\n");

    server = await createServer({
      configFile: false,
      root,
      base: "/app/",
      plugins: [refreshRawShaders()],
      server: { host: "127.0.0.1", port: 0, watch: null, ws: false },
    });
    await server.listen();
    const base = server.resolvedUrls?.local[0];
    if (!base) throw new Error("Vite did not report a local address");
    const importUrl = new URL("test-results/probe.wgsl?import&raw", base);
    const rawUrl = new URL("test-results/probe.wgsl?raw", base);
    const plainUrl = new URL("test-results/probe.txt?import&raw", base);

    const warm = await fetch(importUrl);
    expect(warm.status).toBe(200);
    expect(await warm.text()).toContain(
      'export default "// original shader\\n"',
    );
    const warmEtag = warm.headers.get("etag") ?? "";
    expect(warmEtag).not.toBe("");

    const replacement = join(probeDir, "probe.tmp");
    await writeFile(replacement, "// updated shader\n");
    await rename(replacement, shader);

    const reloaded = await fetch(importUrl, {
      headers: { "If-None-Match": warmEtag },
    });
    expect(reloaded.status).toBe(200);
    expect(await reloaded.text()).toContain(
      'export default "// updated shader\\n"',
    );
    expect(await (await fetch(rawUrl)).text()).toContain("updated shader");
    expect(await (await fetch(plainUrl)).text()).toContain(
      'export default "plain raw import\\n"',
    );
  } finally {
    try {
      await server?.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
