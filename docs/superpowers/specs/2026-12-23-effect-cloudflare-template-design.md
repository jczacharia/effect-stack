# Effect + Cloudflare template: design

Status: draft, waiting for approval. Nothing is built.

## Intent

A GitHub template for internal, full-stack, pure-Effect apps on Cloudflare. People use an `effect/ui` site, scripts use an HTTP API, and agents use MCP. All three reach the same business rules. The first real project will request Plaid asset reports and track them through webhooks, so the template must have every piece that needs, without containing Plaid.

## Goals

- A new project runs locally with sign-in, a database, live updates and a working sample.
- One model serves the UI, the HTTP API and MCP.
- Inbound webhooks are verified, safe to receive twice, and tracked durably.
- Agents can read the source of the installed Effect and Alchemy versions under `repos/`.
- Prefer including a small working example over leaving a gap.

## Non-goals

- Plaid code, SDK or credentials.
- Workspaces. It is a single app; add packages when a project needs them.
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
- Replace: the greeting sample, `src/rpc.ts`, `src/service.ts`, and the routes in `src/api.ts`. The Domain Api takes over the RPC contract.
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
                 ├── D1: Better Auth tables, cross-record queries
                 └── R2: large or sensitive vendor documents
```

## Sample: report requests

Vendor-neutral, with the same lifecycle as an asset report.

- Aggregate `ReportRequest`: `Requested -> Pending -> Ready | Failed | Expired`.
- Commands: `RequestReport`, `RecordReportStarted`, `RecordReportReady`, `RecordReportFailed`, `ExpireReport`.
- External system `ReportVendor`: `start` and `fetch`. The template ships a fake adapter only.
- Policies: start the vendor job on request; fetch the document to R2 on ready; schedule `ExpireReport`.
- View `ReportStatus`: live status for one request, watched by the UI.
- Projection and query `ReportList`: stored in D1, filterable across requests.

## Webhooks

1. Read the raw body with a size limit, before parsing.
2. Verify through a `WebhookVerifier` service. The included implementation checks an ES256 JWT: algorithm, key by `kid`, age of at most 5 minutes, and SHA-256 of the exact body with a constant-time comparison. This is the scheme Plaid documents.
3. Decode with Schema and find the request by the vendor's report id.
4. Send a command as a `system` actor, with a command id built from the vendor report id and the outcome, so duplicates record once.
5. Return success only after the command commits.

Webhook senders are not users and never hold a Better Auth session or key.

## Identity

- Better Auth on D1 is always on. Each request resolves to an actor: `user`, `agent` (acting for a user) or `system`.
- People: Google sign-in, limited to an allowlist. See Sign-in settings.
- Agents and scripts: revocable API keys that belong to a user.
- Local development: a seeded email and password user, only under `alchemy dev`, so the app runs without Google credentials.
- Roles: `member` and `admin`. Checks live in the model, so all clients get the same rules.
- Cloudflare Access is an optional setting on the Website, off by default. If turned on, webhook and MCP paths need their own policy because those callers cannot complete a login page.
- The API Worker has no public workers.dev URL; the Website is the only entry point.

## Sign-in settings

One module, `AuthConfig`, reads every setting with `effect/Config` while the Worker is constructed; Alchemy does not bind Config first read inside a request. Values come from the stack's `ConfigProvider`: `.env` by default, or a secrets manager per stage through the stack's `secrets` option.

| Key                           | Default                               | Meaning                                                                                                                                                                                                            |
| ----------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AUTH_BASE_URL`               | request origin                        | Public origin. Set it for every deployed stage                                                                                                                                                                     |
| `AUTH_GOOGLE_ENABLED`         | `false`                               | Turn Google sign-in on                                                                                                                                                                                             |
| `AUTH_GOOGLE_CLIENT_ID`       | none                                  | Required when Google is on                                                                                                                                                                                         |
| `AUTH_GOOGLE_CLIENT_SECRET`   | none                                  | Required when Google is on; `Config.Redacted`                                                                                                                                                                      |
| `AUTH_GOOGLE_ALLOWED_DOMAINS` | empty                                 | Comma-separated Google Workspace domains                                                                                                                                                                           |
| `AUTH_GOOGLE_ALLOWED_EMAILS`  | empty                                 | Comma-separated exact addresses, for accounts outside those domains                                                                                                                                                |
| `AUTH_PASSWORD_ENABLED`       | `true` in `alchemy dev`, else `false` | Turn email and password sign-in on. Public sign-up stays closed either way, and the only password account is the local seed, so a project that turns this on when deployed must add its own way to create accounts |
| `AUTH_ADMIN_EMAILS`           | empty                                 | Comma-separated addresses that get the `admin` role; everyone else is a `member`. Grants a role, never access                                                                                                      |

Stop construction with a clear error when no method is on, when Google is on without credentials, or when Google is on with both allowlists empty. An empty allowlist must never mean "everyone".

Better Auth has two built-in checks (read in the 1.7.5 source):

- `socialProviders.google.hd` takes one domain or `*`, and rejects every account without an `hd` claim, which includes personal Gmail. It cannot express this policy, so leave it unset.
- `user.validateUserInfo` runs before a user is created, before an account is linked, and on every OAuth sign-in with the fresh Google profile. It fails closed if it throws. Use this one.

For the `google` provider, `validateUserInfo` calls a pure function, `isGoogleAccountAllowed(policy, profile)`; the seeded password user skips it. It admits an account when `email_verified` is true and either:

