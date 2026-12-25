# Identity, permissions and a thin sample (part 3)

**Goal:** a strong identity and permission model in `packages/domain`, shown on a deliberately small report sample. No hosting, database or UI yet; part 4 plugs Better Auth into what this part declares.

**Spec:** `docs/superpowers/specs/2026-12-23-effect-cloudflare-template-design.md`, sections Identity and Sample.

**How we work:** one concept per step. Explain it, write the story and see it fail, build it, break it on purpose, then stop so the user can audit and commit. Depth goes into steps 2, 3, 5 and 6; the sample gets the least that shows the idea. The greeting sample keeps running until part 4 hosts this model.

| Step | Concept                | Adds                                                                                                                                                                                                     |
| ---- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Command, event, record | `RequestReport`, `ReportRequested`, `ReportRequest`, the `Reports` model. Built                                                                                                                          |
| 2    | Who is asking          | `Actor`: `User` with a role, `Agent` acting for a user and without a role, `System`. `CurrentActor`, and the `Session` declaration that provides it. A report records its owner and who asked. Built     |
| 3    | What they may do       | `Permissions.ts`: `isAllowed`, one pure function with every rule, tested as a table of each actor against each action. Commands call `authorize`, which refuses with a reason. Built                     |
| 4    | A background job       | `ReportVendor` with one call, `start`; the `ReportStart` policy; `RecordReportResult`, which only the system may send. `Ready` and `Failed`. Built                                                       |
| 5    | What they may see      | `ReportStatus`, live, for its owner and admins, checked again on every update. Built                                                                                                                     |
| 6    | The public Api         | What clients may call; tests that pin the full list of calls, that each one declares `Session`, and that every read refuses. Built with step 5, because a view's check can only be tested through an Api |

## Part 4, identity for real

Planned on its own once this part is done: Better Auth on D1, `AuthConfig`, Google sign-in with the allowlist, API keys, `SessionLive`, ending access, refusing changes from other sites.

## Open from earlier parts

- `mise run sync-repos` hasn't run since the move to workspaces, and nothing has been deployed from the new layout.
- A patch silently stops applying when its package's version moves. Add a check with the first patch.
- `@alchemy.run/frontend-frameworks` in `packages/infra` may be removable. Try `mise run dev` without it.
