# Settings in D1, and tests that use them: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin changes who may join while the app runs, and every app test runs both in an app of its own and on the real local stack.

**Architecture:** App tests are functions of an address. An in-memory app serves our real routes for each test, and the real local stack runs the same suites. Settings are one row in Better Auth's D1 database, which its `validateUserInfo` callback reads.

**Tech stack:** what is installed. Some packages become a dev dependency of one more workspace, at the version in the root catalog.

**Spec:** `docs/superpowers/specs/2026-12-28-settings-and-test-people-design.md`

## How to audit this

There are 23 small tasks, each about one idea. Every task has the same parts:

- **Idea:** what the task teaches or decides.
- **Read first:** the code we copy from. Compare the diff with it.
- **Steps:** a failing test, the code, then a way to break it and see the test notice.
- **Look at:** what deserves your attention in the diff.

At the end of each part, a fresh reviewer compares the changes with the ranked list in `docs/examples.md`, and you get the findings.

After each task I stop. You read `git diff`, ask or change anything, then stage and commit. The next task starts when you say so.

| Part                | Tasks | You can stop after it with                          |
| ------------------- | ----- | --------------------------------------------------- |
| 1. The test setup   | 1–3   | One suite that runs in memory and on the real stack |
| 2. Rules            | 4–6   | Permissions and reports checked beyond examples     |
| 3. Smaller code     | 7–8   | The same behavior in fewer lines                    |
| 4. Settings, people | 9–19  | Everything working through the API, without pages   |
| 5. Pages            | 20–22 | The admin page and sign-up form                     |
| 6. Docs             | 23    | A README that matches                               |

## Global constraints

- Copy from the file under "Read first" before writing anything by hand.
- No `as` (except `as const`), `!`, `JSON.parse`, `throw`, or suppressed lint rule. Use `assert`, not `expect`, outside `e2e`. No conditions in tests.
- Every task ends with `mise run format`, then `mise run check`, which passes in under 30 seconds.
- Decide who may do what only in `packages/domain/src/Identity/Permissions.ts`.
- Never touch the git index. The user stages and commits.
- `LOCAL_USER` exists only under `alchemy dev` and in tests.
- Read deleted files with `git show 3ddd54265b:<path>`.
- The README lags behind until task 23.

## Review focus

Cases that are easy to miss. Each has a test in the task named.

1. While sign-up is closed, someone tries an address that has an account. They get the same refusal as for any other address (task 13).
2. A stranger signs up with the owner's address and a password. Refuse it, or the owner's Google sign-in would find the address taken (tasks 12 and 13).
3. Another admin removes the owner's access. Refuse it, or the owner is locked out (task 18).
4. A listed domain or email has capitals or spaces around it. It still matches (task 9).
5. The saved row is older than a setting. It still reads, with that setting's default (task 9).

---

## Part 1: The test setup

### Task 1: Tests that know only an address

**Idea:** a test that needs nothing but a URL can run against any server. This task only moves code. The two tests we have stay the same.

**Read first:** `reference-repos/effect/packages/platform/node/test/fixtures/rpc-e2e.ts` (`e2eSuite`).

**Files:**

- Create: `packages/infra/test/App.ts`, `packages/infra/test/reports.suite.ts`
- Modify: `packages/infra/test/integ.test.ts`

**Produces:**

```ts
// App.ts
interface Clients { reports; rpcs }                                    // what `connect` returns today
class App extends Context.Service<App, { readonly url: string; readonly owner: Clients }>
connect(url: string, headers: Record<string, string>): Effect<Clients, …, Scope>  // from integ.test.ts
logIn(url: string, person: { email: string; password: string }): Effect<{ cookie: string }, …, HttpClient>
openApp(url: string): Effect<App["Service"], …, Scope | HttpClient>    // signs in as LOCAL_USER
type AppTest = (name: string, body: Effect<void, unknown, App | Scope | HttpClient>) => void
// reports.suite.ts
reportsSuite(test: AppTest): void
```

- [ ] **Step 1: Move the two tests** into `reportsSuite`. They take `owner` and `url` from `App`. "Without a session" uses `connect(url, {})`.
- [ ] **Step 2: Make `connect` send its headers on every call,** through an `HttpClient` that adds them, as `rpcsWith` and `reportsWith` did in the deleted `testServer.ts`. Then remove `RpcClient.withHeaders` from the tests.
- [ ] **Step 3: Call the suite from `integ.test.ts`.** `beforeAll` deploys, calls `openApp`, and waits for the first view, as now. The adapter gives each body `App` and a scope of its own.
- [ ] **Step 4: Run `mise run test packages/infra`.** Expected: the same 2 tests pass.
- [ ] **Step 5: Format, check, stop.**

