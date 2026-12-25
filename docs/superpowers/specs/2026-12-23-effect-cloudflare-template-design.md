# Effect + Cloudflare template: design

Status: part 1 (repo tooling) is built. The risky parts were tried in a throwaway spike on 2026-12-25; see Risks. The changes it led to were approved the same day.

## Intent

A GitHub template for internal, full-stack, pure-Effect apps on Cloudflare. People use an `effect/ui` site, scripts use an HTTP API, and agents use MCP. All three reach the same business rules. The first real project will request Plaid asset reports and track them through webhooks, so the template must have every piece that needs, without containing Plaid.

## Goals

- A new project runs locally with sign-in, a database, live updates and a working sample.
- One model serves the UI, the HTTP API and MCP.
- Inbound webhooks are verified, safe to receive twice, and tracked durably.
- Agents can read the source of the installed Effect and Alchemy versions under `reference-repos/`.
- Prefer including a small working example over leaving a gap.

## Non-goals

- Plaid code, SDK or credentials.
- A template for standalone CLI tools.
- Changes to jrepo.

## Approaches considered

| Approach                           | Trade-off                                                                                                                                  | Result             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| cafe-stack + `@alchemy.run/domain` | Workflow state, audit history, deadlines, HTTP, MCP and stories come from one model. Beta, and code must be written as commands and events | Picked by the user |
| cafe-stack + plain Effect services | Simpler and more familiar. Webhook tracking, deadlines and MCP tools are written by hand                                                   | Not picked         |
| Vite+ monorepo (current jrepo)     | Already set up, but has no app, infra or auth                                                                                              | Not picked         |

## Starting point

New repo from `just-be-dev/cafe-stack` (reviewed at 2905294).

- Keep: Bun, mise, tsrs + `@effect/tsgo`, Oxlint, Oxfmt, Vitest, Playwright, Vite, Tailwind, UI components, DevTools, telemetry, CI, base-path support, docs structure.
- Replace: the greeting sample, its RPC contract, its service and its routes, which the move to workspaces puts in `packages/domain`. The Domain Api takes over the RPC contract.
- Lint and type rules that must change for Domain, known so far:
  - `packages/domain` and `packages/web` list `@alchemy.run/domain` as a dependency. No lint rule is needed for that; see Workspaces.
  - `tsconfig.base.json`, per file: `effect/rpc` for middleware, `effect/ai` and `effect/http` for MCP, and `effect/reactivity`, `effect/http` and `effect/socket` for the UI's Domain client.
  - The spike had no policy, projection, query, external system, JSON API or sealed value, so expect more.
- cafe-stack has no license. Ask its author for one before publishing this template.

## Architecture

```text
Browser ── Website Worker (effect/ui assets, forwards /api, /mcp, /webhooks)
                 │
                 ▼
             API Worker
   /api/auth/*   Better Auth
   /api/*        Domain Api: RPC for the UI, JSON + OpenAPI for scripts
   /mcp          Domain Api as MCP tools
   /webhooks/*   signature check, then a command
                 │
                 ▼
   Domain model on Durable Objects ── events, views, policies, schedules
                 └── D1: Better Auth tables
```

- Domain's RPC lives at exactly `/api`, and `api/*` does not match that. `runWorkerFirst` must list `<base>api`, `<base>api/*`, `<base>mcp` and `<base>webhooks/*`, or those requests get the UI.
- The JSON and OpenAPI surface is a separate mount, `toHttpApi`, not tried yet. Scripts must use it, not RPC: RPC answers HTTP 200 even for `Unauthorized`. It gives 422 to any failure without `httpApiStatus`, so set 401 and 403 explicitly.

## Workspaces

One Bun workspace. Each package lists what it uses, so the compiler refuses an import that crosses a boundary.

