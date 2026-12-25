import { RequestBounds, apiHeaders } from "@app/domain/api";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import { Auth } from "./Auth.ts";

/** Better Auth answers a sign-in with the session token, which scripts on the page must not see. */
const withoutToken = (response: HttpServerResponse.HttpServerResponse) =>
  Equal.equals(response.status, 200)
    ? HttpServerResponse.jsonUnsafe({ success: true }, { cookies: response.cookies })
    : response;

/**
 * The Better Auth routes we use. It has many more, and they stay closed: some answer with session
 * tokens, and some let people change their own address, which decides who is an admin.
 *
 * Only a POST may change something, so only those have a body to limit.
 */
export const authRoutes = Auth.pipe(
  Effect.map((auth) => {
    const fetch = auth.fetch.pipe(
      Effect.catchTag("LocalUserFailed", (error) =>
        Effect.logError("Couldn't create the local user", Cause.fail(error)).pipe(
          Effect.as(HttpServerResponse.empty({ status: 503 })),
        ),
      ),
    );
    const read = Effect.map(fetch, HttpServerResponse.setHeaders(apiHeaders));
    return Layer.mergeAll(
      HttpRouter.add("GET", "/api/auth/callback/google", read),
      // Where Better Auth sends someone when signing in goes wrong and it doesn't know our page.
      HttpRouter.add("GET", "/api/auth/error", read),
      Layer.mergeAll(
        HttpRouter.add("POST", "/api/auth/sign-in/email", Effect.map(fetch, withoutToken)),
        HttpRouter.add("POST", "/api/auth/sign-in/social", fetch),
        HttpRouter.add("POST", "/api/auth/sign-out", fetch),
      ).pipe(Layer.provide(RequestBounds.layer)),
    );
  }),
  Layer.unwrap,
);
