import * as Schema from "effect/Schema";

export const ReportRequestId = Schema.String.pipe(Schema.brand("ReportRequestId"));
export type ReportRequestId = typeof ReportRequestId.Type;
