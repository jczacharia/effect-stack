import { ReportVendor } from "@app/domain/Report/ReportVendor.external";
import * as Effect from "effect/Effect";

/**
 * Stands in for a real vendor: it accepts every report and never makes one, so each stays pending
 * until its webhook comes. `Webhooks/SimulatedWebhooks.ts` sends one. Replace it with a layer that calls your vendor's API.
 */
export const SimulatedVendor = ReportVendor.toLayer(
  Effect.succeed({
    start: ({ reportId }) =>
      Effect.logInfo("Simulated vendor: accepted a report").pipe(
        Effect.annotateLogs({ "report.id": reportId }),
        Effect.as({}),
      ),
  }),
);
