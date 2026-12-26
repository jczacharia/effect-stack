import { AppRpcs } from "@app/domain/rpc";
import { UiRpc } from "effect/ui";
import { AppClient } from "@/api";

/** Everyone who signed in. For admins. */
export class ListPeople extends UiRpc.QueryService<ListPeople>()("app/ListPeople", {
  group: AppRpcs,
  client: AppClient,
  tag: "ListPeople",
  staleTime: 0,
}) {}

export class RemoveAccess extends UiRpc.CommandService<RemoveAccess>()("app/RemoveAccess", {
  group: AppRpcs,
  client: AppClient,
  tag: "RemoveAccess",
  invalidates: () => [ListPeople],
}) {}

export class SimulateWebhook extends UiRpc.CommandService<SimulateWebhook>()(
  "app/SimulateWebhook",
  { group: AppRpcs, client: AppClient, tag: "SimulateWebhook" },
) {}
