import { definePlugin, defineRule, type ESTree } from "@oxlint/plugins";

// The rules no installed tool has. The message is the documentation: it says what to write
// instead, at the moment it matters.

const equality = ["===", "!==", "==", "!="];

const noStrictEquality = defineRule({
  create: (context) => ({
    BinaryExpression(node) {
      if (equality.includes(node.operator)) {
        context.report({
          node,
          message:
            "Use Equal.equals(a, b), with both sides of the same type: it accepts unrelated types and is then always false. To narrow, use a guard such as Predicate.isUndefined, Predicate.isNull, Predicate.isTagged or Option.isSome. For empty text, use String.isEmpty. For a token, key or signature, neither is safe: compare in constant time.",
        });
      }
    },
  }),
});

const noThrow = defineRule({
  create: (context) => ({
    ThrowStatement(node) {
      context.report({
        node,
        message:
          "Fail with a typed error: return yield* NotFound.make({ id }), where NotFound is a Schema.TaggedError. For a bug that can't be handled, use Effect.die.",
      });
    },
  }),
});

// A color derived from a token, such as oklch(from_var(--primary)...), follows the theme.
const rawColor =
  /(?:^|[\s:!])(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|placeholder|fill|stroke|outline|decoration|from|via|to|accent|caret|divide|shadow)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|mist|olive|taupe)-\d{2,3}|white|black|\[(?:#|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\((?!from_var)))/;

const noRawColor = defineRule({
  create: (context) => {
    const check = (node: ESTree.Node, text: string) => {
      if (rawColor.test(text)) {
        context.report({
          node,
          message:
            "Use a semantic token from packages/web/src/styles.css, such as bg-card or text-muted-foreground, so the color follows the theme. If none fits, add one there for both light and dark.",
        });
      }
    };
    return {
      Literal: (node) => check(node, String(node.value)),
      TemplateElement: (node) => check(node, node.value.raw),
    };
  },
});

export const rules = {
  "no-strict-equality": noStrictEquality,
  "no-throw": noThrow,
  "no-raw-color": noRawColor,
};

export default definePlugin({ meta: { name: "repo" }, rules });
