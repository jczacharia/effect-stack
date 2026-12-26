import * as Layer from "effect/Layer";
import { SimulatedWebhooks } from "./SimulatedWebhooks.ts";
import { VendorWebhooks } from "./VendorWebhooks.ts";
import { WebCryptoLive, WebhookVerifier } from "./WebhookVerifier.ts";

/** Real webhooks and simulated ones. It needs the hosted model and `SimulatedVendorKeys`. */
export const WebhooksLive = SimulatedWebhooks.layer.pipe(
  Layer.provideMerge(VendorWebhooks.layer),
  Layer.provide(WebhookVerifier.layer),
  Layer.provide(WebCryptoLive),
);
