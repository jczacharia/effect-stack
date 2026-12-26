import type { ReportResult } from "@app/domain/Report/RecordReportResult.command";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { LOCAL_USER } from "../Auth/LocalUser.ts";
import {
  bearer,
  change,
  createKey,
  logIn,
  makeKeys,
  reportsWith,
  rpcsWith,
  served,
  type Tables,
  testKeys,
} from "../Auth/testServer.ts";
import type { VendorKeyPair } from "./SimulatedVendorKeys.ts";
import { signWebhook } from "./WebhookSignature.ts";
import { WebCryptoLive } from "./WebhookVerifier.ts";

const reportId = ReportRequestId.make("report-1");
const ready: ReportResult = { _tag: "Ready" };
const failed: ReportResult = { _tag: "Failed", reason: "no accounts" };

/** Someone who is signed in and has requested one report. */
const requested = Effect.gen(function* () {
  const { cookie } = yield* logIn;
  const reports = yield* reportsWith({ cookie });
  yield* reports.RequestReport({ reportId, days: 30 }, { consistency: "strong" });
  return { cookie, reports };
});

const encode = (body: object) => new TextEncoder().encode(JSON.stringify(body));

const sign = Effect.fnUntraced(function* (body: Uint8Array, keys: VendorKeyPair = testKeys) {
  const privateKey = yield* keys.privateKey;
  const token = yield* signWebhook(privateKey, body);
  return Redacted.value(token);
}, Effect.provide(WebCryptoLive));

const post = Effect.fnUntraced(function* (body: Uint8Array, signature: string) {
  const client = yield* HttpClient.HttpClient;
  const response = yield* client.execute(
    HttpClientRequest.post("/webhooks/vendor").pipe(
      HttpClientRequest.setHeader("vendor-verification", signature),
      HttpClientRequest.bodyUint8Array(body, "application/json"),
    ),
  );
  return response.status;
});

const send = Effect.fnUntraced(function* (event: object) {
  const body = encode(event);
  return yield* post(body, yield* sign(body));
});

describe("a webhook from the vendor", () => {
  it.effect("records the result, on the report's page and in its owner's list", () =>
    Effect.gen(function* () {
      const { reports } = yield* requested;
      assert.strictEqual(yield* send({ reportId, result: failed }), 200);
      const status = yield* reports.ReportStatus.get(reportId);
      assert.propertyVal(status, "status", "failed");
      assert.propertyVal(status, "reason", "no accounts");
    }).pipe(Effect.scoped, Effect.provide(served())),
  );

  it.effect("sent twice is fine, and a later one doesn't change the result", () =>
    Effect.gen(function* () {
      const { reports } = yield* requested;
      assert.strictEqual(yield* send({ reportId, result: failed }), 200);
      assert.strictEqual(yield* send({ reportId, result: failed }), 200);
      const reworded = { ...failed, reason: "in other words" };
      assert.strictEqual(yield* send({ reportId, result: reworded }), 200);
      assert.strictEqual(yield* send({ reportId, result: ready }), 200);
      const status = yield* reports.ReportStatus.get(reportId);
      assert.propertyVal(status, "reason", "no accounts");
    }).pipe(Effect.scoped, Effect.provide(served())),
  );

  it.effect("is refused without the vendor's signature on exactly this body, just now", () =>
    Effect.gen(function* () {
      const { reports } = yield* requested;
      const body = encode({ reportId, result: ready });
      const signature = yield* sign(body);
      assert.strictEqual(yield* post(body, ""), 401);
      const changed = encode({ reportId, result: failed });
      assert.strictEqual(yield* post(changed, signature), 401);
      yield* TestClock.adjust("6 minutes");
      assert.strictEqual(yield* post(body, signature), 401);
      const status = yield* reports.ReportStatus.get(reportId);
      assert.propertyVal(status, "status", "requested");
    }).pipe(Effect.scoped, Effect.provide(served())),
  );

  it.effect("is refused with someone else's key under the same name", () =>
    Effect.gen(function* () {
      const body = encode({ reportId, result: ready });
      const forged = yield* sign(body, makeKeys());
      assert.strictEqual(yield* post(body, forged), 401);
    }).pipe(Effect.scoped, Effect.provide(served())),
  );

  it.effect("says when it can't be read, or is about a report nobody asked for", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* send({ hello: "world" }), 400);
      assert.strictEqual(yield* send({ reportId, result: ready }), 404);
    }).pipe(Effect.scoped, Effect.provide(served())),
  );
});

describe("simulating a webhook", () => {
  it.effect("the owner can, and it records the result like a real one", () =>
    Effect.gen(function* () {
      const { cookie, reports } = yield* requested;
      const rpcs = yield* rpcsWith({ cookie });
      yield* rpcs.SimulateWebhook({ reportId, result: ready });
      const status = yield* reports.ReportStatus.get(reportId);
      assert.propertyVal(status, "status", "ready");
    }).pipe(Effect.scoped, Effect.provide(served())),
  );

  it.effect("another member and an agent can't", () => {
    const tables: Tables = {};
    return Effect.gen(function* () {
      const { cookie, reports } = yield* requested;
      const { key } = yield* createKey(cookie);
      // The next person to log in is someone new.
      change(tables, "user", { email: "owner@example.com" });
      const other = yield* logIn;
      for (const headers of [{ cookie: other.cookie }, bearer(key)]) {
        const rpcs = yield* rpcsWith(headers);
        const refused = yield* Effect.flip(rpcs.SimulateWebhook({ reportId, result: ready }));
        assert.strictEqual(refused._tag, "Forbidden");
      }
      const status = yield* reports.ReportStatus.get(reportId);
      assert.propertyVal(status, "status", "requested");
    }).pipe(Effect.scoped, Effect.provide(served(tables)));
  });

  it.effect("turned off, nobody can, and the simulated vendor's signature is worthless", () =>
    Effect.gen(function* () {
      const { cookie } = yield* requested;
      const rpcs = yield* rpcsWith({ cookie });
      const refused = yield* Effect.flip(rpcs.SimulateWebhook({ reportId, result: ready }));
      assert.strictEqual(refused._tag, "SimulationUnavailable");
      assert.strictEqual(yield* send({ reportId, result: ready }), 401);
    }).pipe(Effect.scoped, Effect.provide(served({}, [LOCAL_USER.email], Option.none()))),
  );
});
