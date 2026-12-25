import effect from "@enfect/oxlint";
import base from "../../oxlint.config.ts";

// The repo's rules, without the parts that skip this folder.
export default {
  ...base,
  ignorePatterns: [],
  overrides: [],
  // On for one folder in the repo, and tested here.
  rules: { ...base.rules, "repo/no-or-die": "error", "repo/no-asserted-read": "error" },
  jsPlugins: [...effect.configs.recommended.jsPlugins, "../src/lint.ts"],
};
