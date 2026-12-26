import { AppSettings } from "@app/domain/model";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Option from "effect/Option";
import { served } from "./Auth/testServer.ts";

const read = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.get("/api/settings");
  return yield* HttpClientResponse.schemaBodyJson(AppSettings)(response);
});

it.effect("anyone may read how to sign in and whether webhooks can be simulated", () =>
  Effect.gen(function* () {
    const settings = yield* read;
    assert.deepStrictEqual(settings, {
      passwordEnabled: true,
      googleEnabled: false,
      simulatedWebhooks: true,
    });
  }).pipe(Effect.provide(served())),
);

it.effect("says when simulating is off", () =>
  Effect.gen(function* () {
    const { simulatedWebhooks } = yield* read;
    assert.isFalse(simulatedWebhooks);
  }).pipe(Effect.provide(served({}, [], Option.none()))),
);
