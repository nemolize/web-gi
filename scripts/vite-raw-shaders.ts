import { statSync } from "node:fs";

import type { EnvironmentModuleNode, Plugin } from "vite";

export function refreshRawShaders(): Plugin {
  return {
    name: "web-gi:refresh-raw-shaders",
    apply: "serve",
    configureServer(server) {
      const revisions = new WeakMap<EnvironmentModuleNode, string>();
      server.middlewares.use(async (request, _response, next) => {
        const { method, url } = request;
        const base = server.config.base;
        if ((method !== "GET" && method !== "HEAD") || !url?.startsWith(base)) {
          next();
          return;
        }

        let moduleUrl: string;
        try {
          moduleUrl = decodeURI("/" + url.slice(base.length));
        } catch {
          next();
          return;
        }
        if (!/^[^?]+\.wgsl\?(?:[^&]*&)*raw(?:&|$)/.test(moduleUrl)) {
          next();
          return;
        }

        // An atomic save can miss Vite's watcher. Invalidate changed modules
        // before Vite reuses a cached response or joins a pending transform.
        const graph = server.environments.client.moduleGraph;
        try {
          const shader = await graph.getModuleByUrl(moduleUrl);
          if (shader?.file) {
            const stats = statSync(shader.file, {
              bigint: true,
              throwIfNoEntry: false,
            });
            const revision = stats
              ? `${stats.ino}:${stats.ctimeNs}:${stats.mtimeNs}`
              : "missing";
            if (revisions.get(shader) !== revision) {
              revisions.set(shader, revision);
              graph.invalidateModule(shader);
            }
          }
        } catch (error) {
          next(error);
          return;
        }
        next();
      });
    },
  };
}
