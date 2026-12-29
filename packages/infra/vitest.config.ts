import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "infra",
    // Runs the app on this machine, as `alchemy dev` does. Nothing reaches Cloudflare.
    env: { ALCHEMY_DEV: "true" },
    // Each test uses ids of its own, so they can all run at once.
    sequence: { concurrent: true },
    tags: [{ name: "full", description: "Real stack, left out of check and test" }],
  },
});
