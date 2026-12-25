import { Route } from "effect/ui";

export const AppRoute = Route.union({
  Home: Route.make("/"),
  Login: Route.make("/login"),
  NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
