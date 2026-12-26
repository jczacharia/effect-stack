import type { Page, Route, WebSocketRoute } from "@playwright/test";
import { type World, makeWorld, startServer } from "./server.ts";

/** Passes one live connection on. What the page says before the server is there waits for it. */
const bridge = (socket: WebSocketRoute, address: string) => {
  const server = new WebSocket(address);
  const opened = new Promise((resolve) => server.addEventListener("open", resolve));
  socket.onMessage((message) => void opened.then(() => server.send(String(message))));
  socket.onClose(() => server.close());
  server.addEventListener("message", ({ data }) => socket.send(data));
  server.addEventListener("close", () => void socket.close());
};

/**
 * Answers the page's `<base>api` calls and live reads with a server in the test process. Like the
 * Website edge (`packages/server/src/edge.ts`), it takes the base path off first.
 *
 * Returns what the server knows, and the paths the page asked for, in order.
 */
export const serveApp = async (page: Page, basePath = "/") => {
  const world: World = makeWorld();
  const { origin, stop } = await startServer(world);
  page.once("close", () => void stop());

  const requested: Array<string> = [];
  const target = (address: string) => {
    const { pathname, search } = new URL(address);
    requested.push(pathname);
    return `${origin}/${pathname.slice(basePath.length)}${search}`;
  };
  await page.route(new RegExp(`^http://[^/]+${basePath}api(/|$|\\?)`), async (route) => {
    const response = await route.fetch({ url: target(route.request().url()) });
    await route.fulfill({ response });
  });
  await page.routeWebSocket(new RegExp(`^ws://[^/]+${basePath}api\\?`), (socket) =>
    bridge(socket, target(socket.url()).replace("http:", "ws:")),
  );
  return { world, requested };
};

const apiCalls = /\/api(\/|$)/;

/**
 * Makes calls fail at the network level, as when the API is down, until the returned function is
 * called. Later routes win in Playwright, so this overrides `serveApp`. Live reads stay open.
 */
export const dropCalls = async (page: Page) => {
  const drop = (route: Route) => route.abort("failed");
  await page.route(apiCalls, drop);
  return () => page.unroute(apiCalls, drop);
};
