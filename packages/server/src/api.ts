import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import * as Cloudflare from "@alchemy.run/cloudflare";
import { apiRoutes } from "@app/domain/api";
import { AppInfo } from "@app/domain/service";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { Auth } from "./Auth/Auth.ts";
import { authConfig } from "./Auth/AuthConfig.ts";
import { AuthDb } from "./Auth/AuthDb.ts";
import { authRoutes } from "./Auth/authRoutes.ts";
import { compatibility, logs } from "./worker.ts";

const AuthLive = Layer.unwrap(Effect.map(authConfig, Auth.layer)).pipe(
  Layer.provide(CloudflareD1(AuthDb)),
);

export default class Api extends Cloudflare.Worker<Api>()(
  "Api",
  {
    main: import.meta.url,
    compatibility,
    // Cloudflare.Telemetry below adds `traces`. A different value here would fail the deploy.
    observability: { enabled: true, logs },
  },
  Effect.gen(function* () {
    const handler = yield* HttpRouter.toHttpEffect(Layer.merge(apiRoutes, authRoutes));
    return {
      fetch: handler.pipe(
        Effect.withSpan("Api.request"),
        Effect.provide(AppInfo.layer("Project starter")),
      ),
    };
  }).pipe(
    Effect.provide(
      Layer.merge(AuthLive, Cloudflare.Telemetry({ headSamplingRate: 1, persist: true })),
    ),
  ),
) {}
