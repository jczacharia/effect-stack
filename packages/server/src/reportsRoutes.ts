import { RequestBounds } from "@app/domain/api";
import { ReportsApi } from "@app/domain/ReportsApi.api";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";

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
