import { AST, Diagnostic, type ESTree, Plugin, Rule, RuleContext, Visitor } from "effect-oxlint";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";

// This repo's own lint rules, for conventions no installed tool checks. The message is the
// documentation: it says what to write instead, at the moment it matters.

const meta = (description: string) => Rule.meta({ type: "problem", description });

const report = Effect.fnUntraced(function* (node: ESTree.Node, message: string) {
  const context = yield* RuleContext;
  yield* context.report(Diagnostic.make({ node, message }));
});

const noStrictEquality = Rule.define({
  name: "no-strict-equality",
  meta: meta("Compare with Equal.equals or a guard"),
  create: function* () {
    return Visitor.on(
      "BinaryExpression",
      Effect.fnUntraced(function* (node) {
        if (Array.contains(["===", "!==", "==", "!="], node.operator)) {
          yield* report(
            node,
            "Use Equal.equals(a, b), with both sides of the same type: it accepts unrelated types and is then always false. To narrow, use a guard such as Predicate.isUndefined, Predicate.isNull, Predicate.isTagged or Option.isSome. For empty text, use String.isEmpty. For a token, key or signature, neither is safe: compare in constant time.",
          );
        }
      }),
    );
  },
});

const noThrow = Rule.banStatement("ThrowStatement", {
  message:
    "Fail with a typed error: return yield* new NotFound({ id }), where NotFound is a Schema.TaggedError. For a bug that can't be handled, use Effect.die.",
});

// Only on in packages/server and packages/infra, where the calls that can fail are.
const noOrDie = Rule.banMember("Effect", "orDie", {
  message:
    "This hides a storage or SDK failure from callers. Map it to a Schema.TaggedError and list that error in the service contract.",
});

// Reads whose type parameter is the caller's claim: Durable Object, SQL, D1 and KV storage.
const storageReads = ["get", "list", "exec", "all", "first", "raw", "run"];

const checkClaimedType = Effect.fnUntraced(function* (
  node: ESTree.CallExpression | ESTree.TaggedTemplateExpression,
) {
  const claimed = Option.fromNullishOr(node.typeArguments).pipe(
    Option.flatMap(({ params }) => Array.head(params)),
    Option.filter(({ type }) => !Equal.equals(type, "TSUnknownKeyword")),
  );
  if (Option.isSome(claimed)) {
    yield* report(
      node,
      "Nothing checks this type, and older code may have written the data. Read it as unknown and decode it with Schema.decodeUnknownEffect(Shape), mapping a failure to a Schema.TaggedError.",
    );
  }
});

const noAssertedRead = Rule.define({
  name: "no-asserted-read",
  meta: meta("Decode stored data instead of naming its type"),
  create: function* () {
    return Visitor.merge(
      Visitor.on(
        "CallExpression",
        Effect.fnUntraced(function* (node) {
          const isRead = AST.narrow(node.callee, "MemberExpression").pipe(
            Option.flatMap((callee) => AST.narrow(callee.property, "Identifier")),
            Option.exists(({ name }) => Array.contains(storageReads, name)),
          );
          if (isRead) {
            yield* checkClaimedType(node);
          }
        }),
      ),
      // sql<Row>`SELECT ...`
      Visitor.on("TaggedTemplateExpression", checkClaimedType),
    );
  },
});

const noExpect = Rule.define({
  name: "no-expect",
  meta: meta("Assert with assert from @effect/vitest"),
  create: function* () {
    return Visitor.on(
      "ImportSpecifier",
      Effect.fnUntraced(function* (node) {
        const imported = Predicate.hasProperty(node.imported, "name") ? node.imported.name : "";
        if (Equal.equals(imported, "expect")) {
          yield* report(
            node,
            "Use assert: assert.strictEqual, or assert.deepStrictEqual for structures.",
          );
        }
      }),
    );
  },
});

// Effect.gen(...), also when it is followed by .pipe(...).
const isGen = (node: ESTree.Node): boolean =>
  Option.exists(
    AST.narrow(node, "CallExpression"),
    (call) =>
      AST.isCallOf(call, "Effect", "gen") ||
      Option.exists(AST.narrow(call.callee, "MemberExpression"), (callee) => isGen(callee.object)),
  );

// `{ return x }` returns x and does nothing else.
const onlyReturn = (body: ESTree.Node) =>
  AST.narrow(body, "BlockStatement").pipe(
    Option.filter((block) => Equal.equals(block.body.length, 1)),
    Option.flatMap((block) => Array.head(block.body)),
    Option.flatMap(AST.narrow("ReturnStatement")),
    Option.flatMap((statement) => Option.fromNullOr(statement.argument)),
  );

