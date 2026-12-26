import { defineProject } from "vitest/config";

export default defineProject({
  resolve: {
    // Reads `@/` from tsconfig.json.
    tsconfigPaths: true,
    dedupe: ["effect"],
  },
  test: { name: "web", environment: "node" },
});
