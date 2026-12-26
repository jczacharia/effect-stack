import { PeopleRpcs } from "./Identity/People.rpc.ts";
import { SimulatedWebhookRpcs } from "./Report/SimulatedWebhook.rpc.ts";

/** Where the calls that aren't about the model go. The model's own are in `ReportsApi.api.ts`. */
export const RPC_PATH = "/api/rpc";

/** Request bodies above this size get a 413 before anything decodes them. */
export const MAX_RPC_REQUEST_BYTES = 32 * 1024;

/** The typed contract the server and the UI share. Names and payloads must stay compatible. */
export class AppRpcs extends PeopleRpcs.merge(SimulatedWebhookRpcs) {}