**Look at:** `reports.suite.ts` imports nothing about Workers, D1 or memory.

### Task 2: A new app for every test

**Idea:** this is the isolation you like in DSE. Each test builds our real routes on in-memory storage, on a free port, and drops them afterwards.

**Read first:** the deleted `packages/server/src/Auth/testServer.ts` (`served`).

**Files:**

- Create: `packages/infra/test/memoryApp.ts`, `packages/infra/test/memory.test.ts`
- Modify: `packages/infra/package.json` (dev dependency `@alchemy.run/better-auth`)

**Produces:**

```ts
// memoryApp.ts. Functions, because Effect would share a constant layer between tests.
memoryServer(options?): Layer<Server | HttpClient>   // the routes, with nobody signed in; Server holds the url
memoryApp(options?): Layer<App | HttpClient>         // memoryServer, then openApp
// Later tasks add options: `saved` and `ownerEmail` (task 13), `google` (task 15).
```

- [ ] **Step 1: Write the failing test** in `memory.test.ts`, and call `reportsSuite` there too:

```ts
it.live("a report in one app doesn't exist in another", ...)
// build two apps, request a report as the first owner, then read it as the second owner
// the second owner is an admin only later, so for now: Forbidden
```

- [ ] **Step 2: Run it.** Expected: fails, because `memoryApp` is missing.
- [ ] **Step 3: Build `memoryServer`** from `HttpRouter.serve(appRoutes)`, `SessionLive`, `Auth.layer(...)` on `Memory()`, `WebhooksLive` with a generated key pair, `Domain.InMemory`, our own `SimulatedVendor`, and `NodeHttpServer.layerTest`. `memoryApp` then calls the same `openApp(url)` that the real stack uses.
- [ ] **Step 4: Run both files.** Expected: `reportsSuite` passes in both, and the new test passes.
- [ ] **Step 5: Break it on purpose.** Let `ReadReport` in `Permissions.ts` always answer `true`. The isolation test fails. Put it back.
- [ ] **Step 6: Format, check, stop.**

**Look at:** which layers are real and which are memory. Only two should be memory: Better Auth's tables and the report store.

### Task 3: What runs where

**Idea:** `check` must stay fast, and CI must be thorough. Vitest can filter tests by tag, so one file serves both.

**Read first:** `packages/infra/vitest.config.ts`, and `mise.toml` (`tasks.check`).

**Files:** modify `packages/infra/vitest.config.ts`, `packages/infra/test/integ.test.ts`, `package.json`, `mise.toml`, `.github/workflows/ci.yml`.

- [ ] **Step 1: Declare the tag** `full` in `packages/infra/vitest.config.ts`: `tags: [{ name: "full", description: "Real stack, only in CI and test:all" }]`. I checked that the filter then works across all projects.
- [ ] **Step 2: Split the scripts.** `test` becomes `vitest run --tags-filter '!full'`. `test:all` is `vitest run`. Add `mise run test:all`.
- [ ] **Step 3: Prove the filter.** Wrap `reportsSuite` in `describe("reports", { tags: ["full"] }, ...)` in `integ.test.ts`. `mise run test` skips its 2 tests and `mise run test:all` runs them. Remove the wrapper: reports always run on both, because they touch D1, Durable Objects and WebSockets.
- [ ] **Step 4: Run the `full` tests in CI,** after `mise run check`, with `test:all` and `--tags-filter full`. Later suites go inside a `full` block in `integ.test.ts`.
- [ ] **Step 5: Format, check, stop.** Report how long `check` took.

**Look at:** the run time, and whether you agree with what `check` leaves to CI.

---

## Part 2: Rules

### Task 4: An agent never outranks its user

**Idea:** a property test states a rule once, and Effect makes up the cases from our schemas.

**Read first:** `it.prop` in `reference-repos/effect/packages/vitest`, and `packages/domain/src/Identity/Permissions.ts`.

**Files:** create `packages/domain/src/Identity/Permissions.test.ts`.

- [ ] **Step 1: Write the property.**

```ts
it.prop("an agent can do nothing that its user couldn't do as a member", [Action, Actor.cases.Agent], ...)
// if isAllowed(agent, action), then isAllowed(User { userId: agent.userId, role: "member" }, action)
```

- [ ] **Step 2: Run it.** Expected: passes, because the rule holds today.
- [ ] **Step 3: Break it on purpose.** Let `Agent` do `ListPeople`. Expected: fails, and prints the case. Put it back.
- [ ] **Step 4: Format, check, stop.**

**Look at:** this covers every action we add later, including the ones in part 4.

### Task 5: What a report does

**Idea:** a `Story` runs a command on the model and checks the events and the calls to the vendor. There is no server and no HTTP.

