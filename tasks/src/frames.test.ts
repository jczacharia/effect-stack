import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { decode, encode } from "./frames.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

const decodeAll = Effect.fnUntraced(function* (chunks: ReadonlyArray<Uint8Array>) {
  return yield* Stream.fromIterable(chunks).pipe(decode, Stream.runCollect);
});

describe("frames", () => {
  it("counts bytes, not characters", () => {
    const text = new TextDecoder().decode(encode("é"));
    assert.strictEqual(text, "Content-Length: 2\r\n\r\né");
  });

  it.effect("reads several messages from one chunk", () =>
    Effect.gen(function* () {
      const bodies = yield* decodeAll([Buffer.concat([encode("one"), encode(""), encode("two")])]);
      assert.deepStrictEqual(bodies, ["one", "", "two"]);
    }),
  );

  it.effect("reads messages split at every byte, even inside a character", () =>
    Effect.gen(function* () {
      const message = Buffer.concat([encode("é1"), encode("二")]);
      const chunks = [...message].map((byte) => Uint8Array.of(byte));
      const bodies = yield* decodeAll(chunks);
      assert.deepStrictEqual(bodies, ["é1", "二"]);
    }),
  );

  it.effect("accepts other headers and any letter case", () =>
    Effect.gen(function* () {
      const bodies = yield* decodeAll([
        bytes("Content-Type: application/json\r\ncontent-length:3\r\n\r\none"),
      ]);
      assert.deepStrictEqual(bodies, ["one"]);
    }),
  );

  it.effect("fails when the header has no length", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(decodeAll([bytes("Content-Type: text\r\n\r\none")]));
      assert.strictEqual(error._tag, "BadHeader");
      assert.strictEqual(error.header, "Content-Type: text");
    }),
  );
});
