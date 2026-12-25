import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Actor } from "./Actor.ts";

it.effect("an agent never carries a role, even if one is sent", () =>
  Effect.gen(function* () {
    const actor = yield* Schema.decodeUnknownEffect(Actor)({
      _tag: "Agent",
      userId: "ada",
      keyId: "key-1",
      role: "admin",
    });
    assert.notProperty(actor, "role");
  }),
);
