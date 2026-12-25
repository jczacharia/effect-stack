import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import { AppInfo } from "../../service.ts";
import { apiRoutes } from "../../api.ts";
import { compatibility, logs } from "./worker.ts";

export default class Api extends Cloudflare.Worker<Api>()(
  "Api",
  {
    main: import.meta.url,
    compatibility,
    // Leave `traces` out: setting it would override what Cloudflare.Telemetry adds below.
    observability: { enabled: true, logs },
  },
  Effect.gen(function* () {
    const handler = yield* HttpRouter.toHttpEffect(apiRoutes);
    return {
      fetch: handler.pipe(
        Effect.withSpan("Api.request"),
        Effect.provide(AppInfo.layer("Project starter")),
      ),
    };
  }).pipe(Effect.provide(Cloudflare.Telemetry({ headSamplingRate: 1, persist: true }))),
) {}