**Read first:** `reference-repos/alchemy/website/src/content/docs/domain/story.mdx`, and the deleted `packages/domain/src/Report/ReportRequest.story.test.ts`.

**Files:** create `packages/domain/src/Report/ReportRequest.story.test.ts`.

- [ ] **Step 1: Bring back three of the ten old stories,** the ones the proof in task 6 can't cover:

```ts
it.effect("a user owns the report they request", ...)            // the event, then the call to the vendor
it.effect("a report fails when the vendor refuses to start it", ...)
it.effect("permission is checked before anything else", ...)     // Forbidden, not AlreadyRequested
```

- [ ] **Step 2: Run them.** Expected: pass.
- [ ] **Step 3: Break it on purpose.** In `ReportStart.policy.ts`, drop the vendor's reason. Expected: the second story fails. Put it back.
- [ ] **Step 4: Format, check, stop.**

**Look at:** how short a test gets when it needs no server.

### Task 6: Proving the report's rules

**Idea:** a test tries examples. `Verify.aggregate` reads the code of `decide` and `evolve`, and a solver looks for any state, input or actor that breaks a rule.

**Read first:** `reference-repos/alchemy/examples/cloudflare-domain/packages/domain/src/Account/Account.aggregate.ts` (`transitions`), and `test/Bank.verify.test.ts` beside it.

**Files:**

- Create: `packages/domain/src/Report/ReportRequest.verify.test.ts`
- Modify: `packages/domain/src/Report/ReportRequest.aggregate.ts`, `packages/domain/package.json` (dev dependency `@effect/platform-node`)

- [ ] **Step 1: Add four rules** to the aggregate, as `transitions`:

| Rule                       | Says                                                                     |
| -------------------------- | ------------------------------------------------------------------------ |
| `TheOwnerNeverChanges`     | Once a report has an owner, every later state has the same one           |
| `TheFirstResultStands`     | `Ready` stays `Ready`, and `Failed` stays `Failed`                       |
| `OnlyTheSystemEndsAReport` | If a report becomes `Ready` or `Failed`, the current actor is the system |
| `AReportBelongsToWhoAsked` | If a report becomes `Requested`, its owner is the actor's `userId`       |

- [ ] **Step 2: Write the test:** `Verify.aggregate(ReportRequest)` with `NodeServices.layer` and a timeout of 60 seconds.
- [ ] **Step 3: Run it.** Expected: fails, and names lines the prover can't read.
- [ ] **Step 4: Make those five lines plain:** two in `decide` and three in `evolve` write an object, such as `{ _tag: "RequestReport" }`, instead of `X.cases.Y.make(...)`. Expected: passes, in about 2 seconds.
- [ ] **Step 5: Break it on purpose, twice.** Let a second result replace the first in `evolve`, and record the wrong owner in `decide`. Expected: each fails and shows the case. Put both back.
- [ ] **Step 6: Format, check, stop.**

**Look at:** whether the five plain lines are worth it to you. This tool is beta, and dropping it costs only this task. Never use `Verify.report` for this: it can say "Proved" for a rule it never tried.

---

## Part 3: Smaller code

### Task 7: One way to call Better Auth

**Idea:** five files each declare the same error and the same promise wrapper. They become one.

**Read first:** the top of `packages/server/src/Auth/readKey.ts` and `packages/server/src/Auth/removeAccess.ts`, side by side.

**Files:**

- Create: `packages/server/src/Auth/betterAuth.ts`
- Modify: `packages/server/src/Auth/{readSession,readKey,listPeople,removeAccess,LocalUser}.ts`, and `authRoutes.ts` for the renamed error

**Produces:**

```ts
// betterAuth.ts
class BetterAuthFailed extends Schema.TaggedError(…)("BetterAuthFailed", { cause: Schema.Defect() })
attempt<A>(run: () => Promise<A>): Effect<A, BetterAuthFailed>
type BetterAuthContext = Effect<{ readonly $context: Promise<AuthContext> }, never, RuntimeContext>
```

- [ ] **Step 1: Write the missing test** in `packages/infra/test/people.suite.ts`, as `peopleSuite(test: AppTest)`, before touching the code. Call it from both test files, tagged `full` on the real stack:

```ts
test("an API key acts for its owner, and a made-up key is refused", ...)  // reads the owner's report; Unauthorized
```

- [ ] **Step 2: Run it.** Expected: passes on today's code.
- [ ] **Step 3: Replace the five copies.** Keep each file's own log text and public error. Fix the comment in `removeAccess.ts` that names `peopleRoutes.ts`; the check is in `rpcHandlers.ts`.
- [ ] **Step 4: Run `mise run test:all`.** Expected: pass.
- [ ] **Step 5: Format, check, stop.** Report how many lines went.

