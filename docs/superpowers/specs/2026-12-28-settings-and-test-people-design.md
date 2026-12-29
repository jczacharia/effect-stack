# Settings in D1, and tests that use them: design

Status: the settings were approved on 2026-12-28. This version changes how we test and where the settings live, as agreed the same day. Nothing is built.

## Goal

- An admin changes who may join, and how, while the app runs.
- Each app test is written once. It runs in an app of its own, and again on the real local stack.

## Rules

- A value that may change lives in D1. When in doubt, assume it changes.
- An environment variable is only for what is fixed when you deploy.
- A Durable Object is for things there are many of, such as reports.
- If code is hard to test, change the code.

## Tests

### Where a test runs

A test knows only the app's address. So the same test runs in two places:

| Place            | What is real                                                        | Isolation                                 | When                             |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------------- | -------------------------------- |
| In memory        | Our routes, Better Auth, the report model, HTTP, WebSockets         | A new app for every test, all in parallel | Always                           |
| Real local stack | All of that, and the Worker, D1, Durable Objects and the vendor key | One app, with new people and IDs per test | A few in `check`; the rest in CI |

In memory, two things are replaced: D1 by Better Auth's memory adapter, and Durable Objects by `Domain.InMemory`. Running the same tests on the real stack shows where those differ.

Neither place runs the Website, whose `edge.ts` removes `BASE_PATH` and passes calls on. In memory, the sign-in settings are fixed instead of read by `authConfig`, which gets its own tests back in task 10 of the plan.

Two kinds of test run in memory only:

- Tests that change a setting, because on the real stack everyone shares the settings.
- The Google sign-in tests, because they answer in Google's place.

### What we measured here

| Trial                                              | Result                                                  |
| -------------------------------------------------- | ------------------------------------------------------- |
| 60 tests, each with its own in-memory app          | 4.5 s in total                                          |
| The same test body, unchanged, on the real stack   | 20 of 20 passed, 28 s in total                          |
| A real app for every test                          | About 6.7 s each, and most break when started together  |
| Settings in Better Auth's tables, on real local D1 | Refused, allowed, refused again, as the setting changed |
| The same in memory, through our own routes         | The same; 26 apps with several sign-ups each in 4.9 s   |

### Rules that are proved

| Tool               | Used for                                                         |
| ------------------ | ---------------------------------------------------------------- |
| `Verify.aggregate` | The report's rules, for every state, input and actor. It is beta |
| Property test      | An agent can never do more than its user could as a member       |
| `Story`            | What a report records, and what it asks the vendor               |

### People in tests

```ts
const alex = yield * signIn({ role: "admin" });
const sam = yield * signIn();
const reportId = yield * requestReport(sam);
yield * alex.reports.ReportStatus.get(reportId);
```

These are plain functions that call the real routes. Each `signIn` makes a new person and returns clients that send their cookie. Asking for an admin calls `SetRole` as the owner.

`mise run check` stays under 30 seconds.

### Not picked

| Option                          | Why not                                                              |
| ------------------------------- | -------------------------------------------------------------------- |
| A real local app for every test | Slow, and breaks in parallel                                         |
| Cloudflare's Vitest plugin      | Isolates files, not tests, and needs a second description of the app |
| Better Auth's `testUtils`       | It creates people without a sign-up, so our own rule refuses them    |
| A builder for test scenarios    | Neither Effect nor Alchemy has one. Plain functions do the same      |

## Settings

One row in `AuthDb`, in a `settings` table that a small Better Auth plugin declares. Alchemy migrates it with Better Auth's own tables.

This replaces the separate `AppDb` of the first version. It needs no migration file. Better Auth's callback can read the row itself, so we don't have to keep a copy in memory for it. In-memory tests need no second fake database. The price is that the settings share a database with the accounts.

