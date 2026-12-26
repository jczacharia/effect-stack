# Working in this repo

`mise run check` enforces the code rules, and its messages say what to write instead. Fix the code; don't suppress a rule or add to an exemption list. List a new dependency in the package that uses it, and its version in the root catalog. The lines below are the ones no tool can check.

- Before you write tooling, lint rules, configuration or a new kind of code, find how `reference-repos/alchemy` does it, then `reference-repos/effect`. Follow their conventions and style, and tell the user which file you followed. Write your own only when neither they nor an installed tool covers it, and say why. Aim for less code that does more.
- When you copy a configuration, break one of its rules on purpose to prove that it runs.
- Write the test first. Run it and see it fail for the reason you expect, then write the code.
- Give each new component or service its own file. Don't grow `packages/web/src/Root.ts` or `packages/domain/src/service.ts`.
- Limit the size of every request body you read. `RequestBounds` in `packages/domain/src/api.ts` does it for RPC.
- Decide who may do what only in `packages/domain/src/Identity/Permissions.ts`. Everywhere else, call `authorize`; don't compare roles or owners.
- The Website passes every call on to the Api Worker. When you add an endpoint, tell the user that anyone can call it.
- Get explicit approval before you deploy, destroy, push, publish, open or merge a PR, migrate a shared database, or change access controls.