**Look at:** each file still turns a database failure into "unavailable", never into "not signed in".

### Task 8: Health without a service

**Idea:** a service, a layer and a model exist to answer a constant.

**Files:**

- Delete: `packages/domain/src/service.ts` (with `trash-put`)
- Modify: `packages/domain/src/{api,model}.ts`, `packages/server/src/api.ts`, `packages/infra/test/memoryApp.ts`, `e2e/src/server.ts`, `AGENTS.md` (its line on new files names `service.ts`)

- [ ] **Step 1: Write the failing test** in `reports.suite.ts`: `GET /api/health` answers 200 with `{ status: "ok" }`.
- [ ] **Step 2: Run it.** Expected: fails, because the answer also has a `name`.
- [ ] **Step 3: Let `healthRoute` answer the constant,** and remove `AppInfo` and `Info`.
- [ ] **Step 4: Format, check, stop.**

**Look at:** nothing should still mention `AppInfo`.

---

## Part 4: Settings and people

### Task 9: Settings as a value

**Idea:** first the shape, the defaults and the clean-up of what people type. There is no database yet.

**Read first:** `list` in `packages/server/src/Auth/AuthConfig.ts`, which cleans the lists today.

**Files:** create `packages/domain/src/Settings/Settings.ts` and `packages/domain/src/Settings/Settings.test.ts`.

**Produces:**

```ts
Settings = Schema.Struct({
  signUpOpen: Boolean,
  passwordEnabled: Boolean,
  googleDomains: List,       // decoding trims, lowers case, drops blanks; at most 100 entries
  googleEmails: List,
  simulatedWebhooks: Boolean,
});
defaultSettings(dev: boolean): Settings
settingsFrom(saved: string | null, dev: boolean): Effect<Settings, Schema.SchemaError>  // JSON text over the defaults
canCreateAccount(settings: Settings): boolean   // signUpOpen && passwordEnabled
```

- [ ] **Step 1: Write the failing tests.**

```ts
it("a new deployed app lets nobody in", ...)               // everything off, both lists empty
it("locally, passwords and simulated webhooks are on", ...) // and sign-up is still closed
it("lists ignore capitals, spaces and blank lines", ...)    // [" Example.COM ", ""] becomes ["example.com"]
it.effect("a row from before a setting existed still reads", ...) // '{"signUpOpen":true}' keeps the other defaults
```

- [ ] **Step 2: Run them, build it, run them again.**
- [ ] **Step 3: Format, check, stop.**

**Look at:** the defaults. They decide what a fresh deploy allows.

### Task 10: The owner

**Idea:** a new app needs a first admin that nobody has to appoint. That is one address, fixed at deploy.

**Files:**

- Create: `packages/server/src/Auth/AuthConfig.test.ts`, from the deleted one
- Modify: `packages/server/src/Auth/{Auth,AuthConfig,roleOf,readSession,listPeople}.ts`, `packages/infra/test/memoryApp.ts`, `mise.toml` (remove `dev-admin`)

**Produces:** `AuthSettings.ownerEmail: string` instead of `adminEmails`. It is `LOCAL_USER.email` under `alchemy dev`, and `AUTH_OWNER_EMAIL` in lower case otherwise.

- [ ] **Step 1: Write the failing tests.**

```ts
// AuthConfig.test.ts
it.effect("a deploy without an owner is refused", ...)     // the error names AUTH_OWNER_EMAIL
it.effect("locally, the local user is the owner", ...)
// people.suite.ts
test("the owner is an admin", ...)                          // ListPeople answers, with their own row as admin
```

- [ ] **Step 2: Run them, build it, run them again.** `roleOf` still asks for a verified address.
- [ ] **Step 3: Update task 2's isolation test.** The second owner is now an admin, so reading the first app's report finds none: its `ownerId` is `null`.
- [ ] **Step 4: Format, check, stop.**

**Look at:** `mise run dev` now signs you in as an admin.

### Task 11: Saving settings

**Idea:** Better Auth's plugins can declare tables. So our row gets created and migrated with the rest, in D1 and in memory.

**Read first:** `packages/server/src/Auth/banOnly.ts` (a small plugin of ours), `packages/domain/src/Identity/People.rpc.ts`.

**Files:**

- Create: `packages/server/src/Auth/settingsTable.ts`, `packages/domain/src/Settings/Settings.rpc.ts`, `packages/infra/test/settings.test.ts`
- Modify: `packages/server/src/Auth/Auth.ts`, `packages/server/src/rpcHandlers.ts`, `packages/domain/src/rpc.ts`, `packages/domain/src/Identity/Permissions.ts`

**Produces:**