| Setting            | Without a saved row      | Replaces                      |
| ------------------ | ------------------------ | ----------------------------- |
| Sign-up open       | no                       | new                           |
| Password sign-in   | only under `alchemy dev` | `AUTH_PASSWORD_ENABLED`       |
| Google domains     | none                     | `AUTH_GOOGLE_ALLOWED_DOMAINS` |
| Google emails      | none                     | `AUTH_GOOGLE_ALLOWED_EMAILS`  |
| Simulated webhooks | only under `alchemy dev` | `DEMO_WEBHOOKS_ENABLED`       |

The row holds JSON. A new setting is then a field with a default, not a migration.

These stay environment variables: `AUTH_BASE_URL`, `BASE_PATH`, `AUTH_GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_CLIENT_SECRET`, `REDACT_QUERY_STRINGS`, and the new `AUTH_OWNER_EMAIL`. Google sign-in is on when its ID and secret are set, so `AUTH_GOOGLE_ENABLED` goes.

## Who may join

Better Auth's `validateUserInfo` runs before it creates any account, and each time someone returns from Google. It reads the row, so a change needs no deploy.

| Who                          | May join when                                                               |
| ---------------------------- | --------------------------------------------------------------------------- |
| The owner, through Google    | always                                                                      |
| Someone else, through Google | sign-up is open and their domain or email is listed                         |
| Anyone, with a password      | sign-up and password sign-in are both on, and the address isn't the owner's |

- Closing sign-up doesn't affect people who already joined.
- Google people who return must still be on the list, as today.
- If the row can't be read, nobody new gets in.
- Turning off password sign-in also stops people who already have a password. It is refused while Google isn't set up, because nobody could sign in.
- A deploy is refused without Google's ID and secret or the owner's email, because the first admin couldn't get in.
- While sign-up is closed, we refuse before Better Auth looks anything up. Otherwise its answer would tell strangers which addresses have an account. While sign-up is open, it does tell them that.

## Roles

`AUTH_ADMIN_EMAILS` goes. The role moves to the `role` column that Better Auth's admin plugin already adds to its user table.

- The owner is always an admin, once their email is verified. Google verifies it. Under `alchemy dev` the owner is the local user.
- Admins change other people's roles on the People page. They can't change their own or the owner's, or remove the owner's access.
- We send no verification emails, so the page marks an unverified address. Anyone can type any address with a password.

## Calls and pages

- `GetSettings`, `SaveSettings` and `SetRole` are new RPCs, for admins only, decided in `Permissions.ts`.
- `POST /api/auth/sign-up/email` opens. **Anyone on the internet can call it.** It refuses unless sign-up and password sign-in are both on. Its body is limited like the others, and the session token is removed from its answer.
- An admin page edits the settings. It warns when sign-up and password sign-in are both on.
- The login page offers "Create account" when that would work.

## Smaller code

- `readSession`, `readKey`, `listPeople`, `removeAccess` and `LocalUser` each wrap Better Auth's promises in their own way. They share one helper instead.
- `/api/health` answers with a constant. Its service, its layer and its model go.

We estimate about 90 lines less, not measured.

## What we copy

| Part                                     | Source                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------- |
| One suite, run against several servers   | `reference-repos/effect/packages/platform/node/test/fixtures/rpc-e2e.ts`                |
| An app of its own for each test          | Our deleted `packages/server/src/Auth/testServer.ts`; also `patrikduksin/cycling` (MIT) |
| Google's side of a sign-in               | Our deleted `packages/server/src/Auth/signIn.test.ts`                                   |
| `signIn`, through the real sign-up route | `reference-repos/alchemy/examples/cloudflare-git-service/test/integ.test.ts`            |
| Rules on an aggregate, and their proof   | `reference-repos/alchemy/examples/cloudflare-domain/packages/domain`                    |

The deleted files are still in git: `git show 3ddd54265b:<path>`. No example has settings that an admin edits. That part follows our own People page and `People.rpc.ts`.

## Left out

- Change history, and live updates of settings. Other open pages see a change after a refresh.
- Invitations, and verification emails.
- Moving existing values. The new row starts from the defaults, so a deployed app must enter its lists again.
- Tests on real Cloudflare. Problems that only appear there, such as old and new versions running together during a deploy, aren't caught.
