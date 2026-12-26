import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import { Reports, ReportsHandlers } from "@app/domain/Reports.model";
import { AppInfo } from "@app/domain/service";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { appRoutes } from "./appRoutes.ts";
import { Auth } from "./Auth/Auth.ts";
import { authConfig } from "./Auth/AuthConfig.ts";
import { AuthDb } from "./Auth/AuthDb.ts";
import { SessionLive } from "./Auth/Session.ts";
import { ObservabilityLive, workerObservability } from "./Observability.ts";
import { SimulatedVendor } from "./SimulatedVendor.ts";
import { SimulatedVendorKeys } from "./Webhooks/SimulatedVendorKeys.ts";
import { WebhooksLive } from "./Webhooks/WebhooksLive.ts";

const AuthLive = authConfig.pipe(
  Effect.map(Auth.layer),
  Layer.unwrap,
  Layer.provide(CloudflareD1(AuthDb)),
);

/** The reports, each kept in a Durable Object of its own. */
const ReportsLive = Reports.layer(ReportsHandlers).pipe(
  Layer.provide([DomainCloudflare.layerDurableObjects(), SimulatedVendor]),
);

const ApiLive = SessionLive.pipe(
  Layer.provideMerge(WebhooksLive.pipe(Layer.provide(SimulatedVendorKeys.layer))),
  Layer.provideMerge(ReportsLive),
  Layer.provideMerge(AuthLive),
  // Better Auth logs with the logger it was built with, so build it on top of observability.
  Layer.provideMerge(ObservabilityLive),
);

export default class Api extends Cloudflare.Worker<Api>()(
  "Api",
  workerObservability.pipe(
    Effect.map((observability) => ({
      main: import.meta.url,
      observability,
      // No address of its own: everyone comes in through the Website.
      workersDev: false,
      // Leaves 1337 to the Website, which needs it. People never open this one.
      dev: { port: 1338 },
    })),
  ),
  Effect.gen(function* () {
    const handler = yield* HttpRouter.toHttpEffect(appRoutes);
    return {
      fetch: handler.pipe(Effect.provide(AppInfo.layer("Project starter"))),
    };
  }).pipe(Effect.provide(ApiLive)),
) {}
