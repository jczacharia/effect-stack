import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { healthRoute, notFoundRoute, rpcRoute } from "./api.ts";
import { Actor } from "./Identity/Actor.ts";
import { CurrentActor } from "./Identity/CurrentActor.context.ts";
import { NoSuchPerson } from "./Identity/People.rpc.ts";
import { Session } from "./Identity/Session.middleware.ts";
import { UserId } from "./Identity/User.id.ts";
import { AppRpcs, MAX_RPC_REQUEST_BYTES } from "./rpc.ts";
import { AppInfo } from "./service.ts";

// Streaming request bodies need `duplex`, which the Workers RequestInit typing omits.
const streamingRequest = (
  init: Omit<RequestInit, "body"> & { body: ReadableStream; duplex: "half" },
) => new Request("http://app/api/rpc", init);

const root = Actor.cases.User.make({ userId: UserId.make("root"), role: "admin" });
const SessionTest = Layer.succeed(Session, (effect) =>
  Effect.provideService(effect, CurrentActor, root),
);

/** Only `ada` exists. */
const Handlers = AppRpcs.toLayer({
  ListPeople: () => Effect.succeed({ people: [], more: false }),
  RemoveAccess: ({ userId }) => (userId === "ada" ? Effect.void : NoSuchPerson.make()),
  SimulateWebhook: () => Effect.void,
});

const routes = Layer.mergeAll(
  healthRoute,
  notFoundRoute,
  rpcRoute.pipe(HttpRouter.provideRequest(Layer.merge(Handlers, SessionTest))),
);

const makeHandler = Effect.acquireRelease(
  Effect.sync(() =>
    HttpRouter.toWebHandler(routes.pipe(Layer.provideMerge(AppInfo.layer("Different project"))), {
      disableLogger: true,
    }),
  ),
  ({ dispose }) => Effect.promise(dispose),
).pipe(
  Effect.map(
    ({ handler }) =>
      (request: Request) =>
        Effect.promise(() => handler(request)),
  ),
);

const rpcBody = (tag: string, payload: unknown) =>
  JSON.stringify({ _tag: "Request", id: "1", tag, payload, headers: [] });

/** A valid call, and the start of its answer. */
const removeAda = rpcBody("RemoveAccess", { userId: "ada" });
const SUCCESS = '"_tag":"Success"';

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("http://app/api/rpc", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });

/** A valid request padded with JSON whitespace to exactly `size` bytes. */
const bodyOfSize = (size: number) =>
  `${removeAda}${" ".repeat(size - new TextEncoder().encode(removeAda).length)}`;

const assertApiHeaders = (response: Response) => {
  assert.strictEqual(response.headers.get("cache-control"), "no-store");
  assert.strictEqual(response.headers.get("x-content-type-options"), "nosniff");
};

it.effect("health reads the supplied capability and unknown routes return JSON errors", () =>
  Effect.gen(function* () {
    const handle = yield* makeHandler;
    const health = yield* handle(new Request("http://app/api/health"));
    assert.strictEqual(health.status, 200);
    assert.strictEqual(
      yield* Effect.promise(() => health.text()),
      JSON.stringify({ name: "Different project", status: "ok" }),
    );
    assert.strictEqual(health.headers.get("cache-control"), "no-store");
    const missing = yield* handle(new Request("http://app/api/missing"));
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(
      yield* Effect.promise(() => missing.text()),
      JSON.stringify({ error: "Not found" }),
    );
  }),
);

