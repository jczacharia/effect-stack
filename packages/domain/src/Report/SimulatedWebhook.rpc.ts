import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";
import * as Schema from "effect/Schema";
import { Forbidden } from "../Identity/Forbidden.rejection.ts";
import { Session } from "../Identity/Session.middleware.ts";
import { ReportResult } from "./RecordReportResult.command.ts";
import { ReportRequestId } from "./ReportRequest.id.ts";

/** Simulating is turned off, or the webhook didn't get through. */
export class SimulationUnavailable extends Schema.TaggedError<
  SimulationUnavailable,
  { readonly brand: unique symbol }
>()("SimulationUnavailable", {}) {}

/** For demos: plays the vendor, by sending the webhook a real one would send. */
export class SimulatedWebhookRpcs extends RpcGroup.make(
  Rpc.make("SimulateWebhook", {
    payload: { reportId: ReportRequestId, result: ReportResult },
    error: Schema.Union([Forbidden, SimulationUnavailable]),
  }),
).middleware(Session) {}