```text
package.json        workspaces: packages/*, e2e, tasks
packages/           what we ship
  domain/           model, Api, stories      -> Domain, Effect
  server/           Workers, D1, auth, MCP   -> domain
  web/              Effect UI                -> domain
  infra/            alchemy.run.ts           -> server, web
e2e/                Playwright, axe          -> web, and domain for its fake API
tasks/              repo commands, our lint rules
```

- Isolated installs, set in `bunfig.toml`. With Bun's hoisted layout, a package can import what another one installed.
- Anything installed at the root can be imported everywhere, so the root holds only tools: `tsrs`, `@effect/tsgo`, `oxlint`, `oxfmt`, `@enfect/oxlint`, `vitest`. That is why `alchemy.run.ts` is not at the root: `alchemy` would leak into `domain`.
- Every version is in the root `catalog`, and packages say `catalog:`. One place to update, and `sync-repos` reads the pins there.
- Each package has a `tsconfig.json` with its own `lib` and `types`: no `document` and no Cloudflare types in `domain`, no Cloudflare types in `web`. Effect's rules stay in one `tsconfig.base.json`.
- Every package has the same shape: source and tests in `src/`, and only configuration beside it (`package.json`, `tsconfig.json`, `vitest.config.ts`, and files a tool expects there, such as `index.html`, `public/` and `alchemy.run.ts`).
- Files are named by kind (`Report.aggregate.ts`), as Domain recommends. Import `./File.ts` inside a package and `@app/domain/File` across packages. No barrel files.
- `alchemy` runs from the repo root with `--config packages/infra/alchemy.run.ts`, so `.env` and `.alchemy/` stay there. Build every other path from `import.meta`.
- Add a package only when it needs different dependencies or a boundary to protect.

## Sample: report requests

Decided 2026-12-25: the sample stays thin. It exists to show permissions on a record, a background job and a Durable Object. Identity and permissions get the depth.

- Aggregate `ReportRequest`: `Requested -> Ready | Failed`.
- Commands: `RequestReport`, and `RecordReportResult` with `Ready` or `Failed`.
- External system `ReportVendor` with one call, `start`, and a fake adapter. One policy calls it on request, and passes our report id, which the fake sends back in its webhook. A real vendor with its own ids needs a lookup from its id to ours.
- View `ReportStatus`: live status for one request, for its owner and admins.

Left out, for a project to add when it needs them: expiry, storing documents in R2, a list across records in D1, invariants checked by `Verify`, and vendor tokens as sealed values. Where another section mentions one of these, this decision wins.

## Webhooks

1. Read the raw body with a size limit, before parsing.
2. Verify through a `WebhookVerifier` service. The included implementation checks an ES256 JWT: algorithm, key by `kid`, age of at most 5 minutes, and SHA-256 of the exact body with a constant-time comparison. This is the scheme Plaid documents.
3. Decode with Schema. The sample webhook carries our report id.
4. Send a command as a `system` actor, with a command id built from the report id and the outcome, so duplicates record once.
5. Return success only after the command commits.

Keep `RecordReportResult` out of the public Api, and have `decide` refuse it from any actor but `system`. Everything in the public Api can be called at `/api`, whatever MCP exposes.

Webhook senders are not users and never hold a Better Auth session or key.

### Simulate button

Asked for on 2026-12-25, to show the whole path in the UI. A requested report has two buttons, "Simulate ready" and "Simulate failed".

- The button asks the server, and the fake vendor there signs a webhook and sends it to `/webhooks/*`. It goes through every step above, and the page updates through the live view. It never records the result directly.
- The signing key stays on the server. Each stage has its own, stored as a secret and never committed, or anyone could forge a webhook.
- The call needs a session, and only the report's owner or an admin may make it.
- `DEMO_WEBHOOKS_ENABLED` turns it on: `true` in `alchemy dev`, else `false`. When off, the server refuses the call and does not accept the fake vendor's key, and the UI shows no buttons.
- Tests: off means refused; another member is refused; an altered body is refused; pressing twice records once.

