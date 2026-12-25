# Guardrails

What to get right that no check can prove. [Tooling](tooling.md) lists what the checks cover.

## Security

- The API is public on its workers.dev URL and through the Website. Add identity and authorization that cover both before exposing protected data.
- Never put secrets, auth headers, payloads or personal data in logs or spans.
- Never put an error's cause or message in a response body, and read secrets with `Config.Redacted`. No lint rule checks either.
- Bound every request body and test both sides of the limit. `RequestBounds` in `packages/domain/src/api.ts` does this for `/api/rpc`.
- If the app accepts outbound URLs, guard against SSRF when validating and again right before sending: HTTPS only, no embedded credentials, no private or loopback destinations, and a clear policy for redirects and DNS.
- Don't forward credentials or tracing headers to external hosts.
- Loosen the CSP in `packages/web/public/_headers` only for resources you load. `style-src 'unsafe-inline'` is a candidate for tightening.
- Label the results of a simulated integration as simulated.

## What each check proves

| Command                 | Proves                                                               | Doesn't prove                          |
| ----------------------- | -------------------------------------------------------------------- | -------------------------------------- |
| `mise run check`        | Types, rules, and behavior with memory services                      | Transactions or delivery on Cloudflare |
| `mise run build`        | The UI bundles                                                       | A deployment                           |
| `mise run test:e2e`     | The built UI works in Chromium and WebKit, under the CSP, accessibly | The edge, service bindings, storage    |
| `mise run dev`, by hand | Real local Workers, Durable Objects and D1                           | Client disconnects, telemetry          |

CI runs the first three with no secrets, and never runs Alchemy.

Pick test inputs a plausible wrong implementation would fail: both sides of a limit, interrupted writes, duplicate delivery, stale replies, overlapping reports. When you add a page or state to the UI, add it to the axe loop in `e2e/src/a11y.spec.ts`, and look at the screenshots in the `test-results/` folder of `e2e/` after a visual change.

Under `mise run dev`, start with GET endpoints. Mutating calls can change data, schedule jobs, call paid AI, or reach other systems.
