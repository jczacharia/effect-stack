import { PeopleUnavailable } from "@app/domain/Identity/People.rpc";
import { SessionUnavailable } from "@app/domain/Identity/Session.middleware";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { assert, layer } from "@effect/vitest";
import { RuntimeContext } from "alchemy";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import { Auth } from "./Auth.ts";
import { authRoutes } from "./authRoutes.ts";
import { LocalUserFailed } from "./LocalUser.ts";

const entries: Array<{
  readonly level: string;
  readonly message: unknown;
  readonly cause: unknown;
}> = [];
const capture = Logger.map(Logger.formatStructured, ({ level, message, cause }) => {
  entries.push({ level, message, cause });
});

const served = HttpRouter.serve(authRoutes, {
  disableLogger: true,
  disableListenLog: true,
}).pipe(
  Layer.provide(
    Layer.succeed(Auth, {
      methods: { passwordEnabled: true, googleEnabled: false },
      fetch: LocalUserFailed.make({ cause: "no table" }),
      session: () => SessionUnavailable.make(),
      agent: () => SessionUnavailable.make(),
      listPeople: PeopleUnavailable.make(),
      removeAccess: () => PeopleUnavailable.make(),
    }),
  ),
  Layer.provideMerge(NodeHttpServer.layerTest),
  Layer.provideMerge(RuntimeContext.phantom),
  // Under the server, so that request fibers use it.
  Layer.provide(Logger.layer([capture])),
);

layer(served)("sign-in routes", (it) => {
  it.effect("a failure to create the local user is a 503, and is logged with its cause", () =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const response = yield* client.execute(
        HttpClientRequest.post("/api/auth/sign-in/email").pipe(
          HttpClientRequest.bodyJsonUnsafe({}),
        ),
      );

      assert.strictEqual(response.status, 503);
      assert.lengthOf(entries, 1);
      assert.strictEqual(entries[0]?.level, "ERROR");
      assert.strictEqual(entries[0]?.message, "Couldn't create the local user");
      assert.include(String(entries[0]?.cause), "LocalUserFailed");
    }),
  );
});