- the `hd` claim equals an allowed domain, or
- the email equals an allowed address, ignoring case.

Do not match domains by email suffix: a Google account outside the Workspace can use a company address, and only `hd` shows Workspace membership.

Set `account.accountLinking.disableImplicitLinking`.

The allowlist is checked at sign-in only. Taking someone off it does not end their sessions or API keys, so `admin` gets a "remove access" action that does both.

Google matches redirect URIs exactly, so local development uses a fixed port with `strictPort`. Register `<origin>/api/auth/callback/google` for the local origin and each deployed one.

## Sign-in UI

Reference: `repos/effect/examples/ui/auth` (present at `effect@4.2.1`). Read it before building any sign-in UI.

| Take from the example                                    | Change                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `routes.ts`: separate logged-in and logged-out routes    | None                                                                                                                           |
| `App.ts`: `LoggedOut` / `LoggedIn` model and route guard | Return people to the page they asked for, same-origin paths only; the example always opens the dashboard                       |
| `LoginPage.ts`: form, validation, focus on error         | Show only the enabled methods. Add a Google button. Replace `SimulateAuthRequest` with Better Auth, and drop the password hint |
| `LoggedInLayout.ts`, `SettingsPage.ts`                   | Add API key management to settings                                                                                             |
| `LoginPage.scene.test.ts`, `App.play.test.ts`            | Cover each combination of methods, and a rejected account                                                                      |

Do not copy `SessionStore`. It keeps the session in `localStorage`, which is fine for a demo but lets the browser decide who is signed in. The template keeps the session in Better Auth's HTTP-only cookie and asks the server who is signed in at startup.

Google sign-in leaves the page and comes back, so it cannot emit `SignedIn` like the password form does. The app learns the result from that startup check. A rejected account returns to `/login` with an error code, shown as "This Google account does not have access".

The API reports which methods are enabled, never the allowlist.

## Sensitive data

- Events are kept, so they hold ids, statuses and R2 keys only, never report contents.
- Vendor tokens use Domain's sealed values, so they are encrypted and can be erased by deleting the key.
- Nothing sensitive goes in logs, spans or MCP results.

## MCP

- `DomainAi.toMcp` with an explicit list of exposed calls. Default: read tools plus `RequestReport`.
- Workers need the request-scoped transport, which accepts only the sessionless `2026-07-28` protocol. If Claude Code does not support it, stop and choose a session-based host with the user.

## Repo tooling

- mise pins Bun and Node and runs simple tasks: `check`, `test`, `build`, `dev`, `deploy`.
- `tasks/main.ts` is an `effect/cli` program for work with logic:
  - `sync-repos [name...]`: port of jrepo's `apps/vendor`. Uses `git subtree --squash` and the release tag of the version in `package.json`, not the latest version.
  - `setup`: renames the project, then runs `sync-repos`.
  - `send-webhook`: signs and posts a sample webhook to the local app.
- Vendored: `effect` and `alchemy`. Add others in one typed list.
- The template ships without `repos/`. GitHub creates repos from templates with fresh history, and a test showed `git subtree pull` then fails with "was never added".
- `repos/` is tracked, so remove it from `.gitignore` and `.ignore`. Exclude it explicitly from Oxlint, Oxfmt, TypeScript, Vitest and Vite, and from VS Code search, watching and auto-imports.
- `AGENTS.md` gets the vendored repositories section from the Effect blog post. Replace cafe-stack's `effect-solutions` and `effect-ui:source` instructions with `repos/`.

## Testing

| Level                        | Covers                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain stories               | Every transition, duplicate webhooks, late webhooks after expiry, vendor failure                                                                                                                                                                              |
| Vitest                       | Webhook verifier (bad signature, old, altered body, wrong algorithm), `AuthConfig` (each invalid combination), `isGoogleAccountAllowed` (company account, listed Gmail, unlisted Gmail, company address without `hd`, unverified email), auth middleware, CLI |
| Effect UI Story, Scene, Play | UI logic and rendering                                                                                                                                                                                                                                        |
| Playwright + axe             | Clean startup, sign-in, one report flow, accessibility                                                                                                                                                                                                        |
| `alchemy dev`, by hand       | Real Workers, Durable Objects, D1, R2, Google sign-in with an allowed and a refused account, and MCP from Claude Code                                                                                                                                         |

CI runs the first four with no secrets and does not deploy.

## Risks, checked first

1. MCP protocol support in Claude Code.
2. `@alchemy.run/domain/EffectUI` is marked experimental, and Domain is 2.0.0-beta.88. Pin exact versions.
3. Better Auth's API key plugin through Alchemy's integration on D1.
4. D1 has no interactive transactions, so Better Auth's SCIM provisioning would need another database.

Build a throwaway spike of 1 to 3 before the rest.

## Order

1. Spike the risks.
2. Create the repo from cafe-stack and confirm its own checks pass unchanged.
3. Add the CLI, `sync-repos`, and agent and editor setup.
4. Add the Domain model with stories.
5. Add hosting, D1, R2 and Better Auth.
6. Add webhooks, the HTTP API and MCP.
7. Build the UI and browser tests.
8. Write docs, then try `setup` in a repo made from the template.

## Decided without asking

- Report requests as the sample; `effect` and `alchemy` as the vendored repos; versions matched to the project; the two roles; no public API Worker URL; mise kept for simple tasks; the setting names and defaults; the admin "remove access" action; returning people to the page they asked for.
