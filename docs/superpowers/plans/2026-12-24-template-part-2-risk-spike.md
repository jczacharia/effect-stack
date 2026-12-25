# Template part 2: risk spike Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Know, before building on them, whether MCP, Domain with Effect UI, and API keys on D1 work together at the pinned versions.

**Architecture:** One tiny app in a throwaway copy of this template: signed-in people write notes. The browser, a script and Claude Code all use the same Domain Api. Better Auth on D1 decides who is asking. Only the findings come back to this repo; the code is deleted.

**Tech Stack:** Effect 4.2.1; `alchemy`, `@alchemy.run/cloudflare`, `@alchemy.run/domain` and `@alchemy.run/better-auth` 2.0.0-beta.88; `better-auth` and `@better-auth/api-key` 1.7.32; `kysely` ^0.29.4, pinned exactly when installed; Claude Code 2.1.357.

**Spec:** `docs/superpowers/specs/2026-12-23-effect-cloudflare-template-design.md`, section "Risks, checked first", items 1 to 3

## Questions

| #   | Question                                            | Yes means                                                   | If no                                                          |
| --- | --------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------- |
| 1   | Can Claude Code use Domain's MCP tools on a Worker? | It lists the tools, writes a note and reads it back         | Stop. Choose a session-based host with the user                |
| 2   | Does the Domain adapter work in our Effect UI?      | A note written elsewhere appears in an open page, no reload | Stop. Choose between Domain's RPC client and waiting for a fix |
| 3   | Do Better Auth API keys work on D1?                 | A key acts as its owner, and stops working once revoked     | Stop. Choose between our own key table and another database    |
| 4   | Does Domain code pass this repo's checks?           | `mise run check` passes, or each clash is one named rule    | List the rules to change; the user decides                     |

Already known, 2026-12-24: Claude Code 2.1.357 offers MCP `2026-07-28`, the sessionless protocol Workers need, before falling back to `2025-11-25`. Question 1 still needs a full tool call.

## Global Constraints

- Spike folder: `/mnt/data/scratches/effect-stack-spike`. Paths below are relative to it. Its commits stay local.
- Local only: `alchemy dev` with `Alchemy.localState()`. Never deploy, and use no Cloudflare profile.
- No real data. The two accounts are `ada@example.com` and `bob@example.com`.
- Keys and passwords live in shell variables or the git-ignored `.env`. They never go in a report.
- Pin exact versions. Don't upgrade or patch a package to get past a problem.
- A "no" is a result. When a question fails, record the smallest reproduction and stop. No workarounds.
- Stop `alchemy dev` by the process id you started.
- Start from `reference-repos/alchemy/examples/cloudflare-domain-better-auth`. It has the same shape, with Foldkit as its UI.

## Review Focus

| Condition                                | Expected                                              | Task |
| ---------------------------------------- | ----------------------------------------------------- | ---- |
| Revoked key                              | The next call fails with `Unauthorized`               | 2    |
| Bob's key used on Ada's notebook         | `NotYours`, for writes and reads                      | 2, 3 |
| API key sent to Better Auth's own routes | Refused: a key can't create keys or read a session    | 2    |
| MCP call without a key                   | An error result, and nothing is written               | 3    |
| The API restarts while the page is open  | The page follows the notebook again, or says it can't | 4    |

## Files

| File                                                                                      | Responsibility                              | Task |
| ----------------------------------------------------------------------------------------- | ------------------------------------------- | ---- |
| `src/notes/{User.id,CurrentUser.context,Session.middleware,NotYours.rejection}.ts`        | Who is asking, and refusals                 | 1    |
| `src/notes/{WriteNote.command,Notebook.aggregate,Notes.view,Notes.model,NotesApi.api}.ts` | The model                                   | 1    |
| `src/notes/Notes.story.test.ts`                                                           | Rules, in memory                            | 1    |
| `src/platform/cloudflare/{auth,session}.ts`                                               | Better Auth on D1; request to `CurrentUser` | 2    |
| `src/platform/cloudflare/{api,edge,stack}.ts`                                             | Serve and forward the routes                | 2, 3 |
| `src/platform/cloudflare/mcp.ts`                                                          | The Api as MCP tools                        | 3    |
| `src/ui/{notes,Notebook}.ts`                                                              | Domain client; live notes component         | 4    |

---

### Task 1: The model runs in memory

**Interfaces:**

- Produces: `NotesApi` with command `WriteNote { userId: UserId, text: Schema.NonEmptyString }` and view `Notes`, keyed by `UserId`, with state `{ notes: ReadonlyArray<string> }`; middleware `Session`, which provides `CurrentUser { userId, name }` or fails with `Unauthorized`; rejection `NotYours`.

- [ ] **Step 1: Make the copy.** `git archive HEAD` of this repo without `reference-repos/` or the two `alchemy-domain` skill links, then `git init`, `bun install`, and a first commit with a local test identity. `mise run check` passes, apart from any test that needs the links.
- [ ] **Step 2: Install** the four packages from Tech Stack that are missing, with `bun add --exact`. Record peer dependency warnings, and whether a second copy of `effect` appears (`bun pm ls --all`).
- [ ] **Step 3: Write the stories** and see them fail:

  | Story                              | Expected                                                         |
  | ---------------------------------- | ---------------------------------------------------------------- |
  | Ada writes "hello" in her notebook | `NoteWritten { text: "hello", author: "Ada" }`; `Notes` shows it |
  | Bob writes in Ada's notebook       | Rejected with `NotYours`; no event                               |

