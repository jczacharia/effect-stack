import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { watch: { ignored: [`${import.meta.dirname}/reference-repos/**`] } },
  test: { projects: ["packages/*", "tasks"] },
});