// Where a function gets a name. Callbacks, such as the one given to it.effect, have none.
const named = ["VariableDeclarator", "Property", "PropertyDefinition", "MethodDefinition"];

// { onNone: () => ... } in Option.match(x, { ... }): a handler, not an operation with a name.
const isMatchHandler = (node: ESTree.Node) =>
  Option.fromNullishOr(node.parent?.parent?.parent).pipe(
    Option.flatMap(AST.narrow("CallExpression")),
    Option.flatMap(({ callee }) => AST.narrow(callee, "MemberExpression")),
    Option.flatMap(({ property }) => AST.narrow(property, "Identifier")),
    Option.exists(({ name }) => name.startsWith("match")),
  );

const checkFunction = Effect.fnUntraced(function* (
  node: ESTree.Function | ESTree.ArrowFunctionExpression,
) {
  const isNamed =
    Equal.equals(node.type, "FunctionDeclaration") || Array.contains(named, node.parent.type);
  const returnsGen = Option.fromNullOr(node.body).pipe(
    Option.exists((body) => isGen(body) || Option.exists(onlyReturn(body), isGen)),
  );
  if (isNamed && returnsGen && !isMatchHandler(node)) {
    yield* report(
      node,
      'Write this as Effect.fn("Module.operation")(function* (...) { ... }): it adds a span and better stack traces. Use Effect.fnUntraced for a small internal helper. Pass what you would .pipe as later arguments.',
    );
  }
});

const preferEffectFn = Rule.define({
  name: "prefer-effect-fn",
  meta: meta("A function that returns an Effect is an Effect.fn"),
  create: function* () {
    return Visitor.merge(
      Visitor.on("ArrowFunctionExpression", checkFunction),
      Visitor.on("FunctionDeclaration", checkFunction),
      Visitor.on("FunctionExpression", checkFunction),
    );
  },
});

const spanName = /^[A-Z]\w*(\.\w+)+$/;

const effectFnSpanName = Rule.define({
  name: "effect-fn-span-name",
  meta: meta('Name Effect.fn spans "Module.operation"'),
  create: function* () {
    return Visitor.on(
      "CallExpression",
      Effect.fnUntraced(function* (node) {
        if (!AST.isCallOf(node, "Effect", "fn")) {
          return;
        }
        const isNamed = Array.head(node.arguments).pipe(
          Option.flatMap(AST.narrow("Literal")),
          Option.exists(({ value }) => Predicate.isString(value) && spanName.test(value)),
        );
        if (!isNamed) {
          yield* report(
            node,
            'Name the span "Module.operation", such as Effect.fn("Orders.find"). For a helper that needs no span, use Effect.fnUntraced.',
          );
        }
      }),
    );
  },
});

// A color derived from a token, such as oklch(from_var(--primary)...), follows the theme.
const rawColor =
  /(?:^|[\s:!])(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|placeholder|fill|stroke|outline|decoration|from|via|to|accent|caret|divide|shadow)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|mist|olive|taupe)-\d{2,3}|white|black|\[(?:#|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\((?!from_var)))/;

const checkColor = Effect.fnUntraced(function* (node: ESTree.Node, text: string) {
  if (rawColor.test(text)) {
    yield* report(
      node,
      "Use a semantic token from packages/web/src/styles.css, such as bg-card or text-muted-foreground, so the color follows the theme. If none fits, add one there for both light and dark.",
    );
  }
});

const noRawColor = Rule.define({
  name: "no-raw-color",
  meta: meta("Use theme tokens instead of raw Tailwind colors"),
  create: function* () {
    return Visitor.merge(
      Visitor.on(
        "Literal",
        Effect.fnUntraced(function* (node) {
          if (Predicate.isString(node.value)) {
            yield* checkColor(node, node.value);
          }
        }),
      ),
      Visitor.on(
        "TemplateElement",
        Effect.fnUntraced(function* (node) {
          yield* checkColor(node, node.value.raw);
        }),
      ),
    );
  },
});

export default Plugin.define({
  name: "repo",
  rules: {
    "no-strict-equality": noStrictEquality,
    "no-throw": noThrow,
    "no-or-die": noOrDie,
    "no-asserted-read": noAssertedRead,
    "no-expect": noExpect,
    "prefer-effect-fn": preferEffectFn,
    "effect-fn-span-name": effectFnSpanName,
    "no-raw-color": noRawColor,
  },
});
