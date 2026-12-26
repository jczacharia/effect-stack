import * as Domain from "@alchemy.run/domain";
import { ReportsApi } from "@app/domain/ReportsApi.api";
import { DevTools } from "@effect/ui-devtools";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Socket from "effect/socket/Socket";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { AppClient } from "./api.ts";
import { ApiKeysApi } from "./ApiKeys/ApiKeysApi.ts";
import { AuthApi } from "./Auth/AuthApi.ts";
import { Root, rootProps } from "./Root.ts";
import { AppRoute } from "./routes.ts";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("index.html has no #root element to mount the app in");
}

// Commands go as POSTs, and each open page follows its view over one WebSocket.
const ReportsConnection = ReportsApi.layerClient.pipe(
  Layer.provide(Domain.protocolWebSocket(`${location.origin}${import.meta.env.BASE_URL}api`)),
  Layer.provide(Socket.layerWebSocketConstructorGlobal),
  Layer.provide(FetchHttpClient.layer),
);

// The entry module provides only platform Layers: what talks to the server, the
// router, the logger, and the DevTools overlay in development. `Root` provides its own Commands.
const Main = BrowserHost.mount(Root, rootProps, root).pipe(
  Layer.provide([
    AppClient.layer,
    ReportsConnection,
    ApiKeysApi.layer,
    AuthApi.layer,
    BrowserRouter.layer({ routes: AppRoute, base: import.meta.env.BASE_URL }),
    // Uses the console method for each level, so the browser can tell an error from a note.
    Logger.layer([Logger.withLeveledConsole(Logger.formatStructured)]),
  ]),
  Layer.provide(import.meta.env.DEV ? DevTools.layer({ position: "BottomRight" }) : Layer.empty),
);

Layer.launch(Main).pipe(Effect.runFork);
