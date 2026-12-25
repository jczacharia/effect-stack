# Working in this repo

`mise run check` enforces the code rules, and its messages say what to write instead. Fix the code; don't suppress a rule or add to an exemption list. The lines below are the ones no tool can check.

- Write the test first. Run it and see it fail for the reason you expect, then write the code.
- Give each new component or service its own file. Don't grow `src/ui/App.ts` or `src/service.ts`.
- Limit the size of every request body you read. `RequestBounds` in `src/api.ts` does it for RPC.
- Both Workers are public. When you add an endpoint, tell the user that anyone can call it.
- Get explicit approval before you deploy, destroy, push, publish, open or merge a PR, migrate a shared database, or change access controls.