```ts
// settingsTable.ts: table `settings`, one row with id "app" and a required text field `value`
settingsTable: BetterAuthPlugin
readSettings(adapter, dev: boolean): Effect<Settings, SettingsUnavailable>
saveSettings(adapter, settings: Settings): Effect<void, SettingsUnavailable>
// Auth.ts
Auth.settings: Effect<Settings, SettingsUnavailable>
Auth.saveSettings(settings: Settings): Effect<void, SettingsUnavailable>
// Settings.rpc.ts, behind Session
GetSettings: () => { settings: Settings; googleConfigured: boolean }   // Forbidden | SettingsUnavailable
SaveSettings: (settings) => void                                       // Forbidden | SettingsUnavailable
// Permissions.ts: only a User with the admin role
Action.ManageSettings: {}
```

- [ ] **Step 1: Write the failing tests** in `settings.test.ts`, which runs in memory only:

```ts
it.live("a new app starts with the defaults", ...)
it.live("settings are kept as saved", ...)                 // save twice; the second one wins
```

And one in `people.suite.ts`, for both places: `test("without a session, settings can't be read", ...)`, which gives `Unauthorized`.

- [ ] **Step 2: Run them.** Expected: they don't compile, because `GetSettings` is missing.
- [ ] **Step 3: Build it.** The first save is `adapter.create({ …, forceAllowId: true })`, and later ones `adapter.update`. Log each save with the admin's ID, as `RemoveAccess` does.
- [ ] **Step 4: Run `mise run test:all`,** which also creates the table in real local D1.
- [ ] **Step 5: Format, check, stop.** Nothing obeys the settings yet.

**Look at:** if two admins save for the very first time at the same moment, one gets an error and tries again. I left that as it is.

### Task 12: Who may join, as one function

**Idea:** every rule about having an account in one pure function. A table of cases reads like the spec.

**Read first:** the deleted `packages/server/src/Auth/GoogleAllowlist.test.ts`, and the type of `validateUserInfo` in Better Auth.

**Files:** create `packages/server/src/Auth/mayJoin.ts` and `packages/server/src/Auth/mayJoin.test.ts`.

**Produces:**

```ts
mayJoin(attempt: SignInAttempt, rules: { settings: Settings; ownerEmail: string }): boolean
// SignInAttempt is the `data` argument of `validateUserInfo`: { user, source }
```

- [ ] **Step 1: Write the table.** One line per case, with what comes out:

| Who                                                     | Sign-up closed | Sign-up open |
| ------------------------------------------------------- | -------------- | ------------ |
| The owner, new, through Google                          | yes            | yes          |
| A listed company account (`hd`), new                    | no             | yes          |
| A listed address, new, in any letter case               | no             | yes          |
| The same two, coming back                               | yes            | yes          |
| Someone coming back who is off the list                 | no             | no           |
| An unlisted, or an unverified, Google account           | no             | no           |
| A company address without `hd`                          | no             | no           |
| A password, with password sign-in on                    | no             | yes          |
| A password, with password sign-in off                   | no             | no           |
| A password with the owner's address, in any letter case | no             | no           |
| Any other way in, such as GitHub or a magic link        | no             | no           |

- [ ] **Step 2: Run it, build it, run it again.** The Google check moves here from `GoogleAllowlist.ts`. `source.action` tells a new person from someone coming back.
- [ ] **Step 3: Format, check, stop.** Nothing calls it yet.

**Look at:** the table. This is the security decision of the whole plan, so read it line by line.

### Task 13: Opening sign-up

**Idea:** the function from task 12 starts to decide, with the row from task 11.

**Files:**

- Delete: `packages/server/src/Auth/GoogleAllowlist.ts` (with `trash-put`)
- Modify: `packages/server/src/Auth/{Auth,AuthConfig,googleSignIn,authRoutes}.ts`, `packages/infra/test/App.ts`
- Test: `packages/infra/test/settings.test.ts`

**Produces:** `join(url: string, person: { email: string; password: string }): Effect<HttpClientResponse>` in `App.ts`, a plain call to the sign-up route.

- [ ] **Step 1: Write the failing tests.**

```ts
it.live("sign-up is closed until an admin opens it", ...)            // 403, save signUpOpen, 200, close, 403
it.live("while sign-up is closed, a taken address looks like any other", ...) // same status and same body
it.live("nobody can take the owner's address with a password", ...)  // sign-up open, before the owner exists: 403
it.live("the answer doesn't hold the session token", ...)            // body is { success: true }
it.live("a body over the limit is refused", ...)                     // 413
```

The third uses `memoryServer({ ownerEmail, saved })`. `saved` puts a settings row in the memory store, because the owner in this test has no account yet and can't open sign-up. Create that row inside the layer: `Memory(db)` writes to the object it is given, so one made outside would be shared by every app built from the layer.

