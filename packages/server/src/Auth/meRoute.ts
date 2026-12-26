import { apiHeaders } from "@app/domain/api";
import { SignedInUser } from "@app/domain/model";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { Auth } from "./Auth.ts";

/**
 * Tells the page who is signed in, or `null`. The page asks when it opens, so this is also where a
 * session is renewed.
 */
export const meRoute = Auth.pipe(
  Effect.map((auth) =>
    HttpRouter.add(
      "GET",
      "/api/me",
      Effect.gen(function* () {
        const { headers } = yield* HttpServerRequest.HttpServerRequest;
        const { signedIn, cookies } = yield* auth.session(new Headers(Object.entries(headers)), {
          renew: true,
        });
        const me = Option.map(signedIn, ({ userId, name, role }) =>
          SignedInUser.make({ id: userId, name, role }),
        );
        return HttpServerResponse.jsonUnsafe(Option.getOrNull(me), {
          headers: apiHeaders,
          cookies,
        });
      }).pipe(
        Effect.catchTag("SessionUnavailable", () =>
          Effect.succeed(HttpServerResponse.empty({ status: 503, headers: apiHeaders })),
        ),
      ),
    ),
  ),
  Layer.unwrap,
);
