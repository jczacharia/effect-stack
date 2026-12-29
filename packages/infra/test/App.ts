import * as Domain from "@alchemy.run/domain";
import { ReportsApi } from "@app/domain/ReportsApi.api";
import { AppRpcs, RPC_PATH } from "@app/domain/rpc";
import { LOCAL_USER } from "@app/server/Auth/LocalUser";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Cookies from "effect/http/Cookies";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import type * as Scope from "effect/Scope";
import * as Socket from "effect/socket/Socket";

/** An HTTP client that sends these headers and needs full addresses. */
const clientWith = (headers: Record<string, string>) =>
  HttpClient.HttpClient.pipe(
    Effect.map(HttpClient.mapRequest(HttpClientRequest.setHeaders(headers))),
    Layer.effect(HttpClient.HttpClient),
    Layer.provide(FetchHttpClient.layer),
  );

/** Our clients, for someone who sends these headers. */
export const connect = Effect.fnUntraced(function* (url: string, headers: Record<string, string>) {
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    // Node's WebSocket can send headers, which the browser type we compile against doesn't know.
    (address) => Reflect.construct(WebSocket, [address, { headers }]),
  );
  const reports = yield* ReportsApi.client.pipe(
    Effect.provide(
      Domain.protocolWebSocket(`${url}/api`).pipe(
        Layer.provide(Layer.merge(clientWith(headers), sockets)),
      ),
    ),
  );
  const rpcs = yield* RpcClient.make(AppRpcs).pipe(
    Effect.provide(
      RpcClient.layerProtocolHttp({ url: `${url}${RPC_PATH}` }).pipe(
        Layer.provide([clientWith(headers), RpcSerialization.layerJson]),
      ),
    ),
  );
  return { reports, rpcs };
});

export type Clients = Effect.Success<ReturnType<typeof connect>>;

/** A running app, and the clients of its signed-in owner. */
export class App extends Context.Service<App, { readonly url: string; readonly owner: Clients }>()(
  "App",
) {}

/** Signs this person in, and returns the cookie a browser would keep. */
export const logIn = Effect.fnUntraced(function* (
  url: string,
  { email, password }: { readonly email: string; readonly password: string },
) {
  const signedIn = yield* HttpClient.execute(
    HttpClientRequest.post(`${url}/api/auth/sign-in/email`).pipe(
      HttpClientRequest.setHeader("origin", url), // a browser sends it; without it, refused
      HttpClientRequest.bodyJsonUnsafe({ email, password }),
    ),
  ).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
  return { cookie: Cookies.toCookieHeader(signedIn.cookies) };
});

/** The app at this address. Its clients stay open as long as the scope this runs in. */
export const openApp = Effect.fnUntraced(function* (url: string) {
  const { cookie } = yield* logIn(url, LOCAL_USER);
  return { url, owner: yield* connect(url, { cookie, origin: url }) };
});

/** Declares a test of a running app, whichever way that app is run. */
export type AppTest = <E>(
  name: string,
  body: Effect.Effect<void, E, App | Scope.Scope | HttpClient.HttpClient>,
) => void;