- [ ] **Step 2: Run them.** Expected: 404, because the route is closed.
- [ ] **Step 3: Build it.** Set `disableSignUp: false`. `validateUserInfo` reads the row with `ctx.context.adapter` and asks `mayJoin`. The route goes in `authRoutes.ts`, through `withoutToken` and inside `RequestBounds`. `Auth.fetch` answers sign-up with 403 unless `canCreateAccount(settings)`, before Better Auth looks up the address, and with 503 if the row can't be read.
- [ ] **Step 4: Remove** `AUTH_GOOGLE_ALLOWED_DOMAINS` and `AUTH_GOOGLE_ALLOWED_EMAILS`.
- [ ] **Step 5: Break it on purpose.** Let `mayJoin` always answer `true`: the third test fails. Remove the check in `Auth.fetch`: the second fails. Put both back.
- [ ] **Step 6: Find out whether sign-ups are limited.** Better Auth limits calls only when `NODE_ENV` is `production`, and counts in the memory of one Worker instance. Check what the built Worker has. If nothing limits this route, propose a limit to the user before they open it on a deployed app.
- [ ] **Step 7: Format, check, stop.** Tell the user: anyone on the internet can call this route.

**Look at:** both gates. The first hides who has an account. The second decides.

### Task 14: People in tests

**Idea:** your declarative setup. It took this long because `signIn` uses only what the app really offers.

**Read first:** `signIn` in `reference-repos/alchemy/examples/cloudflare-git-service/test/integ.test.ts`.

**Files:** create `packages/infra/test/people.ts`; modify `packages/infra/test/{App,people.suite,reports.suite}.ts`.

**Produces:**

```ts
// people.ts
interface TestPerson extends Clients { readonly userId: UserId; readonly email: string; readonly password: string }
signIn(): Effect<TestPerson, …, App | Scope | HttpClient>   // random address and password, signed up for real
requestReport(person: TestPerson): Effect<ReportRequestId>
```

- [ ] **Step 1: Let `openApp` open sign-up** as the owner, with `SaveSettings`. Tests of closed sign-up close it first. The test of the defaults (task 11) moves to `memoryServer` and `logIn`.
- [ ] **Step 2: Write the failing tests.**

```ts
// reports.suite.ts
test("someone can't read another person's report", ...)     // Forbidden
test("the owner of the app can read anyone's report", ...)  // an admin
test("someone's list shows only their own reports", ...)   // on the real stack, `beforeAll` must wait for `ReportList` too
// people.suite.ts
test("a member can't read or save the settings", ...)       // Forbidden, twice
test("a member can't see who uses the app", ...)            // Forbidden
test("another site can't act with someone's cookie", ...)      // `connect(url, { cookie, origin: "https://evil.example" })` is refused
test("an address that is taken can't sign up again", ...)   // 422, and the first person still signs in
```

- [ ] **Step 3: Write `signIn` and `requestReport`.** `userId` comes from `/api/me`. The two old tests use them too.
- [ ] **Step 4: Run `mise run test:all`.** Expected: pass in both places.
- [ ] **Step 5: Format, check, stop.**

**Look at:** how the tests read. Change the names now, before twenty more tests use them.

### Task 15: Turning passwords off

**Idea:** `validateUserInfo` never runs for someone who comes back with a password. So this setting needs a check of its own.

**Files:** modify `packages/server/src/Auth/{Auth,AuthConfig}.ts`, `packages/server/src/{settingsRoute,rpcHandlers}.ts`, `packages/domain/src/model.ts`, `packages/domain/src/Settings/Settings.rpc.ts`; test: `packages/infra/test/settings.test.ts`.

**Produces:** `NobodyCouldSignIn`, a new error of `SaveSettings`; `AppSettings.canCreateAccount: boolean`; `memoryApp({ google: true })`, with a made-up client ID and secret.

- [ ] **Step 1: Write the failing tests.**

```ts
it.live("with passwords off, someone who has one is refused", ...)              // 403, in an app with Google
it.live("passwords can't be turned off while Google isn't set up", ...)         // NobodyCouldSignIn
it.live("the login page hears about a change at once", ...)                     // GET /api/settings before and after
```

- [ ] **Step 2: Run them, build it, run them again.** `Auth.fetch` answers `/sign-in/email` with 403 while passwords are off, beside the check from task 13. `settingsRoute` reads the row for each request.
- [ ] **Step 3: Remove** `AUTH_PASSWORD_ENABLED`.
- [ ] **Step 4: Format, check, stop.**

**Look at:** people who are already signed in stay signed in.

