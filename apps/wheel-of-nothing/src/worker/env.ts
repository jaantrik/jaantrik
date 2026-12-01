import type { Room } from "./room.ts";

/** Bindings and variables, as declared in wrangler.jsonc (and `.dev.vars` locally). */
export interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<Room>;
  /** Room creations per IP (Rate Limiting binding). */
  CREATE_ROOM_LIMITER?: RateLimit;
  /** WebSocket connections per IP (Rate Limiting binding). */
  CONNECT_LIMITER?: RateLimit;
  /** Anonymous event counts (Analytics Engine). Production only. */
  STATS?: AnalyticsEngineDataset;
  /** Comma-separated origins allowed to create rooms and connect; `*` covers part of a label. */
  ALLOWED_ORIGINS?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /**
   * "1" lets room creation ask for a timer speed-up (tests and rehearsals). Set only in
   * `.dev.vars` or the test config, never in wrangler.jsonc, so deployed Workers refuse it.
   */
  ALLOW_SPEED?: string;
}
