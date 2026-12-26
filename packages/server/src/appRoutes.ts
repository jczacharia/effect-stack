import { healthRoute, notFoundRoute, reportsRoutes, rpcRoute } from "@app/domain/api";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Layer from "effect/Layer";
import { authRoutes } from "./Auth/authRoutes.ts";
import { meRoute } from "./Auth/meRoute.ts";
import { SessionLive } from "./Auth/Session.ts";
import { frontDoor } from "./FrontDoor.ts";
import { RpcHandlers } from "./rpcHandlers.ts";
import { settingsRoute } from "./settingsRoute.ts";
import { webhookRoutes } from "./Webhooks/webhookRoutes.ts";

/** Everything the Api Worker answers. Tests serve it too, so they check what ships. */
export const appRoutes = Layer.mergeAll(
  frontDoor,
  healthRoute,
  notFoundRoute,
  authRoutes,
  meRoute,
  settingsRoute,
  reportsRoutes,
  // Built once, when the Worker starts, and then given to every call.
  rpcRoute.pipe(HttpRouter.provideRequest(Layer.merge(RpcHandlers, SessionLive))),
  webhookRoutes,
);
