import { defineConfig } from "oxlint";
import effect from "@enfect/oxlint";

// The compiler refuses a path to another package's .ts file. It accepts one into that package's
// node_modules, or in the UI to `api.ts?worker`, so import statements with those are refused here.
const platformPaths = {
  // `../../server/`, `../../packages/server/` and `@/../../server/`
  regex: "^(?:@/\\.\\./|\\.\\.?/)(?:\\.\\.?/)*(?:packages/)?(?:server|infra)(?:/|$)",
  message:
    "Only packages/server and packages/infra may use the platform. Use a contract from packages/domain.",
};

// `@alchemy.run/domain` is for every package, but these parts of it host a model on a platform.
const domainHosts = {
  regex: "^@alchemy\\.run/domain/(?:AWS|Cloudflare|EffectCluster|GCP|Rivet)(?:/|$)",
  message: "Host the model in packages/server. Everywhere else, import only the model itself.",
};

const vendored = {
  regex: "(?:^|/)reference-repos/",
  message: "reference-repos/ is reference only. Import from the installed package.",
};

export default defineConfig({
  ignorePatterns: ["reference-repos/**", "tasks/fixtures/**"],
  plugins: ["typescript", "vitest"],
  jsPlugins: [...effect.configs.recommended.jsPlugins, "./tasks/src/lint.ts"],
  rules: {
    "repo/no-strict-equality": "error",
    "repo/no-throw": "error",
    "repo/no-expect": "error",
    "repo/prefer-effect-fn": "error",
    "repo/effect-fn-span-name": "error",
    "repo/no-raw-color": "error",
    "no-restricted-imports": ["error", { patterns: [vendored] }],
    "no-restricted-properties": [
      "error",
      {
        object: "JSON",
        property: "parse",
        message: "Decode with Schema.fromJsonString(Shape), which checks the shape too.",
      },
    ],
    "vitest/expect-expect": "error",
    "vitest/no-conditional-in-test": "error",
    // Doesn't know it.effect, so it reports every assertion inside one.
    "vitest/no-standalone-expect": "off",
    "effect/avoid-direct-tag-checks": "error",
    "effect/avoid-mutable-state": "error",
    "effect/avoid-schema-suffix": "error",
    "effect/avoid-untagged-errors": "error",
    "effect/effect-catchall-default": "error",
    "effect/effect-promise-vs-trypromise": "error",
    "effect/effect-run-in-body": "error",
    "effect/no-barrel-imports": "error",
    "effect/no-cause-in-http-response": "error",
    "effect/no-length-comparison": "error",
    "effect/no-unsupported-tailwind-spacing": "error",
    "effect/prefer-duration-constructors": "error",
    "effect/prefer-effect-is": "error",
    "effect/prefer-namespace-imports": "error",
    "effect/prefer-redacted-config": "error",
    "effect/require-schema-type-alias": "error",
    "effect/use-temp-file-scoped": "error",
    "effect/avoid-non-null-assertion": "error",
    "effect/avoid-option-getorthrow": "error",
    "effect/avoid-try-catch": "error",
    "effect/no-chained-type-assertions": "error",
    "effect/no-module-mocking": "error",
    "typescript/no-explicit-any": "error",
    // Even with a reason: a suppressed type error hides the next one on that line.
    "typescript/ban-ts-comment": ["error", { "ts-expect-error": true }],
    "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    "no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
      },
    ],
  },
  overrides: [
    // A test may run a Promise that is known to resolve.
    {
      files: ["**/*.test.ts"],
      rules: { "effect/effect-promise-vs-trypromise": "off" },
    },
    // Every rule here is an Effect generator that needs no setup, so it never yields.
    { files: ["tasks/src/lint.ts"], rules: { "require-yield": "off" } },
    // The two places that run an Effect themselves.
    {
      files: ["packages/web/src/entry.ts", "packages/infra/src/stack.ts"],
      rules: { "effect/effect-run-in-body": "off", "repo/no-throw": "off" },
    },
    {
      files: ["packages/{server,infra}/src/**/*.ts"],
      rules: { "repo/no-asserted-read": "error" },
    },
    // stack.ts runs at plan time, where a failure should stop the deploy.
    {
      files: ["packages/{server,infra}/src/**/*.ts"],
      excludeFiles: ["packages/infra/src/stack.ts", "**/*.test.ts"],
      rules: { "repo/no-or-die": "error" },
    },
    // Playwright has its own expect and runs outside Effect.
    {
      files: ["e2e/**/*.ts"],
      rules: {
        "repo/no-strict-equality": "off",
        "repo/no-expect": "off",
        "effect/effect-promise-vs-trypromise": "off",
        "effect/avoid-try-catch": "off",
      },
    },
    // Starter code that predates these rules. Remove a file from the list when you rewrite it,
    // and don't add new ones.
    {
      files: [
        "packages/domain/src/api.ts",
        "packages/domain/src/api.test.ts",
        "packages/web/src/rpc.test.ts",
        "tasks/src/boundary.test.ts",
        "packages/server/src/edge.ts",
        "packages/infra/src/stack.ts",
        "packages/infra/src/stack.test.ts",
        "packages/web/src/App.story.test.ts",
        "packages/web/src/api.test.ts",
        "packages/web/src/entry.ts",
        "packages/web/src/components/ui/bubble.ts",
        "packages/web/src/components/ui/button.ts",
        "packages/web/src/components/ui/input.ts",
        "packages/web/src/components/ui/textarea.ts",
        "packages/web/src/components/ui/trace.ts",
        "packages/web/src/components/ui/trace.play.test.ts",
      ],
      rules: {
        "repo/no-strict-equality": "off",
        "repo/no-expect": "off",
        "repo/prefer-effect-fn": "off",
        "vitest/no-conditional-in-test": "off",
        "effect/avoid-direct-tag-checks": "off",
        "effect/avoid-untagged-errors": "off",
        "effect/no-length-comparison": "off",
      },
    },
    {
      files: ["packages/{domain,web}/src/**/*.ts", "e2e/**/*.ts"],
      rules: {
        "no-restricted-imports": ["error", { patterns: [vendored, platformPaths, domainHosts] }],
      },
    },
  ],
});
