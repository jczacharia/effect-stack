import { Actor } from "@app/domain/Identity/Actor";
import { CurrentActor } from "@app/domain/Identity/CurrentActor.context";
import { RecordReportResult, ReportResult } from "@app/domain/Report/RecordReportResult.command";
import { ReportRequest } from "@app/domain/Report/ReportRequest.aggregate";
import { ReportRequestId } from "@app/domain/Report/ReportRequest.id";
import { RuntimeContext } from "alchemy";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type { SignedWebhook } from "./WebhookSignature.ts";
import { type BadSignature, WebhookVerifier } from "./WebhookVerifier.ts";

/** What the vendor tells us: how a report ended. */
export const VendorEvent = Schema.Struct({ reportId: ReportRequestId, result: ReportResult });
export type VendorEvent = typeof VendorEvent.Type;

/** Signed by the vendor, and still not something we understand. */
export class UnreadableWebhook extends Schema.TaggedError<
  UnreadableWebhook,
  { readonly brand: unique symbol }
>()("UnreadableWebhook", { cause: Schema.Defect() }) {}

/** Nobody asked for this report. */
export class UnknownReport extends Schema.TaggedError<
  UnknownReport,
  { readonly brand: unique symbol }
>()("UnknownReport", {}) {}

const decodeBody = Schema.decodeUnknownEffect(Schema.fromJsonString(VendorEvent));

/** Records what the vendor's webhooks say. */
export class VendorWebhooks extends Context.Service<
  VendorWebhooks,
  {
    readonly receive: (
      webhook: SignedWebhook,
    ) => Effect.Effect<void, BadSignature | UnreadableWebhook | UnknownReport>;
  }
>()("app/VendorWebhooks") {
  static readonly layer = Layer.effect(
    VendorWebhooks,
    Effect.gen(function* () {
      const verifier = yield* WebhookVerifier;
      const reports = yield* ReportRequest;
      return {
        receive: Effect.fn("VendorWebhooks.receive")(function* (webhook) {
          yield* verifier.verify(webhook);
          const { reportId, result } = yield* decodeBody(
            new TextDecoder().decode(webhook.body),
          ).pipe(Effect.mapError((cause) => UnreadableWebhook.make({ cause })));
          // Vendors send a webhook again when they miss our answer. The same id records it once.
          const commandId = `webhook:${reportId}:${result._tag}`;
          yield* reports.send(RecordReportResult.make({ reportId, result }), { commandId }).pipe(
            Effect.provideService(CurrentActor, Actor.cases.System.make({})),
            Effect.provide(RuntimeContext.phantom),
            Effect.catchTags({
              NotRequested: () => UnknownReport.make(),
              // The same outcome in other words. The first one stands.
              CommandIdReused: () => Effect.void,
              // The system may always record a result, so this is a bug.
              Forbidden: Effect.die,
            }),
          );
        }),
      };
    }),
  );
}
