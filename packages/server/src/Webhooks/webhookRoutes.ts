import { RequestBounds, apiHeaders } from "@app/domain/api";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import { VendorWebhooks } from "./VendorWebhooks.ts";

const answer = (status: number) => HttpServerResponse.empty({ status, headers: apiHeaders });

/**
 * Where the vendor sends its webhooks. Anyone can call this; only a good signature gets further. It
 * answers 200 once the result is saved, so a vendor that hears nothing knows to send it again.
 */
export const webhookRoutes = VendorWebhooks.pipe(
  Effect.map((webhooks) =>
    HttpRouter.add(
      "POST",
      "/webhooks/vendor",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const body = new Uint8Array(yield* request.arrayBuffer);
        const signature = request.headers["vendor-verification"] ?? "";
        yield* webhooks.receive({ signature, body });
        return answer(200);
      }).pipe(
        Effect.tapError((error) => Effect.logWarning("Refused a webhook", Cause.fail(error))),
        Effect.catchTags({
          BadSignature: () => Effect.succeed(answer(401)),
          UnreadableWebhook: () => Effect.succeed(answer(400)),
          UnknownReport: () => Effect.succeed(answer(404)),
        }),
      ),
    ),
  ),
  Layer.unwrap,
  Layer.provide(RequestBounds.layer),
);
