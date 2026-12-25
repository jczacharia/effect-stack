import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as HashMap from "effect/HashMap";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import type * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Frames from "./frames.ts";

// tsrs reports a file's errors only when the client asks for them (`textDocument/diagnostic`).
// Claude Code never asks: it waits for the server to send `textDocument/publishDiagnostics`.
// This relay sits between them. It asks after every edit and publishes the answer.
//
// Remove it, and start tsrs directly, when either side changes:
//   https://github.com/anthropics/claude-code/issues/101041
//   https://github.com/microsoft/TypeScript/pull/63921

/** The language server could not be started. */
export class ServerNotStarted extends Schema.TaggedError<
  ServerNotStarted,
  { readonly brand: unique symbol }
>()("ServerNotStarted", { reason: Schema.String }) {
  override get message() {
    return `The language server did not start. Run \`mise install\` in the project. ${this.reason}`;
  }
  // The command line prints this on stderr. An error without it is logged to stdout,
  // where the client would read it as a message.
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** The language server stopped, or the connection to it broke. */
export class ServerFailed extends Schema.TaggedError<
  ServerFailed,
  { readonly brand: unique symbol }
>()("ServerFailed", { reason: Schema.String }) {
  override get message() {
    return `The language server ${this.reason}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const FileMessage = Schema.fromJsonString(
  Schema.Struct({
    method: Schema.Literals([
      "textDocument/didOpen",
      "textDocument/didChange",
      "textDocument/didClose",
    ]),
    params: Schema.Struct({ textDocument: Schema.Struct({ uri: Schema.String }) }),
  }),
);

/** The client's last message. */
const Exit = Schema.fromJsonString(Schema.Struct({ method: Schema.Literal("exit") }));

/** Ids of the relay's own requests. A client that picks numbers can't use the same ones. */
const RequestId = Schema.TemplateLiteral(["relay:", Schema.Int]);
type RequestId = typeof RequestId.Type;

const Reply = Schema.fromJsonString(Schema.Struct({ id: RequestId }));

const Diagnostics = Schema.fromJsonString(
  Schema.Struct({ result: Schema.Struct({ items: Schema.Array(Schema.Json) }) }),
);

const decodeFileMessage = Schema.decodeOption(FileMessage);
const isExit = (body: string) => Option.isSome(Schema.decodeOption(Exit)(body));
const decodeReply = Schema.decodeOption(Reply);
const decodeDiagnostics = Schema.decodeOption(Diagnostics);

/** Decides, for each message, what goes on to the other side. */
export const makeRelay = Effect.gen(function* () {
  const requests = yield* Ref.make(0);
  // The last request made for each file. Answers to earlier ones are out of date.
  const latest = yield* Ref.make(HashMap.empty<string, RequestId>());

  const fromClient = Effect.fnUntraced(function* (body: string) {
    const message = decodeFileMessage(body);
    if (Option.isNone(message)) {
      return [body];
    }
    const { uri } = message.value.params.textDocument;
    if (Equal.equals(message.value.method, "textDocument/didClose")) {
      yield* Ref.update(latest, (ids) => HashMap.remove(ids, uri));
      return [body];
    }
    const count = yield* Ref.updateAndGet(requests, (made) => made + 1);
    const id: RequestId = `relay:${count}`;
    yield* Ref.update(latest, (ids) => HashMap.set(ids, uri, id));
    const request = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "textDocument/diagnostic",
      params: { textDocument: { uri } },
    });
    return [body, request];
  });

  const fromServer = Effect.fnUntraced(function* (body: string) {
    const reply = decodeReply(body);
    if (Option.isNone(reply)) {
      return [body];
    }
    const ids = yield* Ref.get(latest);
    const asked = HashMap.findFirst(ids, (id) => Equal.equals(id, reply.value.id));
    if (Option.isNone(asked)) {
      return [];
    }
    const diagnostics = decodeDiagnostics(body);
    if (Option.isNone(diagnostics)) {
      yield* Effect.logWarning("The language server sent no diagnostics:", body);
      return [];
    }
    const [uri] = asked.value;
    const notification = JSON.stringify({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: { uri, diagnostics: diagnostics.value.result.items },
    });
    return [notification];
  });

  return { fromClient, fromServer };
});

/** Runs a language server behind the relay, for the client on this process's stdin and stdout. */
export const serve = Effect.fn("Relay.serve")(
  function* (command: ChildProcess.Command) {
    const stdio = yield* Stdio.Stdio;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const relay = yield* makeRelay;
    const exiting = yield* Ref.make(false);
    const server = yield* spawner
      .spawn(command)
      .pipe(Effect.mapError((error) => new ServerNotStarted({ reason: error.message })));

    const toServer = stdio.stdin.pipe(
      Frames.decode,
      Stream.tap((body) => (isExit(body) ? Ref.set(exiting, true) : Effect.void)),
      Stream.mapEffect((body) => relay.fromClient(body)),
      Stream.flattenIterable,
      Stream.map((body) => Frames.encode(body)),
      Stream.run(server.stdin),
    );
    const toClient = server.stdout.pipe(
      Frames.decode,
      Stream.mapEffect((body) => relay.fromServer(body)),
      Stream.flattenIterable,
      Stream.map((body) => Frames.encode(body)),
      Stream.run(stdio.stdout()),
    );

    // The server decides when it is over. `never` keeps a client that hangs up first
    // from cutting off the server's last messages.
    yield* Effect.raceFirst(toClient, Effect.andThen(toServer, Effect.never));

    const status = yield* server.exitStatus;
    // tsrs exits with code 1 even when the client told it to exit.
    const expected = yield* Ref.get(exiting);
    if (expected) {
      return;
    }
    if (Predicate.isTagged(status, "Signaled")) {
      return yield* new ServerFailed({ reason: `was stopped by ${status.signal}` });
    }
    if (!Equal.equals(status.code, 0)) {
      return yield* new ServerFailed({ reason: `exited with code ${status.code}` });
    }
  },
  Effect.catchTag("PlatformError", (error) =>
    Effect.fail(new ServerFailed({ reason: `lost its connection. ${error.message}` })),
  ),
  // stdout carries the protocol, so logs go to stderr.
  Effect.provideService(Logger.LogToStderr, true),
  Effect.scoped, // the scope stops the server
);
