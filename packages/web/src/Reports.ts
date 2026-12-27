import * as DomainEffectUI from "@alchemy.run/domain/EffectUI";
import { ReportsApi } from "@app/domain/ReportsApi.api";

/** The model's commands and views, for components. */
export const Reports = DomainEffectUI.make(ReportsApi, {
  // Answer once the report's page can show it, because that is where people go next. On Cloudflare
  // this takes about 2 seconds, while each new report gets Durable Objects of its own.
  commands: { RequestReport: { consistency: "strong" } },
});
