import { createServer } from "node:http";
import * as Domain from "@alchemy.run/domain";
import { healthRoute, notFoundRoute, reportsRoutes, rpcRoute } from "@app/domain/api";
import { Actor } from "@app/domain/Identity/Actor";
import { CurrentActor } from "@app/domain/Identity/CurrentActor.context";
import type { Person } from "@app/domain/Identity/People.rpc";
import { Session, Unauthorized } from "@app/domain/Identity/Session.middleware";
import { UserId } from "@app/domain/Identity/User.id";
import type { AppSettings, SignedInUser } from "@app/domain/model";
import { RecordReportResult } from "@app/domain/Report/RecordReportResult.command";
import { ReportRequest } from "@app/domain/Report/ReportRequest.aggregate";
import { ReportVendor } from "@app/domain/Report/ReportVendor.external";
import { Reports, ReportsHandlers } from "@app/domain/Reports.model";
import { AppRpcs } from "@app/domain/rpc";
import { AppInfo } from "@app/domain/service";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Schema from "effect/Schema";

export const PASSWORD = "correct";

const ada: SignedInUser = { id: UserId.make("ada"), name: "Ada", role: "admin" };
const bob: SignedInUser = { id: UserId.make("bob"), name: "Bob", role: "member" };
export const EMAIL = "ada@example.com";

interface Key {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}

/** What the server knows. A test changes it to play the server's part. */
export interface World {
  signedIn: SignedInUser | null;
  settings: AppSettings;
  people: ReadonlyArray<Person>;
  keys: ReadonlyArray<Key>;
  /** Makes the list of people fail in a way nobody planned for. */
  crash: boolean;
}

const person = ({ id, name, role }: SignedInUser): Person => ({
  id,
  name,
  role,
  email: `${name.toLowerCase()}@example.com`,
  hasAccess: true,
  joinedAt: DateTime.makeUnsafe("2026-01-02T12:00:00Z"),
});

export const makeWorld = (): World => ({
  signedIn: ada,
  settings: { passwordEnabled: true, googleEnabled: true, simulatedWebhooks: true },
  people: [person(ada), person(bob)],
  keys: [],
  crash: false,
});

const Credentials = Schema.Struct({ email: Schema.String, password: Schema.String });
const NewKey = Schema.Struct({ name: Schema.String });
const OldKey = Schema.Struct({ keyId: Schema.String });

/**
 * Stands in for Better Auth, with one account. The real one is tested over HTTP in
 * `packages/server/src/Auth`.
 */
const authRoutes = (world: World) => {
  const json = HttpServerResponse.jsonUnsafe;
  return Layer.mergeAll(
    HttpRouter.add(
      "GET",
      "/api/me",
      Effect.sync(() => json(world.signedIn)),
    ),
    HttpRouter.add(
      "GET",
      "/api/settings",
      Effect.sync(() => json(world.settings)),
    ),
    HttpRouter.add(
      "POST",
      "/api/auth/sign-in/email",
      Credentials.pipe(
        HttpServerRequest.schemaBodyJson,
        Effect.map(({ email, password }) => {
          if (email !== EMAIL || password !== PASSWORD) return json({}, { status: 401 });
          world.signedIn = ada;
          return json({ success: true });
        }),
      ),
    ),
    HttpRouter.add(
      "POST",
      "/api/auth/sign-out",
      Effect.sync(() => {
        world.signedIn = null;
        return json({ success: true });
      }),
    ),
    HttpRouter.add(
      "GET",
      "/api/auth/api-key/list",
      Effect.sync(() => json({ apiKeys: world.keys })),
    ),
    HttpRouter.add(
      "POST",
      "/api/auth/api-key/create",
      NewKey.pipe(
        HttpServerRequest.schemaBodyJson,
        Effect.map(({ name }) => {
          const id = `key-${world.keys.length + 1}`;
          const made = {
            id,
            name,
            createdAt: "2026-01-02T12:00:00.000Z",
            expiresAt: "2026-04-02T12:00:00.000Z",
          };
          world.keys = [made, ...world.keys];
          return json({ ...made, key: `secret-of-${id}` });
        }),
      ),
    ),
    HttpRouter.add(
      "POST",
      "/api/auth/api-key/delete",
      OldKey.pipe(
        HttpServerRequest.schemaBodyJson,
        Effect.map(({ keyId }) => {
          world.keys = world.keys.filter(({ id }) => id !== keyId);
          return json({ success: true });
        }),
      ),
    ),
  );
};

/** Believes the world about who is signed in. The real one is in `packages/server`. */
const SessionTest = (world: World) =>
  Layer.succeed(Session, (effect) =>
    Effect.suspend(() =>
      world.signedIn === null
        ? Unauthorized.make({})
        : Effect.provideService(
            effect,
            CurrentActor,
            Actor.cases.User.make({ userId: world.signedIn.id, role: world.signedIn.role }),
          ),
    ),
  );

const Handlers = (world: World) =>
  AppRpcs.toLayer(
    Effect.gen(function* () {
      const reports = yield* ReportRequest;
      return {
        ListPeople: () =>
          Effect.suspend(() =>
            world.crash
              ? Effect.die("probe crash")
              : Effect.succeed({ people: world.people, more: false }),
          ),
        RemoveAccess: ({ userId }) =>
          Effect.sync(() => {
            world.people = world.people.map((one) =>
              one.id === userId ? { ...one, hasAccess: false } : one,
            );
          }),
        SimulateWebhook: ({ reportId, result }) =>
          reports
            .send(RecordReportResult.make({ reportId, result }))
            .pipe(
              Effect.provideService(CurrentActor, Actor.cases.System.make({})),
              Effect.asVoid,
              Effect.orDie,
            ),
      };
    }),
  );

const VendorTest = ReportVendor.toLayer(Effect.succeed({ start: () => Effect.succeed({}) }));
const Model = Reports.layer(ReportsHandlers).pipe(
  Layer.provide(Layer.merge(VendorTest, Domain.InMemory)),
);

/** The model, its routes and their limits are the shipped ones. Only the platform is not. */
const Server = (world: World) => {
  const session = SessionTest(world);
  const routes = Layer.mergeAll(
    healthRoute,
    notFoundRoute,
    authRoutes(world),
    reportsRoutes,
    rpcRoute.pipe(HttpRouter.provideRequest(Layer.merge(Handlers(world), session))),
  );
  return HttpRouter.serve(routes, { disableLogger: true, disableListenLog: true }).pipe(
    Layer.provide([session, AppInfo.layer("Browser test app")]),
    Layer.provide(Model),
    // The model logs each step, which hides the results of the tests.
    Layer.provide(Logger.layer([])),
    Layer.provideMerge(NodeHttpServer.layer(() => createServer(), { host: "127.0.0.1", port: 0 })),
  );
};

/** Starts a server of its own for one test, and returns its address. */
export const startServer = async (world: World) => {
  const runtime = ManagedRuntime.make(Server(world));
  const { address } = Context.get(await runtime.context(), HttpServer.HttpServer);
  const port = "port" in address ? address.port : 0;
  return { origin: `http://127.0.0.1:${port}`, stop: () => runtime.dispose() };
};
