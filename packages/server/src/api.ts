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
import { meRoute } from "./Auth/meRoute.ts";
import { ObservabilityLive } from "./Observability.ts";
import { compatibility, logs } from "./worker.ts";

const AuthLive = authConfig.pipe(
  Effect.map(Auth.layer),
  Layer.unwrap,
  Layer.provide(CloudflareD1(AuthDb)),
);

export default class Api extends Cloudflare.Worker<Api>()(
  "Api",
  {
    main: import.meta.url,
    compatibility,
    // ObservabilityLive adds `traces`. A different value here would fail the deploy.
    observability: { enabled: true, logs },
    // Leaves 1337 to the Website, which needs it. People never open this one.
    dev: { port: 1338 },
  },
  Effect.gen(function* () {
    const handler = yield* HttpRouter.toHttpEffect(Layer.mergeAll(apiRoutes, authRoutes, meRoute));
    return {
      fetch: handler.pipe(Effect.provide(AppInfo.layer("Project starter"))),
    };
  }).pipe(
    // Better Auth logs with the logger it was built with, so build it on top of observability.
    Effect.provide(Layer.provideMerge(AuthLive, ObservabilityLive)),
  ),
) {}
