import { apiHeaders } from "@app/domain/api";
import { AppSettings } from "@app/domain/model";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import { Auth } from "./Auth/Auth.ts";
import { SimulatedWebhooks } from "./Webhooks/SimulatedWebhooks.ts";

/** Tells the page what it can offer. It says that Google is on, and never who may use it. */
export const settingsRoute = Effect.gen(function* () {
  const { methods } = yield* Auth;
  const { enabled } = yield* SimulatedWebhooks;
  const settings = AppSettings.make({ ...methods, simulatedWebhooks: enabled });
  return HttpRouter.add(
    "GET",
    "/api/settings",
    HttpServerResponse.jsonUnsafe(settings, { headers: apiHeaders }),
  );
}).pipe(Layer.unwrap);
