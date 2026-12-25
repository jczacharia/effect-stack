import { apiRoutes } from "@app/domain/api";
import { GreetingName } from "@app/domain/model";
import { AppInfo } from "@app/domain/service";
import { afterEach, expect, it, vi } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { AppClient } from "./api.ts";

/** Types a test double as `fetch`. */
const fakeFetch = (
  f: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): typeof globalThis.fetch => f;

// The real API routes and the real typed UI client, joined in memory.
const greet = Effect.fnUntraced(
  function* (name: string) {
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        HttpRouter.toWebHandler(apiRoutes.pipe(Layer.provideMerge(AppInfo.layer("Contract"))), {
          disableLogger: true,
        }),
      ),
      ({ dispose }) => Effect.promise(dispose),
    );
    const client = yield* AppClient;
    return yield* client.Greet({ name: GreetingName.make(name) }).pipe(
      Effect.provideService(
        FetchHttpClient.Fetch,
        fakeFetch((input, init) => server.handler(new Request(input, init))),
      ),
    );
  },
  Effect.provide(AppClient.layerAt("http://app/api/rpc")),
);

afterEach(() => {
  vi.restoreAllMocks();
});

it.effect("the typed client and server agree on success, without outbound HTTP", () =>
  Effect.gen(function* () {
    const outbound = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected outbound HTTP"));
    expect(yield* greet("Ada")).toEqual({ message: "Hello, Ada!", app: "Contract" });
    expect(outbound).not.toHaveBeenCalled();
  }),
);

it.effect("the expected failure arrives typed and structurally recognizable", () =>
  Effect.gen(function* () {
    const outbound = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected outbound HTTP"));
    const error = yield* Effect.flip(greet("ROOT"));
    expect(error._tag).toBe("ReservedName");
    expect(error).toMatchObject({ _tag: "ReservedName", requestedName: "ROOT" });
    expect(outbound).not.toHaveBeenCalled();
  }),
);
