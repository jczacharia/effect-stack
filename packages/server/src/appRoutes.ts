import { apiRoutes } from "@app/domain/api";
import * as Layer from "effect/Layer";
import { authRoutes } from "./Auth/authRoutes.ts";
import { meRoute } from "./Auth/meRoute.ts";
import { peopleRoutes } from "./Auth/peopleRoutes.ts";
import { frontDoor } from "./FrontDoor.ts";
import { reportsRoutes } from "./reportsRoutes.ts";

/** Everything the Api Worker answers. Tests serve it too, so they check what ships. */
export const appRoutes = Layer.mergeAll(
  frontDoor,
  apiRoutes,
  authRoutes,
  meRoute,
  peopleRoutes,
  reportsRoutes,
);
