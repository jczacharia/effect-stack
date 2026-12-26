import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import * as Schema from "effect/Schema";
import { Route } from "effect/ui";

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Report: Route.make("/reports/:reportId", { params: { reportId: ReportRequestId } }),
  Settings: Route.make("/settings"),
  People: Route.make("/people"),
  // Better Auth adds `error` when signing in with Google went wrong.
  Login: Route.make("/login", { search: { error: Schema.optionalKey(Schema.String) } }),
  NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
