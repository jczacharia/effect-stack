import { AppSettings } from "@app/domain/model";
import * as Effect from "effect/Effect";
import { Query } from "effect/ui";
import { AuthApi, AuthUnavailable } from "@/Auth/AuthApi";

/** How people may sign in, and whether they may play the vendor. A deploy changes it, so never here. */
export class GetAppSettings extends Query.Service<GetAppSettings>()("app/GetAppSettings", {
  success: AppSettings,
  error: AuthUnavailable,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(Effect.map(AuthApi, (auth) => () => auth.settings));
}
