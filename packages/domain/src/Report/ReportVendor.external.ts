import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { ReportRequestId } from "./ReportRequest.id.ts";
import { ReportDays } from "./RequestReport.command.ts";

/** The vendor won't do this report, and trying again won't help. */
export class VendorRefused extends Schema.TaggedError<
  VendorRefused,
  { readonly brand: unique symbol }
>()("VendorRefused", { reason: Schema.String }) {}

/**
 * Whoever makes the reports. This only declares what we ask of them; the server says how. The
 * result comes later, in a webhook.
 */
export class ReportVendor extends Domain.ExternalSystem("ReportVendor", {
  /** Can be called twice for one report, so an implementation must start the work only once. */
  start: {
    args: { reportId: ReportRequestId, days: ReportDays },
    success: {},
    error: VendorRefused,
  },
}) {}
