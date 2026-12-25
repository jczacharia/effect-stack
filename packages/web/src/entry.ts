import { DevTools } from "@effect/ui-devtools";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { AppClient } from "./api.ts";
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

// The entry module provides only platform Layers: the RPC client, sign-in, the
// router, the logger, and the DevTools overlay in development. `Root` provides its own Commands.
const Main = BrowserHost.mount(Root, rootProps, root).pipe(
  Layer.provide([
    AppClient.layer,
    AuthApi.layer,
    BrowserRouter.layer({ routes: AppRoute, base: import.meta.env.BASE_URL }),
    // Uses the console method for each level, so the browser can tell an error from a note.
    Logger.layer([Logger.withLeveledConsole(Logger.formatStructured)]),
  ]),
  Layer.provide(import.meta.env.DEV ? DevTools.layer({ position: "BottomRight" }) : Layer.empty),
);

Layer.launch(Main).pipe(Effect.runFork);
