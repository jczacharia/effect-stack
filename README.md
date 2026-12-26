# Effect · Cloudflare · Effect UI template

A starter for TypeScript apps on Cloudflare, built with Effect 4, [Effect UI](https://ui.effect.website), Bun, mise, and Alchemy v2.

It comes with an Effect UI page (a counter and a typed RPC call), a small Effect service, a `GET /api/health` route, a typed Effect RPC endpoint at `POST /api/rpc`, and an Alchemy stack with two Workers: a Website that serves the UI and an API. Both Workers send logs and traces to Workers Observability, and the API's Effect spans show up in Cloudflare's trace view.

```sh
mise trust && mise install
mise run check
mise run build
mise run test:e2e:install && mise run test:e2e   # browser tests
mise run dev
```

`mise run dev` prints a Website URL. Log in there as `dev@example.com` with the password `local-dev-password`; that account exists only under `mise run dev`, and a deployed app has no way to log in yet. The UI is served there, and `/api/*` is forwarded to the API Worker, which also has its own workers.dev URL. `GET /api/health` returns `{ "name": "Project starter", "status": "ok" }`. `POST /api/rpc` serves the `AppRpcs` group from `packages/domain/src/rpc.ts`, which the UI calls through a typed client. Unknown API routes return a JSON 404.

## Layout

Six Bun workspace packages: the four in `packages/`, plus `e2e` and `tasks`.

```text
packages/
  domain/src/
    model.ts / service.ts        portable Schema and Effect service
    rpc.ts                       shared RPC contract
    api.ts / api.test.ts         routes, RPC request bounds, HTTP tests
  server/src/{api,edge,worker}.ts  API Worker, forwarding edge, settings every
                                 Worker shares
  web/
    index.html / public/         page, favicon and headers
    src/
      entry.ts                   mounts the app, provides the RPC client
      api.ts / api.test.ts       typed RPC client and Command tests
      rpc.test.ts                client-server tests
      App.ts                     root component: Model, Messages, Commands,
                                 update, view
      App.story.test.ts / App.scene.test.ts  update and view tests
      styles.css                 light/dark Tailwind theme
      components/ui/             styled badge, bubble, button, empty, input,
                                 message, textarea, and Trace on
                                 effect/ui/kit
      lib/utils.ts               `cn` and `mergeClass` class helpers
  infra/
    alchemy.run.ts               re-exports the stack
    src/stack.ts                 the Alchemy stack and its deploy settings
e2e/src/
  *.spec.ts                      Playwright and axe tests of the built UI
  api.ts                         serves the real API routes to the page
  page.ts                        shared page checks (clean boot, CSP, focus)
tasks/src/                       our own lint rules and repo checks
reference-repos/                 read-only source of the pinned Effect and
                                 Alchemy versions, from `mise run sync-repos`
                                 (ignored by git)
```

Root files configure Bun, mise, Node.js, TypeScript (checked by tsrs), language servers for VS Code, Zed, Neovim, and Claude Code, Vitest with `@effect/vitest`, Oxlint/Oxfmt, the Effect UI DevTools MCP server, and dependency patches. Vite is configured in `packages/web/vite.config.ts` and Playwright in `e2e/playwright.config.ts`. Each package has its own `package.json` and `tsconfig.json`; the root `package.json` holds every dependency's version.

GitHub Actions (`.github/workflows/ci.yml`) runs `mise run check` and `mise run build` on pushes to `main` and on pull requests, then the Playwright suite in Chromium and WebKit in a separate `browser` job. It doesn't deploy and needs no secrets. The browser tests serve the UI with `vite preview` and answer `/api/*` with the real routes in the test process, so native Worker, D1, Durable Object, and AI behavior still needs checks under `mise run dev`.

## Starting a new project

1. Click **Use this template → Create a new repository** and pick the new repository's visibility.
2. Decide on the product's domain names, who owns which data, how users authenticate, and whether you need D1, Durable Objects, or AI.
3. Rename things: `name` in `package.json`, the `project-starter` stack name in `packages/infra/src/stack.ts`, the app name in `packages/server/src/api.ts`, and the page title, description, theme colors, and content in `packages/web/index.html` and `packages/web/src/`, plus `packages/web/public/favicon.svg`. Resource names stick once deployed, so settle them before the first deploy.
4. Run `mise trust && mise install`. It installs Bun, Node.js for Vitest, and the locked dependencies. Read the [tooling guide](docs/tooling.md) before upgrading dependencies.
5. Run `mise run sync-repos`. It clones the source of the pinned Effect and Alchemy versions into `reference-repos/`, for you and your agents to read. Git ignores the folder, so do this once in every clone.
6. Replace the sample service and counter with your first real feature. Keep Cloudflare code in `packages/server/src/` and `packages/infra/src/`, and runtime boot in `packages/web/src/entry.ts`.
7. Add your product's invariants to `AGENTS.md`, rewrite this README, and run the [checks](docs/guardrails.md).

A prompt for an agent: "Read AGENTS.md and docs/. Adapt this starter for an application that does [product description]. Keep the stack and boundaries. Build one useful vertical slice and verify it locally. Do not deploy."

## Deploying

Set up a Cloudflare profile with `mise run cloudflare:profile`, or point `ALCHEMY_PROFILE` at an existing one. `mise run deploy` deploys the `prod` stage. The first deploy may offer to create Cloudflare-hosted Alchemy state.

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
| `AUTH_GOOGLE_ENABLED`         | `false`                                   | Turns Google sign-in on. The login page has no Google button yet.                                                |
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

Agents and scripts send `Authorization: Bearer <key>`. A key acts for the person who made it, but never as an admin, and it stops working after 90 days, when it is deleted, or when its owner is banned. A signed-in person manages their own keys with these routes. They are public, and refuse anyone without a session cookie:

| Route                           | Body             | Effect                                                  |
| ------------------------------- | ---------------- | ------------------------------------------------------- |
| `POST /api/auth/api-key/create` | `{ "name": … }`  | Makes a key. This answer is the only one that shows it. |
| `GET /api/auth/api-key/list`    |                  | Lists your keys: names, first characters and dates.     |
| `POST /api/auth/api-key/delete` | `{ "keyId": … }` | Deletes one of your keys. It stops working at once.     |

An admin ends someone's access with the `RemoveAccess` call on `/api/people` (`packages/domain/src/Identity/People.rpc.ts`). It signs them out, deletes their keys and refuses their next sign-in. There is no page for it yet.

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