describe("POST /api/rpc", () => {
  it.effect("answers a valid request and encodes the typed failure", () =>
    Effect.gen(function* () {
      const handle = yield* makeHandler;
      const ok = yield* handle(post(removeAda));
      assert.strictEqual(ok.status, 200);
      assertApiHeaders(ok);
      assert.deepStrictEqual(yield* Effect.promise(() => ok.json()), [
        {
          _tag: "Exit",
          requestId: "1",
          exit: {
            _tag: "Success",
            value: null,
          },
        },
      ]);
      const reserved = yield* handle(post(rpcBody("RemoveAccess", { userId: "nobody" })));
      assert.deepStrictEqual(yield* Effect.promise(() => reserved.json()), [
        {
          _tag: "Exit",
          requestId: "1",
          exit: {
            _tag: "Failure",
            cause: [{ _tag: "Fail", error: { _tag: "NoSuchPerson" } }],
          },
        },
      ]);
    }),
  );

  it.effect.each([{}, { userId: 42 }, { userId: null }])(
    "rejects the payload %j before the handler runs",
    (payload) =>
      Effect.gen(function* () {
        const handle = yield* makeHandler;
        const response = yield* handle(post(rpcBody("RemoveAccess", payload)));
        assertApiHeaders(response);
        const text = yield* Effect.promise(() => response.text());
        assert.include(text, '"_tag":"Die"');
        assert.notInclude(text, SUCCESS);
      }),
  );

  it.effect("reports unknown procedures and malformed JSON without breaking the handler", () =>
    Effect.gen(function* () {
      const handle = yield* makeHandler;
      const unknown = yield* handle(post(rpcBody("DropTables", {})));
      assert.include(
        yield* Effect.promise(() => unknown.text()),
        "Unknown request tag: DropTables",
      );
      const malformed = yield* handle(post("{"));
      assertApiHeaders(malformed);
      assert.containSubset(yield* Effect.promise(() => malformed.json()), [
        { _tag: "Defect", defect: { name: "SyntaxError" } },
      ]);
      const after = yield* handle(post(removeAda));
      assert.include(yield* Effect.promise(() => after.text()), SUCCESS);
    }),
  );

  it.effect("accepts JSON with parameters and rejects other content types with 415", () =>
    Effect.gen(function* () {
      const handle = yield* makeHandler;
      const withCharset = yield* handle(
        post(removeAda, {
          "content-type": "Application/JSON; charset=utf-8",
        }),
      );
      assert.include(yield* Effect.promise(() => withCharset.text()), SUCCESS);
      for (const contentType of [
        "text/plain",
        "application/jsonp",
        "application/x-www-form-urlencoded",
      ]) {
        const response = yield* handle(post(removeAda, { "content-type": contentType }));
        assert.strictEqual(response.status, 415);
        assertApiHeaders(response);
        assert.deepStrictEqual(yield* Effect.promise(() => response.json()), {
          error: "Expected application/json",
        });
      }
    }),
  );

  it.effect("accepts a body of exactly the limit and rejects one byte more with 413", () =>
    Effect.gen(function* () {
      const handle = yield* makeHandler;
      assert.strictEqual(MAX_RPC_REQUEST_BYTES, 32 * 1024);
      const atLimit = yield* handle(post(bodyOfSize(MAX_RPC_REQUEST_BYTES)));
      assert.strictEqual(atLimit.status, 200);
      assert.include(yield* Effect.promise(() => atLimit.text()), SUCCESS);
      const overLimit = yield* handle(post(bodyOfSize(MAX_RPC_REQUEST_BYTES + 1)));
      assert.strictEqual(overLimit.status, 413);
      assertApiHeaders(overLimit);
      assert.deepStrictEqual(yield* Effect.promise(() => overLimit.json()), {
        error: "Request body too large",
      });
    }),
  );

  it.effect.each([
    { sender: "gives no Content-Length", headers: {}, status: 413 },
    { sender: "gives a false one", headers: { "content-length": "1" }, status: 400 },
  ])("cuts off an endless body when the sender $sender", ({ headers, status }) =>
    Effect.gen(function* () {
      const handle = yield* makeHandler;
      const chunk = new TextEncoder().encode("x".repeat(1024));
      const sent = { chunks: 0 };
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent.chunks += 1;
          controller.enqueue(chunk);
        },
      });
      const response = yield* handle(
        streamingRequest({
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body,
          duplex: "half",
        }),
      );
      assert.strictEqual(response.status, status);
      assert.isBelow(sent.chunks, MAX_RPC_REQUEST_BYTES / chunk.length + 4);
    }),
  );

  it.effect("answers 400 when the body can't be read", () =>
    Effect.gen(function* () {
      const handle = yield* makeHandler;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.error(new Error("connection reset"));
        },
      });
      const response = yield* handle(
        streamingRequest({
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          duplex: "half",
        }),
      );
      assert.strictEqual(response.status, 400);
      assertApiHeaders(response);
      assert.deepStrictEqual(yield* Effect.promise(() => response.json()), {
        error: "Could not read request body",
      });
    }),
  );

  it.effect("only accepts POST", () =>
    Effect.gen(function* () {
      const handle = yield* makeHandler;
      const response = yield* handle(new Request("http://app/api/rpc"));
      assert.strictEqual(response.status, 404);
    }),
  );
});