### Task 16: Signing in with Google

**Idea:** the whole trip through our real provider, rules and callback. Only Google's answer is made up.

**Read first:** `fakeGoogle` and `signInWithGoogle` in the deleted `packages/server/src/Auth/signIn.test.ts`.

**Files:** create `packages/infra/test/google.test.ts`, a file of its own because it replaces `fetch`; modify `packages/server/src/Auth/{AuthConfig,AuthConfig.test}.ts`.

- [ ] **Step 1: Copy the two helpers** and write the tests. They use `memoryServer({ google: true, ownerEmail })`, and the owner signs in through Google to change the lists:

```ts
it.live("the owner gets in while sign-up is closed, as an admin", ...)
it.live("someone on the list gets in once sign-up is open", ...)
it.live("someone taken off the list is refused next time", ...)          // account_not_allowed
it.live("a stranger is refused, and no account is left behind", ...)     // ListPeople doesn't show them
it.live("a Google account never joins an existing one with its address", ...) // account_not_linked
```

- [ ] **Step 2: Run them.** Expected: pass, because task 13 built this. Break `mayJoin` to see each kind fail.
- [ ] **Step 3: Write two failing tests** in `AuthConfig.test.ts`: a deploy without Google's ID and secret is refused, and so is any start with only one of the two.
- [ ] **Step 4: Build it, and remove** `AUTH_GOOGLE_ENABLED`. Google is on when both are set.
- [ ] **Step 5: Format, check, stop.**

**Look at:** what is made up: one answer from one address of Google's.

### Task 17: Roles

**Idea:** the role moves from an environment variable to a column that Better Auth already has.

**Read first:** `packages/server/src/Auth/removeAccess.ts`, which this copies.

**Files:**

- Create: `packages/server/src/Auth/setRole.ts`
- Modify: `packages/domain/src/Identity/{Permissions,People.rpc}.ts`, `packages/server/src/Auth/{Auth,roleOf,readSession,listPeople}.ts`, `packages/server/src/rpcHandlers.ts`, `packages/infra/test/people.ts`

**Produces:**

```ts
SetRole: ({ userId: UserId, role: Role }) => void      // Forbidden | NoSuchPerson | PeopleUnavailable
Action.SetRole: { userId: UserId }                     // an admin, and not for themselves
signIn(options?: { readonly role?: Role })             // for "admin", the owner calls SetRole
```

- [ ] **Step 1: Write the failing tests** in `people.suite.ts`:

```ts
test("an admin can read another person's report", ...)
test("a member can't change a role", ...)              // Forbidden
test("an admin can't change their own role", ...)      // Forbidden
test("someone made a member again loses the rights at once", ...)
```

- [ ] **Step 2: Run them, build it, run them again.** `setRole` calls `internalAdapter.updateUser(userId, { role })`. We store `member` as Better Auth's `user`, and only `admin` counts as an admin. Log who changed whom.
- [ ] **Step 3: Format, check, stop.**

**Look at:** the property from task 4 now covers `SetRole` and `ManageSettings` too, without a new line.

### Task 18: Protecting the owner

**Idea:** an admin the owner appointed must not be able to push the owner out.

**Files:** modify `packages/domain/src/Identity/{Permissions,People.rpc}.ts`, `packages/server/src/rpcHandlers.ts`, `packages/server/src/Auth/{Auth,listPeople}.ts`.

**Produces:** `isOwner: boolean` in `Action.SetRole` and `Action.RemoveAccess`; `Person.isOwner` and `Person.emailVerified`.

- [ ] **Step 1: Write the failing tests** in `people.suite.ts`:

```ts
test("an admin can't change the owner's role or remove their access", ...) // Forbidden, twice
test("someone whose access was removed is refused", ...)                    // Unauthorized, and can't sign in again
```

- [ ] **Step 2: Run them, build it, run them again.** The handlers look the person up to fill in `isOwner`. The rule itself stays in `Permissions.ts`.
- [ ] **Step 3: Format, check, stop.**

**Look at:** the owner means the verified owner address, the same test `roleOf` makes.

### Task 19: Simulated webhooks

**Idea:** the last switch. Off means that nothing can sign as the vendor, and nothing accepts its signature.

**Files:** modify `packages/server/src/Webhooks/{SimulatedVendorKeys,SimulatedWebhooks,WebhookVerifier}.ts`, `packages/server/src/settingsRoute.ts`, `packages/infra/test/memoryApp.ts`; test: `packages/infra/test/settings.test.ts`.

- [ ] **Step 1: Write the failing tests.**

```ts
it.live("while simulated webhooks are off, nobody can play the vendor", ...)  // SimulationUnavailable
it.live("while they are off, a webhook signed with that key is refused", ...) // 401 from POST /webhooks/vendor
```

