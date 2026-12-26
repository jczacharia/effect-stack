import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import { frontDoor } from "./FrontDoor.ts";

const inside = HttpRouter.add("*", "/api", HttpServerResponse.text("inside"));

/** The status a request with these headers gets. Better Auth and Domain would be behind the door. */
const knock = Effect.fnUntraced(function* (method: string, headers: Record<string, string>) {
  const { handler } = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(Layer.merge(inside, frontDoor), { disableLogger: true }),
    ),
    ({ dispose }) => Effect.promise(dispose),
  );
  const request = new Request("https://app.example.com/api", {
    method,
    headers: { host: "app.example.com", ...headers },
  });
  const response = yield* Effect.promise(() => handler(request));
  return response.status;
});

const ours = "https://app.example.com";
const sibling = "https://blog.example.com";
const upgrade = { upgrade: "websocket" };

const cases: ReadonlyArray<readonly [string, string, Record<string, string>, number]> = [
  ["a change from our own page", "POST", { "sec-fetch-site": "same-origin", origin: ours }, 200],
  ["a change from another site", "POST", { "sec-fetch-site": "cross-site" }, 403],
  // A cookie with `SameSite=Lax` is sent along here.
  ["a change from a sibling subdomain", "POST", { "sec-fetch-site": "same-site" }, 403],
  ["a change from our page in an older browser", "POST", { origin: ours }, 200],
  ["a change from a sibling in an older browser", "POST", { origin: sibling }, 403],
  ["a change from a page that hides its origin", "POST", { origin: "null" }, 403],
  ["a change from a script", "POST", {}, 200],
  ["a DELETE from another site", "DELETE", { "sec-fetch-site": "cross-site" }, 403],
  // Google sends people back this way after they sign in.
  ["following a link from another site", "GET", { "sec-fetch-site": "cross-site" }, 200],
  ["a WebSocket from our own page", "GET", { ...upgrade, origin: ours }, 200],
  ["a WebSocket from another site", "GET", { ...upgrade, origin: "https://evil.example" }, 403],
  ["a WebSocket from a sibling subdomain", "GET", { ...upgrade, origin: sibling }, 403],
  [
    "a WebSocket whose two headers disagree",
    "GET",
    { ...upgrade, "sec-fetch-site": "same-origin", origin: sibling },
    403,
  ],
  ["a WebSocket from a script", "GET", upgrade, 200],
];

it.effect.each(cases)("%s", ([, method, headers, status]) =>
  Effect.gen(function* () {
    const answer = yield* knock(method, headers);
    assert.strictEqual(answer, status);
  }).pipe(Effect.scoped),
);
