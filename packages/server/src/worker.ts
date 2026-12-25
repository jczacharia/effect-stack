/**
 * Settings every Worker here shares, so a new one can't miss them.
 *
 * `enable_request_signal` aborts `request.signal` when the client disconnects, and
 * `request_signal_passthrough` carries that to the API when edge.ts forwards the request.
 * Without the first, finalizers never run on a disconnect. It is on by default from 2026-11-17;
 * we set it because our date is earlier. `alchemy dev` doesn't pass disconnects on, so check it
 * on a deployed stage.
 */
export const compatibility = {
  // Effect spans reach Cloudflare's traces from 2026-07-28 on.
  date: "2026-10-04",
  flags: ["enable_request_signal", "request_signal_passthrough"],
};

/**
 * Every request is logged and kept. Lower the rate as traffic grows, here and in `traces` and
 * `Cloudflare.Telemetry`.
 */
export const logs = { enabled: true, invocationLogs: true, headSamplingRate: 1, persist: true };
