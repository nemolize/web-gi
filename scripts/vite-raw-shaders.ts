import type { Plugin } from "vite";

export function refreshRawShaders(): Plugin {
  return {
    name: "web-gi:refresh-raw-shaders",
    apply: "serve",
    configureServer(server) {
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

        // An atomic save can miss Vite's watcher. Drop the cached transform
        // before Vite checks the ETag or serves the raw import.
        const graph = server.environments.client.moduleGraph;
        try {
          const shader = await graph.getModuleByUrl(moduleUrl);
          if (shader?.transformResult) graph.invalidateModule(shader);
        } catch (error) {
          next(error);
          return;
        }
        next();
      });
    },
  };
}
