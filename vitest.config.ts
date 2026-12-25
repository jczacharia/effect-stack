import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@/": fileURLToPath(new URL("./src/ui/", import.meta.url)) },
    dedupe: ["effect"],
  },
  server: { watch: { ignored: [`${import.meta.dirname}/reference-repos/**`] } },
  test: {
    include: ["src/**/*.test.ts", "tasks/**/*.test.ts"],
    environment: "node",
  },
});
