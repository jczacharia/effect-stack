import { generateKeyPairSync } from "node:crypto";
import { Memory } from "@alchemy.run/better-auth";
import * as Domain from "@alchemy.run/domain";
import { Reports, ReportsHandlers } from "@app/domain/Reports.model";
import { AppInfo } from "@app/domain/service";
import { appRoutes } from "@app/server/appRoutes";
import { Auth, type AuthSettings } from "@app/server/Auth/Auth";
import { SessionLive } from "@app/server/Auth/Session";
import { crashReporter } from "@app/server/Observability";
import { SimulatedVendor } from "@app/server/SimulatedVendor";
import { SimulatedVendorKeys } from "@app/server/Webhooks/SimulatedVendorKeys";
import { WebhooksLive } from "@app/server/Webhooks/WebhooksLive";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { RuntimeContext } from "alchemy";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as References from "effect/References";
import { App, openApp } from "./App.ts";

/** Where a running app listens. */
export class Server extends Context.Service<Server, { readonly url: string }>()("Server") {}

const settings: AuthSettings = {
  baseURL: undefined,
  passwordEnabled: true,
  localUser: true,
  google: Option.none(),
  adminEmails: [],
  secret: "a-test-secret-a-test-secret-a-test-secret",
};

/** A key pair like the one Alchemy makes for the simulated vendor. One serves every app. */
const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const keys = Layer.succeed(
  SimulatedVendorKeys,
  Option.some({
    privateKey: Effect.succeed(Redacted.make(privateKey)),
    publicKey: Effect.succeed(publicKey),
  }),
);

/** Drops everything logged below this level by the layer it is given to. */
const logFrom = (level: "Warn" | "Error") => Layer.succeed(References.MinimumLogLevel, level);

/** The server's own address. */
const ownOrigin = HttpServer.addressFormattedWith((url) => Effect.succeed({ url }));

/**
 * The Api Worker's routes on a free port. Unlike `api.ts`: memory for Better Auth's tables and the
 * reports, fixed sign-in settings not `authConfig`, a vendor key made here, no Worker logger or
 * telemetry. Nobody is signed in, and every build is a new app.
 */
export const memoryServer = () =>
  HttpRouter.serve(appRoutes, { disableLogger: true, disableListenLog: true }).pipe(
    Layer.provide(SessionLive),
    Layer.provide(AppInfo.layer("Test app")),
    // Better Auth warns on every request that `baseURL` is not set, which is on purpose here.
    // This level hides its other warnings too.
    Layer.provide(Auth.layer(settings).pipe(Layer.provide([Memory(), logFrom("Error")]))),
    Layer.provide(WebhooksLive.pipe(Layer.provide(keys))),
    Layer.provide(
      Reports.layer(ReportsHandlers).pipe(Layer.provide([Domain.InMemory, SimulatedVendor])),
    ),
    // The vendor and the model log lines for every app and report.
    Layer.provide(logFrom("Warn")),
    // The request log is off, so this is what says why a call crashed. The Worker uses it too.
    Layer.provide(crashReporter),
    Layer.merge(Layer.effect(Server, ownOrigin)),
    // The test server's own client only takes paths, so it stays in here.
    Layer.provide(NodeHttpServer.layerTest),
    Layer.provide(RuntimeContext.phantom),
    Layer.merge(FetchHttpClient.layer),
    // Without this, an app built inside a body that has one reuses its constant layers.
    Layer.fresh,
  );

/** A new app in memory, with its local user signed in. */
export const memoryApp = () =>
  Server.pipe(
    Effect.flatMap(({ url }) => openApp(url)),
    Layer.effect(App),
    Layer.provideMerge(memoryServer()),
  );
