import * as Cloudflare from "@alchemy.run/cloudflare";
import { ALCHEMY_DEV } from "alchemy";
import * as Telemetry from "alchemy/Telemetry";
import { formatJsonRecord } from "alchemy/Util/LogRecord";
import * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as UrlParams from "effect/http/UrlParams";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";

/**
 * What Cloudflare records for every Worker here. REDACT_QUERY_STRINGS drops the query string from
 * every recorded URL. Google's one-time sign-in code is in one, but so is anything you search by.
 */
export const workerObservability = Config.Boolean("REDACT_QUERY_STRINGS").pipe(
  Config.withDefault(false),
  Config.map((redactQueryString) => ({
    redactQueryString,
    // Alchemy leaves these two off once any setting here is given.
    logs: { enabled: true, invocationLogs: true },
    traces: { enabled: true },
  })),
);

/**
 * One log per console call, through the method for its level. Cloudflare reads the level from that
 * method. `alchemy dev` doesn't: it calls every line `INFO`, unless the line is in its own format.
 */
export const loggerLayer = (dev: boolean) =>
  Logger.layer([
    dev
      ? Logger.withLeveledConsole(formatJsonRecord)
      : Logger.withLeveledConsole(Logger.formatStructured),
  ]);

const logEach = ErrorReporter.make(({ error, fiber }) => {
  Effect.runSyncWith(fiber.context)(Effect.logError("Unexpected failure", Cause.die(error)));
});

// Only crashes are logged, because RPC reports expected refusals here too. An unhandled typed error
// on an HTTP route counts as one, unless it is a client error: Effect adds a defect to its cause.
// The check comes before `logEach`, which marks every error it sees and would drop it when it came
// back as a crash.
export const crashReporter = ErrorReporter.layer([
  {
    ...logEach,
    report: (options) => {
      if (Cause.hasDies(options.cause)) logEach.report(options);
    },
  },
]);

/** Query parameters that spans hide. Our list replaces Effect's, so it starts from it. */
export const redactedNames = Layer.succeed(UrlParams.CurrentRedactedNames, [
  ...UrlParams.CurrentRedactedNames.defaultValue(),
  "code",
  "state",
  "token",
]);

const LoggerLive = ALCHEMY_DEV.pipe(Effect.map(loggerLayer), Layer.unwrap, Layer.orDie);

export const ObservabilityLive = Layer.mergeAll(
  Cloudflare.Telemetry(),
  // The logger is provided twice because each way alone misses some logs: `Telemetry.layer` reaches
  // routes, RPC handlers and Durable Objects, but `HttpApi` handlers keep the one they were built with.
  LoggerLive,
  Telemetry.layer(Layer.mergeAll(LoggerLive, crashReporter, redactedNames)),
);