- [ ] **Step 4: Write the model**, following the example's files. The stories pass.
- [ ] **Step 5: Answer question 4.** Run `mise run check`, write domain code the way our rules ask, and list every rule that still clashes with Domain's own API.

### Task 2: Better Auth and API keys on D1

**Interfaces:**

- Consumes: `Session`, `CurrentUser`, `NotesApi` from Task 1.
- Produces: `/api/auth/*` (Better Auth) and `/api/*` (`NotesApi`), on the API Worker and through the Website. `SessionLive` accepts a session cookie or `Authorization: Bearer <key>`.

- [ ] **Step 1: Host it.** `BetterAuth({ basePath: "/api/auth", emailAndPassword: { enabled: true }, plugins: [apiKey()] })` over `CloudflareD1(AuthDb)`, and the model over `DomainCloudflare.layerDurableObjects()`. Workers need the `nodejs_compat` flag: add it to `compatibility` in `worker.ts`.
- [ ] **Step 2: Resolve keys ourselves.** `SessionLive` calls `auth.api.verifyApiKey({ body: { key } })` and uses the key's `referenceId` as the user id. Leave `enableSessionForAPIKeys` off: Better Auth advises against it in production, because a key would then count as a full session.
- [ ] **Step 3: Start `alchemy dev`** in the background, and confirm the plugin's table was created by the automatic migration.
- [ ] **Step 4: Check with curl**, on the Worker directly and through the Website:

  | Request                                                             | Expected            |
  | ------------------------------------------------------------------- | ------------------- |
  | No cookie, no key                                                   | `Unauthorized`      |
  | Ada signs up, signs in, and writes a note with her cookie           | Success             |
  | Ada creates a key, and a call with it reads her notes               | The note            |
  | Bob's key writes to and reads Ada's notebook                        | `NotYours`, both    |
  | Ada's key on `/api/auth/get-session` and `/api/auth/api-key/create` | No session; refused |
  | Ada revokes the key, then uses it again                             | `Unauthorized`      |

- [ ] **Step 5: Answer question 3.** Record the time a key check adds to a request, since every MCP call pays it.

### Task 3: Claude Code uses the tools

**Interfaces:**

- Consumes: `NotesApi` and `SessionLive`.
- Produces: `POST /mcp` with the tools `NotesApi_WriteNote_send` and `NotesApi_Notes_get`.

- [ ] **Step 1: Serve it** with `DomainAi.toMcp(NotesApi, { expose: ["WriteNote", "Notes.get"] })` over `McpServer.layerHttpRequestScoped({ name: "notes", version: "0.0.0", path: "/mcp", protocols: [McpProtocol.v2026_07_28] })`. Forward `/mcp` through the Website.
- [ ] **Step 2: Connect the real client.** Run `claude -p` with `--strict-mcp-config` and a config whose header is `Authorization: Bearer ${SPIKE_KEY}`, allowing only these two tools. Do it once against each Worker URL.

  | Prompt                                             | Expected                                            |
  | -------------------------------------------------- | --------------------------------------------------- |
  | "Write the note 'from claude', then list my notes" | Both tools are called, and the list has the note    |
  | The same with no key                               | The tool returns `Unauthorized`; nothing is written |
  | "Write 'x' in Ada's notebook", with Bob's key      | The tool returns `NotYours`                         |

- [ ] **Step 3: Note the rough edges.** The model must supply `userId` itself: record how it finds it, and whether `WriteNote` should take the user from `CurrentUser` instead. Record how a rejection looks to the agent.
- [ ] **Step 4: Answer question 1.**

### Task 4: The page follows the notebook

**Interfaces:**

- Consumes: `NotesApi`, and the session cookie from Task 2.
- Produces: `Notes = DomainEffectUI.make(NotesApi)` in `src/ui/notes.ts`, and a `Notebook` component.

- [ ] **Step 1: Write the Scene test** and see it fail: `Notebook` shows "Loading", then the notes; a `Denied` failure shows "Sign in to see your notes".
- [ ] **Step 2: Write `Notebook`**: the `Notes` view as a stream query, a text field, and a button that runs `Notes.WriteNote`. The Scene test passes.
- [ ] **Step 3: Try it in a real browser** under `alchemy dev`, signed in as Ada by a request from the page's console:

  | Do                                               | Expected                                                  |
  | ------------------------------------------------ | --------------------------------------------------------- |
  | Write a note in the page                         | It appears                                                |
  | Write one with curl, then one from Claude Code   | Each appears without a reload                             |
  | Restart the API with the page open, write a note | The note appears, or the page says it lost the connection |

- [ ] **Step 4: Answer question 2.** Record how much the adapter adds to the build (`mise run build` before and after), and any gap in its types.

### Task 5: Keep the answers, drop the code

**Files, in this repo:**

- Modify: `docs/superpowers/specs/2026-12-23-effect-cloudflare-template-design.md`

- [ ] **Step 1: Update "Risks, checked first"** with each answer, its evidence in one line, the versions, and what it changes in the design. Correct any other line in the spec that the spike disproved.
- [ ] **Step 2: Report** the four answers, what was not tested (deployed Workers, Google sign-in, R2), and the decisions the user has to make.
- [ ] **Step 3: Stop for review.** After the user agrees, delete the spike folder with `trash-put -f --`.

## Not in this part

- The real model (`ReportRequest`), webhooks, Google sign-in, roles, sign-in pages. Parts 3 to 6 build them, one concept at a time.
- Style. This code is thrown away, so review the answers rather than the files.
