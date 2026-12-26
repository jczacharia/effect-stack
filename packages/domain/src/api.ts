import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import { ReportsApi } from "./ReportsApi.api.ts";
import { AppRpcs, MAX_RPC_REQUEST_BYTES, RPC_PATH } from "./rpc.ts";
import { AppInfo } from "./service.ts";

export const apiHeaders = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

const json = (body: unknown, status = 200) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: apiHeaders });

/** Our RPC and Better Auth take plain JSON. Domain sends one JSON value per line. */
const JSON_TYPES = ["application/json", "application/x-ndjson"];

const isJson = (contentType: string | undefined) =>
  JSON_TYPES.includes(contentType?.split(";")[0]?.trim().toLowerCase() ?? "");

/**
 * Bounds RPC requests before the RPC server decodes them: JSON only, at most
 * MAX_RPC_REQUEST_BYTES, and no caching or content sniffing of the answer.
 */
export const RequestBounds = HttpRouter.middleware((httpEffect) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (!isJson(request.headers["content-type"])) {
      return json({ error: "Expected application/json" }, 415);
    }
    // Counts the bytes that arrive, whatever Content-Length says, and stops reading at the limit.
    const body = yield* request.arrayBuffer.pipe(
      Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_RPC_REQUEST_BYTES)),
      Effect.result,
    );
    if (Result.isFailure(body)) {
      const { reason } = body.failure;
      return reason._tag === "RequestParseError" && reason.reason === "BodyTooLarge"
        ? json({ error: "Request body too large" }, 413)
        : json({ error: "Could not read request body" }, 400);
    }
    const web = yield* Effect.orDie(HttpServerRequest.toWeb(request));
    const bounded = HttpServerRequest.fromWeb(
      new Request(web, { method: web.method, body: body.success }),
    );
    return yield* httpEffect.pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, bounded),
      Effect.map(HttpServerResponse.setHeaders(apiHeaders)),
    );
  }),
);

/**
 * The calls in `AppRpcs`. Whoever serves this provides the handlers and the `Session`.
 *
 * The RPC server is built per request, so no fibers, queues or I/O outlive the Worker request that
 * started them.
 */
export const rpcRoute = HttpRouter.add(
  "POST",
  RPC_PATH,
  AppRpcs.pipe(
    RpcServer.toHttpEffect,
    Effect.flatten,
    Effect.scoped,
    Effect.provide(RpcSerialization.layerJson),
  ),
).pipe(Layer.provide(RequestBounds.layer));

/** The Reports Api: calls are POSTs, and each open page is a WebSocket, which starts as a GET. */
export const reportsRoutes = ReportsApi.pipe(
  Effect.map((api) =>
    Layer.merge(
      HttpRouter.add("GET", "/api", api.fetch),
      HttpRouter.add("POST", "/api", api.fetch).pipe(Layer.provide(RequestBounds.layer)),
    ),
  ),
  Layer.unwrap,
);

export const healthRoute = HttpRouter.add(
  "GET",
  "/api/health",
  Effect.gen(function* () {
    const info = yield* AppInfo;
    return json(yield* info.read);
  }),
);

export const notFoundRoute = HttpRouter.add("*", "*", json({ error: "Not found" }, 404));