## Identity

- Better Auth on D1 is always on. Each request resolves to an actor: `user`, `agent` (acting for a user) or `system`.
- People: Google sign-in, limited to an allowlist. See Sign-in settings.
- Agents and scripts: revocable API keys that belong to a user.
  - Check a key with `verifyApiKey` and use its `referenceId`. Leave `enableSessionForAPIKeys` off, so a key can't act as a full session.
  - Turn the plugin's rate limit off. Its default blocks a key after 10 calls until it has been idle for 24 hours.
  - Set `defaultExpiresIn` to 90 days. By default keys never expire.
  - Each key check costs 6 D1 round trips, one of them a write; a cookie costs 4. Measure it when deployed.
- Local development: a seeded email and password user, only under `alchemy dev`, so the app runs without Google credentials.
- Roles: `member` and `admin`. Checks live in the model, so all clients get the same rules.
- Domain is open by default: a view with no `middleware` and no `rejects` is served to anyone, with no error. A test must check that every entry the Api serves declares `Session`.
- An open live read keeps the user and role it connected with. See Live reads.
- Refuse changes from other sites, and foreign WebSocket upgrades, on `/api`. `SameSite=Lax` does not stop a sibling subdomain. Allow a request when `Sec-Fetch-Site` is `same-origin` or `none`; without that header, compare `Origin` with our own. A request with neither is not from a browser page, so it passes. For WebSocket upgrades, check `Origin` too.
- Cloudflare Access is an optional setting on the Website, off by default. If turned on, webhook and MCP paths need their own policy because those callers cannot complete a login page.
- The API Worker has no public workers.dev URL; the Website is the only entry point. Set `workersDev: false`; Alchemy's default is public.

### Live reads

`SessionLive` runs once, when a live read connects. Ending a session or key does not close reads that are already open. Two checks together do:

- `SessionLive` calls `Domain.setExpiry` with a time 1 minute ahead, or the session's own end if that is sooner. Domain then closes the read and the page reconnects through `SessionLive`, so a lost session, a ban or a new role takes effect within a minute. Not tried by us; `beep-effect/inventory-import` does the same.
- Views with sensitive data also check the session or key, the ban and the role in `validate`, which runs before every push. Tried for a deleted session and a deleted key: the next change ended the read in about 0.1 s and was not sent. Each watcher adds a D1 query to that record's updates, one after another, so use it only where a minute is too long.

Serving a view serves five reads: `get`, `snapshot`, `list`, `watch` and `events`. `validate` judges all of them. `list` and `events` send the events themselves, not the view's state, unless the view declares `events` and `emit`.

## Sign-in settings

One module, `AuthConfig`, reads every setting with `effect/Config` while the Worker is constructed; Alchemy does not bind Config first read inside a request. Values come from the stack's `ConfigProvider`: `.env` by default, or a secrets manager per stage through the stack's `secrets` option.

