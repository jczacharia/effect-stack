# Effect · Cloudflare · Effect UI template

A starter for TypeScript apps on Cloudflare, built with Effect 4, [Effect UI](https://ui.effect.website), Bun, mise, and Alchemy v2.

It comes with sign-in, permissions and API keys, and with one small sample feature: people ask for a report, a vendor makes it, and the page follows along live. The vendor is simulated. An Alchemy stack deploys two Workers: a Website that serves the UI and an API. Both Workers send logs and traces to Workers Observability, and the API's Effect spans show up in Cloudflare's trace view.

```sh
mise trust && mise install
mise run check
mise run build
mise run test:e2e:install && mise run test:e2e   # browser tests
mise run dev
```

On Windows, install [Git](https://git-scm.com/downloads/win) and clone the repo, then run this in its folder. It installs mise and everything else, and is safe to run again:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

`mise run dev` prints a Website URL. Log in there as `dev@example.com` with the password `local-dev-password`; that account exists only under `mise run dev`. A deployed app needs [Google sign-in](#sign-in-settings).

| Page     | What people do there                                                 |
| -------- | -------------------------------------------------------------------- |
| Reports  | Ask for a report, and see their own                                  |
| A report | Follow its status, and simulate the vendor's answer where that is on |
| Settings | Make, list and delete [API keys](#api-keys)                          |
| People   | Admins only: see who has signed in, and remove someone's access      |

The app is dark only. To add a light theme, `packages/web/src/styles.css` already has its colors, and `class="dark"` in `packages/web/index.html` is what picks the dark ones.

## Layout

Six Bun workspace packages: the four in `packages/`, plus `e2e` and `tasks`.

```text
packages/
  domain/src/
    Reports.model.ts             the model: what a report is and what can happen
    ReportsApi.api.ts            what the UI may send and read
    rpc.ts                       the other calls: people, simulated webhooks
    Report/                      one file per command, view and policy
    Identity/                    who is asking, and Permissions.ts: who may do what
    api.ts                       routes and request limits
  server/src/
    api.ts / edge.ts             API Worker, and the Website's Worker
    appRoutes.ts                 everything the API answers
    Auth/                        Better Auth, sessions, API keys, people
    Webhooks/                    checks signed webhooks, and simulates them
  web/
    index.html / public/         page, favicon and headers
    src/
      entry.ts                   mounts the app, provides what calls the server
      routes.ts                  every address the app has
      Root.ts                    signed in or not, and which page to show
      pages/                     one file per page
      components/                header, problems, confirm button
      components/ui/             styled parts on effect/ui/kit
      styles.css                 shadcn's neutral colors
  infra/
    alchemy.run.ts               re-exports the stack
    src/stack.ts                 the Alchemy stack and its deploy settings
e2e/src/
  *.spec.ts                      Playwright and axe tests of the built UI
  server.ts                      the real model and routes, in memory
  app.ts                         connects the page to that server
  page.ts                        shared page checks (clean boot, CSP, focus)
tasks/src/                       our own lint rules and repo checks
reference-repos/                 read-only source of the pinned Effect and
                                 Alchemy versions, from `mise run sync-repos`
                                 (ignored by git)
```

Root files configure Bun, mise, Node.js, TypeScript (checked by tsrs), language servers for VS Code, Zed, Neovim, and Claude Code, Vitest with `@effect/vitest`, Oxlint/Oxfmt, the Effect UI DevTools MCP server, and dependency patches. Vite is configured in `packages/web/vite.config.ts` and Playwright in `e2e/playwright.config.ts`. Each package has its own `package.json` and `tsconfig.json`; the root `package.json` holds every dependency's version.

GitHub Actions (`.github/workflows/ci.yml`) runs `mise run check`, the slower tests that `check` leaves out, and `mise run build` on pushes to `main` and on pull requests, then the Playwright suite in Chromium and WebKit in a separate `browser` job. It doesn't deploy and needs no secrets. The browser tests serve the UI with `vite preview` and answer `/api/*` with the real model and routes in the test process, with a stand-in for Better Auth, so sign-in, native Worker, D1, Durable Object, and AI behavior still needs checks under `mise run dev`.

## Starting a new project

1. Click **Use this template → Create a new repository** and pick the new repository's visibility.
2. Decide on the product's domain names, who owns which data, how users authenticate, and whether you need D1, Durable Objects, or AI.
3. Rename things: `name` in `package.json`, the `project-starter` stack name in `packages/infra/src/stack.ts`, the app name in `packages/server/src/api.ts`, and the page title, description, theme colors, and content in `packages/web/index.html` and `packages/web/src/`, plus `packages/web/public/favicon.svg`. Resource names stick once deployed, so settle them before the first deploy.
4. Run `mise trust && mise install`. It installs Bun, Node.js for Vitest, and the locked dependencies. Read the [tooling guide](docs/tooling.md) before upgrading dependencies.
5. Run `mise run sync-repos`. It clones the source of the pinned Effect and Alchemy versions into `reference-repos/`, for you and your agents to read. Git ignores the folder, so do this once in every clone.
6. Replace the reports sample with your first real feature. Keep sign-in, `packages/domain/src/Identity/`, and the Settings and People pages. Keep Cloudflare code in `packages/server/src/` and `packages/infra/src/`, and runtime boot in `packages/web/src/entry.ts`.
7. Add your product's invariants to `AGENTS.md`, rewrite this README, and run the [checks](docs/guardrails.md).

A prompt for an agent: "Read AGENTS.md and docs/. Adapt this starter for an application that does [product description]. Keep the stack and boundaries. Build one useful vertical slice and verify it locally. Do not deploy."

## Deploying

Set up a Cloudflare profile with `mise run cloudflare:profile`, or point `ALCHEMY_PROFILE` at an existing one. `mise run deploy` deploys the `prod` stage. The first deploy may offer to create Cloudflare-hosted Alchemy state.

Without a domain of your own, the app's workers.dev address has a random part that you only learn from the first deploy. So deploy twice: first with `AUTH_BASE_URL=https://placeholder.example.com`, then with the address that deploy printed. Sign-in works after the second.

The API has no public URL of its own. The Website passes every call on to it, though, so anyone can call every endpoint. `packages/server/src/FrontDoor.ts` refuses calls from other sites, and each endpoint decides who gets an answer.

### Environment variables

These are all optional. With none set, the stack is named `project-starter`, the app is served from `/`, and there is no custom domain. Set them in the shell or in a `.env` file at the repo root. `mise run dev` and `mise run deploy` read that file. `mise run build` doesn't, so export `BASE_PATH` for it.

| Variable       | Effect                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `PROJECT_NAME` | Names the Alchemy stack. Alchemy keys state and resource names by stack, so give each project its own. |
| `BASE_PATH`    | Serves the app under a path prefix such as `/app/`. It must start and end with `/`.                    |
| `STAGE`        | Set to `prod` to give prod the host below.                                                             |
| `PROJECT_HOST` | The hostname prod claims, such as `cafe.example.com`.                                                  |
| `PROJECT_ZONE` | Cloudflare zone that owns that host, such as `example.com`.                                            |

When `STAGE=prod` and `PROJECT_HOST` and `PROJECT_ZONE` are both set, the Website claims `<host>` as a custom domain and routes `<host><base>*`, and the stack returns `https://<host><base>` as its URL. The route is there because routes outrank custom domains, so a zone-wide wildcard route would otherwise win. For example, `PROJECT_HOST=cafe.example.com` with `PROJECT_ZONE=example.com` serves the app at `https://cafe.example.com/`.

Under a base path, UI code must build URLs from `import.meta.env.BASE_URL`, not absolute `/` paths.

### Sign-in settings

`mise run dev` needs none of these. A deploy needs `AUTH_BASE_URL` and a way to sign in. An unsafe or missing setting stops the deploy with an error that names the key. Set them where the variables above go.

| Variable                      | Default                                   | Effect                                                                                                           |
| ----------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `AUTH_BASE_URL`               | None; locally, each request's address     | The app's public address, such as `https://cafe.example.com`. Scheme and host only, and https when deployed.     |
| `AUTH_GOOGLE_ENABLED`         | `false`                                   | Turns Google sign-in on, and its button on the login page.                                                       |
| `AUTH_GOOGLE_CLIENT_ID`       | None                                      | Needed when Google is on.                                                                                        |
| `AUTH_GOOGLE_CLIENT_SECRET`   | None                                      | Needed when Google is on.                                                                                        |
| `AUTH_GOOGLE_ALLOWED_DOMAINS` | Empty                                     | Google Workspace domains that may sign in, separated by commas. Google needs an entry here or in the next one.   |
| `AUTH_GOOGLE_ALLOWED_EMAILS`  | Empty                                     | Single addresses that may sign in, separated by commas.                                                          |
| `AUTH_PASSWORD_ENABLED`       | `true` under `mise run dev`, else `false` | Turns email and password sign-in on. Nobody can sign up, so a deployed app needs its own way to create accounts. |
| `AUTH_ADMIN_EMAILS`           | Empty                                     | Addresses that get the `admin` role, separated by commas. It doesn't let anyone sign in.                         |

To get a client id and secret, create an OAuth client for a web application in the Google Cloud console. Give it one redirect address for each place the app runs, because Google only accepts exact matches:

- `http://localhost:1337/api/auth/callback/google` for `mise run dev`
- `<AUTH_BASE_URL>/api/auth/callback/google` for each deployed app

`mise run dev` always serves the app on port 1337. If something else uses that port, the app does not start and the log says why.

Never set `ALCHEMY_DEV` yourself. A deploy refuses it, because the deployed app would act as if it ran locally and create an account whose password is public.

### API keys

Agents and scripts send `Authorization: Bearer <key>`. A key acts for the person who made it, but never as an admin, and it stops working after 90 days, when it is deleted, or when its owner is banned. A signed-in person manages their own keys on the Settings page, which calls these routes. They are public, and refuse anyone without a session cookie:

| Route                           | Body             | Effect                                                  |
| ------------------------------- | ---------------- | ------------------------------------------------------- |
| `POST /api/auth/api-key/create` | `{ "name": … }`  | Makes a key. This answer is the only one that shows it. |
| `GET /api/auth/api-key/list`    |                  | Lists your keys: names, first characters and dates.     |
| `POST /api/auth/api-key/delete` | `{ "keyId": … }` | Deletes one of your keys. It stops working at once.     |

### Removing someone's access

An admin does this on the People page. It signs the person out, deletes their keys and refuses their next sign-in. There is no way to undo it in the app.

### Simulated webhooks

The sample's vendor reports back with a signed webhook to `POST /webhooks/vendor`. Anyone can call that address, and only a webhook with a good signature, signed in the last 5 minutes, gets through. For a real vendor, change the trusted keys in `packages/server/src/Webhooks/WebhookVerifier.ts`.

A report page has buttons that play the vendor. They are on under `mise run dev`. Set `DEMO_WEBHOOKS_ENABLED=true` where the variables above go to turn them on in a deployed demo. When they are off, nothing accepts the simulated vendor's signature.

## Telemetry

Both Workers keep invocation logs and traces of every request, which is Cloudflare's default sampling rate. The API also provides `Cloudflare.Telemetry()`, which exports the automatic request span, named `GET` or `POST`, and any `Effect.withSpan` or `Effect.fn` spans to Cloudflare. It is set up in `packages/server/src/Observability.ts`.

After a deploy, request `/api/health` and open **Workers & Pages → App / Api → Observability**. Once traffic grows, set a lower `headSamplingRate` in `workerObservability`, in `packages/server/src/Observability.ts`.

Cloudflare records the full URL of each request, and Google's sign-in callback carries a one-time code in its URL. Set `REDACT_QUERY_STRINGS=true` where the variables above go to drop every query string from logs and traces, in both Workers. It is `false` by default. The [Cloudflare guide](docs/cloudflare.md) has the details.

## Docs

| Guide                                   | Covers                                                |
| --------------------------------------- | ----------------------------------------------------- |
| [Architecture](docs/architecture.md)    | Packages, domains, services, lifetimes, transactions  |
| [Tooling](docs/tooling.md)              | How rules are enforced, dependencies, editors         |
| [Cloudflare](docs/cloudflare.md)        | Alchemy phases, Worker topology, telemetry, state, D1 |
| [Guardrails](docs/guardrails.md)        | Security, and what each check proves                  |
| [Agent instructions](AGENTS.md)         | Rules for agents working in this repo                 |
| [Dependency patches](patches/README.md) | Patch policy and retired patches                      |
