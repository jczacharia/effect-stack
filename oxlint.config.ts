import effect from "@enfect/oxlint";
import { defineConfig } from "oxlint";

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

// The UI ships only the shared contract and models, not the rest of the domain. Tests may use it all.
const backend = {
  group: ["@app/*/**", "!@app/domain/rpc", "!@app/domain/model"],
  message: "The UI may import only @app/domain/rpc and @app/domain/model.",
};

const vendored = {
  regex: "(?:^|/)reference-repos/",
  message: "reference-repos/ is reference only. Import from the installed package.",
};

const noExpect = ["@effect/vitest", "vitest"].map((name) => ({
  name,
  importNames: ["expect"],
  message: "Use assert: assert.strictEqual, or assert.deepStrictEqual for structures.",
}));

const jsonParse = {
  object: "JSON",
  property: "parse",
  message: "Decode with Schema.fromJsonString(Shape), which checks the shape too.",
};

const orDie = {
  object: "Effect",
  property: "orDie",
  message:
    "This hides a storage or SDK failure from callers. Map it to a Schema.TaggedError and list that error in the service contract.",
};

const mount = {
  object: "BrowserHost",
  property: "mount",
  message: "Only packages/web/src/entry.ts mounts the UI, so tests can import components.",
};

export default defineConfig({
  options: {
    reportUnusedDisableDirectives: "error",
    typeAware: true,
    typeCheck: false,
  },
  ignorePatterns: ["reference-repos/**"],
  plugins: ["import", "effecttsgo", "typescript", "node", "unicorn", "oxc", "vitest"],
  jsPlugins: [...effect.configs.recommended.jsPlugins, "./tasks/src/lint.ts"],
  rules: {
    "effecttsgo/abort-controller-in-effect": "error",
    "effecttsgo/acquire-release-disposable": "error",
    "effecttsgo/all-of-map-to-for-each": "error",
    "effecttsgo/any-unknown-in-error-context": "error",
    "effecttsgo/catch-all-tag-dispatch-to-catch-tag": "error",
    "effecttsgo/catch-all-to-map-error": "error",
    "effecttsgo/catch-chain-to-first-success-of": "error",
    "effecttsgo/catch-conditional-refail-to-catch-if": "error",
    "effecttsgo/catch-die-to-or-die": "error",
    "effecttsgo/catch-if-tag-to-catch-tag": "error",
    "effecttsgo/catch-refail-to-tap-error": "error",
    "effecttsgo/catch-tag-to-catch-reason": "error",
    "effecttsgo/catch-to-ignore": "error",
    "effecttsgo/catch-to-or-else-succeed": "error",
    "effecttsgo/catch-unfailable-effect": "error",
    "effecttsgo/class-self-mismatch": "error",
    "effecttsgo/crypto-random-uuid-in-effect": "error",
    "effecttsgo/duplicate-package": "error",
    "effecttsgo/effect-do-notation": "error",
    "effecttsgo/effect-fn-iife": "error",
    "effecttsgo/effect-fn-implicit-any": "error",
    "effecttsgo/effect-fn-opportunity": "error",
    "effecttsgo/effect-gen-uses-adapter": "error",
    "effecttsgo/effect-in-failure": "error",
    "effecttsgo/effect-in-void-success": "error",
    "effecttsgo/effect-map-flatten": "error",
    "effecttsgo/effect-map-void": "error",
    "effecttsgo/effect-sleep-zero-to-yield-now": "error",
    "effecttsgo/effect-succeed-with-void": "error",
    "effecttsgo/error-payload-shadows-name": "error",
    "effecttsgo/experimental-api-usage": "off",
    "effecttsgo/extends-native-error": "error",
    "effecttsgo/flat-map-conditional-to-filter-or-fail": "off",
    "effecttsgo/flat-map-ignored-param-to-and-then": "error",
    "effecttsgo/flat-map-to-map": "error",
    "effecttsgo/flat-map-to-tap": "error",
    "effecttsgo/floating-effect": "error",
    "effecttsgo/floating-effect-in-vitest": "error",
    "effecttsgo/generic-effect-services": "error",
    "effecttsgo/global-console-in-effect": "error",
    "effecttsgo/global-date-in-effect": "error",
    "effecttsgo/global-error-in-effect-catch": "error",
    "effecttsgo/global-error-in-effect-failure": "error",
    "effecttsgo/global-fetch-in-effect": "error",
    "effecttsgo/global-random-in-effect": "error",
    "effecttsgo/global-timers-in-effect": "error",
    "effecttsgo/instance-of-schema": "error",
    "effecttsgo/layer-merge-all-with-dependencies": "off",
    "effecttsgo/lazy-effect": "off",
    "effecttsgo/lazy-promise-in-effect-sync": "error",
    "effecttsgo/leaking-requirements": "off",
    "effecttsgo/map-some-to-as-some": "error",
    "effecttsgo/match-effect-to-map-both": "error",
    "effecttsgo/match-effect-to-match": "error",
    "effecttsgo/missed-pipeable-opportunity": "error",
    "effecttsgo/missing-effect-context": "error",
    "effecttsgo/missing-effect-error": "error",
    "effecttsgo/missing-effect-service-dependency": "error",
    "effecttsgo/missing-layer-context": "error",
    "effecttsgo/missing-return-yield-star": "error",
    "effecttsgo/missing-star-in-yield-effect-gen": "error",
    "effecttsgo/multiple-catch-tag": "error",
    "effecttsgo/multiple-effect-provide": "error",
    "effecttsgo/nested-effect-gen-yield": "error",
    "effecttsgo/new-schema-class": "error",
    "effecttsgo/non-object-effect-service-type": "error",
    "effecttsgo/obsolete-match-import": "error",
    "effecttsgo/obsolete-schema-import": "error",
    "effecttsgo/option-match-to-from-option": "error",
    "effecttsgo/outdated-api": "error",
    "effecttsgo/overridden-schema-constructor": "error",
    "effecttsgo/prefer-barrel-import": "error",
    "effecttsgo/prefer-namespace-import": "error",
    "effecttsgo/prefer-schema-type-property": "error",
    "effecttsgo/prefer-succeed-some-or-none": "error",
    "effecttsgo/prefer-typed-schema-decoder": "error",
    "effecttsgo/prefer-unsafe-constructor": "error",
    "effecttsgo/process-env-in-effect": "error",
    "effecttsgo/promise-in-effect-success": "error",
    "effecttsgo/provide-layer-succeed-to-provide-service": "error",
    "effecttsgo/race-first-with-sleep-to-timeout": "error",
    "effecttsgo/redundant-map-error": "error",
    "effecttsgo/redundant-or-die": "error",
    "effecttsgo/redundant-schema-tag-identifier": "error",
    "effecttsgo/return-effect-in-gen": "off",
    "effecttsgo/run-effect-inside-effect": "error",
    "effecttsgo/run-of-exit-to-run-exit": "error",
    "effecttsgo/schema-class-missing-brand": "off",
    "effecttsgo/schema-class-object-literal": "error",
    "effecttsgo/schema-literal-non-finite": "error",
    "effecttsgo/schema-number": "off",
    "effecttsgo/schema-opaque-instance-member": "error",
    "effecttsgo/schema-struct-with-tag": "error",
    "effecttsgo/schema-sync": "error",
    "effecttsgo/schema-sync-in-effect": "error",
    "effecttsgo/schema-union-of-literals": "error",
    "effecttsgo/scope-in-layer-effect": "error",
    "effecttsgo/service-not-as-class": "error",
    "effecttsgo/strict-effect-provide": "off",
    "effecttsgo/sync-to-succeed": "error",
    "effecttsgo/timeout-catch-tag-to-timeout-or-else": "error",
    "effecttsgo/try-catch-in-effect-gen": "error",
    "effecttsgo/unknown-in-effect-catch": "error",
    "effecttsgo/unnecessary-arrow-block": "error",
    "effecttsgo/unnecessary-effect-gen": "error",
    "effecttsgo/unnecessary-fail-yieldable-error": "error",
    "effecttsgo/unnecessary-pipe": "error",
    "effecttsgo/unnecessary-pipe-chain": "error",
    "effecttsgo/unnecessary-typeof-type": "error",
    "effecttsgo/unsafe-effect-type-assertion": "error",
    "effecttsgo/unstable-api-usage": "off",

    "repo/no-strict-equality": "error",
    "repo/no-throw": "error",
    "no-restricted-imports": ["error", { paths: noExpect, patterns: [vendored] }],
    "no-restricted-properties": ["error", jsonParse, mount],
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
    // The two places that run an Effect themselves.
    {
      files: ["packages/web/src/entry.ts", "packages/infra/src/stack.ts"],
      rules: { "effect/effect-run-in-body": "off", "repo/no-throw": "off" },
    },
    // stack.ts runs at plan time, where a failure should stop the deploy.
    {
      files: ["packages/{server,infra}/src/**/*.ts"],
      excludeFiles: ["packages/infra/src/stack.ts", "**/*.test.ts"],
      rules: { "no-restricted-properties": ["error", jsonParse, mount, orDie] },
    },
    // Playwright has its own expect and runs outside Effect.
    {
      files: ["e2e/**/*.ts"],
      rules: {
        "repo/no-strict-equality": "off",
        "effect/effect-promise-vs-trypromise": "off",
        "effect/avoid-try-catch": "off",
      },
    },
    {
      files: ["packages/{domain,web}/src/**/*.ts", "e2e/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { paths: noExpect, patterns: [vendored, platformPaths, domainHosts] },
        ],
      },
    },
    { files: ["packages/web/src/**/*.ts"], rules: { "repo/no-raw-color": "error" } },
    {
      files: ["packages/web/src/**/*.ts"],
      excludeFiles: ["**/*.test.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { paths: noExpect, patterns: [vendored, platformPaths, domainHosts, backend] },
        ],
      },
    },
    {
      files: ["packages/web/src/entry.ts"],
      rules: { "no-restricted-properties": ["error", jsonParse] },
    },
    // Starter tests that still use expect. Remove a file when you rewrite it, and don't add new ones.
    {
      files: [
        "packages/domain/src/api.test.ts",
        "packages/infra/src/stack.test.ts",
        "packages/web/src/api.test.ts",
        "packages/web/src/App.story.test.ts",
        "packages/web/src/components/ui/trace.play.test.ts",
        "packages/web/src/rpc.test.ts",
      ],
      rules: {
        "no-restricted-imports": ["error", { patterns: [vendored, platformPaths, domainHosts] }],
      },
    },
    // Starter code that predates these rules. Remove a file from the list when you rewrite it,
    // and don't add new ones.
    {
      files: [
        "packages/domain/src/api.ts",
        "packages/domain/src/api.test.ts",
        "packages/web/src/rpc.test.ts",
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
        "effecttsgo/effect-fn-opportunity": "off",
        "effect/avoid-direct-tag-checks": "off",
        "effect/avoid-untagged-errors": "off",
        "effect/no-length-comparison": "off",
      },
    },
  ],
});
