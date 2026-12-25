/** What the Website binds for this Worker. packages/infra checks that it matches. */
export interface EdgeEnv {
  readonly API: Pick<Fetcher, "fetch">;
  readonly BASE_PATH: string;
}

export default {
  fetch(request: Request, env: EdgeEnv): Promise<Response> {
    // Under a base path (`/app/api/health`), hand the API the path
    // it knows (`/api/health`).
    const base = env.BASE_PATH.replace(/\/$/, "");
    const url = new URL(request.url);
    if (base !== "" && url.pathname.startsWith(`${base}/`)) {
      url.pathname = url.pathname.slice(base.length);
      return env.API.fetch(new Request(url, request));
    }
    return env.API.fetch(request);
  },
};
