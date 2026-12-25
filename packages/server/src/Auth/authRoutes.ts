import { RequestBounds, apiHeaders } from "@app/domain/api";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import { Auth } from "./Auth.ts";

const PATH = "/api/auth/*";

/** Better Auth's routes. Only a POST may change something, so only those have a body to limit. */
export const authRoutes = Layer.unwrap(
  Effect.map(Auth, (auth) => {
    const fetch = auth.fetch.pipe(
      Effect.catchTag("LocalUserFailed", (error) =>
        Effect.logError("Couldn't create the local user", Cause.fail(error)).pipe(
          Effect.as(HttpServerResponse.empty({ status: 503 })),
        ),
      ),
    );
    return Layer.merge(
      HttpRouter.add("GET", PATH, Effect.map(fetch, HttpServerResponse.setHeaders(apiHeaders))),
      HttpRouter.add("POST", PATH, fetch).pipe(Layer.provide(RequestBounds.layer)),
    );
  }),
);
