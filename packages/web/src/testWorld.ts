import * as Domain from "@alchemy.run/domain";
import { Actor } from "@app/domain/Identity/Actor";
import { CurrentActor } from "@app/domain/Identity/CurrentActor.context";
import type { Person } from "@app/domain/Identity/People.rpc";
import { Action, authorize } from "@app/domain/Identity/Permissions";
import { Session, Unauthorized } from "@app/domain/Identity/Session.middleware";
import { UserId } from "@app/domain/Identity/User.id";
import type { AppSettings, SignedInUser } from "@app/domain/model";
import { RecordReportResult } from "@app/domain/Report/RecordReportResult.command";
import { ReportRequest } from "@app/domain/Report/ReportRequest.aggregate";
import { ReportVendor } from "@app/domain/Report/ReportVendor.external";
import { Reports, ReportsHandlers } from "@app/domain/Reports.model";
import { ReportsApi } from "@app/domain/ReportsApi.api";
import { AppRpcs } from "@app/domain/rpc";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";
import * as RpcTest from "effect/rpc/RpcTest";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { Component, Router } from "effect/ui";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AppClient } from "./api.ts";
import { type ApiKey, ApiKeysApi } from "./ApiKeys/ApiKeysApi.ts";
import { AuthApi, AuthUnavailable, LoggedOut, WrongCredentials } from "./Auth/AuthApi.ts";
import { ReloadPage } from "./browser.ts";
import { RootNoDeps, CheckSession, LogOut, rootProps } from "./Root.ts";
import { AppRoute } from "./routes.ts";

/** For tests only. */

export const ada: SignedInUser = { id: UserId.make("ada"), name: "Ada", role: "member" };
export const root: SignedInUser = { id: UserId.make("root"), name: "Root", role: "admin" };

const today = DateTime.makeUnsafe("2026-01-02T03:04:05Z");

export const person = ({ id, name, role }: SignedInUser): Person => ({
  id,
  name,
  role,
  email: `${name.toLowerCase()}@example.com`,
  hasAccess: true,
  joinedAt: today,
});

/** What the server knows and has done. A test changes it to play the server's part. */
export interface World {
  signedIn: SignedInUser | null;
  /** Who the right password belongs to. */
  readonly account: SignedInUser;
  /** Every call fails, as when the server is down. */
  down: boolean;
  /** Close it to keep calls to the model waiting. */
  readonly answers: Latch.Latch;
  settings: AppSettings;
  people: ReadonlyArray<Person>;
  keys: ReadonlyArray<ApiKey>;
  leftForGoogle: boolean;
  reloads: number;
}

export const makeWorld = (change: Partial<World> = {}): World => ({
  signedIn: ada,
  account: ada,
  down: false,
  answers: Latch.makeUnsafe(true),
  settings: { passwordEnabled: true, googleEnabled: false, simulatedWebhooks: true },
  people: [person(root), person(ada)],
  keys: [],
  leftForGoogle: false,
  reloads: 0,
  ...change,
});

const serverOf = (world: World) => {
  /** Runs `answer` when the server is up. */
  const answered = <A>(answer: () => A): Effect.Effect<A, AuthUnavailable> =>
    Effect.suspend(() => (world.down ? AuthUnavailable.make() : Effect.sync(answer)));
  const asSignedIn = <A>(answer: () => A): Effect.Effect<A, LoggedOut | AuthUnavailable> =>
    Effect.suspend((): Effect.Effect<A, LoggedOut | AuthUnavailable> =>
      world.signedIn === null ? LoggedOut.make() : answered(answer),
    );

  const AuthTest = Layer.succeed(AuthApi, {
    settings: answered(() => world.settings),
    currentUser: answered(() => Option.fromNullOr(world.signedIn)),
    logIn: ({ password }) =>
      Redacted.value(password) === "correct"
        ? answered(() => {
            world.signedIn = world.account;
            return world.account;
          })
        : WrongCredentials.make(),
    logInWithGoogle: answered(() => {
      world.leftForGoogle = true;
    }),
    logOut: answered(() => {
      world.signedIn = null;
    }),
  });

  const KeysTest = Layer.succeed(ApiKeysApi, {
    list: asSignedIn(() => world.keys),
    create: (name) =>
      asSignedIn(() => {
        const id = `key-${world.keys.length + 1}`;
        world.keys = [{ id, name, createdAt: today, expiresAt: today }, ...world.keys];
        return Redacted.make(`secret-of-${id}`);
      }),
    remove: (id) =>
      asSignedIn(() => {
        world.keys = world.keys.filter((key) => key.id !== id);
      }),
  });

  // The real one is in packages/server. Everything after it is the real model, in memory.
  const SessionTest = Layer.succeed(Session, (effect) =>
    Effect.suspend(() =>
      world.signedIn === null
        ? Unauthorized.make({})
        : Effect.provideService(
            effect,
            CurrentActor,
            Actor.cases.User.make({ userId: world.signedIn.id, role: world.signedIn.role }),
          ),
    ).pipe((answer) => world.answers.whenOpen(answer)),
  );
  const VendorTest = ReportVendor.toLayer(Effect.succeed({ start: () => Effect.succeed({}) }));
  const Model = Reports.layer(ReportsHandlers).pipe(
    Layer.provide(Layer.merge(VendorTest, Domain.InMemory)),
  );

  const HandlersTest = AppRpcs.toLayer(
    Effect.gen(function* () {
      const reports = yield* ReportRequest;
      return {
        ListPeople: () =>
          authorize(Action.cases.ListPeople.make({})).pipe(
            Effect.map(() => ({ people: world.people, more: false })),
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

  const SessionClient = RpcMiddleware.layerClient(Session, ({ request, next }) => next(request));
  return Layer.mergeAll(
    AuthTest,
    KeysTest,
    ReportsApi.layerClientInProcess,
    AppRpcs.pipe(RpcTest.makeClient, Layer.effect(AppClient), Layer.provide(HandlersTest)),
  ).pipe(Layer.provide([SessionTest, SessionClient]), Layer.provide(Model));
};

class NotShownYet extends Schema.TaggedError<NotShownYet, { readonly brand: unique symbol }>()(
  "NotShownYet",
  { cause: Schema.Defect() },
) {}

/**
 * Waits until the page shows this. The model in memory answers in real time, so a test that waits
 * for it runs with `it.live`.
 */
export const eventually = (
  page: Effect.Success<ReturnType<typeof open>>,
  locator: Locator.Locator,
) =>
  page
    .expect(locator)
    .toExist()
    .pipe(
      Effect.catchDefect((cause) => NotShownYet.make({ cause })),
      Effect.retry({ schedule: Schedule.spaced("10 millis"), times: 300 }),
    );

/** Goes to another address of ours, as a link does. */
export const goTo = (route: AppRoute) => Router.push(AppRoute, route).effect;

/** Opens a page of the whole app at an address. */
export const open = (world: World) => {
  const Reload = ReloadPage.toLayer(() =>
    Effect.sync(() => {
      world.reloads += 1;
    }),
  );
  return HtmlPlay.make(
    RootNoDeps.pipe(
      Component.provide(
        Layer.mergeAll(CheckSession.layer, LogOut.layer, Reload).pipe(
          Layer.provideMerge(serverOf(world)),
        ),
      ),
    ),
    rootProps,
  );
};

export const pageAt = (url: string) =>
  Layer.merge(Router.memory({ routes: AppRoute, url }), TestHost.layer());
