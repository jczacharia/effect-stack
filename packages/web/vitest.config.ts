import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";

export default defineProject({
  resolve: {
    alias: { "@/": fileURLToPath(new URL("./src/", import.meta.url)) },
    dedupe: ["effect"],
  },
  test: { name: "web", environment: "node" },
});
