import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@/": fileURLToPath(new URL("./src/ui/", import.meta.url)) },
    dedupe: ["effect"],
  },
  server: { watch: { ignored: [`${import.meta.dirname}/reference-repos/**`] } },
  test: {
    projects: [
      // The app, until it moves into packages.
      { extends: true, test: { name: "app", include: ["src/**/*.test.ts"], environment: "node" } },
      "tasks",
    ],
  },
});
