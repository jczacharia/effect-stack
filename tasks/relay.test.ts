import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it, layer } from "@effect/vitest";
import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Predicate from "effect/Predicate";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import { decode, encode } from "./frames.ts";
import { makeRelay, serve } from "./relay.ts";

const json = (value: object) => JSON.stringify({ jsonrpc: "2.0", ...value });

const opened = (uri: string) =>
  json({
    method: "textDocument/didOpen",
    params: { textDocument: { uri, languageId: "typescript", version: 1, text: "" } },
  });

const changed = (uri: string) =>
  json({
    method: "textDocument/didChange",
    params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: "" }] },
  });

const asks = (id: string, uri: string) =>
  json({ id, method: "textDocument/diagnostic", params: { textDocument: { uri } } });

const answers = (id: string, items: ReadonlyArray<object>) =>
  json({ id, result: { kind: "full", items } });

const publishes = (uri: string, diagnostics: ReadonlyArray<object>) =>
  json({ method: "textDocument/publishDiagnostics", params: { uri, diagnostics } });

describe("makeRelay", () => {
  it.effect("asks for diagnostics after a file is opened or changed", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      const afterOpen = yield* relay.fromClient(opened("file:///a.ts"));
      const afterChange = yield* relay.fromClient(changed("file:///a.ts"));
      assert.deepStrictEqual(afterOpen, [opened("file:///a.ts"), asks("relay:1", "file:///a.ts")]);
      assert.deepStrictEqual(afterChange, [
        changed("file:///a.ts"),
        asks("relay:2", "file:///a.ts"),
      ]);
    }),
  );

  it.effect("publishes the answer, keeping every field of a diagnostic", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      const diagnostic = { code: 377001, message: "floating", data: { nested: [null, 1] } };
      yield* relay.fromClient(opened("file:///a.ts"));
      const sent = yield* relay.fromServer(answers("relay:1", [diagnostic]));
      assert.deepStrictEqual(sent, [publishes("file:///a.ts", [diagnostic])]);
    }),
  );

  it.effect("publishes an empty answer, which clears old diagnostics", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      yield* relay.fromClient(opened("file:///a.ts"));
      const sent = yield* relay.fromServer(answers("relay:1", []));
      assert.deepStrictEqual(sent, [publishes("file:///a.ts", [])]);
    }),
  );

  it.effect("drops an answer that a later edit made stale", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      yield* relay.fromClient(opened("file:///a.ts"));
      yield* relay.fromClient(changed("file:///a.ts"));
      // The server may answer out of order.
      const latest = yield* relay.fromServer(answers("relay:2", []));
      const stale = yield* relay.fromServer(answers("relay:1", [{ message: "old" }]));
      assert.deepStrictEqual(latest, [publishes("file:///a.ts", [])]);
      assert.deepStrictEqual(stale, []);
    }),
  );

  it.effect("matches answers to files", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      yield* relay.fromClient(opened("file:///a.ts"));
      yield* relay.fromClient(opened("file:///b.ts"));
      const b = yield* relay.fromServer(answers("relay:2", []));
      const a = yield* relay.fromServer(answers("relay:1", []));
      assert.deepStrictEqual(b, [publishes("file:///b.ts", [])]);
      assert.deepStrictEqual(a, [publishes("file:///a.ts", [])]);
    }),
  );

  it.effect("hides a refused request from the client, which never sent it", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      yield* relay.fromClient(opened("file:///a.ts"));
      const refusal = json({ id: "relay:1", error: { code: -32802, message: "cancelled" } });
      const sent = yield* relay.fromServer(refusal);
      assert.deepStrictEqual(sent, []);
    }),
  );

  it.effect("drops an answer for a file that was closed", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      const close = json({
        method: "textDocument/didClose",
        params: { textDocument: { uri: "file:///a.ts" } },
      });
      yield* relay.fromClient(opened("file:///a.ts"));
      const toServer = yield* relay.fromClient(close);
      const toClient = yield* relay.fromServer(answers("relay:1", []));
      assert.deepStrictEqual(toServer, [close]);
      assert.deepStrictEqual(toClient, []);
    }),
  );

  it.effect("passes everything else through unchanged", () =>
    Effect.gen(function* () {
      const relay = yield* makeRelay;
      const messages = [
        '{ "jsonrpc": "2.0",  "id": 1, "method": "textDocument/hover" }',
        json({ id: 1, result: { items: [] } }),
        json({ id: "ts1", method: "client/registerCapability", params: {} }),
        json({ method: "textDocument/didSave", params: { textDocument: { uri: "file:///a.ts" } } }),
        "not json",
      ];
      for (const message of messages) {
        const toServer = yield* relay.fromClient(message);
        const toClient = yield* relay.fromServer(message);
        assert.deepStrictEqual(toServer, [message]);
        assert.deepStrictEqual(toClient, [message]);
      }
    }),
  );
});

