// Anonymous usage counts, written to Workers Analytics Engine. A data point holds an event name
// and two numbers: never a room code, token, nickname, guess or IP address.

import type { Env } from "./env.ts";
import { errorName, logError } from "./log.ts";

export type StatEvent = "room_created" | "game_started" | "game_finished";

export interface StatDetail {
  teams?: number;
  rounds?: number;
}

/**
 * Count one event. The data point is indexed by event name, with `double1` = teams in the game
 * and `double2` = rounds played (0 where they don't apply). Without the binding (previews), or if
 * the write fails, nothing happens: counting must never break a game.
 */
export function count(env: Env, event: StatEvent, detail: StatDetail = {}): void {
  try {
    env.STATS?.writeDataPoint({
      indexes: [event],
      blobs: [event],
      doubles: [detail.teams ?? 0, detail.rounds ?? 0],
    });
  } catch (cause) {
    // The count is dropped on purpose.
    logError("stats_write_failed", errorName(cause));
  }
}
