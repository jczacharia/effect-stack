# Cloudflare

Infrastructure is declared with Alchemy v2. The stack is an Effect program in `packages/infra/src/stack.ts`, and `packages/infra/alchemy.run.ts` re-exports it.

## Topology

```text
Browser / client
          │
          ▼
Website (Cloudflare.Website.Vite) ── static assets
          │ <base>api, <base>api/* and <base>webhooks/*, runWorkerFirst
          ▼
edge.ts ── service binding ── Api Worker (no address of its own)
                                   │  routes in packages/server/src/appRoutes.ts
                                   ├── D1: people, sessions and keys
                                   └── Durable Objects: reports
```

The edge only forwards requests; routing and business logic live in the API. The API has no public URL (`workersDev: false`), so everyone comes in through the Website. The Website forwards every API call and webhook, though, so anyone can still call every endpoint: enforce authorization in the API.

Both Workers use Alchemy's default compatibility date and logs. From that date on, a client that disconnects interrupts the Effect handler, so its finalizers run. `alchemy dev` doesn't report disconnects, so check it on a deployed stage.

## Telemetry

Cloudflare records its own spans once `traces` is on. `Cloudflare.Telemetry` in `packages/server/src/Observability.ts` adds the spans from `Effect.withSpan` and `Effect.fn` to the same view. Keep it on the Worker host, not on a domain service or a runtime shared across requests.

To check it after a deploy, request `/api/health` and open each Worker under **Workers & Pages → Observability**. The API should show an invocation with the automatic request span, named `GET` or `POST`. Requests served from static assets skip the edge handler. Span events, links and structured attributes are dropped.

## Plan time and runtime

Worker and Durable Object declarations run in two phases:

| Phase                                | Use it for                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Outer Effect: plan time / cold start | Declaring bindings and namespaces, choosing resources, building layers                              |
| Returned handler / instance Effect   | Storage operations, raw AI binding calls, durable callbacks, request headers, runtime-bound methods |

Plan time runs under Bun and imports everything reachable from `packages/infra/alchemy.run.ts`. A module that loads `cloudflare:*` at the top level breaks that, so acquire native capabilities inside the runtime phase.

A D1 adapter can grab its database binding in the outer Effect and return a layer that requires `Alchemy.RuntimeContext`. Provide that layer per request or per instance, where the context exists. The service methods capture the context, so callers get a portable capability.

## Local and deployed state

`alchemy dev` uses stage `dev_$USER` with local Workers, Durable Object, and D1 data. `stack.ts` picks `Alchemy.localState()` in dev and `Cloudflare.state()` for deployed stages based on `Alchemy.ALCHEMY_DEV`. Local resource state has to sit next to the checkout's local database. If it were shared, a fresh worktree's empty database could be marked as already migrated.

Run `mise run dev` from the repo root and open http://localhost:1337. It stops if that port is taken. Workers AI calls are real remote requests even in local dev and need credentials.

To deploy, add a Cloudflare profile with `mise run cloudflare:profile` or select one with `ALCHEMY_PROFILE`. The first deploy may offer to create Alchemy's Cloudflare-hosted state store. That changes shared infrastructure, so get approval first.

## Deploy settings

`stack.ts` reads optional environment variables at plan time with Effect `Config`. The [README](../README.md#environment-variables) lists them.

`BASE_PATH` sets Vite's `base` and the `runWorkerFirst` pattern, and `edge.ts` strips it before forwarding, so `/app/api/health` reaches the API as `/api/health`.

## Identity and authorization

Better Auth signs people in, in `packages/server/src/Auth/`. Its session or API key becomes a `CurrentActor`, which belongs to one request and knows nothing of the platform. Every operation that needs a permission calls `authorize`, which reads it. Don't assume a forwarded request carries a verified identity: without a session or key, there is no actor. Knowing who someone is and deciding what they can do are separate jobs.

`packages/web/public/_headers` sets the CSP for static assets. Set security headers for API responses in the API itself. Keep the deployed CSP strict even if the dev server needs something looser.

## Adding persistence and durable work

- D1: declare `Cloudflare.D1.Database` with `migrations: "./migrations"`. The path counts from the repo root, where Alchemy runs. Alchemy tracks applied migrations by hash in `__alchemy_migrations`, so add new numbered files and leave applied ones alone.
- Durable Objects: use them for instance-local storage, coordination, or durable callbacks. Keep the host class thin and call into domain code.
- `Alchemy.makeCallback` delivers at least once. Callback names and payloads, schedule keys, storage keys, and replay journal names all become stored contracts. Make callbacks idempotent before shipping.
- If a state write and a schedule must be atomic, expose one host capability that owns that transaction and test it on the native implementation. Separate D1 and Durable Object stores can't share a transaction.
- Deterministic replay rebuilds working values from its journal. Network calls go in journaled Activities.

## Optional: SSR and prerendering

The Website serves a client-rendered Effect UI app from static assets. Effect UI can also render on the server: `HtmlServer` renders a component to HTML, `effect/ui/html/HtmlServerVite` serves pages from a Vite build, and the client entry hydrates what the server rendered with `HtmlHydrate` instead of mounting with `BrowserHost`. See the server rendering guide in `packages/web/node_modules/effect/ai-docs/src/90_ui/09_server/` (`10_server-rendering.ts`, `20_hydration.ts`), and the source in `reference-repos/effect/packages/effect/src/ui/`.

This is a variant, not the default. Prerendered pages can still ship as assets. Rendering at request time needs the Website Worker to run the server bundle for page requests instead of only forwarding `/api/*` and `/webhooks/*`, which changes `edge.ts` and `runWorkerFirst` and adds hydration checks. Plan it as its own change.
