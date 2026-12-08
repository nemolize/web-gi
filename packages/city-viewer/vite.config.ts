import { defineConfig } from "vite";

export default defineConfig({
  base: "/city-viewer/",
  build: { outDir: "../../dist/city-viewer", emptyOutDir: true },
});
