import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { DevToolsVite } from "@effect/ui-devtools/node";
import tailwindcss from "@tailwindcss/vite";

// Alchemy runs Vite for the Website Worker (`Cloudflare.Website.Vite` in
// packages/infra/src/stack.ts) and layers its Cloudflare integration on top of this config,
// in both `alchemy dev` and `alchemy deploy`.
export default defineConfig({
  // Serve under a path prefix when BASE_PATH is set (see packages/infra/src/stack.ts).
  base: process.env.BASE_PATH ?? "/",
  // DevToolsVite starts the Effect UI DevTools MCP server on 127.0.0.1:4774 under `vite dev`
  // only; `src/entry.ts` mounts the matching overlay in development builds.
  plugins: [DevToolsVite.plugin(), tailwindcss()],
  optimizeDeps: { entries: ["src/entry.ts"], include: ["effect", "effect/http"] },
  resolve: {
    alias: { "@/": fileURLToPath(new URL("./src/", import.meta.url)) },
    dedupe: ["effect"],
  },
  server: {
    watch: {
      ignored: [
        "**/.alchemy/**",
        `${fileURLToPath(new URL("../../reference-repos/", import.meta.url))}**`,
      ],
    },
  },
});
