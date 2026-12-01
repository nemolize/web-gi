// Runs a TypeScript file that imports from `src/` through Vite's SSR loader, so
// the `@/` alias resolves. Usage: node scripts/run-ts.mjs <file.ts> [args...]
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const [file, ...args] = process.argv.slice(2);
if (file === undefined) throw new Error("Pass the TypeScript file to run.");

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  resolve: { alias: { "@": resolve(root, "src") } },
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  ssr: { external: ["meshoptimizer"] },
});
try {
  const module = await server.ssrLoadModule(resolve(root, file));
  await module["main"](args);
} finally {
  await server.close();
}
