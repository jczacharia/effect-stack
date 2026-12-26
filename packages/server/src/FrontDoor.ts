import { apiHeaders } from "@app/domain/api";
import * as Effect from "effect/Effect";
import type * as Headers from "effect/http/Headers";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Predicate from "effect/Predicate";

/** Reading is safe: another site can start it, but its scripts can't see the answer. */
const READS = ["GET", "HEAD", "OPTIONS"];

const isUpgrade = (headers: Headers.Headers) => headers["upgrade"]?.toLowerCase() === "websocket";

/** Whether a request came from our own page, or from no page at all, such as a script. */
const isOurs = (headers: Headers.Headers) => {
  const { origin, host } = headers;
  const site = headers["sec-fetch-site"];
  const fromOurOrigin = Predicate.isUndefined(origin) || URL.parse(origin)?.host === host;
  if (Predicate.isUndefined(site)) return fromOurOrigin;
  const fromOurSite = site === "same-origin" || site === "none";
  // Browsers don't stop one site from opening a WebSocket to another, so both headers must agree.
  return fromOurSite && (fromOurOrigin || !isUpgrade(headers));
};

/**
 * Refuses changes and WebSockets that another site started in someone's browser. The browser sends
 * our cookie with them, so they would act as that person. The cookie's `SameSite=Lax` doesn't stop a
 * sibling subdomain.
 */
export const frontDoor = HttpRouter.middleware(
  (inside) =>
    Effect.gen(function* () {
      const { method, headers } = yield* HttpServerRequest.HttpServerRequest;
      const isRead = READS.includes(method) && !isUpgrade(headers);
      if (isRead || isOurs(headers)) return yield* inside;
      return HttpServerResponse.jsonUnsafe(
        { error: "Refused: this came from another site" },
        { status: 403, headers: apiHeaders },
      );
    }),
  { global: true },
);