const ServerRequest = Schema.fromJsonString(
  Schema.Struct({ id: Schema.String, method: Schema.String }),
);
const decodeServerRequest = Schema.decodeOption(ServerRequest);

// A client that sends `messages` and then keeps its input open, as an editor does.
const connect = Effect.fnUntraced(function* (messages: ReadonlyArray<string>) {
  const input = yield* Queue.unbounded<string>();
  const output = yield* Queue.unbounded<Uint8Array>();
  yield* Queue.offerAll(input, messages);
  const stdio = Stdio.layerTest({
    stdin: Stream.fromQueue(input).pipe(Stream.map((body) => encode(body))),
    stdout: () =>
      Sink.forEach((chunk: string | Uint8Array) => Queue.offer(output, Buffer.from(chunk))),
  });
  // tsrs waits for an answer to its own requests before it goes on.
  const answer = Effect.fnUntraced(function* (body: string) {
    const request = decodeServerRequest(body);
    if (Option.isSome(request)) {
      yield* Queue.offer(input, json({ id: request.value.id, result: null }));
    }
  });
  const received = Stream.fromQueue(output).pipe(
    decode,
    Stream.tap((body) => answer(body)),
  );
  const send = (body: string) => Queue.offer(input, body);
  return { stdio, received, send };
});