- [ ] **Step 2: Run them.** Expected: both fail, because both still work.
- [ ] **Step 3: Build it.** The key pair always exists, so `SimulatedVendorKeys` is no longer an `Option`. `SimulatedWebhooks.send` and the trusted keys in `WebhookVerifier` each read `Auth.settings`.
- [ ] **Step 4: Remove** `DEMO_WEBHOOKS_ENABLED`.
- [ ] **Step 5: Format, check, stop.** Run `mise run test:all` too, because the real key comes from Alchemy.

**Look at:** if the settings can't be read, a webhook is refused, and the vendor sends it again.

---

## Part 5: Pages

### Task 20: The admin page

**Read first:** `packages/web/src/pages/SettingsPage.ts`.

**Files:**

- Create: `packages/web/src/pages/AdminPage.ts`
- Modify: `packages/web/src/{rpcs,routes,Root}.ts`, `packages/web/src/components/Layout.ts`, `e2e/src/server.ts`
- Test: `e2e/src/{app,a11y}.spec.ts`

- [ ] **Step 1: Write the failing browser tests.**
  - An admin opens "App settings", opens sign-up, saves, reloads, and it is still open.
  - A member sees no "App settings" link.
  - With sign-up and passwords both on, the page says: "Anyone on the internet can join with any email address. We don't check that the address is theirs."
  - The accessibility test visits the page.
- [ ] **Step 2: Build it** at `/admin`. The link shows when `personMay(user, { _tag: "ManageSettings" })`. The two lists are text areas with one entry per line.
- [ ] **Step 3: Run `mise run test:e2e`.** Run any known WebKit accessibility timeout again by itself, and report it.
- [ ] **Step 4: Format, check, stop.**

**Look at:** the page itself, under `mise run dev`.

### Task 21: Creating an account

**Files:** modify `packages/web/src/pages/LoginPage.ts`, `packages/web/src/Auth/AuthApi.ts`, `e2e/src/server.ts`; test: `e2e/src/login.spec.ts`.

- [ ] **Step 1: Write the failing browser tests.** "Create account" shows only when `canCreateAccount` is true. Someone who creates one lands on the app, signed in. A taken address gives a message they can act on.
- [ ] **Step 2: Build it.** The one form switches between logging in and creating an account, which adds a name.
- [ ] **Step 3: Run `mise run test:e2e`, format, check, stop.**

**Look at:** the wording of each message.

### Task 22: Roles on the People page

**Files:** modify `packages/web/src/pages/PeoplePage.ts`, `packages/web/src/rpcs.ts`, `e2e/src/server.ts`; test: `e2e/src/app.spec.ts`.

- [ ] **Step 1: Write the failing browser tests.** An admin makes someone an admin, and a member again. The owner has an "Owner" badge and no buttons. An unverified address has an "Email not verified" badge.
- [ ] **Step 2: Build it** with `ConfirmButton`, as "Remove access" does.
- [ ] **Step 3: Run `mise run test:e2e`, format, check.**
- [ ] **Step 4: Try the whole story in Chrome** under `mise run dev`: open sign-up, create an account in a private window, make that person an admin, close sign-up. Then stop.

**Look at:** the same story, by hand.

---

## Part 6: Docs

### Task 23: Docs

**Files:** modify `README.md`, `AGENTS.md`, `docs/{architecture,tooling,guardrails}.md`.

- [ ] **Step 1: README.** Cut the sign-in table to the variables that remain, say what the admin page holds, and correct the simulated webhooks section.
- [ ] **Step 2: `docs/tooling.md`, "Testing".** Say where a test runs, which file a new one goes in, what `full` means, and that a test which changes a setting belongs in `settings.test.ts`. Correct the table in `docs/guardrails.md`.
- [ ] **Step 3: Add two lines to `AGENTS.md`:**
  - "Keep settings that may change in D1, on the admin page. Use an environment variable only for what is fixed at deploy, and a Durable Object only for things there are many of."
  - "Write app tests in `packages/infra/test/*.suite.ts`, using only the app's address. They run in memory and on the real local stack."
- [ ] **Step 4: Search for leftovers.** Run `rg "AUTH_ADMIN_EMAILS|AUTH_PASSWORD_ENABLED|AUTH_GOOGLE_ENABLED|AUTH_GOOGLE_ALLOWED|DEMO_WEBHOOKS_ENABLED|dev-admin|AppInfo" --hidden -g '!reference-repos' -g '!docs/superpowers' -g '!.git'`. Expected: nothing.
- [ ] **Step 5: Format, check, `mise run test:all`, stop.**

**Look at:** whether a new developer could add a test after reading only `docs/tooling.md`.
