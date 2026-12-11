import { EventEmitter, once } from "node:events";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ViteDevServer } from "vite";
import { createServer } from "vite";
import { expect, test } from "vitest";

import { refreshRawShaders } from "./vite-raw-shaders.ts";

test("refreshes warmed shader imports after an atomic save without a watch event", async () => {
  const root = await mkdtemp(join(tmpdir(), "web-gi-raw-shaders-"));
  const gate = new EventEmitter();
  let server: ViteDevServer | undefined;
  try {
    const probeDir = join(root, "test-results");
    const shader = join(probeDir, "probe.wgsl");
    await mkdir(probeDir);
    await writeFile(shader, "// original shader\n");
    const plain = join(probeDir, "probe.txt");
    await writeFile(plain, "plain raw import\n");
    await writeFile(
      join(root, "entry.js"),
      'export { default } from "./test-results/probe.wgsl?raw";\n',
    );

    server = await createServer({
      configFile: false,
      root,
      base: "/app/",
      plugins: [
        refreshRawShaders(),
        {
          name: "pause-shader-transform",
          async transform(source, id) {
            if (
              id.endsWith("/probe.wgsl?raw") &&
              source.includes("intermediate shader")
            ) {
              const released = once(gate, "release");
              gate.emit("paused");
              await released;
            }
          },
        },
      ],
      server: { host: "127.0.0.1", port: 0, watch: null, ws: false },
    });
    await server.listen();
    const base = server.resolvedUrls?.local[0];
    if (!base) throw new Error("Vite did not report a local address");
    const importUrl = new URL("test-results/probe.wgsl?import&raw", base);
    const rawUrl = new URL("test-results/probe.wgsl?raw", base);
    const plainUrl = new URL("test-results/probe.txt?import&raw", base);
    const entryUrl = new URL("entry.js", base);
    const graph = server.environments.client.moduleGraph;

    await (await fetch(entryUrl)).text();
    const warm = await fetch(importUrl);
    expect(warm.status).toBe(200);
    expect(await warm.text()).toContain(
      'export default "// original shader\\n"',
    );
    const warmEtag = warm.headers.get("etag") ?? "";
    expect(warmEtag).not.toBe("");
    const headers = { "If-None-Match": warmEtag };
    await (await fetch(entryUrl)).text();
    const entry = await graph.getModuleByUrl("/entry.js");
    const entryTransform = entry?.transformResult;
    expect(entryTransform).toBeTruthy();
    expect((await fetch(importUrl, { headers })).status).toBe(304);
    expect(entry?.transformResult).toBe(entryTransform);

    const warmPlain = await fetch(plainUrl);
    expect(await warmPlain.text()).toContain(
      'export default "plain raw import\\n"',
    );
    const plainEtag = warmPlain.headers.get("etag") ?? "";
    expect(plainEtag).not.toBe("");

    const replacement = join(probeDir, "probe.tmp");
    await writeFile(replacement, "// updated shader\n");
    await rename(replacement, shader);

    const reloaded = await fetch(importUrl, { headers });
    expect(reloaded.status).toBe(200);
    expect(await reloaded.text()).toContain(
      'export default "// updated shader\\n"',
    );
    expect(await (await fetch(rawUrl)).text()).toContain("updated shader");
    await writeFile(plain, "edited plain raw import\n");
    expect(
      (await fetch(plainUrl, { headers: { "If-None-Match": plainEtag } }))
        .status,
    ).toBe(304);

    await writeFile(replacement, "// intermediate shader\n");
    await rename(replacement, shader);
    const paused = once(gate, "paused", { signal: AbortSignal.timeout(2000) });
    const overlappingRequest = fetch(importUrl).then((response) =>
      response.text(),
    );
    const reload = (async () => {
      try {
        await paused;
        await writeFile(replacement, "// latest shader\n");
        await rename(replacement, shader);
        const latest = await fetch(importUrl, {
          signal: AbortSignal.timeout(2000),
        });
        expect(await latest.text()).toContain(
          'export default "// latest shader\\n"',
        );
      } finally {
        gate.emit("release");
      }
    })();
    const [overlappingBody] = await Promise.all([overlappingRequest, reload]);
    expect(overlappingBody).toContain(
      'export default "// intermediate shader\\n"',
    );
    expect(await (await fetch(importUrl)).text()).toContain(
      'export default "// latest shader\\n"',
    );
  } finally {
    gate.emit("release");
    try {
      await server?.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
