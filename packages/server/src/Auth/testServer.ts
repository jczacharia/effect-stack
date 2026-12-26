import { generateKeyPairSync } from "node:crypto";
import { Memory } from "@alchemy.run/better-auth";
import * as Domain from "@alchemy.run/domain";
import { ReportVendor } from "@app/domain/Report/ReportVendor.external";
import { Reports, ReportsHandlers } from "@app/domain/Reports.model";
import { ReportsApi } from "@app/domain/ReportsApi.api";
import { AppRpcs, RPC_PATH } from "@app/domain/rpc";
import { AppInfo } from "@app/domain/service";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { assert } from "@effect/vitest";
import { RuntimeContext } from "alchemy";
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Cookies from "effect/http/Cookies";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Schema from "effect/Schema";
import * as Socket from "effect/socket/Socket";
import { appRoutes } from "../appRoutes.ts";
import { SimulatedVendorKeys, type VendorKeyPair } from "../Webhooks/SimulatedVendorKeys.ts";
import { WebhooksLive } from "../Webhooks/WebhooksLive.ts";
import { Auth, type AuthSettings } from "./Auth.ts";
import { LOCAL_USER } from "./LocalUser.ts";
import { SessionLive } from "./Session.ts";

/** Better Auth's tables, by name. A test changes a row to play someone else's part. */
export type Tables = Record<string, Array<object>>;

const secret = "a-test-secret-a-test-secret-a-test-secret";

const settings = (adminEmails: ReadonlyArray<string> = []): AuthSettings => ({
  baseURL: undefined,
  passwordEnabled: true,
  localUser: true,
  google: Option.none(),
  adminEmails,
  secret,
});

const VendorTest = ReportVendor.toLayer(Effect.succeed({ start: () => Effect.succeed({}) }));
const Model = Reports.layer(ReportsHandlers).pipe(
  Layer.provide(Layer.merge(VendorTest, Domain.InMemory)),
);

/** A key pair like the one Alchemy makes for the simulated vendor. */
export const makeKeys = (): VendorKeyPair => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  return {
    privateKey: Effect.succeed(Redacted.make(privateKey)),
    publicKey: Effect.succeed(publicKey),
  };
};

/** The test server's own address. */
const ownOrigin = Effect.gen(function* () {
  const { address } = yield* HttpServer.HttpServer;
  const port = "port" in address ? address.port : 0;
  return `http://127.0.0.1:${port}`;
});

/**
 * A real HTTP server, and a client that sends `origin` as a page of ours would. Give the origin when
 * the settings have a `baseURL`.
 */
export const serverAndPage = (baseURL?: string) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const origin = baseURL ?? (yield* ownOrigin);
    return HttpClient.mapRequest(client, (request) =>
      HttpClientRequest.setHeaders(request, { origin, ...request.headers }),
    );
  }).pipe(Layer.effect(HttpClient.HttpClient), Layer.provideMerge(NodeHttpServer.layerTest));

/** The simulated vendor's keys in every test. */
export const testKeys = makeKeys();

/** The Api Worker's routes on a real HTTP server, all in memory. */
export const served = (
  tables: Tables = {},
  adminEmails: ReadonlyArray<string> = [],
  keys: Option.Option<VendorKeyPair> = Option.some(testKeys),
) =>
  HttpRouter.serve(appRoutes, {
    disableLogger: true,
    disableListenLog: true,
  }).pipe(
    Layer.provide(SessionLive),
    Layer.provide(AppInfo.layer("Test app")),
    Layer.provide(Auth.layer(settings(adminEmails)).pipe(Layer.provide(Memory(tables)))),
    Layer.provide(WebhooksLive.pipe(Layer.provide(Layer.succeed(SimulatedVendorKeys, keys)))),
    Layer.provideMerge(Model),
    Layer.provideMerge(serverAndPage()),
    Layer.provideMerge(RuntimeContext.phantom),
  );

/** Logs the local user in, and returns the cookie a browser would keep. */
export const logIn = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  const { email, password } = LOCAL_USER;
  const response = yield* client.execute(
    HttpClientRequest.post("/api/auth/sign-in/email").pipe(
      HttpClientRequest.bodyJsonUnsafe({ email, password }),
    ),
  );
  assert.strictEqual(response.status, 200);
  return { cookie: Cookies.toCookieHeader(response.cookies), body: yield* response.json };
});

/** Calls one of the key routes. */
export const keyRoute = Effect.fnUntraced(function* (
  method: "GET" | "POST",
  action: "create" | "list" | "delete",
  headers: Record<string, string>,
  body: object = {},
) {
  const client = yield* HttpClient.HttpClient;
  const request = HttpClientRequest.make(method)(`/api/auth/api-key/${action}`).pipe(
    HttpClientRequest.setHeaders(headers),
  );
  return yield* client.execute(
    method === "GET" ? request : HttpClientRequest.bodyJsonUnsafe(request, body),
  );
});

const CreatedKey = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  createdAt: Schema.DateFromString,
  expiresAt: Schema.DateFromString,
});

/** Makes a key for whoever has this cookie. */
export const createKey = Effect.fnUntraced(function* (cookie: string, name = "a script") {
  const response = yield* keyRoute("POST", "create", { cookie }, { name });
  return yield* HttpClientResponse.schemaBodyJson(CreatedKey)(response);
});

export const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/** An HTTP client that sends these headers and needs full addresses. */
const clientWith = (headers: Record<string, string>) =>
  HttpClient.HttpClient.pipe(
    Effect.map(HttpClient.mapRequest(HttpClientRequest.setHeaders(headers))),
    Layer.effect(HttpClient.HttpClient),
    Layer.provide(FetchHttpClient.layer),
  );

/** The calls in `AppRpcs`, as a client that sends these headers makes them. */
export const rpcsWith = Effect.fnUntraced(function* (headers: Record<string, string>) {
  const origin = yield* ownOrigin;
  return yield* RpcClient.make(AppRpcs).pipe(
    Effect.provide(
      RpcClient.layerProtocolHttp({ url: `${origin}${RPC_PATH}` }).pipe(
        Layer.provide([clientWith(headers), RpcSerialization.layerJson]),
      ),
    ),
  );
});

/** The Reports Api as a client that sends these headers calls it. An open page is a WebSocket. */
export const reportsWith = Effect.fnUntraced(function* (headers: Record<string, string>) {
  const origin = yield* ownOrigin;
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    // Node's WebSocket can send headers, which the browser type we compile against doesn't know.
    (url) => Reflect.construct(WebSocket, [url, { headers }]),
  );
  return yield* ReportsApi.client.pipe(
    Effect.provide(
      Domain.protocolWebSocket(`${origin}/api`).pipe(
        Layer.provide(Layer.merge(clientWith(headers), sockets)),
      ),
    ),
  );
});

export const change = (tables: Tables, table: string, fields: object) => {
  tables[table] = (tables[table] ?? []).map((row) => ({ ...row, ...fields }));
};
