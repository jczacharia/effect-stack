import { defineConfig, type OxfmtConfig } from "oxfmt";

export default defineConfig({
  semi: true,
  singleQuote: false,
  tabWidth: 2,
  useTabs: false,
  printWidth: 100,
  endOfLine: "lf",
  trailingComma: "all",
  ternaries: true,
  sortPackageJson: true,
  insertFinalNewline: true,
  embeddedLanguageFormatting: "auto",
  sortImports: {
    newlinesBetween: false,
  },
  sortTailwindcss: {
    functions: ["cva", "cn", "cx", "clsx", "class", "classes"],
    stylesheet: "packages/web/src/styles.css",
  },
  ignorePatterns: [
    "reference-repos/**",
    ".claude/skills/alchemy-domain/**",
    ".agents/skills/alchemy-domain/**",
  ],
} satisfies OxfmtConfig);