layer(NodeServices.layer)("serve", (it) => {
  it.effect("pushes the diagnostics of the project's own tsrs", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const project = yield* fs.makeTempDirectoryScoped();
      yield* fs.writeFileString(path.join(project, "tsconfig.json"), "{}");
      const root = yield* path.toFileUrl(project);
      const file = yield* path.toFileUrl(path.join(project, "a.ts"));
      const text = 'export const n: number = "text";\n';
      yield* fs.writeFileString(path.join(project, "a.ts"), text);

      const { stdio, received, send } = yield* connect([
        json({
          id: 0,
          method: "initialize",
          params: {
            processId: null,
            rootUri: root.href,
            capabilities: { textDocument: { publishDiagnostics: {} } },
          },
        }),
        json({ method: "initialized", params: {} }),
        json({
          method: "textDocument/didOpen",
          params: {
            textDocument: { uri: file.href, languageId: "typescript", version: 1, text },
          },
        }),
      ]);
      const tsrs = path.resolve("node_modules/.bin/tsrs");
      const server = ChildProcess.make(tsrs, ["--lsp", "--stdio"], { cwd: project });
      yield* Effect.forkScoped(serve(server).pipe(Effect.provide(stdio)));

      // The stream can be read only once, so one read covers the open and the change.
      const pushed = yield* received.pipe(
        Stream.filter((body) => body.includes("publishDiagnostics") && body.includes(file.href)),
        Stream.tap(() =>
          send(
            json({
              method: "textDocument/didChange",
              params: {
                textDocument: { uri: file.href, version: 2 },
                contentChanges: [{ text: "export const n: number = 1;\n" }],
              },
            }),
          ),
        ),
        Stream.take(2),
        Stream.runCollect,
      );
      assert.include(pushed[0], '"code":2322');
      assert.include(pushed[1], '"diagnostics":[]');
    }),
  );

  it.effect.each([
    { how: "exits with a code", script: "process.exit(3)", reason: "exited with code 3" },
    {
      how: "is killed",
      script: "process.kill(process.pid, 'SIGKILL')",
      reason: "was stopped by SIGKILL",
    },
  ])("fails when the server $how while the client is connected", ({ script, reason }) =>
    Effect.gen(function* () {
      const { stdio } = yield* connect([]);
      const server = ChildProcess.make("node", ["--eval", script]);
      const error = yield* serve(server).pipe(Effect.provide(stdio), Effect.flip);
      assert(Predicate.isTagged(error, "ServerFailed"));
      assert.include(error.message, reason);
      assert.strictEqual(error[CliError.userMessage], error.message);
    }),
  );

  it.effect("ignores the exit code after the client said to exit", () =>
    Effect.gen(function* () {
      const { stdio } = yield* connect([json({ method: "exit" })]);
      // tsrs exits with code 1 here too.
      const script = "process.stdin.once('data', () => process.exit(1))";
      const server = ChildProcess.make("node", ["--eval", script]);
      yield* serve(server).pipe(Effect.provide(stdio));
    }),
  );

  it.effect("fails with a message for the user when the client sends a bad header", () =>
    Effect.gen(function* () {
      const stdio = Stdio.layerTest({ stdin: Stream.make(Buffer.from("garbage\r\n\r\n")) });
      const server = ChildProcess.make("node", ["--eval", "process.stdin.resume()"]);
      const error = yield* serve(server).pipe(Effect.provide(stdio), Effect.flip);
      assert(Predicate.isTagged(error, "BadHeader"));
      assert.strictEqual(error[CliError.userMessage], error.message);
    }),
  );

  // Effect logs an unexpected error to stdout, where the client reads messages.
  // An error with `userMessage` goes to stderr instead.
  it.effect("fails with a message for the user when the server is not installed", () =>
    Effect.gen(function* () {
      const { stdio } = yield* connect([]);
      const server = ChildProcess.make("no-such-server");
      const error = yield* serve(server).pipe(Effect.provide(stdio), Effect.flip);
      assert(Predicate.isTagged(error, "ServerNotStarted"));
      assert.strictEqual(error[CliError.userMessage], error.message);
      assert.include(error.message, "no-such-server");
    }),
  );

  it.effect("delivers the server's last messages after the client hangs up", () =>
    Effect.gen(function* () {
      const output = yield* Ref.make("");
      const stdio = Stdio.layerTest({
        stdin: Stream.empty,
        stdout: () =>
          Sink.forEach((chunk: string | Uint8Array) =>
            Ref.update(output, (text) => text + Buffer.from(chunk).toString()),
          ),
      });
      // This server answers only once its own input ends.
      const script = `process.stdin.resume().on("end", () => console.log("Content-Length: 3\\r\\n\\r\\nbye"))`;
      const server = ChildProcess.make("node", ["--eval", script]);
      yield* serve(server).pipe(Effect.provide(stdio));
      const text = yield* Ref.get(output);
      assert.strictEqual(text, "Content-Length: 3\r\n\r\nbye");
    }),
  );

  it.effect("stops the server when the relay is stopped", () =>
    Effect.gen(function* () {
      const { stdio, received } = yield* connect([]);
      const script = `
        const pid = String(process.pid);
        process.stdout.write("Content-Length: " + pid.length + "\\r\\n\\r\\n" + pid);
        setInterval(() => {}, 1000);
      `;
      const server = ChildProcess.make("node", ["--eval", script]);
      const running = yield* Effect.forkChild(serve(server).pipe(Effect.provide(stdio)));
      const pid = yield* received.pipe(Stream.take(1), Stream.mkString);
      yield* Fiber.interrupt(running);
      // Signal 0 only asks whether the process exists.
      assert.throws(() => process.kill(Number(pid), 0), "ESRCH");
    }),
  );
});
