import * as Cloudflare from "@alchemy.run/cloudflare";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import Api from "@app/server/api";
import type { EdgeEnv } from "@app/server/edge";
import { workerObservability } from "@app/server/Observability";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** A path prefix with leading and trailing slashes, like `/` or `/my-app/`. */
const BasePath = Schema.String.check(
  Schema.isPattern(/^\/(?:.*\/)?$/, { message: "BASE_PATH must start and end with /" }),
);

/** An optional variable; blank counts as unset. */
const optional = (name: string) =>
  Config.option(Config.String(name)).pipe(
    Config.map(Option.map((value) => value.trim())),
    Config.map(Option.filter((value) => value.length > 0)),
  );

/**
 * Optional deploy settings, read at plan time. With none set, the stack is
 * `project-starter`, served from `/`, with no custom domain.
 *
 * - PROJECT_NAME  names the stack, so each project keeps its own Alchemy state.
 * - BASE_PATH     serves the app under a path prefix, e.g. `/app/`.
 * - STAGE, PROJECT_HOST, PROJECT_ZONE  with STAGE=prod, prod claims `<host>`
 *                 on the zone, e.g. `cafe.example.com`.
 */
export const DeployConfig = Config.all({
  project: optional("PROJECT_NAME"),
  basePath: Config.schema(BasePath, "BASE_PATH").pipe(Config.withDefault("/")),
  stage: optional("STAGE"),
  host: optional("PROJECT_HOST"),
  zone: optional("PROJECT_ZONE"),
}).pipe(
  Config.map(({ project, basePath, stage, host, zone }) => ({
    stackName: Option.getOrElse(project, () => "project-starter"),
    basePath,
    prodRoute: Option.all({ host, zone }).pipe(
      Option.filter(() => Option.contains(stage, "prod")),
      // The custom domain gives the host DNS and a certificate. The route is
      // there too because routes outrank custom domains, so a zone-wide
      // wildcard route (`*.example.com/*`) would otherwise win.
      Option.map(({ host, zone }) => ({
        domain: host,
        routes: [{ pattern: `${host}${basePath}*`, zoneName: zone }],
        url: `https://${host}${basePath}`,
      })),
    ),
  })),
);

// Alchemy.Stack takes its name as a plain string, so the deploy settings are
// read once, when the stack module loads.
const { stackName, basePath, prodRoute } = Effect.runSync(DeployConfig);
const observability = Effect.runSync(workerObservability);

export const App = Cloudflare.Website.EffectUI("App", {
  // Absolute, so it doesn't depend on the folder Alchemy runs from.
  rootDir: `${import.meta.dirname}/../../web`,
  // Relative to rootDir. Alchemy compares this text with the last deploy's, so an absolute path
  // would redeploy the Website from every other machine or folder.
  main: "../server/src/edge.ts",
  // Paths count from rootDir. Alchemy also hashes each package the build imports from.
  // `include` turns lockfile hashing off unless it is asked for.
  memo: {
    include: [
      "src/**",
      "public/**",
      "index.html",
      "package.json",
      "tsconfig.json",
      "vite.config.ts",
      "../server/src/edge.ts",
      "../../patches/**",
      "../../tsconfig.base.json",
    ],
    lockfile: true,
  },
  env: { API: Api, BASE_PATH: basePath },
  // Static assets are matched against the full path, so API calls are
  // `<base>api` and `<base>api/*` (`/api` unless deployed under a project path). So are webhooks. Any other
  // unmatched path serves `index.html`, so client-side routes load the UI.
  assets: { runWorkerFirst: [`${basePath}api`, `${basePath}api/*`, `${basePath}webhooks/*`] },
  ...Option.match(prodRoute, {
    onNone: () => ({}),
    onSome: ({ domain, routes }) => ({ domain, routes }),
  }),
  // Tells the API when the client disconnects, because edge.ts passes the request on to it.
  compatibility: { flags: ["request_signal_passthrough"] },
  // Stop if the port is taken, instead of moving to the next one. Google only sends people back to
  // the exact address it knows.
  dev: { port: 1337, strictPort: true },
  observability,
});

/** Compiles only if the Website binds everything the edge reads. */
type Satisfies<Expected, Actual extends Expected> = Actual;

export type AppEnv = Satisfies<EdgeEnv, Cloudflare.InferEnv<typeof App>>;

const state = Layer.unwrap(
  Effect.gen(function* () {
    const dev = yield* Alchemy.ALCHEMY_DEV.pipe(Effect.orDie);
    return dev ? Alchemy.localState() : Cloudflare.state();
  }),
);

// The stack name keys Alchemy state and prefixes resource names.
export default Alchemy.Stack(
  stackName,
  { providers: Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers()), state },
  Effect.gen(function* () {
    yield* Api;
    const app = yield* App;
    return { url: Option.match(prodRoute, { onNone: () => app.url, onSome: ({ url }) => url }) };
  }),
);
