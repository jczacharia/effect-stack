import * as CliError from "effect/cli/CliError";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

// Language servers put a header before each JSON message:
//   Content-Length: <bytes in the body>\r\n\r\n<body>

const headerEnd = "\r\n\r\n";

/** A message header didn't say how long its body is. */
export class BadHeader extends Schema.TaggedError<BadHeader, { readonly brand: unique symbol }>()(
  "BadHeader",
  { header: Schema.String },
) {
  override get message() {
    return `Expected a Content-Length header, got: ${this.header}`;
  }
  // The command line shows this text on stderr instead of logging the error with its stack.
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Puts a message body behind its header. */
export const encode = (body: string): Uint8Array => {
  const length = Buffer.byteLength(body);
  return Buffer.from(`Content-Length: ${length}${headerEnd}${body}`);
};

const readLength = Effect.fnUntraced(function* (header: string) {
  // `m` lets ^ and $ match at each line of the header.
  const length = /^content-length: *(\d+)$/im.exec(header)?.[1];
  if (Predicate.isUndefined(length)) {
    return yield* new BadHeader({ header });
  }
  return Number(length);
});

// Takes every complete message, and returns the bytes of the unfinished one after them.
const takeBodies = Effect.fnUntraced(function* (unfinished: Buffer, chunk: Uint8Array) {
  const bodies: Array<string> = [];
  let rest = Buffer.concat([unfinished, chunk]);
  while (rest.includes(headerEnd)) {
    const headerLength = rest.indexOf(headerEnd);
    const bodyLength = yield* readLength(rest.toString("latin1", 0, headerLength));
    const start = headerLength + headerEnd.length;
    const end = start + bodyLength;
    if (rest.length < end) {
      break;
    }
    bodies.push(rest.toString("utf8", start, end));
    rest = rest.subarray(end);
  }
  return [rest, bodies] as const;
});

/** Splits a stream of bytes into message bodies, wherever the chunks happen to break. */
export const decode = <E, R>(bytes: Stream.Stream<Uint8Array, E, R>) =>
  Stream.mapAccumEffect(bytes, () => Buffer.alloc(0), takeBodies);