| Key                           | Default                               | Meaning                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_BASE_URL`               | request origin                        | Public origin. Set it for every deployed stage                                                                                                                                                                                                                                                                                                                                                             |
| `AUTH_GOOGLE_ENABLED`         | `false`                               | Turn Google sign-in on                                                                                                                                                                                                                                                                                                                                                                                     |
| `AUTH_GOOGLE_CLIENT_ID`       | none                                  | Required when Google is on                                                                                                                                                                                                                                                                                                                                                                                 |
| `AUTH_GOOGLE_CLIENT_SECRET`   | none                                  | Required when Google is on; `Config.Redacted`                                                                                                                                                                                                                                                                                                                                                              |
| `AUTH_GOOGLE_ALLOWED_DOMAINS` | empty                                 | Comma-separated Google Workspace domains                                                                                                                                                                                                                                                                                                                                                                   |
| `AUTH_GOOGLE_ALLOWED_EMAILS`  | empty                                 | Comma-separated exact addresses, for accounts outside those domains                                                                                                                                                                                                                                                                                                                                        |
| `AUTH_PASSWORD_ENABLED`       | `true` in `alchemy dev`, else `false` | Turn email and password sign-in on. Public sign-up stays closed either way (set `disableSignUp`; enabling passwords alone opens it, and the seed then can't use the sign-up route, so write its user and password account through Better Auth's database adapters), and the only password account is the local seed, so a project that turns this on when deployed must add its own way to create accounts |
| `AUTH_ADMIN_EMAILS`           | empty                                 | Comma-separated addresses that get the `admin` role; everyone else is a `member`. Grants a role, never access                                                                                                                                                                                                                                                                                              |

Stop construction with a clear error when no method is on, when Google is on without credentials, or when Google is on with both allowlists empty. An empty allowlist must never mean "everyone".

Better Auth has two built-in checks (read in the 1.7.5 source):

- `socialProviders.google.hd` takes one domain or `*`, and rejects every account without an `hd` claim, which includes personal Gmail. It cannot express this policy, so leave it unset.
- `user.validateUserInfo` runs before a user is created, before an account is linked, and on every OAuth sign-in with the fresh Google profile. It fails closed if it throws. Use this one.

For the `google` provider, `validateUserInfo` calls a pure function, `isGoogleAccountAllowed(policy, profile)`; the seeded password user skips it. It admits an account when `email_verified` is true and either:

- the `hd` claim equals an allowed domain, or
- the email equals an allowed address, ignoring case.

Do not match domains by email suffix: a Google account outside the Workspace can use a company address, and only `hd` shows Workspace membership.

Turn account linking off (`account.accountLinking.enabled: false`). One person has one way in, so there is nothing to link. `disableImplicitLinking` alone would still let a signed-in user link a second account.

The allowlist is checked at sign-in only. Taking someone off it does not end their sessions or API keys, so `admin` gets a "remove access" action. In this order it:

1. Bans the user with Better Auth's `admin` plugin. Without a ban, someone in an allowed domain can sign in again. `SessionLive` and the live checks must refuse a banned user too, because the plugin only guards sign-in. Leave out all of the plugin's routes. They set roles and passwords and impersonate users, and they trust a role stored in the database, which we don't use.
2. Deletes their sessions.
3. Deletes their API keys through the server adapter. The plugin's own route only lets the owner delete a key, and Better Auth's `deleteUser` leaves keys behind.

Open pages then stop as described in Live reads.

Google matches redirect URIs exactly, so locally the Website has port 1337 with `strictPort`, and the Api has 1338. Register `<origin>/api/auth/callback/google` for the local origin and each deployed one.

## Sign-in UI

Reference: `reference-repos/effect/examples/ui/auth` (present at `effect@4.2.1`). Read it before building any sign-in UI.

| Take from the example                                    | Change                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `routes.ts`: separate logged-in and logged-out routes    | None                                                                                                                           |
| `App.ts`: `LoggedOut` / `LoggedIn` model and route guard | Return people to the page they asked for, same-origin paths only; the example always opens the dashboard                       |
| `LoginPage.ts`: form, validation, focus on error         | Show only the enabled methods. Add a Google button. Replace `SimulateAuthRequest` with Better Auth, and drop the password hint |
| `LoggedInLayout.ts`, `SettingsPage.ts`                   | Add API key management to settings                                                                                             |
| `LoginPage.scene.test.ts`, `App.play.test.ts`            | Cover each combination of methods, and a rejected account                                                                      |

Do not copy `SessionStore`. It keeps the session in `localStorage`, which is fine for a demo but lets the browser decide who is signed in. The template keeps the session in Better Auth's HTTP-only cookie and asks the server who is signed in at startup.

Google sign-in leaves the page and comes back, so it cannot emit `SignedIn` like the password form does. The app learns the result from that startup check, and must show an error if the check itself fails. Reload the page on sign-out, because Domain's client keeps an unwatched view open for 5 minutes. A rejected account returns to `/login` with an error code, shown as "This Google account does not have access".

The API reports which methods are enabled, never the allowlist.

## Live updates in the UI

- Use `@alchemy.run/domain/EffectUI`. Its views and commands are fully typed in our components.
- After 8 failed reconnects in a row, about 21 s, a view fails with `Unknown` and stays failed until the app restarts it. A reconnect that brings no new data still counts as failed; the 1-minute expiry resets the count.
- The adapter gives no "reconnecting" signal, so a page can look current when it isn't. Restart failed views when the tab becomes visible or comes back online, and show that data may be old.
- Send `RequestReport` with `consistency: "strong"` before opening its page. Views lag behind commands, so the owner is refused until the view knows the report.
- After `Unknown`, retry a command with the same `commandId`. A new one can request the same report twice.
- The adapter, Domain's client and model, and a small notes component added 81 kB of gzipped JavaScript (112 to 194 kB).

## Sensitive data

- Every aggregate's `decide` ships to the browser, by Domain's design. Put no secrets in it.
- Keep a view's `validate` beside the view, unless it touches infrastructure; then it goes in `packages/server`. Vendor code always goes there. Treat everything in `packages/domain` as public, because it can ship to the browser.
- Events are kept, so they hold ids, statuses and R2 keys only, never report contents.
- Vendor tokens use Domain's sealed values, so they are encrypted and can be erased by deleting the key.
- Nothing sensitive goes in logs, spans or MCP results.

## MCP

- `DomainAi.toMcp` with an explicit list of exposed calls. Default: read tools plus `RequestReport`.
- Use the request-scoped transport with the sessionless `2026-07-28` protocol. Claude Code 2.1.357 works with it; clients without it can't connect, and neither can browser clients unless `allowedOrigins` is set.
- The exposed list is not a permission: the same key can call everything in the Api at `/api`. An `agent` actor is capped at `member`, even when its owner is an `admin`, and `decide` refuses what agents may not do.
- Require a key for the whole route, or anyone can read the tool names and schemas.
- An agent can't look up its own user id. Key records by their own id, and take the user from the session; then no tool needs one.
- Describe every tool and its key format. In the spike the agent used `Notebook/<id>`, returned by a write, as a view key and was refused.
- Give rejections a message. An agent sees only the name otherwise.

## Repo tooling

- mise pins Bun and Node and runs simple tasks: `check`, `test`, `build`, `dev`, `deploy`.
- `tasks/src/main.ts` is an `effect/cli` program for work with logic:
  - `sync-repos [name...]`: port of jrepo's `apps/vendor`. Uses `git subtree --squash` and the release tag of the version in the root catalog, not the latest version.
  - `update`: moves every dependency to its latest version and commits. `mise run update` then runs `sync-repos` and `check`.
  - `setup`: renames the project, then runs `sync-repos`.
  - `send-webhook`: signs and posts a sample webhook to the local app.
- Vendored: `effect` and `alchemy`. Add others in one typed list.
- The template ships without `reference-repos/`. GitHub creates repos from templates with fresh history, and a test showed `git subtree pull` then fails with "was never added".
- `reference-repos/` is tracked, so remove it from `.gitignore` and `.ignore`. Exclude it explicitly from Oxlint, Oxfmt, TypeScript, Vitest and Vite, and from VS Code search, watching and auto-imports.
- `AGENTS.md` gets the vendored repositories section from the Effect blog post. Replace cafe-stack's `effect-solutions` and `effect-ui:source` instructions with `reference-repos/`.

## Testing

| Level                        | Covers                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain stories               | Who may do what, every transition, duplicate webhooks, vendor failure                                                                                                                                                                                         |
| Vitest                       | Webhook verifier (bad signature, old, altered body, wrong algorithm), `AuthConfig` (each invalid combination), `isGoogleAccountAllowed` (company account, listed Gmail, unlisted Gmail, company address without `hd`, unverified email), auth middleware, CLI |
| Effect UI Story, Scene, Play | UI logic and rendering                                                                                                                                                                                                                                        |
| Playwright + axe             | Clean startup, sign-in, one report flow, accessibility                                                                                                                                                                                                        |
| `alchemy dev`, by hand       | Real Workers, Durable Objects, D1, R2, Google sign-in with an allowed and a refused account, and MCP from Claude Code                                                                                                                                         |

The spike showed these are easy to get wrong, so each needs a test:

- Every served Api entry declares `Session`.
- An open page after its session is deleted, its user is banned, or its role changes. The same for a key that is deleted, expired or disabled.
- A page after a long outage, and after a D1 failure during a push.
- The body limit on `/mcp`.
- An agent key owned by an `admin` can't do what only an `admin` may.
- A change sent from another site, and one from a sibling subdomain.
- The production build in a browser.

CI runs the first four with no secrets and does not deploy.

## Risks, checked first

Tried on 2026-12-25 in a throwaway notes app: Effect 4.2.1; Alchemy, Domain and its Better Auth package 2.0.0-beta.88; `better-auth` and `@better-auth/api-key` 1.7.32; Claude Code 2.1.357. Everything ran locally under `alchemy dev`.

| Question                                       | Answer                         | Evidence                                                                                                                                                              |
| ---------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can Claude Code use Domain's MCP tools?        | Yes, when it knows the user id | It wrote a note and read it back. No key gave `Unauthorized`, another person's key gave `NotYours`, and nothing was written                                           |
| Does the Domain adapter work in our Effect UI? | Yes                            | In Chromium, notes from curl and from an MCP call appeared without a reload in about 0.2 s. After a short restart it reconnects; after a long one it asks for a click |
| Do Better Auth API keys work on D1?            | Yes                            | A key acts as its owner, can't use Better Auth's own routes, and stops working once deleted or expired                                                                |
| Does Domain code pass this repo's checks?      | No, some rules must change     | Listed under Starting point                                                                                                                                           |

Not tried: anything deployed, Google sign-in, R2, Safari's and Firefox's engines, the production build in a browser, a disabled (not deleted) key, `toHttpApi`, `Domain.setExpiry`, and a D1 failure while a page is open.

Still true: Domain is beta and its Effect UI adapter is marked experimental, so pin exact versions. D1 has no interactive transactions, so Better Auth's SCIM provisioning would need another database.

## Order

1. Spike the risks.
2. Create the repo from cafe-stack and confirm its own checks pass unchanged.
3. Add the CLI, `sync-repos`, and agent and editor setup.
4. Move the code into workspaces, without changing behavior.
5. Add the Domain model with stories.
6. Add hosting, D1 and Better Auth.
7. Add webhooks, the HTTP API and MCP.
8. Build the UI and browser tests.
9. Write docs, then try `setup` in a repo made from the template.

## Decided without asking

- Report requests as the sample; `effect` and `alchemy` as the vendored repos; versions matched to the project; the two roles; no public API Worker URL; mise kept for simple tasks; the setting names and defaults; the admin "remove access" action; returning people to the page they asked for.

## Approved on 2026-12-25

1. Allow Domain in `packages/domain` and `packages/web`, with unstable APIs allowed per file.
2. "Remove access" bans the user. Open pages stop within 1 minute, or on the next change for sensitive views.
3. Business rules in `decide` are readable in the browser, and the page grows by about 81 kB.
4. A key is needed even to list the MCP tools.
5. API keys expire after 90 days, with no rate limit to begin with.
6. Refuse changes from other sites, cap agents at `member`, and create the local seed through `internalAdapter`.
7. Use Bun workspaces, with `tasks` and `e2e` as packages too.

Browser tests against the real local app (part 4): start `alchemy dev` with throwaway state, and remove deploy credentials from its environment first.
