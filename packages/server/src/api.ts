import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import { AppInfo } from "@app/domain/service";
import { apiRoutes } from "@app/domain/api";
import { compatibility, logs } from "./worker.ts";

export default class Api extends Cloudflare.Worker<Api>()(
  "Api",
  {
    main: import.meta.url,
    compatibility,
    // Cloudflare.Telemetry below adds `traces`. A different value here would fail the deploy.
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
