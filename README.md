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
tasks/src/                       repo commands written in Effect (`update`,
                                 `sync-repos`, the language server relay for
                                 Claude Code), lint rules and repo checks
reference-repos/                 read-only source of the pinned Effect and
                                 Alchemy versions, from `mise run sync-repos`
```

Root files configure Bun, mise, Node.js, TypeScript (checked by tsrs), language servers for VS Code, Zed, Neovim, and Claude Code, Vitest with `@effect/vitest`, Oxlint/Oxfmt, the Effect UI DevTools MCP server, and dependency patches. Vite is configured in `packages/web/vite.config.ts` and Playwright in `e2e/playwright.config.ts`. Each package has its own `package.json` and `tsconfig.json`; the root `package.json` holds every dependency's version.

GitHub Actions (`.github/workflows/ci.yml`) runs `mise run check` and `mise run build` on pushes to `main` and on pull requests, then the Playwright suite in Chromium and WebKit in a separate `browser` job. It doesn't deploy and needs no secrets. The browser tests serve the UI with `vite preview` and answer `/api/*` with the real routes in the test process, so native Worker, D1, Durable Object, and AI behavior still needs checks under `mise run dev`.

## Starting a new project

1. Click **Use this template → Create a new repository** and pick the new repository's visibility.
2. Decide on the product's domain names, who owns which data, how users authenticate, and whether you need D1, Durable Objects, or AI.
3. Rename things: `name` in `package.json`, the `project-starter` stack name in `packages/infra/src/stack.ts`, the app name in `packages/server/src/api.ts`, and the page title, description, theme colors, and content in `packages/web/index.html` and `packages/web/src/`, plus `packages/web/public/favicon.svg`. Resource names stick once deployed, so settle them before the first deploy.
4. Run `mise trust && mise install`. It installs Bun, Node.js for Vitest, and the locked dependencies. Read the [tooling guide](docs/tooling.md) before upgrading dependencies.
5. `reference-repos/` already holds the source of the pinned Effect and Alchemy versions, for you and your agents to read. The template copy leaves out the git history that updating it needs, so before your first `mise run sync-repos`, delete `reference-repos/` and commit. The command adds both again and makes its own commits.
6. Replace the sample service and counter with your first real feature. Keep Cloudflare code in `packages/server/src/` and `packages/infra/src/`, and runtime boot in `packages/web/src/entry.ts`.
7. Add your product's invariants to `AGENTS.md`, rewrite this README, and run the [checks](docs/guardrails.md).

A prompt for an agent: "Read AGENTS.md and docs/. Adapt this starter for an application that does [product description]. Keep the stack and boundaries. Build one useful vertical slice and verify it locally. Do not deploy."

## Deploying

Set up a Cloudflare profile with `mise run cloudflare:profile`, or point `ALCHEMY_PROFILE` at an existing one. `mise run deploy` deploys the `prod` stage. The first deploy may offer to create Cloudflare-hosted Alchemy state.

Both Workers are public. The API answers on its workers.dev URL and through the Website's service binding, so any authentication you add has to cover both.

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
| `AUTH_ADMIN_EMAILS`           | Empty                                     | Addresses that will get the `admin` role, separated by commas. It doesn't let anyone sign in. Not used yet.      |

To get a client id and secret, create an OAuth client for a web application in the Google Cloud console. Give it one redirect address for each place the app runs, because Google only accepts exact matches:

- `http://localhost:1337/api/auth/callback/google` for `mise run dev`
- `<AUTH_BASE_URL>/api/auth/callback/google` for each deployed app

`mise run dev` always serves the app on port 1337. If something else uses that port, the app does not start and the log says why.

Never set `ALCHEMY_DEV` yourself. A deploy refuses it, because the deployed app would act as if it ran locally and create an account whose password is public.

## Telemetry

Both Workers persist invocation logs and traces with a sampling rate of `1`, so every request is recorded. The API also provides `Cloudflare.Telemetry({ headSamplingRate: 1, persist: true })`, which exports the automatic request span, named `GET` or `POST`, and any `Effect.withSpan` or `Effect.fn` spans to Cloudflare. It is set up in `packages/server/src/Observability.ts`.

After a deploy, request `/api/health` and open **Workers & Pages → App / Api → Observability**. Lower the sampling rates in `packages/server/src/worker.ts`, `packages/server/src/Observability.ts`, and `packages/infra/src/stack.ts` once traffic grows. The [Cloudflare guide](docs/cloudflare.md) has the details.

## Docs

| Guide                                   | Covers                                                |
| --------------------------------------- | ----------------------------------------------------- |
| [Architecture](docs/architecture.md)    | Packages, domains, services, lifetimes, transactions  |
| [Tooling](docs/tooling.md)              | How rules are enforced, dependencies, editors         |
| [Cloudflare](docs/cloudflare.md)        | Alchemy phases, Worker topology, telemetry, state, D1 |
| [Guardrails](docs/guardrails.md)        | Security, and what each check proves                  |
| [Agent instructions](AGENTS.md)         | Rules for agents working in this repo                 |
| [Dependency patches](patches/README.md) | Patch policy and retired patches                      |
